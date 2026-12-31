// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// Outgoing federation: the reconciling sweep and the delivery chunks.
//
// Nothing posts to the fediverse from a write path. Instead the minute cron
// (and the admin "sweep now" button) runs sweepFediverse, which
//   1. notes posts made since its last pass in the fedi_ledger ledger,
//   2. rechecks ledger rows, the ones the 0241 triggers flagged first, and
//      sends Create, Update or Delete so the outside copy matches what the
//      federation gate (federatableSql) allows right now, and
//   3. delivers due chunks.
// So a hide, ban, delete, unlist, opt-out or approval hold made by ANY code
// path turns into a Delete on the next pass, and a new post waits at least
// NEW_POST_GRACE seconds (a quick delete never leaves at all).
//
// Delivery: one activity to at most INBOXES_PER_CHUNK inboxes per chunk
// row, so a sweep signs a handful of requests and stays within the free
// plan's CPU and 50-call limits. Followers on the same
// server share one inbox (sharedInbox), so the cost is per server, not per
// follower. Failed inboxes retry with backoff for about a day, then drop; a
// Delete keeps trying for about a week.
import { db, nowSeconds, rows, saveSettingRow } from "../core/db.js";
import { isModuleOn } from "../core/modules.js";
import {
  ACTOR_CACHE_SECONDS, FEDIVERSE_MODULE, INBOXES_PER_CHUNK, MAX_FOLLOWERS, MAX_INBOXES_PER_SITE, RECALL_KEY, domainOf, federationLive, idOf, isRecalling,
  originOf, outsideFetch, safeRemoteUrl, signedHeaders, siteKey, siteOf,
} from "./core.js";
import {
  boardActorId, contentHash, createActivity, deleteActivity, keyIdFor, loadFederatable, postObject, postObjectId, withContext, wrapForGroup,
} from "./objects.js";

const NEW_POST_GRACE = 30;
// Triggers flag what changes, so this only catches what no trigger sees. Each
// recheck writes, and the free plan counts written rows.
const RECHECK_EVERY = 7 * 86400;
const RECHECK_BATCH = 15;
const NEW_POST_BATCH = 500;
const MAX_ATTEMPTS = 8;
// A Delete keeps trying for about a week: a server that was down for a day
// would keep the post for good.
const MAX_DELETE_ATTEMPTS = 34;
// While every post is taken back, the next ones wait until the queue is short.
const RECALL_QUEUE = 60;
const STUCK_SENDING = 600;
// What a fedi_deliveries row holds at most (migration 0240).
const MAX_ACTIVITY_CHARS = 60_000;

const CURSOR_KEY = "fediverse.cursor_id";

// For the every-minute "who has work?" question (WAITING in api/scheduled.js).
export const FEDIVERSE_ON_SQL = "FROM instance_modules WHERE id = 'fediverse' AND enabled = 1";

// --- delivery ---------------------------------------------------------------

export async function blockedDomains(env) {
  const { results = [] } = await db(env).prepare("SELECT value FROM fedi_blocks WHERE kind = 'domain' LIMIT 5000").all();
  return new Set(results.map((row) => row.value.toLowerCase()));
}

export function domainBlocked(blocked, domain) {
  const host = domain.toLowerCase();
  for (const entry of blocked) if (host === entry || host.endsWith("." + entry)) return true;
  return false;
}

// One statement whatever the number of inboxes, or null when nobody is left.
const NOBODY = new Set();

function deliveryStatement(env, blocked, activity, signer, inboxes, dueAt = nowSeconds()) {
  const unique = [...new Set(inboxes.filter((inbox) => safeRemoteUrl(inbox) && !domainBlocked(blocked, domainOf(inbox))))];
  if (unique.length === 0) return null;
  const chunks = [];
  for (let start = 0; start < unique.length; start += INBOXES_PER_CHUNK) chunks.push(JSON.stringify(unique.slice(start, start + INBOXES_PER_CHUNK)));
  return db(env).prepare(
    "INSERT INTO fedi_deliveries (activity, signer, inboxes, status, attempts, next_at, created_at) SELECT ?1, ?2, value, 'queued', 0, ?3, ?4 FROM json_each(?5)",
  ).bind(JSON.stringify(activity), signer, dueAt, nowSeconds(), JSON.stringify(chunks));
}

export async function enqueueDelivery(env, activity, signer, inboxes) {
  if (inboxes.length === 0) return;
  await deliveryStatement(env, await blockedDomains(env), activity, signer, inboxes)?.run();
}

export async function postSigned(env, signer, inbox, body) {
  const headers = await signedHeaders(env, keyIdFor(signer), "POST", inbox, body);
  try {
    const response = await outsideFetch(env, inbox, { method: "POST", headers, body });
    await response.body?.cancel();
    return response.status;
  } catch {
    return 0;
  }
}

export const retryable = (status) => status === 0 || status === 408 || status === 429 || status >= 500;

// What a chunk is about: its activity, the part inside an Announce, and the id
// when that's one of our own posts.
function readChunk(origin, chunk) {
  const activity = JSON.parse(chunk.activity);
  const inner = activity.type === "Announce" ? activity.object : activity;
  const postId = ourPostId(origin, inner);
  return { activity, inner, postId, takesBack: postId !== null && inner.type === "Delete" };
}

function ourPostId(origin, about) {
  const address = idOf(about?.object) ?? idOf(about);
  const start = postObjectId(origin, "");
  return address?.startsWith(start) ? Number(address.slice(start.length)) : null;
}

// Things may have changed since a chunk was queued, and a server that was down
// gets it hours later. One of our posts goes out as it is now or not at all, and
// a Delete is dropped once the post is back. Returns the body to send, or null.
function bodyNow(origin, chunk, { activity, inner, postId, takesBack }, live) {
  if (postId === null) return chunk.activity;
  const post = live.get(postId);
  if (takesBack) return post ? null : chunk.activity;
  if (!post) return null;
  if (typeof inner === "string") return chunk.activity;
  inner.object = postObject(origin, post);
  return JSON.stringify(activity);
}

async function deliverChunks(env, blocked, max) {
  const database = db(env);
  const now = nowSeconds();
  const claimed = await rows(database.prepare(
    "UPDATE fedi_deliveries SET status = 'sending', attempts = attempts + 1, next_at = ?1 WHERE id IN " +
    "(SELECT id FROM fedi_deliveries WHERE status = 'queued' AND next_at <= ?1 ORDER BY next_at, id LIMIT ?2) " +
    "RETURNING id, activity, signer, inboxes, attempts",
  ).bind(now, max));
  const total = { sent: 0, failed: 0 };
  const origin = originOf(env);
  const about = claimed.map((chunk) => readChunk(origin, chunk));
  const live = await loadFederatable(env, about.map(({ postId }) => postId).filter((id) => id !== null));
  for (const [index, chunk] of claimed.entries()) {
    const { takesBack } = about[index];
    const body = bodyNow(origin, chunk, about[index], live);
    // Someone may have been blocked since this was queued. They still hear that
    // a post they have is gone.
    const inboxes = body === null ? [] : JSON.parse(chunk.inboxes).filter((inbox) => takesBack || !domainBlocked(blocked, domainOf(inbox)));
    const statuses = await Promise.all(inboxes.map((inbox) => postSigned(env, chunk.signer, inbox, body)));
    const sent = statuses.filter((status) => status >= 200 && status < 300).length;
    total.sent += sent;
    total.failed += statuses.length - sent;
    const again = inboxes.filter((inbox, at) => retryable(statuses[at]));
    const attempts = Number(chunk.attempts);
    if (again.length && attempts < (takesBack ? MAX_DELETE_ATTEMPTS : MAX_ATTEMPTS)) {
      const nextAt = now + Math.min(6 * 3600, 60 * 2 ** attempts);
      await database.prepare("UPDATE fedi_deliveries SET status = 'queued', inboxes = ?, next_at = ? WHERE id = ?").bind(JSON.stringify(again), nextAt, chunk.id).run();
    } else {
      await database.prepare("UPDATE fedi_deliveries SET status = ? WHERE id = ?").bind(again.length ? "dead" : "done", chunk.id).run();
    }
  }
  return total;
}

// --- who gets what -----------------------------------------------------------

export async function boardFollowerInboxes(env, board) {
  const { results = [] } = await db(env).prepare(
    "SELECT DISTINCT inbox FROM fedi_followers WHERE board = ? LIMIT 5000",
  ).bind(board).all();
  return results.map((row) => row.inbox);
}

const grouped = (list, key) => list.reduce((map, row) => map.set(row[key], [...(map.get(row[key]) ?? []), row.inbox]), new Map());

// Who hears about these ledger rows: the followers of the board, and directly
// the outside people who wrote in the thread, shown here or not, and a moved
// post's old board. A Delete goes to every inbox any post was ever sent to, also
// one that stopped following or got blocked. So a post only goes to an inbox that
// fits on that list (fedi_reached); `added` is who is new on it.
async function audiences(env, sending, blocked) {
  const database = db(env);
  const [followers, writers, known] = await database.batch([
    database.prepare("SELECT DISTINCT board, inbox FROM fedi_followers LIMIT 5000"),
    database.prepare(
      "SELECT DISTINCT r.root_post_id AS root, COALESCE(a.shared_inbox, a.inbox) AS inbox FROM fedi_remote_posts r JOIN fedi_actors a ON a.id = r.actor_id " +
      "WHERE r.root_post_id IN (SELECT value FROM json_each(?)) LIMIT 1000",
    ).bind(JSON.stringify([...new Set(sending.map(({ rootId }) => rootId))])),
    database.prepare("SELECT inbox FROM fedi_reached"),
  ]);
  const [byBoard, byRoot] = [grouped(followers.results ?? [], "board"), grouped(writers.results ?? [], "root")];
  const reached = new Set((known.results ?? []).map((row) => row.inbox));
  const before = [...reached];
  const perSite = new Map();
  const count = (inbox) => {
    const site = siteOf(domainOf(inbox));
    perSite.set(site, (perSite.get(site) ?? 0) + 1);
  };
  before.forEach(count);
  const added = [];
  const mayGet = (inbox) => {
    if (reached.has(inbox)) return true;
    if (reached.size >= MAX_FOLLOWERS || (perSite.get(siteOf(domainOf(inbox))) ?? 0) >= MAX_INBOXES_PER_SITE) return false;
    if (!safeRemoteUrl(inbox) || domainBlocked(blocked, domainOf(inbox))) return false;
    reached.add(inbox);
    count(inbox);
    added.push(inbox);
    return true;
  };
  const audienceOf = ({ did, board, from, rootId }) => {
    const following = byBoard.get(board) ?? [];
    if (did === "deleted") {
      const group = following.filter((inbox) => reached.has(inbox));
      return { following: group, others: before.filter((inbox) => !group.includes(inbox)) };
    }
    const more = [...(from === board ? [] : byBoard.get(from) ?? []), ...(byRoot.get(rootId) ?? [])];
    return { following: following.filter(mayGet), others: more.filter((inbox) => !following.includes(inbox)).filter(mayGet) };
  };
  return { audiences: sending.map(audienceOf), added };
}

const fits = (activity) => JSON.stringify(activity).length <= MAX_ACTIVITY_CHARS;

// The board's Announce of an activity. One that is too long for a delivery
// row names the post instead, and the other server fetches it.
export function boardAnnounce(origin, board, inner, key) {
  const whole = wrapForGroup(origin, board, inner, key);
  return fits(whole) ? whole : wrapForGroup(origin, board, idOf(inner.object), key);
}

function sendStatements(env, origin, blocked, { did, inner, board, key }, { following, others }) {
  // Taking something back goes ahead of everything that waits, and to blocked
  // servers too.
  const [dueAt, skip] = did === "deleted" ? [0, NOBODY] : [nowSeconds(), blocked];
  const [group, announce, direct] = [boardActorId(origin, board), boardAnnounce(origin, board, inner, key), withContext(inner)];
  // Lemmy listens to the board's Announce of a change; Mastodon reads an Announce
  // only as a share, and changes or deletes a post when its author says so.
  const told = did === "created" ? others : [...new Set([...following, ...others])];
  return [
    deliveryStatement(env, skip, announce, group, following, dueAt),
    fits(direct) ? deliveryStatement(env, skip, direct, String(inner.actor), told, dueAt) : deliveryStatement(env, skip, announce, group, others, dueAt),
  ].filter(Boolean);
}

// --- the sweep -----------------------------------------------------------------

// Only posts made since the owner switched federation on: nothing older is
// pushed out, posts brought in by an import (they keep their dates) included.
async function noteNewPosts(env) {
  const database = db(env);
  const stored = await database.prepare("SELECT value FROM site_settings WHERE key = ?").bind(CURSOR_KEY).first();
  if (!stored) {
    const top = await database.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM posts").first();
    await saveSettingRow(database, CURSOR_KEY, String(top.id)).run();
    return;
  }
  const cursor = Number(stored.value) || 0;
  const next = await rows(database.prepare("SELECT id, created_at FROM posts WHERE id > ? ORDER BY id LIMIT ?").bind(cursor, NEW_POST_BATCH));
  const ripe = nowSeconds() - NEW_POST_GRACE;
  const young = next.findIndex((post) => Number(post.created_at) > ripe);
  const last = young < 0 ? next.at(-1) : next[young - 1];
  if (!last) return;
  await database.batch([
    database.prepare(
      "INSERT OR IGNORE INTO fedi_ledger (post_id, state, board, author_id, root_id) " +
      "SELECT p.id, 'withheld', p.board, p.author_id, COALESCE(pp.parent_id, p.parent_id, p.id) FROM posts p LEFT JOIN posts pp ON pp.id = p.parent_id " +
      "WHERE p.id > ?1 AND p.id <= ?2 AND p.created_at >= (SELECT updated_at FROM instance_modules WHERE id = ?3)",
    ).bind(cursor, last.id, FEDIVERSE_MODULE),
    saveSettingRow(database, CURSOR_KEY, String(last.id)),
  ]);
}

// What one ledger row needs: { state, version, hash, send? }. `post` is null
// when the post may not federate (any more).
async function decide(origin, row, post) {
  const [id, version] = [Number(row.post_id), Number(row.version)];
  if (post) {
    const hash = await contentHash(post);
    if (row.state === "live" && hash === row.content_hash) return { state: "live", version, hash };
    // A post that was deleted out there comes back with a fresh version.
    const [verb, next] = row.state === "live" ? ["Update", version + 1] : ["Create", version + (row.state === "deleted" ? 1 : 0)];
    const inner = createActivity(origin, post, verb, next);
    return { state: "live", version: next, hash, send: { did: verb === "Create" ? "created" : "updated", inner, board: post.board, from: row.board, rootId: post.root_id, key: `${id}-${verb[0].toLowerCase()}${next}` } };
  }
  if (row.state !== "live") return { state: row.state, version, hash: row.content_hash };
  const inner = deleteActivity(origin, id, Number(row.author_id), row.board, version + 1);
  return { state: "deleted", version: version + 1, hash: "", send: { did: "deleted", inner, board: row.board, rootId: Number(row.root_id), key: `${id}-d${version + 1}` } };
}

// What goes out and what the ledger says about it are saved together, so a
// post is never sent twice or forgotten. Five queries, whatever the number of posts.
async function reconcile(env, origin, blocked) {
  const database = db(env);
  const now = nowSeconds();
  // Taken before anything is read: a post that gets hidden from here on has its
  // checked_at put back to 0 by a trigger, and that has to survive the save
  // below. If this Worker dies, they're due again in five minutes.
  const taken = now - RECHECK_EVERY + 300;
  const due = await rows(database.prepare(
    "UPDATE fedi_ledger SET checked_at = ?1 WHERE post_id IN (SELECT post_id FROM fedi_ledger WHERE checked_at <= ?2 ORDER BY checked_at, state = 'live' DESC, post_id DESC LIMIT ?3) " +
    "RETURNING post_id, state, content_hash, board, author_id, root_id, version",
  ).bind(taken, now - RECHECK_EVERY, RECHECK_BATCH));
  const stats = { created: 0, updated: 0, deleted: 0 };
  if (due.length === 0) return stats;
  const live = await loadFederatable(env, due.map((row) => Number(row.post_id)));
  const decided = await Promise.all(due.map(async (row) => {
    const post = live.get(Number(row.post_id)) ?? null;
    return { row, post, ...await decide(origin, row, post) };
  }));
  const sending = decided.flatMap(({ send }) => send ?? []);
  const to = sending.length ? await audiences(env, sending, blocked) : { audiences: [], added: [] };
  for (const { did } of sending) stats[did] += 1;
  const reached = to.added.length === 0 ? [] : [database.prepare(
    "INSERT OR IGNORE INTO fedi_reached (inbox, since) SELECT value, ?1 FROM json_each(?2)",
  ).bind(now, JSON.stringify(to.added))];
  await database.batch(reached.concat(decided.flatMap(({ row, post, state, version, hash, send }) => {
    // Only what's out there gets a routine look; the rest waits for a trigger.
    const next = state === "live" ? now : null;
    if (!send) return database.prepare("UPDATE fedi_ledger SET checked_at = ?1 WHERE post_id = ?2 AND checked_at = ?3").bind(next, row.post_id, taken);
    return [
      ...sendStatements(env, origin, blocked, send, to.audiences[sending.indexOf(send)]),
      // Once a post is gone for good, so is the number of who wrote it.
      database.prepare(
        "UPDATE fedi_ledger SET state = ?1, content_hash = ?2, version = ?3, board = ?4, root_id = ?5, " +
        "checked_at = CASE WHEN checked_at = ?8 THEN ?6 ELSE checked_at END, " +
        "author_id = (SELECT author_id FROM posts WHERE id = ?7) WHERE post_id = ?7",
      ).bind(state, hash, version, post?.board ?? row.board, post?.root_id ?? row.root_id, next, row.post_id, taken),
    ];
  })));
  return stats;
}

// --- taking everything back ----------------------------------------------------------

/** The owner stops for good: every post that is out gets a Delete, then the module goes off. */
export async function recallEverything(env) {
  const database = db(env);
  await database.batch([
    saveSettingRow(database, RECALL_KEY, String(nowSeconds())),
    database.prepare("UPDATE fedi_ledger SET checked_at = 0 WHERE state = 'live'"),
  ]);
}

const recallLeft = (env) => db(env).prepare(
  "SELECT (SELECT COUNT(*) FROM fedi_ledger WHERE checked_at IS NOT NULL) AS posts, " +
  "(SELECT COUNT(*) FROM fedi_deliveries WHERE status IN ('queued', 'sending')) AS queued",
).first();

// The recall stays in force (its time moves along) until somebody switches the
// module on again, so nothing goes out where the server's own variable keeps it on.
async function finishRecall(env) {
  const [{ posts, queued }, database, now] = [await recallLeft(env), db(env), nowSeconds()];
  if (Number(queued)) return;
  if (Number(posts)) {
    // One that was just being sent when the recall started isn't due for a week.
    await database.prepare("UPDATE fedi_ledger SET checked_at = 0 WHERE checked_at > 0").run();
    return;
  }
  await database.batch([
    database.prepare("UPDATE instance_modules SET enabled = 0, updated_at = ? WHERE id = ?").bind(now, FEDIVERSE_MODULE),
    saveSettingRow(database, RECALL_KEY, String(now)),
  ]);
}

export async function pruneFediverse(env) {
  if (!(await isModuleOn(env, FEDIVERSE_MODULE))) return;
  const database = db(env);
  const now = nowSeconds();
  await database.prepare("DELETE FROM fedi_deliveries WHERE status IN ('done', 'dead') AND next_at < ?").bind(now - 86400).run();
  // A claim still open (inbox.js) is minus its time, so this covers those too.
  await database.prepare("DELETE FROM fedi_seen WHERE seen_at BETWEEN -?1 AND ?1").bind(now - 2 * 86400).run();
  // Outside posts nobody approved in 14 days go; hidden/deleted ones after 30.
  await database.prepare("DELETE FROM fedi_remote_posts WHERE (status = 'pending' AND created_at < ?) OR (status IN ('hidden', 'deleted') AND created_at < ?)")
    .bind(now - 14 * 86400, now - 30 * 86400).run();
  await database.prepare("DELETE FROM fedi_budget WHERE day < ?").bind(Math.floor(now / 86400)).run();
  // Outside accounts with nothing here any more.
  await database.prepare(
    "DELETE FROM fedi_actors WHERE fetched_at < ? AND NOT EXISTS (SELECT 1 FROM fedi_followers f WHERE f.actor_id = fedi_actors.id) " +
    "AND NOT EXISTS (SELECT 1 FROM fedi_remote_posts r WHERE r.actor_id = fedi_actors.id) AND NOT EXISTS (SELECT 1 FROM fedi_likes l WHERE l.actor_id = fedi_actors.id)",
  ).bind(now - ACTOR_CACHE_SECONDS).run();
}

const CHUNKS_PER_SWEEP = 2;
/** What one sweep sends at most, for the minute's 50 (api/import/tick.js). */
export const SWEEP_REQUESTS = CHUNKS_PER_SWEEP * INBOXES_PER_CHUNK;

export async function sweepFediverse(env, chunks = CHUNKS_PER_SWEEP) {
  if (!(await federationLive(env))) return { live: false, created: 0, updated: 0, deleted: 0, sent: 0, failed: 0 };
  await siteKey(env);
  // A chunk left "sending" by a Worker that died mid-send goes back in line.
  await db(env).prepare("UPDATE fedi_deliveries SET status = 'queued' WHERE status = 'sending' AND next_at < ?").bind(nowSeconds() - STUCK_SENDING).run();
  const recalling = await isRecalling(env);
  if (!recalling) await noteNewPosts(env);
  const blocked = await blockedDomains(env);
  const wait = recalling && Number((await recallLeft(env)).queued) >= RECALL_QUEUE;
  const changes = wait ? { created: 0, updated: 0, deleted: 0 } : await reconcile(env, originOf(env), blocked);
  const sent = await deliverChunks(env, blocked, chunks);
  if (recalling) await finishRecall(env);
  return { live: true, ...changes, ...sent };
}
