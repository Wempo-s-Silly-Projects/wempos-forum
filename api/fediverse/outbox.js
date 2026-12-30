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
//   1. notes posts made since its last pass in the fedi_sent ledger,
//   2. rechecks ledger rows, the ones the 0240 triggers flagged first, and
//      sends Create, Update or Delete so the outside copy matches what the
//      federation gate (federatableSql) allows right now, and
//   3. delivers due chunks.
// So a hide, ban, delete, unlist, opt-out or approval hold made by ANY code
// path turns into a Delete on the next pass, and a new post waits at least
// NEW_POST_GRACE seconds (a quick delete never leaves at all).
//
// Delivery: one activity to at most INBOXES_PER_CHUNK inboxes per chunk
// row, so a queue message or a sweep step signs a handful of requests and
// stays within the free plan's CPU and 50-call limits. Followers on the same
// server share one inbox (sharedInbox), so the cost is per server, not per
// follower. Failed inboxes retry with backoff for about a day, then drop.
import { db, nowSeconds, saveSettingRow } from "../core/db.js";
import {
  FETCH_TIMEOUT_MS, INBOXES_PER_CHUNK, domainOf, federationLive, fediFetch, idOf, originOf, readFediSettings, safeRemoteUrl, signedHeaders, siteKey,
} from "./core.js";
import {
  boardActorId, contentHash, createActivity, deleteActivity, keyIdFor, loadFederatable, withContext, wrapForGroup,
} from "./objects.js";

const NEW_POST_GRACE = 30;
const RECHECK_EVERY = 6 * 3600;
const RECHECK_BATCH = 15;
const NEW_POST_BATCH = 20;
const MAX_ATTEMPTS = 8;
const STUCK_SENDING = 600;
// What a fedi_deliveries row holds at most (migration 0240).
const MAX_ACTIVITY_CHARS = 60_000;

export const CURSOR_KEY = "fediverse.cursor_id";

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

export async function enqueueDelivery(env, activity, signer, inboxes) {
  const blocked = await blockedDomains(env);
  const unique = [...new Set(inboxes.filter((inbox) => safeRemoteUrl(inbox) && !domainBlocked(blocked, domainOf(inbox))))];
  if (unique.length === 0) return 0;
  const text = JSON.stringify(activity);
  const now = nowSeconds();
  const database = db(env);
  const ids = [];
  for (let start = 0; start < unique.length; start += INBOXES_PER_CHUNK) {
    const row = await database.prepare(
      "INSERT INTO fedi_deliveries (activity, signer, inboxes, status, attempts, next_at, created_at) VALUES (?, ?, ?, 'queued', 0, ?, ?) RETURNING id",
    ).bind(text, signer, JSON.stringify(unique.slice(start, start + INBOXES_PER_CHUNK)), now, now).first();
    if (row) ids.push(Number(row.id));
  }
  if (env.FEDI_QUEUE && ids.length) {
    try {
      for (let start = 0; start < ids.length; start += 100) {
        await env.FEDI_QUEUE.sendBatch(ids.slice(start, start + 100).map((id) => ({ body: { ids: [id] } })));
      }
    } catch (error) {
      // The sweep picks queued rows up anyway; a queue hiccup only adds delay.
      console.warn("fediverse queue send failed:", error instanceof Error ? error.message : "unknown");
    }
  }
  return unique.length;
}

export async function postSigned(env, signer, inbox, body) {
  const headers = await signedHeaders(env, keyIdFor(signer), "POST", inbox, body);
  try {
    const response = await fediFetch(env)(inbox, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    await response.body?.cancel();
    return response.status;
  } catch {
    return 0;
  }
}

export const retryable = (status) => status === 0 || status === 408 || status === 429 || status >= 500;

// Claims and sends up to `max` chunks (the given ids, or the oldest due).
export async function deliverChunks(env, ids, max) {
  const database = db(env);
  const now = nowSeconds();
  const claimed = ids && ids.length
    ? await database.prepare(
      "UPDATE fedi_deliveries SET status = 'sending', attempts = attempts + 1, next_at = ? WHERE id IN (SELECT value FROM json_each(?)) " +
      "AND status = 'queued' AND next_at <= ? RETURNING id, activity, signer, inboxes, attempts",
    ).bind(now, JSON.stringify(ids.slice(0, max)), now).all()
    : await database.prepare(
      "UPDATE fedi_deliveries SET status = 'sending', attempts = attempts + 1, next_at = ? WHERE id IN " +
      "(SELECT id FROM fedi_deliveries WHERE status = 'queued' AND next_at <= ? ORDER BY next_at, id LIMIT ?) " +
      "RETURNING id, activity, signer, inboxes, attempts",
    ).bind(now, now, max).all();
  let sent = 0;
  let failed = 0;
  for (const chunk of claimed.results || []) {
    const inboxes = JSON.parse(chunk.inboxes);
    const retry = [];
    for (const inbox of inboxes) {
      const status = await postSigned(env, chunk.signer, inbox, chunk.activity);
      if (status >= 200 && status < 300) sent++;
      else {
        failed++;
        if (retryable(status)) retry.push(inbox);
      }
    }
    if (retry.length && Number(chunk.attempts) < MAX_ATTEMPTS) {
      const backoff = Math.min(6 * 3600, 60 * 2 ** Number(chunk.attempts));
      await database.prepare(
        "INSERT INTO fedi_deliveries (activity, signer, inboxes, status, attempts, next_at, created_at) VALUES (?, ?, ?, 'queued', ?, ?, ?)",
      ).bind(chunk.activity, chunk.signer, JSON.stringify(retry), Number(chunk.attempts), now + backoff, now).run();
    }
    await database.prepare("UPDATE fedi_deliveries SET status = ? WHERE id = ?").bind(retry.length && Number(chunk.attempts) >= MAX_ATTEMPTS ? "dead" : "done", chunk.id).run();
  }
  return { sent, failed };
}

// --- who gets what -----------------------------------------------------------

export async function boardFollowerInboxes(env, board) {
  const { results = [] } = await db(env).prepare(
    "SELECT DISTINCT inbox FROM fedi_followers WHERE board = ? LIMIT 5000",
  ).bind(board).all();
  return results.map((row) => row.inbox);
}

// Remote people who wrote in this thread (they may not follow the board).
async function threadParticipantInboxes(env, rootId) {
  const { results = [] } = await db(env).prepare(
    "SELECT DISTINCT COALESCE(a.shared_inbox, a.inbox) AS inbox FROM fedi_remote_posts r JOIN fedi_actors a ON a.id = r.actor_id " +
    "WHERE r.root_post_id = ? AND r.status IN ('visible', 'pending') LIMIT 200",
  ).bind(rootId).all();
  return results.map((row) => row.inbox);
}

const fits = (activity) => JSON.stringify(activity).length <= MAX_ACTIVITY_CHARS;

// The board's Announce of an activity. One that is too long for a delivery
// row names the post instead, and the other server fetches it.
export function boardAnnounce(origin, board, inner, key) {
  const whole = wrapForGroup(origin, board, inner, key);
  return fits(whole) ? whole : wrapForGroup(origin, board, idOf(inner.object), key);
}

async function sendForPost(env, origin, inner, board, rootId, key) {
  const announce = boardAnnounce(origin, board, inner, key);
  const followers = await boardFollowerInboxes(env, board);
  const participants = await threadParticipantInboxes(env, rootId);
  await enqueueDelivery(env, announce, boardActorId(origin, board), followers);
  const extra = participants.filter((inbox) => !followers.includes(inbox));
  if (extra.length === 0) return;
  const direct = withContext(inner);
  await (fits(direct) ? enqueueDelivery(env, direct, String(inner.actor), extra) : enqueueDelivery(env, announce, boardActorId(origin, board), extra));
}

// --- the sweep -----------------------------------------------------------------

async function noteNewPosts(env) {
  const database = db(env);
  const cursorRow = await database.prepare("SELECT value FROM site_settings WHERE key = ?").bind(CURSOR_KEY).first();
  let cursor = Number(cursorRow?.value);
  if (!Number.isFinite(cursor) || !cursorRow) {
    // First pass after the switch: start from now, no backfill flood.
    const top = await database.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM posts").first();
    cursor = Number(top?.id) || 0;
    await saveSettingRow(database, CURSOR_KEY, String(cursor)).run();
    return 0;
  }
  const { results = [] } = await database.prepare(
    "SELECT p.id, p.author_id, p.board, COALESCE(pp.parent_id, p.parent_id, p.id) AS root_id FROM posts p LEFT JOIN posts pp ON pp.id = p.parent_id " +
    "WHERE p.id > ? AND p.created_at <= ? ORDER BY p.id LIMIT ?",
  ).bind(cursor, nowSeconds() - NEW_POST_GRACE, NEW_POST_BATCH).all();
  if (results.length === 0) return 0;
  const now = nowSeconds();
  for (const row of results) {
    await database.prepare(
      "INSERT OR IGNORE INTO fedi_sent (post_id, state, board, author_id, root_id, first_seen_at, checked_at) VALUES (?, 'withheld', ?, ?, ?, ?, 0)",
    ).bind(Number(row.id), String(row.board || "general"), Number(row.author_id), Number(row.root_id), now).run();
  }
  const last = Number(results[results.length - 1]?.id);
  await database.prepare("UPDATE site_settings SET value = ? WHERE key = ?").bind(String(last), CURSOR_KEY).run();
  return results.length;
}

async function reconcile(env, origin) {
  const database = db(env);
  const now = nowSeconds();
  const { results: rows = [] } = await database.prepare(
    "SELECT post_id, state, content_hash, board, author_id, root_id, version FROM fedi_sent WHERE checked_at <= ? ORDER BY checked_at, post_id LIMIT ?",
  ).bind(now - RECHECK_EVERY, RECHECK_BATCH).all();
  const stats = { created: 0, updated: 0, deleted: 0 };
  if (rows.length === 0) return stats;
  const live = await loadFederatable(env, rows.map((row) => Number(row.post_id)));
  for (const row of rows) {
    const postId = Number(row.post_id);
    const post = live.get(postId);
    let state = row.state;
    let version = Number(row.version);
    if (post) {
      const nextHash = await contentHash(post);
      if (row.state !== "live") {
        // A post that was deleted out there comes back with a fresh version.
        if (row.state === "deleted") version++;
        await sendForPost(env, origin, createActivity(origin, post, "Create", version), post.board, post.root_id, postId + "-c" + version);
        stats.created++;
      } else if (nextHash !== row.content_hash) {
        version++;
        await sendForPost(env, origin, createActivity(origin, post, "Update", version), post.board, post.root_id, postId + "-u" + version);
        stats.updated++;
      }
      state = "live";
      const hash = nextHash;
      await database.prepare("UPDATE fedi_sent SET state = ?, content_hash = ?, version = ?, board = ?, author_id = ?, root_id = ?, checked_at = ? WHERE post_id = ?")
        .bind(state, hash, version, post.board, post.author_id, post.root_id, now, postId).run();
      continue;
    }
    if (row.state === "live" && row.author_id !== null) {
      version++;
      await sendForPost(env, origin, deleteActivity(origin, postId, Number(row.author_id), row.board, version), row.board, Number(row.root_id ?? postId), postId + "-d" + version);
      stats.deleted++;
      state = "deleted";
    }
    await database.prepare("UPDATE fedi_sent SET state = ?, version = ?, checked_at = ? WHERE post_id = ?")
      .bind(state === "live" ? "withheld" : state, version, now, postId).run();
  }
  return stats;
}

export async function pruneFediverse(env) {
  if (!(await readFediSettings(env)).enabled) return;
  const database = db(env);
  const now = nowSeconds();
  await database.prepare("DELETE FROM fedi_deliveries WHERE status IN ('done', 'dead') AND next_at < ?").bind(now - 86400).run();
  // A claim still open (inbox.js) is minus its time, so this covers those too.
  await database.prepare("DELETE FROM fedi_seen WHERE seen_at BETWEEN -?1 AND ?1").bind(now - 2 * 86400).run();
  // Outside posts nobody approved in 14 days go; hidden/deleted ones after 30.
  await database.prepare("DELETE FROM fedi_remote_posts WHERE (status = 'pending' AND created_at < ?) OR (status IN ('hidden', 'deleted') AND created_at < ?)")
    .bind(now - 14 * 86400, now - 30 * 86400).run();
}

export async function sweepFediverse(env, chunks = 4) {
  const idle = { live: false, noted: 0, created: 0, updated: 0, deleted: 0, sent: 0, failed: 0 };
  if (!(await federationLive(env))) return idle;
  await siteKey(env);
  const origin = originOf(env);
  // A chunk left "sending" by a Worker that died mid-send goes back in line.
  await db(env).prepare("UPDATE fedi_deliveries SET status = 'queued' WHERE status = 'sending' AND next_at < ?").bind(nowSeconds() - STUCK_SENDING).run();
  const noted = await noteNewPosts(env);
  const changes = await reconcile(env, origin);
  const delivered = await deliverChunks(env, null, chunks);
  return { live: true, noted, ...changes, ...delivered };
}
