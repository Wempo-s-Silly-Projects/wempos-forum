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

// The removal request desk: the queue the owner and second responders work
// from, and what their decisions do. The clock that runs until they decide is
// api/removal-clock.ts; finding and deleting pictures is api/image-copies.ts.
//
// GET  /api/admin/take-it-down              the queue, with clocks and copies
// GET  /api/admin/take-it-down/:id/picture  one picture, for the decision only
// POST /api/admin/take-it-down/:id/ack      "i'm on it" (quiets early alerts)
// POST /api/admin/take-it-down/:id/remove   hide posts, delete every copy
// POST /api/admin/take-it-down/:id/copies   decide altered copies found later
// POST /api/admin/take-it-down/:id/decline  undo what the clock did
import { postStatements, TAKE_IT_DOWN_LAW } from "./core/statements.ts";
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { HttpError, json, readJson } from "./core/http.ts";
import { hex, nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { imageResponse, sniffImageMime } from "./core/images.ts";
import { wroteRow } from "./core/write-result.ts";
import { syncSearchPosts } from "./search-index.ts";
import {
  canFingerprint, deletePictureStatements, fingerprint, isHashKey, readPicture, unrevokeStatements,
} from "./image-copies.ts";
import { MAX_REMOVE_POSTS, claimRequest, nextAlertAt, placesOf, undoClockStatements } from "./removal-clock.ts";
import { peopleReport, requireResponder } from "./removal-people.ts";

type Row = Readonly<Record<string, unknown>>;
const COPY_REMINDER_SECONDS = 12 * 60 * 60;
const MAX_PICTURES = 200;
const PRINT_NOW = 1;
const PAGE_SIZE = 50;
const MAX_AVATARS_HASHED = 2;
const iso = (seconds: unknown): string | null => (Number(seconds) > 0 ? new Date(Number(seconds) * 1000).toISOString() : null);
const list = (values: readonly unknown[]): string => JSON.stringify(values);

// Post ids somebody typed: whole numbers, deduplicated, at most 20.
export function readPostIds(raw: unknown): number[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new HttpError(400, "give the post numbers as a list.");
  const ids = [...new Set(raw.map(Number))];
  if (ids.some((id) => !Number.isSafeInteger(id) || id < 1)) throw new HttpError(400, "post numbers have to be whole numbers.");
  if (ids.length > MAX_REMOVE_POSTS) throw new HttpError(400, `remove up to ${MAX_REMOVE_POSTS} posts at a time.`);
  return ids;
}

function readKeys(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_PICTURES || raw.some((key) => typeof key !== "string" || key.length > 200)) {
    throw new HttpError(400, "give the pictures as a list.");
  }
  return [...new Set(raw as string[])];
}

// ---- the queue -------------------------------------------------------------

interface Place { readonly kind: string; readonly key: string; readonly postId: number | null; readonly url: string | null; readonly by: string | null }

// Everywhere these pictures are. A private message is only named as one:
// nobody outside the conversation gets a link or a preview.
async function placesOfPictures(db: ForumDb, keys: readonly string[]): Promise<Place[]> {
  if (!keys.length) return [];
  const avatars = keys.flatMap((key) => (isHashKey(key) ? [] : [Number(key.split(":")[1])]));
  const { results = [] } = await db.prepare(
    "SELECT 'post' AS kind, a.hash AS key, a.post_id AS id, COALESCE(up.parent_id, p.parent_id, p.id) AS root, u.username AS by_name " +
      "FROM attachments a JOIN posts p ON p.id = a.post_id LEFT JOIN posts up ON up.id = p.parent_id LEFT JOIN users u ON u.id = p.author_id WHERE a.hash IN (SELECT value FROM json_each(?1)) " +
      "UNION SELECT 'gif', g.hash, NULL, NULL, u.username FROM gifs g LEFT JOIN users u ON u.id = g.uploader_id WHERE g.hash IN (SELECT value FROM json_each(?1)) " +
      "UNION SELECT 'emoji', e.hash, NULL, NULL, u.username FROM community_emoji e LEFT JOIN users u ON u.id = e.uploader_id WHERE e.hash IN (SELECT value FROM json_each(?1)) " +
      "UNION SELECT 'message', i.hash, NULL, NULL, NULL FROM dm_images i WHERE i.hash IN (SELECT value FROM json_each(?1)) " +
      "UNION SELECT 'avatar', 'avatar:' || u.id || ':' || u.avatar_version, NULL, NULL, u.username FROM users u WHERE u.id IN (SELECT value FROM json_each(?2)) AND u.avatar_version IS NOT NULL " +
      "LIMIT 500",
  ).bind(list(keys), list(avatars)).all<Row>();
  return results.map((row) => {
    const id = row.id === null ? null : Number(row.id);
    const postUrl = id === null ? null : `/posts/${Number(row.root)}${Number(row.root) === id ? "" : `#reply-${id}`}`;
    const url = row.kind === "avatar" ? `/users/${encodeURIComponent(String(row.by_name))}` : postUrl;
    return { kind: String(row.kind), key: String(row.key), postId: id, url, by: row.by_name === null ? null : String(row.by_name) };
  });
}

async function namedPosts(db: ForumDb, ids: readonly number[]) {
  if (!ids.length) return [];
  const { results = [] } = await db.prepare(
    "SELECT p.id, p.visibility, COALESCE(up.parent_id, p.parent_id, p.id) AS root, u.username, (SELECT COUNT(*) FROM attachments a WHERE a.post_id = p.id) AS pictures " +
      "FROM posts p LEFT JOIN posts up ON up.id = p.parent_id LEFT JOIN users u ON u.id = p.author_id WHERE p.id IN (SELECT value FROM json_each(?)) LIMIT 500",
  ).bind(list(ids)).all<Row>();
  return results.map((row) => ({
    id: Number(row.id), url: `/posts/${Number(row.root)}${Number(row.root) === Number(row.id) ? "" : `#reply-${Number(row.id)}`}`,
    by: row.username ?? null, hidden: row.visibility !== "public", pictures: Number(row.pictures),
  }));
}

const requestFields = (row: Row, now: number) => ({
  id: Number(row.id),
  status: row.status,
  source: row.source,
  missing: String(row.missing ?? "").split(",").filter(Boolean),
  locations: row.locations,
  details: row.details,
  actingFor: row.acting_for,
  signature: row.signature ?? null,
  contact: row.contact ?? null,
  submittedAt: iso(row.created_at),
  dueAt: iso(row.due_at),
  overdue: row.status === "open" && Number(row.due_at) < now,
  decidedAt: iso(row.decided_at),
  decidedBy: row.decider ?? null,
  removedPosts: Number(row.removed_posts) || 0,
  removedCopies: Number(row.removed_copies) || 0,
  firstAlertAt: iso(row.first_alert_at),
  nextAlertAt: iso(row.next_alert_at),
  ackedAt: iso(row.acked_at),
  ackedBy: row.acker ?? null,
  heldAt: iso(row.held_at),
});

async function copySearchState(env: Env) {
  const row = await forumDb(env).prepare(
    "SELECT (SELECT COUNT(*) FROM print_queue) AS waiting, (SELECT COUNT(*) FROM image_prints WHERE state = 'failed') AS failed, (SELECT MAX(id) FROM image_prints) AS latest",
  ).first<Row>();
  return { working: canFingerprint(env), waiting: Number(row?.waiting) || 0, failed: Number(row?.failed) || 0, latest: Number(row?.latest) || 0 };
}

async function listRequests(request: Request, env: Env): Promise<Response> {
  const session = await requireResponder(request, env, false);
  const db = forumDb(env);
  const now = nowSeconds();
  const skip = Math.min(Math.max(Math.trunc(Number(new URL(request.url).searchParams.get("skip")) || 0), 0), 1_000_000);
  // Open ones first, soonest deadline first; then the latest decided. In
  // pages, so no number of junk requests can push a real one off the list.
  const { results: rows = [] } = await db.prepare(
    "SELECT r.*, u.username AS decider, a.username AS acker FROM ncii_requests r LEFT JOIN users u ON u.id = r.decided_by LEFT JOIN users a ON a.id = r.acked_by " +
      "ORDER BY (r.status = 'open') DESC, CASE WHEN r.status = 'open' THEN r.due_at ELSE -r.decided_at END ASC, r.id LIMIT ? OFFSET ?",
  ).bind(PAGE_SIZE + 1, skip).all<Row>();
  const more = rows.length > PAGE_SIZE;
  const results = rows.slice(0, PAGE_SIZE);
  const openCount = Number((await db.prepare("SELECT COUNT(*) AS n FROM ncii_requests WHERE status = 'open'").first<Row>())?.n) || 0;
  const ids = results.map((row) => Number(row.id));
  const found = (await db.prepare(
    "SELECT request_id, image_key, 'target' AS verdict, 'open' AS state, 1.0 AS score, scan_cursor FROM removal_targets WHERE request_id IN (SELECT value FROM json_each(?1)) AND blocked = 0 " +
      "UNION ALL SELECT request_id, image_key, verdict, state, score, 0 FROM removal_suspects WHERE request_id IN (SELECT value FROM json_each(?1)) AND state = 'open' LIMIT 1000",
  ).bind(list(ids)).all<Row>()).results ?? [];
  const wanted = new Map(results.filter((row) => row.status === "open").map((row) => [Number(row.id), placesOf(env, row.locations).posts]));
  const [posts, places, search, people] = await Promise.all([
    namedPosts(db, [...new Set([...wanted.values()].flat())]),
    placesOfPictures(db, [...new Set(found.map((row) => String(row.image_key)))].slice(0, MAX_PICTURES)),
    copySearchState(env),
    peopleReport(env, { id: Number(session.user.id), owner: session.user.role === "owner" }),
  ]);
  if (results.some((row) => row.status === "open" && row.seen_at === null)) {
    await db.prepare("UPDATE ncii_requests SET seen_at = ? WHERE status = 'open' AND seen_at IS NULL AND id IN (SELECT value FROM json_each(?))").bind(now, list(ids)).run();
  }
  const pictures = (id: number, target: boolean) => found.filter((row) => Number(row.request_id) === id && (row.verdict === "target") === target).map((row) => ({
    key: String(row.image_key), ...(target ? { searched: Number(row.scan_cursor) >= search.latest } : { verdict: row.verdict }),
    places: places.filter((place) => place.key === row.image_key).map(({ kind, postId, url, by }) => ({ kind, postId, url, by })),
  }));
  return json({
    owner: session.user.role === "owner",
    openCount,
    next: more ? skip + PAGE_SIZE : null,
    requests: results.map((row) => {
      const id = Number(row.id);
      const named = wanted.get(id) ?? [];
      return { ...requestFields(row, now), posts: posts.filter((post) => named.includes(post.id)), pictures: pictures(id, true), copies: pictures(id, false) };
    }),
    search: { working: search.working, waiting: search.waiting, failed: search.failed },
    alerts: people,
  });
}

// ---- deciding --------------------------------------------------------------

interface Known { readonly targets: ReadonlySet<string>; readonly suspects: ReadonlySet<string> }

async function knownPictures(db: ForumDb, requestId: number): Promise<Known> {
  const { results = [] } = await db.prepare(
    "SELECT 0 AS suspect, image_key FROM removal_targets WHERE request_id = ?1 UNION ALL SELECT 1, image_key FROM removal_suspects WHERE request_id = ?1 AND state = 'open' LIMIT 1000",
  ).bind(requestId).all<Row>();
  const of = (suspect: number) => new Set(results.flatMap((row) => (Number(row.suspect) === suspect ? [String(row.image_key)] : [])));
  return { targets: of(0), suspects: of(1) };
}

function onlyKnown(keys: readonly string[], known: Known): void {
  if (keys.some((key) => !known.targets.has(key) && !known.suspects.has(key))) {
    throw new HttpError(400, "one of those pictures isn't part of this request. reload the list.");
  }
}

async function existingPosts(db: ForumDb, wanted: readonly number[]): Promise<number[]> {
  if (!wanted.length) return [];
  const { results = [] } = await db.prepare(`SELECT id FROM posts WHERE id IN (SELECT value FROM json_each(?)) LIMIT ${MAX_REMOVE_POSTS}`).bind(list(wanted)).all<Row>();
  const found = results.map((row) => Number(row.id));
  const missing = wanted.filter((id) => !found.includes(id));
  if (missing.length) throw new HttpError(404, "couldn't find post " + missing.join(", ") + ".");
  return found;
}

// A picture that goes before its fingerprint exists could never be matched
// again, so one is done now (more wouldn't fit the CPU budget). The clock usually did them already.
async function fingerprintFirst(env: Env, keys: readonly string[]): Promise<void> {
  if (!canFingerprint(env) || !keys.length) return;
  const { results = [] } = await forumDb(env).prepare(
    `SELECT image_key FROM print_queue WHERE image_key IN (SELECT value FROM json_each(?)) LIMIT ${PRINT_NOW}`,
  ).bind(list(keys)).all<Row>();
  for (const row of results) {
    try {
      await fingerprint(env, String(row.image_key));
    } catch (error) {
      console.warn("fingerprint before removal failed", error instanceof Error ? error.message : "unknown");
    }
  }
}

function hidePostStatements(db: ForumDb, postIds: readonly number[], actorId: number, now: number): ForumStatement[] {
  if (!postIds.length) return [];
  return [
    ...postStatements(db, "take_it_down", postIds, { law: TAKE_IT_DOWN_LAW, decidedBy: actorId, now }, "always"),
    db.prepare("UPDATE posts SET visibility = 'hidden' WHERE id IN (SELECT value FROM json_each(?))").bind(list(postIds)),
    // A staff hold, so nothing shows them again by itself.
    db.prepare(
      "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, target_field, holder_kind, holder_id, created_at) " +
        "SELECT CASE WHEN p.parent_id IS NULL THEN 'post' ELSE 'reply' END, p.id, NULL, 'staff', ?, ? FROM posts p WHERE p.id IN (SELECT value FROM json_each(?))",
    ).bind(actorId, now, list(postIds)),
  ];
}

// Removed pictures stay on the look-out list for good: every later upload is
// compared with them, altered copies included.
function watchStatements(db: ForumDb, requestId: number, keys: readonly string[], now: number): ForumStatement[] {
  if (!keys.length) return [];
  return [
    db.prepare(
      "INSERT INTO removal_targets (request_id, image_key, print, blocked, created_at) " +
        "SELECT ?1, value, (SELECT p.sealed FROM image_prints p WHERE p.image_key = value), 1, ?3 FROM json_each(?2) WHERE true " +
        "ON CONFLICT(request_id, image_key) DO UPDATE SET blocked = 1, revoked = 0, print = COALESCE(print, excluded.print)",
    ).bind(requestId, list(keys), now),
    // The full fingerprint holds a tiny thumbnail: it goes with the picture.
    db.prepare("DELETE FROM image_prints WHERE image_key IN (SELECT value FROM json_each(?))").bind(list(keys)),
    db.prepare("UPDATE removal_suspects SET state = 'removed', revoked = 0 WHERE request_id = ?1 AND image_key IN (SELECT value FROM json_each(?2))").bind(requestId, list(keys)),
  ];
}

const markKeptStatements = (db: ForumDb, requestId: number, keys: readonly string[]): ForumStatement[] => (keys.length ? [
  db.prepare("UPDATE removal_suspects SET state = 'kept' WHERE request_id = ?1 AND image_key IN (SELECT value FROM json_each(?2))").bind(requestId, list(keys)),
] : []);

// Still-undecided copies keep their people awake; otherwise the clock stops.
const stopClockStatement = (db: ForumDb, requestId: number, now: number): ForumStatement => db.prepare(
  "UPDATE ncii_requests SET next_alert_at = CASE WHEN EXISTS (SELECT 1 FROM removal_suspects s WHERE s.request_id = ?1 AND s.state = 'open') THEN ?2 ELSE NULL END WHERE id = ?1",
).bind(requestId, now + COPY_REMINDER_SECONDS);

// A profile picture is known by whose it is, not by its bytes. Its SHA-256
// goes on the blocked list too, so the same file can't come straight back.
async function avatarHashes(env: Env, keys: readonly string[]): Promise<string[]> {
  const hashes: string[] = [];
  for (const key of keys.filter((one) => !isHashKey(one)).slice(0, MAX_AVATARS_HASHED)) {
    const bytes = await readPicture(env, key);
    if (bytes) hashes.push(hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))));
  }
  return hashes;
}

async function claimOrRefuse(db: ForumDb, requestId: number, now: number): Promise<{ readonly held: boolean }> {
  const claimed = await claimRequest(db, requestId, now);
  if (claimed) return claimed;
  const open = await db.prepare("SELECT 1 FROM ncii_requests WHERE id = ? AND status = 'open' LIMIT 1").bind(requestId).first();
  if (open) throw new HttpError(409, "someone is deciding this one right now. try again in a minute.");
  throw new HttpError(409, "someone already decided this request. reload the list.");
}

async function removeForRequest(request: Request, env: Env, requestId: number): Promise<Response> {
  const session = await requireResponder(request, env);
  const body = await readJson(request);
  const db = forumDb(env);
  const open = await db.prepare("SELECT locations, held_at FROM ncii_requests WHERE id = ? AND status = 'open' LIMIT 1").bind(requestId).first<Row>();
  if (!open) throw new HttpError(404, "couldn't find an open request with that number.");
  const postIds = await existingPosts(db, readPostIds(body.postIds));
  const known = await knownPictures(db, requestId);
  const picked = readKeys(body.pictures);
  const kept = readKeys(body.keep).filter((key) => !picked.includes(key));
  onlyKnown([...picked, ...kept], known);
  const onPosts = postIds.length
    ? ((await db.prepare("SELECT DISTINCT hash FROM attachments WHERE post_id IN (SELECT value FROM json_each(?)) AND hash <> '' LIMIT 100")
      .bind(list(postIds)).all<Row>()).results ?? []).map((row) => String(row.hash))
    : [];
  const keys = [...new Set([...onPosts, ...picked])];
  // An empty removal would stop the clock with the picture still up.
  if (!postIds.length && !keys.length && known.targets.size) throw new HttpError(400, "pick at least one post or picture to remove.");
  const copies = keys.length ? Number((await db.prepare(
    "SELECT COUNT(DISTINCT post_id) AS n FROM attachments WHERE hash IN (SELECT value FROM json_each(?)) AND post_id NOT IN (SELECT value FROM json_each(?))",
  ).bind(list(keys), list(postIds)).first<Row>())?.n) || 0 : 0;
  // The clock only has something to undo once it hid things, a day after its
  // timer did these fingerprints. Both at once wouldn't fit in 50 queries.
  if (!open.held_at) await fingerprintFirst(env, keys);
  const sameBytes = await avatarHashes(env, keys);
  const now = nowSeconds();
  const { held } = await claimOrRefuse(db, requestId, now);
  const actorId = Number(session.user.id);
  const undecided = [...(await knownPictures(db, requestId)).suspects].filter((key) => !kept.includes(key));
  const undo = held ? await undoClockStatements(db, requestId, { postIds, keys: [...keys, ...undecided] }, actorId, now) : [];
  const results = await db.batch([
    ...undo,
    ...hidePostStatements(db, postIds, actorId, now),
    ...deletePictureStatements(db, [...keys, ...sameBytes], requestId, actorId, now),
    ...watchStatements(db, requestId, keys, now),
    // Undoing the clock's work above already put these back.
    ...markKeptStatements(db, requestId, kept),
    db.prepare("DELETE FROM removal_targets WHERE request_id = ? AND blocked = 0").bind(requestId),
    stopClockStatement(db, requestId, now),
    db.prepare(
      "UPDATE ncii_requests SET status = 'removed', deciding_at = NULL, decided_at = ?, decided_by = ?, removed_posts = ?, removed_copies = ? " +
        "WHERE id = ? AND status = 'open'",
    ).bind(now, actorId, postIds.length, copies, requestId),
  ]);
  if (!wroteRow(results[results.length - 1])) throw new HttpError(409, "someone already decided this request. reload the list.");
  const shown = [...new Set([...postIds, ...placesOf(env, open.locations).posts])];
  if (shown.length) void syncSearchPosts(env, request, shown);
  return json({ removed: true, posts: postIds.length, images: keys.length, copies });
}

// Altered copies that turned up after the request was removed.
async function decideCopies(request: Request, env: Env, requestId: number): Promise<Response> {
  const session = await requireResponder(request, env);
  const body = await readJson(request);
  const db = forumDb(env);
  const remove = readKeys(body.remove);
  const keep = readKeys(body.keep).filter((key) => !remove.includes(key));
  const known = await knownPictures(db, requestId);
  if (!remove.length && !keep.length) throw new HttpError(400, "pick at least one picture.");
  if ([...remove, ...keep].some((key) => !known.suspects.has(key))) throw new HttpError(409, "someone already decided that one. reload the list.");
  const decided = await db.prepare("SELECT 1 FROM ncii_requests WHERE id = ? AND status = 'removed' LIMIT 1").bind(requestId).first();
  if (!decided && remove.length) throw new HttpError(409, "decide the request itself first.");
  await fingerprintFirst(env, remove);
  const now = nowSeconds();
  await db.batch([
    ...deletePictureStatements(db, remove, requestId, Number(session.user.id), now),
    ...watchStatements(db, requestId, remove, now),
    ...unrevokeStatements(db, "removal_suspects", requestId, keep, now),
    ...markKeptStatements(db, requestId, keep),
    ...(decided ? [stopClockStatement(db, requestId, now)] : []),
    ...(remove.length ? [db.prepare("UPDATE ncii_requests SET removed_copies = removed_copies + ? WHERE id = ?").bind(remove.length, requestId)] : []),
  ]);
  return json({ removed: remove.length, kept: keep.length });
}

async function declineRequest(request: Request, env: Env, requestId: number): Promise<Response> {
  const session = await requireResponder(request, env);
  const now = nowSeconds();
  const db = forumDb(env);
  const actorId = Number(session.user.id);
  const row = await db.prepare("SELECT locations FROM ncii_requests WHERE id = ? AND status = 'open' LIMIT 1").bind(requestId).first<Row>();
  if (!row) throw new HttpError(404, "couldn't find an open request with that number.");
  await claimOrRefuse(db, requestId, now);
  await db.batch([
    ...await undoClockStatements(db, requestId, { postIds: [], keys: [] }, actorId, now),
    db.prepare("DELETE FROM removal_targets WHERE request_id = ?").bind(requestId),
    db.prepare("DELETE FROM removal_suspects WHERE request_id = ?").bind(requestId),
    db.prepare("UPDATE ncii_requests SET status = 'declined', deciding_at = NULL, decided_at = ?, decided_by = ?, next_alert_at = NULL WHERE id = ? AND status = 'open'").bind(now, actorId, requestId),
  ]);
  const { posts } = placesOf(env, row.locations);
  if (posts.length) void syncSearchPosts(env, request, [...posts]);
  return json({ declined: true });
}

async function ackRequest(request: Request, env: Env, requestId: number): Promise<Response> {
  const session = await requireResponder(request, env);
  const now = nowSeconds();
  const db = forumDb(env);
  const row = await db.prepare("SELECT created_at FROM ncii_requests WHERE id = ? AND status = 'open' LIMIT 1").bind(requestId).first<Row>();
  if (!row) throw new HttpError(404, "couldn't find an open request with that number.");
  await db.prepare(
    "UPDATE ncii_requests SET acked_at = COALESCE(acked_at, ?1), acked_by = COALESCE(acked_by, ?2), next_alert_at = ?3 WHERE id = ?4 AND status = 'open'",
  ).bind(now, Number(session.user.id), nextAlertAt(Number(row.created_at), now, true), requestId).run();
  return json({ acked: true });
}

// The picture itself, so a person can compare. Only pictures that belong to
// an undecided part of this request, never cached, and a copy found in
// somebody's private messages is never shown.
async function showPicture(request: Request, env: Env, requestId: number): Promise<Response> {
  await requireResponder(request, env, false);
  const db = forumDb(env);
  const key = new URL(request.url).searchParams.get("key") ?? "";
  const known = await knownPictures(db, requestId);
  if (!known.targets.has(key) && !known.suspects.has(key)) throw new HttpError(404, "couldn't find that picture.");
  if (!(await placesOfPictures(db, [key])).some((place) => place.kind !== "message")) {
    throw new HttpError(403, "this one is in a private message, so it can't be shown here.");
  }
  const bytes = await readPicture(env, key);
  const response = bytes ? imageResponse(bytes, sniffImageMime(bytes), "no-store") : null;
  if (!response) throw new HttpError(404, "couldn't find that picture.");
  return response;
}

const REQUEST_ACTION = /^\/api\/admin\/take-it-down\/([0-9]{1,15})\/(picture|ack|remove|copies|decline)$/;
const ACTIONS = Object.freeze({ ack: ackRequest, remove: removeForRequest, copies: decideCopies, decline: declineRequest } as const);

export async function handleRemovalDeskRoutes(request: Request, env: Env, path: string, method: string): Promise<Response | null> {
  if (path === "/api/admin/take-it-down") {
    if (method !== "GET") throw new HttpError(405, ERROR_CODES.method_not_supported);
    return listRequests(request, env);
  }
  const match = REQUEST_ACTION.exec(path);
  if (!match) return null;
  const action = match[2] as keyof typeof ACTIONS | "picture";
  if (method !== (action === "picture" ? "GET" : "POST")) throw new HttpError(405, ERROR_CODES.method_not_supported);
  return action === "picture" ? showPicture(request, env, Number(match[1])) : ACTIONS[action](request, env, Number(match[1]));
}
