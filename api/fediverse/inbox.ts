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
// Order of checks: switch on → size cap → Digest matches the body → the
// Signature verifies against the sender's published key (fetched once and
// cached, refetched once on failure for key rotation) → the activity's actor
// IS the signer → sender's server and account aren't blocked → not already
// seen. Only then is the activity read. Anything we don't understand or that
// isn't about us gets a quiet 202 and is dropped.
//
// Outside content is stored as plain text only (remote HTML is flattened),
// capped in size, capped per server per day and in total, and pruned, so
// spam can't fill the free 500 MB database.
import { forumDb } from "../core/forum-db.ts";
import { nowSeconds } from "../core/crypto.ts";
import { maskSpoilers } from "../core/spoilers.ts";
import {
  ACTOR_CACHE_SECONDS, MAX_INBOUND_BYTES, MAX_REMOTE_POSTS_PER_DOMAIN_DAY, MAX_REMOTE_POSTS_TOTAL, MAX_REMOTE_TEXT, MAX_REMOTE_TITLE,
  PUBLIC_AUDIENCE, dateFresh, domainOf, federationLive, fetchJson, idOf, idsOf, originOf, parseSignatureHeader, readCapped,
  readFediSettings, safeRemoteUrl, sha256Base64, verifySignature, type Json,
} from "./core.ts";
import { blockedDomains, boardFollowerInboxes, domainBlocked, enqueueDelivery, postSigned } from "./outbox.ts";
import {
  activityId, boardActorId, htmlToText, isFederatedBoard, loadOneFederatable, siteActorId, withContext, wrapForGroup,
} from "./objects.ts";

export interface RemoteActor {
  readonly id: string; readonly domain: string; readonly handle: string; readonly name: string;
  readonly inbox: string; readonly shared_inbox: string | null; readonly key_id: string; readonly public_pem: string;
}

const str = (value: unknown, cap: number): string => (typeof value === "string" ? value.slice(0, cap) : "");

export async function rememberActor(env: Env, doc: Json): Promise<RemoteActor | null> {
  const id = idOf(doc);
  const inbox = str(doc.inbox, 500);
  if (!id || !safeRemoteUrl(id) || !safeRemoteUrl(inbox)) return null;
  const endpoints = (doc.endpoints && typeof doc.endpoints === "object" ? doc.endpoints : {}) as Json;
  const shared = safeRemoteUrl(endpoints.sharedInbox) ? str(endpoints.sharedInbox, 500) : null;
  const key = (Array.isArray(doc.publicKey) ? doc.publicKey[0] : doc.publicKey) as Json | undefined;
  const domain = domainOf(id);
  const actor: RemoteActor = {
    id, domain, inbox, shared_inbox: shared,
    handle: (str(doc.preferredUsername, 200) || "unknown") + "@" + domain,
    name: str(doc.name, 200) || str(doc.preferredUsername, 200),
    key_id: key ? str(key.id, 600) : "", public_pem: key ? str(key.publicKeyPem, 4000) : "",
  };
  await forumDb(env).prepare(
    "INSERT INTO fedi_actors (id, domain, handle, name, inbox, shared_inbox, key_id, public_pem, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(id) DO UPDATE SET domain = excluded.domain, handle = excluded.handle, name = excluded.name, inbox = excluded.inbox, " +
    "shared_inbox = excluded.shared_inbox, key_id = excluded.key_id, public_pem = excluded.public_pem, fetched_at = excluded.fetched_at",
  ).bind(actor.id, actor.domain, actor.handle, actor.name, actor.inbox, actor.shared_inbox, actor.key_id, actor.public_pem, nowSeconds()).run();
  return actor;
}

export async function remoteActor(env: Env, actorId: string, refresh: boolean = false): Promise<RemoteActor | null> {
  if (!refresh) {
    const cached = await forumDb(env).prepare("SELECT * FROM fedi_actors WHERE id = ?").bind(actorId).first<RemoteActor & { fetched_at: number }>();
    if (cached && nowSeconds() - Number(cached.fetched_at) < ACTOR_CACHE_SECONDS) return cached;
  }
  const doc = await fetchJson(env, actorId, siteActorId(originOf(env)));
  if (!doc || idOf(doc) !== actorId) return null;
  return rememberActor(env, doc);
}

export async function actorBlocked(env: Env, actorId: string): Promise<boolean> {
  const blocked = await blockedDomains(env);
  if (domainBlocked(blocked, domainOf(actorId))) return true;
  const row = await forumDb(env).prepare(
    "SELECT 1 AS one FROM fedi_blocks b LEFT JOIN fedi_actors a ON a.id = ? WHERE b.kind = 'actor' AND (b.value = ? OR b.value = a.handle) LIMIT 1",
  ).bind(actorId, actorId).first();
  return Boolean(row);
}

const accepted = (): Response => new Response(null, { status: 202 });
const refuse = (status: number, message: string): Response =>
  new Response(JSON.stringify({ error: message }), { status, headers: { "Content-Type": "application/json" } });

// The board a local actor URL names, or null.
function localBoard(origin: string, id: string | null): string | null {
  if (!id || !id.startsWith(origin + "/ap/c/")) return null;
  const board = id.slice((origin + "/ap/c/").length).split(/[/?#]/)[0] ?? "";
  return isFederatedBoard(board) ? board : null;
}

function localPostId(origin: string, id: string | null): number | null {
  if (!id) return null;
  for (const prefix of [origin + "/ap/p/", origin + "/posts/"]) {
    if (id.startsWith(prefix)) {
      const n = Number(id.slice(prefix.length).split(/[/?#]/)[0]);
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    }
  }
  return null;
}

export async function handleInbox(request: Request, env: Env): Promise<Response> {
  if (!(await federationLive(env))) return refuse(404, "not found");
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
  let activity: Json;
  try {
    const value = JSON.parse(body) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return refuse(400, "bad activity");
    activity = value as Json;
  } catch {
    return refuse(400, "bad activity");
  }
  const actorId = idOf(activity.actor);
  if (!actorId || !safeRemoteUrl(actorId)) return refuse(400, "no actor");
  const signerId = parsed.keyId.split("#")[0] ?? "";
  if (await actorBlocked(env, actorId)) return accepted();
  // A Delete of an account that is already gone can't be verified (its key is
  // gone too); there is nothing of value in it, so drop it quietly.
  let actor = await remoteActor(env, signerId);
  if (!actor) return activity.type === "Delete" && actorId === idOf(activity.object) ? accepted() : refuse(401, "unknown signer");
  let ok = actor.public_pem ? await verifySignature(request, parsed, actor.public_pem) : false;
  if (!ok) {
    actor = await remoteActor(env, signerId, true);
    ok = actor ? await verifySignature(request, parsed, actor.public_pem) : false;
  }
  if (!ok || !actor) return refuse(401, "bad signature");
  if (actor.id !== actorId) return refuse(401, "actor is not the signer");
  const activityKey = idOf(activity) || "";
  if (activityKey) {
    const seen = await forumDb(env).prepare("INSERT OR IGNORE INTO fedi_seen (ap_id, seen_at) VALUES (?, ?)").bind(activityKey.slice(0, 600), nowSeconds()).run();
    if (!(Number(seen.meta?.changes) >= 1)) return accepted();
  }
  try {
    await dispatch(env, originOf(env, request), actor, activity, body);
  } catch (error) {
    console.error("fediverse inbox failed:", error instanceof Error ? error.message : "unknown");
    return refuse(500, "could not handle that activity");
  }
  return accepted();
}

async function dispatch(env: Env, origin: string, actor: RemoteActor, activity: Json, raw: string): Promise<void> {
  const type = String(activity.type || "");
  const object = activity.object;
  switch (type) {
    case "Follow": return onFollow(env, origin, actor, activity);
    case "Undo": return onUndo(env, origin, actor, object);
    case "Create": return onCreate(env, origin, actor, activity, object, raw);
    case "Update": return onUpdate(env, origin, actor, object, raw);
    case "Delete": return onDelete(env, origin, actor, object, raw);
    case "Like": return onLike(env, origin, actor, activity);
    case "Block": return onBlock(env, origin, actor, object);
    case "Announce": return onAnnounce(env, origin, actor, object);
    default: return;
  }
}

async function onFollow(env: Env, origin: string, actor: RemoteActor, activity: Json): Promise<void> {
  const target = idOf(activity.object);
  const board = localBoard(origin, target);
  const follower = actor.shared_inbox || actor.inbox;
  const signer = target && board ? boardActorId(origin, board) : target && target.startsWith(origin + "/ap/") ? target : siteActorId(origin);
  const reply = withContext({
    id: activityId(origin, board ? "accept" : "reject", String(Date.now()) + "-" + Math.random().toString(36).slice(2, 10)),
    type: board ? "Accept" : "Reject", actor: signer, object: activity,
  });
  if (board) {
    await forumDb(env).prepare(
      "INSERT INTO fedi_followers (board, actor_id, inbox, follow_id, created_at) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(board, actor_id) DO UPDATE SET inbox = excluded.inbox, follow_id = excluded.follow_id",
    ).bind(board, actor.id, follower, (idOf(activity) || "").slice(0, 600), nowSeconds()).run();
  }
  // Answered right away (one signed call), not through the queue: remote
  // servers show "pending" until the Accept arrives.
  await postSigned(env, signer, actor.inbox, JSON.stringify(reply));
}

async function onUndo(env: Env, origin: string, actor: RemoteActor, object: unknown): Promise<void> {
  const inner = object && typeof object === "object" ? object as Json : null;
  const innerType = inner ? String(inner.type || "") : "";
  const innerId = idOf(object);
  const db = forumDb(env);
  if (innerType === "Follow" || (!inner && innerId)) {
    const board = localBoard(origin, inner ? idOf(inner.object) : null);
    if (board) await db.prepare("DELETE FROM fedi_followers WHERE board = ? AND actor_id = ?").bind(board, actor.id).run();
    else if (innerId) await db.prepare("DELETE FROM fedi_followers WHERE actor_id = ? AND follow_id = ?").bind(actor.id, innerId).run();
  }
  if (innerType === "Like" || (!inner && innerId)) {
    if (innerId) await db.prepare("DELETE FROM fedi_likes WHERE ap_id = ? AND actor_id = ?").bind(innerId, actor.id).run();
    if (inner) {
      const postId = localPostId(origin, idOf(inner.object));
      if (postId) await db.prepare("DELETE FROM fedi_likes WHERE post_id = ? AND actor_id = ?").bind(postId, actor.id).run();
    }
  }
}

interface RemoteRow {
  readonly id: number; readonly actor_id: string; readonly board: string; readonly status: string;
  readonly root_post_id: number | null; readonly root_remote_id: number | null;
}

async function findRemote(env: Env, apId: string): Promise<RemoteRow | null> {
  return forumDb(env).prepare(
    "SELECT id, actor_id, board, status, root_post_id, root_remote_id FROM fedi_remote_posts WHERE ap_id = ? LIMIT 1",
  ).bind(apId).first<RemoteRow>();
}

function objectText(object: Json): { title: string; text: string } {
  const html = str(object.content, MAX_REMOTE_TEXT * 4);
  const source = object.source && typeof object.source === "object" ? object.source as Json : null;
  let text = html ? htmlToText(html, MAX_REMOTE_TEXT) : "";
  if (!text && source && typeof source.content === "string") text = htmlToText(source.content, MAX_REMOTE_TEXT);
  const title = htmlToText(str(object.name, MAX_REMOTE_TITLE * 2), MAX_REMOTE_TITLE);
  return { title, text };
}

const NOTE_TYPES = new Set(["Note", "Page", "Article", "Question"]);

// The board an object is addressed to (to/cc/audience), if any.
function addressedBoard(origin: string, ...fields: unknown[]): string | null {
  for (const field of fields) for (const id of idsOf(field)) {
    const board = localBoard(origin, id);
    if (board) return board;
  }
  return null;
}

async function underCaps(env: Env, domain: string): Promise<boolean> {
  const db = forumDb(env);
  const total = await db.prepare("SELECT COUNT(*) AS n FROM fedi_remote_posts").first<{ n: number }>();
  if (Number(total?.n) >= MAX_REMOTE_POSTS_TOTAL) return false;
  const today = await db.prepare("SELECT COUNT(*) AS n FROM fedi_remote_posts WHERE domain = ? AND created_at > ?").bind(domain, nowSeconds() - 86400).first<{ n: number }>();
  return Number(today?.n) < MAX_REMOTE_POSTS_PER_DOMAIN_DAY;
}

// FEP-1b12: the board re-shares what was posted in it to its followers.
async function announceToBoard(env: Env, origin: string, board: string, inner: Json, key: string): Promise<void> {
  const followers = await boardFollowerInboxes(env, board);
  if (followers.length === 0) return;
  const clean = { ...inner };
  delete clean["@context"];
  await enqueueDelivery(env, wrapForGroup(origin, board, clean, key), boardActorId(origin, board), followers);
}

async function onCreate(env: Env, origin: string, actor: RemoteActor, activity: Json, object: unknown, raw: string): Promise<void> {
  if (!object || typeof object !== "object") return;
  const note = object as Json;
  const apId = idOf(note);
  if (!apId || !NOTE_TYPES.has(String(note.type)) || domainOf(apId) !== actor.domain) return;
  if (idOf(note.attributedTo) && idOf(note.attributedTo) !== actor.id) return;
  if (await findRemote(env, apId)) return;
  const parentRef = idOf(note.inReplyTo);
  const db = forumDb(env);
  let board: string | null;
  let rootPostId: number | null = null;
  let parentPostId: number | null = null;
  let parentRemoteId: number | null = null;
  let rootRemoteId: number | null = null;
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
    if (board === "updates" || board === "polls") return;
  }
  if (!board || !(await underCaps(env, actor.domain))) return;
  const { title, text } = objectText(note);
  if (!text && !title) return;
  const settings = await readFediSettings(env);
  const isThread = !parentRef;
  const policy = isThread ? settings.remoteThreads : settings.remoteReplies;
  const status = policy === "open" ? "visible" : "pending";
  const now = nowSeconds();
  await db.prepare(
    "INSERT OR IGNORE INTO fedi_remote_posts (ap_id, actor_id, domain, board, root_post_id, parent_post_id, parent_remote_id, root_remote_id, title, text, status, created_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(apId.slice(0, 600), actor.id, actor.domain, board, rootPostId, parentPostId, parentRemoteId, rootRemoteId,
    isThread ? (title || maskSpoilers(text).split("\n")[0] || "").slice(0, MAX_REMOTE_TITLE) : title, text || title, status, now).run();
  if (status === "visible") {
    const inner = JSON.parse(raw) as Json;
    await announceToBoard(env, origin, board, inner, "r" + now + "-" + Math.random().toString(36).slice(2, 8));
  }
}

async function onUpdate(env: Env, origin: string, actor: RemoteActor, object: unknown, raw: string): Promise<void> {
  if (!object || typeof object !== "object") return;
  const doc = object as Json;
  const apId = idOf(doc);
  if (!apId) return;
  if (apId === actor.id) { await rememberActor(env, doc); return; }
  const row = await findRemote(env, apId);
  if (!row || row.actor_id !== actor.id || row.status === "deleted") return;
  const { title, text } = objectText(doc);
  if (!text && !title) return;
  await forumDb(env).prepare("UPDATE fedi_remote_posts SET title = CASE WHEN ? <> '' THEN ? ELSE title END, text = ?, edited_at = ? WHERE id = ?")
    .bind(title, title, text || title, nowSeconds(), row.id).run();
  if (row.status === "visible") await announceToBoard(env, origin, row.board, JSON.parse(raw) as Json, "u" + row.id + "-" + nowSeconds());
}

async function onDelete(env: Env, origin: string, actor: RemoteActor, object: unknown, raw: string): Promise<void> {
  const apId = idOf(object);
  if (!apId) return;
  const db = forumDb(env);
  if (apId === actor.id) {
    // The account itself is gone: forget its follows and hide its posts.
    await db.prepare("DELETE FROM fedi_followers WHERE actor_id = ?").bind(actor.id).run();
    await db.prepare("UPDATE fedi_remote_posts SET status = 'deleted' WHERE actor_id = ?").bind(actor.id).run();
    await db.prepare("DELETE FROM fedi_likes WHERE actor_id = ?").bind(actor.id).run();
    return;
  }
  const row = await findRemote(env, apId);
  if (!row || row.actor_id !== actor.id) return;
  await db.prepare("UPDATE fedi_remote_posts SET status = 'deleted', text = '', title = '' WHERE id = ?").bind(row.id).run();
  if (row.status === "visible") await announceToBoard(env, origin, row.board, JSON.parse(raw) as Json, "d" + row.id);
}

async function onLike(env: Env, origin: string, actor: RemoteActor, activity: Json): Promise<void> {
  const postId = localPostId(origin, idOf(activity.object));
  const likeId = idOf(activity);
  if (!postId || !likeId) return;
  if (!(await loadOneFederatable(env, postId))) return;
  await forumDb(env).prepare("INSERT OR IGNORE INTO fedi_likes (ap_id, post_id, actor_id, created_at) VALUES (?, ?, ?, ?)")
    .bind(likeId.slice(0, 600), postId, actor.id, nowSeconds()).run();
}

async function onBlock(env: Env, origin: string, actor: RemoteActor, object: unknown): Promise<void> {
  const target = idOf(object);
  if (!target || !target.startsWith(origin + "/ap/")) return;
  // They blocked one of our actors (a board, a member or the site): stop
  // sending them anything from it. A block of the site drops every follow.
  const board = localBoard(origin, target);
  const db = forumDb(env);
  if (board) await db.prepare("DELETE FROM fedi_followers WHERE board = ? AND actor_id = ?").bind(board, actor.id).run();
  else await db.prepare("DELETE FROM fedi_followers WHERE actor_id = ?").bind(actor.id).run();
}

// A remote group re-sharing something: only interesting when it is a reply
// to one of our posts that we didn't get directly. The object is fetched from
// its own server (never trusted from the wrapper) before it is stored.
async function onAnnounce(env: Env, origin: string, actor: RemoteActor, object: unknown): Promise<void> {
  const inner = object && typeof object === "object" ? object as Json : null;
  const target = inner && NOTE_TYPES.has(String(inner.type)) ? inner : inner && inner.object && typeof inner.object === "object" ? inner.object as Json : null;
  const objectId = target ? idOf(target) : idOf(object);
  if (!objectId) return;
  const mentionsUs = target ? Boolean(localPostId(origin, idOf(target.inReplyTo))) || Boolean(addressedBoard(origin, target.audience)) : false;
  if (!mentionsUs || (await findRemote(env, objectId))) return;
  const fetched = await fetchJson(env, objectId, siteActorId(origin));
  if (!fetched || idOf(fetched) !== objectId) return;
  const authorId = idOf(fetched.attributedTo);
  if (!authorId || domainOf(authorId) !== domainOf(objectId) || (await actorBlocked(env, authorId))) return;
  const author = await remoteActor(env, authorId);
  if (!author) return;
  void actor;
  await onCreate(env, origin, author, { type: "Create", to: [PUBLIC_AUDIENCE] }, fetched, JSON.stringify({ type: "Create", actor: author.id, object: fetched }));
}
