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

// Incoming federation: every inbox (shared, site, board, member) lands here.
//
// Order of checks: switch on → not too fast → size cap → Digest matches the
// body → the activity's actor IS the signer → a kind we handle → sender's
// server and account aren't blocked → the Signature verifies against the
// sender's published key (cached, fetched again on failure for key rotation) →
// within the day's budget → not already handled. Only then is the activity read. Anything we don't
// understand or that isn't about us gets a quiet 202 and is dropped.
//
// Outside content is stored as plain text only (remote HTML is flattened) after
// the forum's own word filter, capped in size, capped per server per day and in total, and pruned, so
// spam can't fill the free 500 MB database.
import { isStaffOnlyBoard } from "../core/boards.js";
import { sha256Hex } from "../core/crypto.js";
import { boundDb, db, nowSeconds, rows } from "../core/db.js";
import { HttpError, rateLimit } from "../core/http.js";
import { getSetting } from "../core/settings.js";
import { maskSpoilers } from "../core/spoilers.js";
import { applyWordFilter } from "../filter.js";
import { ensureFilterWords, filterWords } from "../filterstore.js";
import {
  ACTOR_CACHE_SECONDS, ACTOR_REFRESH_SECONDS, MAX_ACTIVITIES_DAY, MAX_ACTIVITIES_SITE_DAY, MAX_FOLLOWERS, MAX_INBOUND_BYTES, MAX_INBOXES_PER_SITE,
  MAX_REMOTE_ACTORS, MAX_REMOTE_POSTS_PER_DOMAIN_DAY, MAX_REMOTE_POSTS_TOTAL, MAX_REMOTE_TEXT, MAX_REMOTE_TITLE,
  dateFresh, domainOf, federationLive, fetchJson, idOf, idsOf, isPublicObject, isRecalling, originOf, parseSignatureHeader, readCapped,
  safeRemoteUrl, sha256Base64, siteOf, verifySignature,
} from "./core.js";
import { blockedDomains, boardAnnounce, boardFollowerInboxes, domainBlocked, enqueueDelivery, postSigned, retryable } from "./outbox.js";
import {
  activityId, boardActorId, htmlToText, isFederatedBoard, loadOneFederatable, siteActorId, withContext,
} from "./objects.js";

const str = (value, cap) => (typeof value === "string" ? value.slice(0, cap) : "");

// What we keep of an actor document, or null when it can't be one.
function actorFrom(doc) {
  const id = idOf(doc);
  const inbox = str(doc.inbox, 500);
  // Inboxes on the account's own server only: with any address allowed, a
  // stranger could have us send every post to a server that never asked.
  const onItsServer = (url) => Boolean(safeRemoteUrl(url)) && domainOf(url) === domainOf(id);
  if (!id || id.length > 500 || !safeRemoteUrl(id) || !onItsServer(inbox)) return null;
  const endpoints = (doc.endpoints && typeof doc.endpoints === "object" ? doc.endpoints : {});
  const key = (Array.isArray(doc.publicKey) ? doc.publicKey[0] : doc.publicKey);
  const domain = domainOf(id);
  return {
    id, domain, inbox, shared_inbox: onItsServer(endpoints.sharedInbox) ? str(endpoints.sharedInbox, 500) : null,
    handle: (str(doc.preferredUsername, 200).replace(/[@\s]/g, "") || "unknown") + "@" + domain,
    name: str(doc.name, 200) || str(doc.preferredUsername, 200),
    key_id: key ? str(key.id, 600) : "", public_pem: key ? str(key.publicKeyPem, 4000) : "",
  };
}

async function saveActor(env, actor) {
  await db(env).prepare(
    "INSERT INTO fedi_actors (id, domain, handle, name, inbox, shared_inbox, key_id, public_pem, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(id) DO UPDATE SET domain = excluded.domain, handle = excluded.handle, name = excluded.name, inbox = excluded.inbox, " +
    "shared_inbox = excluded.shared_inbox, key_id = excluded.key_id, public_pem = excluded.public_pem, fetched_at = excluded.fetched_at",
  ).bind(actor.id, actor.domain, actor.handle, actor.name, actor.inbox, actor.shared_inbox, actor.key_id, actor.public_pem, nowSeconds()).run();
  return actor;
}

// Does this table hold `most` rows? Counting reads every one of them, so only
// when the first and last number say it could, and at most once in ten minutes.
const COUNT_SECONDS = 600;
const counted = new WeakMap();
async function isFull(env, table, most) {
  const row = await db(env).prepare(`SELECT (SELECT MAX(rowid) FROM ${table}) - (SELECT MIN(rowid) FROM ${table}) + 1 AS span`).first();
  if ((Number(row?.span) || 0) < most) return false;
  const known = counted.get(boundDb(env)) ?? new Map();
  counted.set(boundDb(env), known);
  if (!(known.get(table)?.until > nowSeconds())) {
    const total = await db(env).prepare(`SELECT COUNT(*) AS n FROM ${table}`).first();
    known.set(table, { until: nowSeconds() + COUNT_SECONDS, full: Number(total?.n) >= most });
  }
  return known.get(table).full;
}

const knownActor = (env, actorId) => db(env).prepare("SELECT * FROM fedi_actors WHERE id = ?").bind(actorId).first();
const fresh = (actor, seconds) => actor !== null && nowSeconds() - Number(actor.fetched_at) < seconds;

async function fetchActor(env, actorId) {
  const doc = await fetchJson(env, actorId, siteActorId(originOf(env)));
  return doc && idOf(doc) === actorId ? actorFrom(doc) : null;
}

export async function remoteActor(env, actorId) {
  const known = await knownActor(env, actorId);
  if (fresh(known, ACTOR_CACHE_SECONDS)) return known;
  if (!known && await isFull(env, "fedi_actors", MAX_REMOTE_ACTORS)) return null;
  const actor = await fetchActor(env, actorId);
  return actor && saveActor(env, actor);
}

// Who signed this request: { actor } or { refusal }. An account is kept only
// once its signature fits, and nobody can have us call a server over and over
// by naming made-up accounts there.
async function signerOf(request, env, parsed, actorId, activity) {
  const known = await knownActor(env, actorId);
  if (fresh(known, ACTOR_CACHE_SECONDS) && await verifySignature(env, request, parsed, known.public_pem)) return { actor: known };
  if (fresh(known, ACTOR_REFRESH_SECONDS)) return { refusal: refuse(401, "bad signature") };
  await rateLimit(request, env, "fediverse-lookup");
  await rateLimit(request, env, "fediverse-lookup", siteOf(domainOf(actorId)));
  const actor = await fetchActor(env, actorId);
  // A Delete of an account that is already gone can't be verified (its key is
  // gone too); there is nothing of value in it, so drop it quietly.
  if (!actor) return { refusal: activity.type === "Delete" && actorId === idOf(activity.object) ? accepted() : refuse(401, "unknown signer") };
  if (!(await verifySignature(env, request, parsed, actor.public_pem))) return { refusal: refuse(401, "bad signature") };
  if (!known && await isFull(env, "fedi_actors", MAX_REMOTE_ACTORS)) return { refusal: refuse(503, "too much is coming in, try again later") };
  return { actor: await saveActor(env, actor) };
}

// Counts one activity for its site and for everybody. False when either has
// had its day; nothing is written then.
async function withinBudget(env, domain, type) {
  const times = type === "Delete" || type === "Undo" ? 2 : 1;
  const day = Math.floor(nowSeconds() / 86400);
  for (const [who, most] of [[siteOf(domain), MAX_ACTIVITIES_SITE_DAY], ["*", MAX_ACTIVITIES_DAY]]) {
    const counted = await db(env).prepare(
      "INSERT INTO fedi_budget (day, who, n) VALUES (?1, ?2, 1) ON CONFLICT(day, who) DO UPDATE SET n = n + 1 WHERE n < ?3 RETURNING n",
    ).bind(day, who, most * times).first();
    if (!counted) return false;
  }
  return true;
}

export async function actorBlocked(env, actorId) {
  const blocked = await blockedDomains(env);
  if (domainBlocked(blocked, domainOf(actorId))) return true;
  return accountBlocked(env, actorId);
}

// By its address or its name. The name is only known once the account was
// fetched, so ask again after that.
async function accountBlocked(env, actorId) {
  const row = await db(env).prepare(
    "SELECT 1 AS one FROM fedi_blocks b LEFT JOIN fedi_actors a ON a.id = ?1 WHERE b.kind = 'actor' AND (b.value = ?1 OR b.value = a.handle COLLATE NOCASE) LIMIT 1",
  ).bind(actorId).first();
  return Boolean(row);
}

// How long one copy of an activity may take before another may handle it.
const CLAIM_SECONDS = 60;

const accepted = () => new Response(null, { status: 202 });
const refuse = (status, message) =>
  new Response(JSON.stringify({ error: message }), {
    status, headers: { "Content-Type": "application/json", ...(status === 503 ? { "Retry-After": String(CLAIM_SECONDS) } : {}) },
  });

// The board a local actor URL names, or null.
function localBoard(origin, id) {
  if (!id || !id.startsWith(origin + "/ap/c/")) return null;
  const board = id.slice((origin + "/ap/c/").length).split(/[/?#]/)[0] ?? "";
  return isFederatedBoard(board) ? board : null;
}

function localPostId(origin, id) {
  if (!id) return null;
  for (const prefix of [origin + "/ap/p/", origin + "/posts/"]) {
    if (id.startsWith(prefix)) {
      const n = Number(id.slice(prefix.length).split(/[/?#]/)[0]);
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    }
  }
  return null;
}

// Every activity is handled once, also when two copies arrive together. Its
// fedi_seen row is a claim while the work is under way (seen_at holds minus the
// time it started) and says "handled" after (the time itself). A failure gives
// the claim back, and one whose Worker died runs out, so the copy the other
// server sends again isn't mistaken for one we already did. The key has the
// signer in it: nobody can use up the id of someone else's activity.
async function claimActivity(env, actorId, activityId) {
  const database = db(env);
  const key = await sha256Hex(actorId + "\n" + activityId);
  const now = nowSeconds();
  const mine = await database.prepare(
    "INSERT INTO fedi_seen (ap_id, seen_at) VALUES (?1, -?2) ON CONFLICT(ap_id) DO UPDATE SET seen_at = excluded.seen_at " +
      "WHERE fedi_seen.seen_at < 0 AND fedi_seen.seen_at > ?3 - ?2 RETURNING ap_id",
  ).bind(key, now, CLAIM_SECONDS).first();
  if (!mine) {
    const row = await database.prepare("SELECT seen_at FROM fedi_seen WHERE ap_id = ?").bind(key).first();
    return Number(row?.seen_at) > 0 ? "handled" : "busy";
  }
  return {
    done: () => database.prepare("UPDATE fedi_seen SET seen_at = ? WHERE ap_id = ?").bind(nowSeconds(), key).run(),
    // If this fails too, the claim runs out by itself.
    release: () => database.prepare("DELETE FROM fedi_seen WHERE ap_id = ? AND seen_at = ?").bind(key, -now).run().catch(() => {}),
  };
}

export async function handleInbox(request, env) {
  if (!(await federationLive(env))) return refuse(404, "not found");
  await rateLimit(request, env, "read");
  await ensureFilterWords(env);
  const length = Number(request.headers.get("content-length") || "0");
  if (length > MAX_INBOUND_BYTES) return refuse(413, "too large");
  const body = await readCapped(request, MAX_INBOUND_BYTES);
  if (body === null) return refuse(413, "too large");
  const digest = request.headers.get("digest") || "";
  const sha = /(?:^|,)\s*SHA-256=([^,]+)/i.exec(digest)?.[1]?.trim();
  if (!sha || sha !== await sha256Base64(body)) return refuse(401, "digest mismatch");
  if (!dateFresh(request.headers.get("date"))) return refuse(401, "stale date");
  const parsed = parseSignatureHeader(request.headers.get("signature"));
  if (!parsed) return refuse(401, "no signature");
  let activity;
  try {
    const value = JSON.parse(body);
    if (!value || typeof value !== "object" || Array.isArray(value)) return refuse(400, "bad activity");
    activity = value;
  } catch {
    return refuse(400, "bad activity");
  }
  const actorId = idOf(activity.actor);
  if (!actorId || !safeRemoteUrl(actorId)) return refuse(400, "no actor");
  const activityId = idOf(activity);
  if (!activityId) return refuse(400, "no id");
  if (parsed.keyId.split("#")[0] !== actorId) return refuse(401, "actor is not the signer");
  const type = String(activity.type || "");
  if (!Object.hasOwn(HANDLERS, type) || await actorBlocked(env, actorId)) return accepted();
  const { actor, refusal } = await signerOf(request, env, parsed, actorId, activity);
  if (refusal) return refusal;
  if (await accountBlocked(env, actor.id)) return accepted();
  // Nothing new starts while the owner takes every post back.
  if ((type === "Follow" || type === "Create") && await isRecalling(env)) return accepted();
  if (!(await withinBudget(env, actor.domain, type))) return refuse(503, "too much is coming in, try again later");
  const claim = await claimActivity(env, actor.id, activityId);
  if (claim === "handled") return accepted();
  if (claim === "busy") return refuse(503, "still working on that one, send it again in a minute");
  try {
    await HANDLERS[type](env, originOf(env), actor, activity, body, request);
    await claim.done();
  } catch (error) {
    await claim.release();
    if (error instanceof HttpError && error.status === 429) throw error;
    console.error("fediverse inbox failed:", error instanceof Error ? error.message : "unknown");
    return refuse(500, "could not handle that activity");
  }
  return accepted();
}

const HANDLERS = Object.freeze({
  Follow: onFollow, Undo: onUndo, Create: onCreate, Update: onUpdate, Delete: onDelete, Like: onLike, Block: onBlock, Announce: onAnnounce,
});

// The inboxes posts go to or went to, read at most once in ten minutes per copy of the
// Worker: a stranger can ask to follow a lot faster than that.
const inboxLists = new WeakMap();
async function knownInboxes(env) {
  const kept = inboxLists.get(boundDb(env));
  if (kept && kept.until > nowSeconds()) return kept.inboxes;
  const found = await rows(db(env).prepare("SELECT inbox FROM fedi_followers UNION SELECT inbox FROM fedi_reached LIMIT ?").bind(MAX_FOLLOWERS));
  const inboxes = new Set(found.map((row) => row.inbox));
  inboxLists.set(boundDb(env), { until: nowSeconds() + COUNT_SECONDS, inboxes });
  return inboxes;
}

// Is there room for one more follower with this inbox?
async function hasRoomFor(env, inbox) {
  if (await isFull(env, "fedi_followers", MAX_FOLLOWERS)) return false;
  const inboxes = await knownInboxes(env);
  if (inboxes.has(inbox)) return true;
  if (inboxes.size >= MAX_FOLLOWERS) return false;
  const site = siteOf(domainOf(inbox));
  if ([...inboxes].filter((known) => siteOf(domainOf(known)) === site).length >= MAX_INBOXES_PER_SITE) return false;
  inboxes.add(inbox);
  return true;
}

const MAX_ID = 600;

async function onFollow(env, origin, actor, activity) {
  const [id, target] = [idOf(activity), idOf(activity.object)];
  if (!target || id.length > MAX_ID || target.length > MAX_ID) return;
  const asked = localBoard(origin, target);
  const follower = actor.shared_inbox || actor.inbox;
  const already = asked && await db(env).prepare("SELECT id FROM fedi_followers WHERE board = ? AND actor_id = ?").bind(asked, actor.id).first();
  const board = already || (asked && await hasRoomFor(env, follower)) ? asked : null;
  // The signer's address goes into a header, so it's never what they sent as it is.
  const member = target.startsWith(origin + "/ap/u/") && /^[1-9][0-9]{0,14}$/.test(target.slice((origin + "/ap/u/").length));
  const signer = board ? boardActorId(origin, board) : member ? target : siteActorId(origin);
  const reply = withContext({
    id: activityId(origin, board ? "accept" : "reject", String(Date.now()) + "-" + crypto.randomUUID().slice(0, 8)),
    type: board ? "Accept" : "Reject", actor: signer, object: { id, type: "Follow", actor: actor.id, object: target },
  });
  if (board) {
    await db(env).prepare(
      "INSERT INTO fedi_followers (board, actor_id, inbox, follow_id, created_at) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(board, actor_id) DO UPDATE SET inbox = excluded.inbox, follow_id = excluded.follow_id",
    ).bind(board, actor.id, follower, id, nowSeconds()).run();
  }
  // Answered right away (one signed call), not through the queue: remote
  // servers show "pending" until the Accept arrives. If their server is down
  // for a moment, the sweep tries again, but only for a new follower: the
  // queue isn't for whoever asks a thousand times.
  const status = await postSigned(env, signer, actor.inbox, JSON.stringify(reply));
  if (board && !already && retryable(status)) await enqueueDelivery(env, reply, signer, [actor.inbox]);
}

async function onUndo(env, origin, actor, { object }) {
  const inner = object && typeof object === "object" ? object : null;
  const innerType = inner ? String(inner.type || "") : "";
  const innerId = idOf(object);
  const database = db(env);
  if (innerType === "Follow" || (!inner && innerId)) {
    const board = localBoard(origin, inner ? idOf(inner.object) : null);
    if (board) await database.prepare("DELETE FROM fedi_followers WHERE board = ? AND actor_id = ?").bind(board, actor.id).run();
    else if (innerId) await database.prepare("DELETE FROM fedi_followers WHERE actor_id = ? AND follow_id = ?").bind(actor.id, innerId).run();
  }
  if (innerType === "Like" || (!inner && innerId)) {
    if (innerId) await database.prepare("DELETE FROM fedi_likes WHERE ap_id = ? AND actor_id = ?").bind(innerId, actor.id).run();
    if (inner) {
      const postId = localPostId(origin, idOf(inner.object));
      if (postId) await database.prepare("DELETE FROM fedi_likes WHERE post_id = ? AND actor_id = ?").bind(postId, actor.id).run();
    }
  }
}

async function findRemote(env, apId) {
  return db(env).prepare(
    "SELECT id, actor_id, board, status, root_post_id, parent_remote_id, root_remote_id FROM fedi_remote_posts WHERE ap_id = ? LIMIT 1",
  ).bind(apId).first();
}

function objectText(env, object) {
  const html = str(object.content, MAX_REMOTE_TEXT * 4);
  const source = object.source && typeof object.source === "object" ? object.source : null;
  let text = html ? htmlToText(html, MAX_REMOTE_TEXT) : "";
  if (!text && source && typeof source.content === "string") text = htmlToText(source.content, MAX_REMOTE_TEXT);
  const title = htmlToText(str(object.name, MAX_REMOTE_TITLE * 2), MAX_REMOTE_TITLE);
  return { title: applyWordFilter(title, filterWords(env)).slice(0, MAX_REMOTE_TITLE), text: applyWordFilter(text, filterWords(env)).slice(0, MAX_REMOTE_TEXT) };
}

const NOTE_TYPES = new Set(["Note", "Page", "Article", "Question"]);

// The board an object is addressed to (to/cc/audience), if any.
function addressedBoard(origin, ...fields) {
  for (const field of fields) for (const id of idsOf(field)) {
    const board = localBoard(origin, id);
    if (board) return board;
  }
  return null;
}

async function underCaps(env, domain) {
  const database = db(env);
  if (await isFull(env, "fedi_remote_posts", MAX_REMOTE_POSTS_TOTAL)) return false;
  const today = await database.prepare("SELECT COUNT(*) AS n FROM fedi_remote_posts WHERE domain = ? AND created_at > ?").bind(domain, nowSeconds() - 86400).first();
  return Number(today?.n) < MAX_REMOTE_POSTS_PER_DOMAIN_DAY;
}

// FEP-1b12: the board re-shares what was posted in it to its followers.
async function announceToBoard(env, origin, board, inner, key) {
  const followers = await boardFollowerInboxes(env, board);
  if (followers.length === 0) return;
  const clean = { ...inner };
  delete clean["@context"];
  await enqueueDelivery(env, boardAnnounce(origin, board, clean, key), boardActorId(origin, board), followers);
}

const needsReview = (env, isThread) => getSetting(env, isThread ? "fediverse_review_threads" : "fediverse_review_replies");

async function onCreate(env, origin, actor, activity, raw) {
  const { object } = activity;
  if (!object || typeof object !== "object") return;
  const note = object;
  const apId = idOf(note);
  if (!safeRemoteUrl(apId) || !NOTE_TYPES.has(String(note.type)) || domainOf(apId) !== actor.domain) return;
  // Someone wrote this to a few people, not to the world.
  if (!isPublicObject(note)) return;
  if (idOf(note.attributedTo) && idOf(note.attributedTo) !== actor.id) return;
  if (await findRemote(env, apId)) return;
  const parentRef = idOf(note.inReplyTo);
  const database = db(env);
  let board;
  let rootPostId = null;
  let parentPostId = null;
  let parentRemoteId = null;
  let rootRemoteId = null;
  if (parentRef) {
    const localId = localPostId(origin, parentRef);
    if (localId) {
      const parent = await loadOneFederatable(env, localId);
      if (!parent) return;
      board = parent.board;
      rootPostId = parent.root_id;
      parentPostId = parent.id;
    } else {
      const parent = await findRemote(env, parentRef);
      if (!parent || parent.status === "deleted" || parent.status === "hidden") return;
      board = parent.board;
      rootPostId = parent.root_post_id;
      parentRemoteId = parent.id;
      rootRemoteId = parent.root_remote_id ?? (parent.root_post_id === null ? parent.id : null);
    }
  } else {
    board = addressedBoard(origin, note.audience, note.to, note.cc, activity.to, activity.cc, activity.audience);
    if (!board) return;
    // Posting into staff-only boards is for the forum's own admins.
    if (isStaffOnlyBoard(board)) return;
  }
  if (!board || !(await underCaps(env, actor.domain))) return;
  const { title, text } = objectText(env, note);
  if (!text && !title) return;
  const isThread = !parentRef;
  const status = await needsReview(env, isThread) ? "pending" : "visible";
  const now = nowSeconds();
  const stored = await database.prepare(
    "INSERT OR IGNORE INTO fedi_remote_posts (ap_id, actor_id, domain, board, root_post_id, parent_post_id, parent_remote_id, root_remote_id, title, text, status, created_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
  ).bind(apId, actor.id, actor.domain, board, rootPostId, parentPostId, parentRemoteId, rootRemoteId,
    isThread ? (title || maskSpoilers(text).split("\n")[0] || "").slice(0, MAX_REMOTE_TITLE) : title, text || title, status, now).first();
  if (!stored || status !== "visible") return;
  try {
    await announceToBoard(env, origin, board, JSON.parse(raw), "r" + stored.id);
  } catch (error) {
    // Out again, or the copy they send next would count as a post we have and
    // the board's followers would never hear of it.
    await database.prepare("DELETE FROM fedi_remote_posts WHERE id = ?").bind(stored.id).run();
    throw error;
  }
}

async function onUpdate(env, origin, actor, { object }, raw) {
  if (!object || typeof object !== "object") return;
  const doc = object;
  const apId = idOf(doc);
  if (!apId) return;
  if (apId === actor.id) {
    const changed = actorFrom(doc);
    if (changed) await saveActor(env, changed);
    return;
  }
  const row = await findRemote(env, apId);
  if (!row || row.actor_id !== actor.id || row.status === "deleted") return;
  const { title, text } = objectText(env, doc);
  if (!text && !title) return;
  // An approved post that changes waits for a new look.
  const isThread = row.root_post_id === null && row.parent_remote_id === null;
  const status = row.status === "visible" && await needsReview(env, isThread) ? "pending" : row.status;
  await db(env).prepare("UPDATE fedi_remote_posts SET title = CASE WHEN ?1 <> '' THEN ?1 ELSE title END, text = ?2, edited_at = ?3, status = ?4 WHERE id = ?5")
    .bind(title, text || title, nowSeconds(), status, row.id).run();
  if (status === "visible") await announceToBoard(env, origin, row.board, JSON.parse(raw), "u" + row.id + "-" + nowSeconds());
}

async function onDelete(env, origin, actor, { object }, raw) {
  const apId = idOf(object);
  if (!apId) return;
  const database = db(env);
  if (apId === actor.id) {
    // The account itself is gone: forget its follows and hide its posts.
    await database.prepare("DELETE FROM fedi_followers WHERE actor_id = ?").bind(actor.id).run();
    await database.prepare("UPDATE fedi_remote_posts SET status = 'deleted' WHERE actor_id = ?").bind(actor.id).run();
    await database.prepare("DELETE FROM fedi_likes WHERE actor_id = ?").bind(actor.id).run();
    return;
  }
  const row = await findRemote(env, apId);
  if (!row || row.actor_id !== actor.id) return;
  // The followers first: once the row says deleted, a retry wouldn't tell them.
  if (row.status === "visible") await announceToBoard(env, origin, row.board, JSON.parse(raw), "d" + row.id);
  await database.prepare("UPDATE fedi_remote_posts SET status = 'deleted', text = '', title = '' WHERE id = ?").bind(row.id).run();
}

async function onLike(env, origin, actor, activity) {
  const postId = localPostId(origin, idOf(activity.object));
  const likeId = idOf(activity);
  if (!postId || !safeRemoteUrl(likeId) || domainOf(likeId) !== actor.domain) return;
  if (!(await loadOneFederatable(env, postId))) return;
  await db(env).prepare("INSERT OR IGNORE INTO fedi_likes (ap_id, post_id, actor_id, created_at) VALUES (?, ?, ?, ?)")
    .bind(likeId, postId, actor.id, nowSeconds()).run();
}

async function onBlock(env, origin, actor, { object }) {
  const target = idOf(object);
  if (!target || !target.startsWith(origin + "/ap/")) return;
  // They blocked one of our actors (a board, a member or the site): stop
  // sending them anything from it. A block of the site drops every follow.
  const board = localBoard(origin, target);
  const database = db(env);
  if (board) await database.prepare("DELETE FROM fedi_followers WHERE board = ? AND actor_id = ?").bind(board, actor.id).run();
  else await database.prepare("DELETE FROM fedi_followers WHERE actor_id = ?").bind(actor.id).run();
}

// A remote group re-sharing something: only interesting when it is a reply
// to one of our posts that we didn't get directly. The object is fetched from
// its own server (never trusted from the wrapper) before it is stored.
async function onAnnounce(env, origin, actor, { object }, raw, request) {
  const inner = object && typeof object === "object" ? object : null;
  const target = inner && NOTE_TYPES.has(String(inner.type)) ? inner : inner && inner.object && typeof inner.object === "object" ? inner.object : null;
  const objectId = target ? idOf(target) : idOf(object);
  if (!objectId) return;
  const mentionsUs = target ? Boolean(localPostId(origin, idOf(target.inReplyTo))) || Boolean(addressedBoard(origin, target.audience)) : false;
  if (!mentionsUs || (await findRemote(env, objectId))) return;
  // The address is whatever the sender likes, so both sides of it are counted.
  for (const site of ["announce:" + siteOf(actor.domain), siteOf(domainOf(objectId))]) await rateLimit(request, env, "fediverse-lookup", site);
  const fetched = await fetchJson(env, objectId, siteActorId(origin));
  if (!fetched || idOf(fetched) !== objectId) return;
  const authorId = idOf(fetched.attributedTo);
  if (!authorId || domainOf(authorId) !== domainOf(objectId) || (await actorBlocked(env, authorId))) return;
  const author = await remoteActor(env, authorId);
  if (!author || (await accountBlocked(env, author.id))) return;
  await onCreate(env, origin, author, { type: "Create", object: fetched }, JSON.stringify({ type: "Create", actor: author.id, object: fetched }));
}
