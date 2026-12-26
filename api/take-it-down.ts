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

// TAKE IT DOWN Act requests (47 USC 223a) and legal holds. Not legal advice.
//
// The owner's step-by-step (48 hours, copies, NCMEC, holds) is in
// docs/take-it-down-runbook.md; change it together with this file.
//
// POST /api/take-it-down: anyone (guest or member, no account needed) asks us
// to remove an intimate image of them shared without consent. Only what the
// statute asks for is collected: where it is, whether it's them or someone
// they act for, the good-faith statement (+ optional details), a typed
// signature and a way to reach them. Never an age, never the image itself.
//
// Owner only (requireAdmin): the queue with each request's 48-hour deadline,
// "remove" (hides the named posts, deletes every upload with the same bytes
// across the forum, blocks those bytes from coming back) and "decline". The
// owner reaches the person at the contact they gave; signature and contact are
// cleared a year after the decision (clearOldTakeItDownContacts, daily cron).
//
// Legal holds (migration 0129): owner-only flag on a post or an account that
// must be kept (NCMEC report, preservation request). Database triggers refuse
// every delete of held content; see docs/ncmec-procedure.md.
import { postStatements, rowStatements } from "./core/statements.ts";
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { requireAdmin, requireCsrf } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { syncSearchPosts } from "./search-index.ts";
import { notifyStatement } from "./notifications.ts";
import { ROLE_OWNER_DB } from "./core/roles.ts";
import { wroteRow } from "./core/write-result.ts";

export const TAKE_IT_DOWN_DEADLINE_SECONDS = 48 * 60 * 60;
export const CONTACT_RETENTION_SECONDS = 365 * 24 * 60 * 60;
export const MAX_LOCATIONS = 2000;
export const MAX_DETAILS = 2000;
export const MAX_SIGNATURE = 200;
export const MAX_CONTACT = 320;
export const MAX_REMOVE_POSTS = 20;
// Label-only notification for the owner; the client says it in their language.
export const OWNER_NOTICE_LABEL = "takeitdown:new";
const ACTING_FOR = Object.freeze(["self", "behalf"]);
type Row = Readonly<Record<string, unknown>>;

export interface TakeItDownRequest {
  readonly locations: string;
  readonly details: string;
  readonly actingFor: "self" | "behalf";
  readonly signature: string;
  readonly contact: string;
}

// Keeps line breaks (a list of links) but drops other control characters.
// eslint-disable-next-line no-control-regex -- refusing control characters is the point
const keepLines = (raw: unknown): string => (typeof raw === "string" ? raw.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim() : "");
// eslint-disable-next-line no-control-regex -- refusing control characters is the point
const oneLine = (raw: unknown): string => (typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim() : "");

// cleanTakeItDownRequest(body) -> the stored fields, or a coded 400.
export function cleanTakeItDownRequest(body: Readonly<Record<string, unknown>> | null | undefined): TakeItDownRequest {
  const locations = keepLines(body?.locations);
  const details = keepLines(body?.details);
  const signature = oneLine(body?.signature);
  const contact = oneLine(body?.contact);
  const actingFor = body?.actingFor;
  if (!locations) throw new HttpError(400, ERROR_CODES.tid_locations);
  if (typeof actingFor !== "string" || !ACTING_FOR.includes(actingFor)) throw new HttpError(400, ERROR_CODES.tid_acting_for);
  if (body?.goodFaith !== true) throw new HttpError(400, ERROR_CODES.tid_good_faith);
  if (!signature) throw new HttpError(400, ERROR_CODES.tid_signature);
  if (!contact) throw new HttpError(400, ERROR_CODES.tid_contact);
  if (locations.length > MAX_LOCATIONS || details.length > MAX_DETAILS
    || signature.length > MAX_SIGNATURE || contact.length > MAX_CONTACT) {
    throw new HttpError(400, ERROR_CODES.tid_too_long);
  }
  return { locations, details, actingFor: actingFor as TakeItDownRequest["actingFor"], signature, contact };
}

const iso = (seconds: unknown): string | null => (Number(seconds) > 0 ? new Date(Number(seconds) * 1000).toISOString() : null);

async function submitRequest(request: Request, env: Env): Promise<Response> {
  // Guests have a CSRF-carrying guest session too, so no account is needed.
  await requireCsrf(request, env);
  await rateLimit(request, env, "report");
  const clean = cleanTakeItDownRequest(await readJson(request));
  const now = nowSeconds();
  const db = forumDb(env);
  // The 48-hour clock starts now, so the owner hears about it straight away.
  const owners = ((await db.prepare("SELECT id FROM users WHERE role = ? LIMIT 5").bind(ROLE_OWNER_DB).all<Row>()).results ?? [])
    .map((owner) => Number(owner.id));
  const [inserted] = await db.batch([
    db.prepare(
      "INSERT INTO ncii_requests (locations, details, acting_for, good_faith, signature, contact, created_at, due_at) " +
        "VALUES (?, ?, ?, 1, ?, ?, ?, ?) RETURNING id, due_at",
    ).bind(clean.locations, clean.details, clean.actingFor, clean.signature, clean.contact, now, now + TAKE_IT_DOWN_DEADLINE_SECONDS),
    ...owners.map((ownerId) => notifyStatement(db, ownerId, OWNER_NOTICE_LABEL)),
  ]);
  const row: Row | undefined = (inserted?.results as Row[] | undefined)?.[0];
  return json({ id: Number(row?.id), dueAt: iso(row?.due_at) }, 201);
}

async function listRequests(request: Request, env: Env): Promise<Response> {
  await requireAdmin(request, env, false);
  const now = nowSeconds();
  // Open ones first, soonest deadline first; then the latest 50 decided.
  const { results = [] } = await forumDb(env).prepare(
    "SELECT r.*, u.username AS decider FROM ncii_requests r LEFT JOIN users u ON u.id = r.decided_by " +
      "ORDER BY (r.status = 'open') DESC, CASE WHEN r.status = 'open' THEN r.due_at ELSE -r.decided_at END ASC LIMIT 100",
  ).all<Row>();
  return json({
    requests: results.map((row) => ({
      id: Number(row.id),
      status: row.status,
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
    })),
  });
}

// Post ids the owner typed: whole numbers, deduplicated, at most 20.
export function readPostIds(raw: unknown): number[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new HttpError(400, "give the post numbers as a list.");
  const ids = [...new Set(raw.map(Number))];
  if (ids.some((id) => !Number.isSafeInteger(id) || id < 1)) throw new HttpError(400, "post numbers have to be whole numbers.");
  if (ids.length > MAX_REMOVE_POSTS) throw new HttpError(400, `remove up to ${MAX_REMOVE_POSTS} posts at a time.`);
  return ids;
}

export const TAKE_IT_DOWN_LAW = "TAKE IT DOWN Act (US, 47 U.S.C. 223a)";

const marks = (count: number): string => Array.from({ length: count }, () => "?").join(", ");
// Rows on held posts or by held accounts are never deleted (the triggers
// would refuse the whole batch); revocation already stops them being served.
const NOT_HELD_SQL =
  "NOT EXISTS (SELECT 1 FROM legal_holds h WHERE (h.target_kind = 'post' AND h.target_id = attachments.post_id) " +
  "OR (h.target_kind = 'user' AND h.target_id = attachments.created_by))";

// The statements that take the named posts' images off the forum: hide the
// posts (with the owner's mod hold so nothing auto-unhides them), revoke and
// block every hash, and delete every same-hash upload, library GIF and
// community emoji. Exported for the tests.
export function removalStatements(db: ForumDb, postIds: readonly number[], hashes: readonly string[], ownerId: number, requestId: number, now: number): ForumStatement[] {
  const statements: ForumStatement[] = [];
  // Every author and uploader gets a statement naming the law, never the
  // request or who made it. Written first: the uploads are deleted below.
  const why = { law: TAKE_IT_DOWN_LAW, decidedBy: ownerId, now };
  statements.push(
    ...postStatements(db, "take_it_down", postIds, why, "always"),
    ...rowStatements(db, "take_it_down", "attachments", "hash", hashes, why),
    ...rowStatements(db, "take_it_down", "gifs", "hash", hashes, why),
    ...rowStatements(db, "take_it_down", "community_emoji", "hash", hashes, why),
  );
  if (postIds.length) {
    statements.push(
      db.prepare(`UPDATE posts SET visibility = 'hidden' WHERE id IN (${marks(postIds.length)})`).bind(...postIds),
      db.prepare(
        "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, target_field, holder_kind, holder_id, created_at) " +
          `SELECT CASE WHEN p.parent_id IS NULL THEN 'post' ELSE 'reply' END, p.id, NULL, 'staff', ?, ? FROM posts p WHERE p.id IN (${marks(postIds.length)})`,
      ).bind(ownerId, now, ...postIds),
    );
  }
  for (const hash of hashes) {
    statements.push(
      db.prepare(
        "INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) VALUES (?, ?, ?) " +
          "ON CONFLICT(hash) DO UPDATE SET revoked_at = excluded.revoked_at, revoked_by = excluded.revoked_by",
      ).bind(hash, now, ownerId),
      db.prepare("INSERT OR IGNORE INTO ncii_hashes (hash, request_id, created_at) VALUES (?, ?, ?)").bind(hash, requestId, now),
    );
  }
  if (hashes.length) {
    const list = marks(hashes.length);
    statements.push(
      db.prepare(`DELETE FROM attachments WHERE hash IN (${list}) AND ${NOT_HELD_SQL}`).bind(...hashes),
      db.prepare(`DELETE FROM gifs WHERE hash IN (${list})`).bind(...hashes),
      db.prepare(`DELETE FROM community_emoji WHERE hash IN (${list})`).bind(...hashes),
    );
  }
  return statements;
}

async function removeForRequest(request: Request, env: Env, requestId: number): Promise<Response> {
  const session = await requireAdmin(request, env);
  const body = await readJson(request);
  const db = forumDb(env);
  const open = await db.prepare("SELECT id FROM ncii_requests WHERE id = ? AND status = 'open' LIMIT 1").bind(requestId).first();
  if (!open) throw new HttpError(404, "couldn't find an open request with that number.");
  const wanted = readPostIds(body.postIds);
  const found = wanted.length
    ? (await db.prepare(`SELECT id FROM posts WHERE id IN (${marks(wanted.length)}) LIMIT ${MAX_REMOVE_POSTS}`).bind(...wanted).all<Row>()).results ?? []
    : [];
  const postIds = found.map((row) => Number(row.id));
  if (wanted.length && postIds.length !== wanted.length) {
    const missing = wanted.filter((id) => !postIds.includes(id));
    throw new HttpError(404, "couldn't find post " + missing.join(", ") + ".");
  }
  const hashes = postIds.length
    ? ((await db.prepare(
      `SELECT DISTINCT hash FROM attachments WHERE post_id IN (${marks(postIds.length)}) AND hash IS NOT NULL AND hash <> '' LIMIT 100`,
    ).bind(...postIds).all<Row>()).results ?? []).map((row) => String(row.hash))
    : [];
  const copies = hashes.length && postIds.length
    ? Number((await db.prepare(
      `SELECT COUNT(DISTINCT post_id) AS n FROM attachments WHERE hash IN (SELECT value FROM json_each(?)) AND post_id NOT IN (SELECT value FROM json_each(?))`,
    ).bind(JSON.stringify(hashes), JSON.stringify(postIds)).first<Row>())?.n) || 0
    : 0;
  const now = nowSeconds();
  const ownerId = Number(session.user.id);
  const results = await db.batch([
    ...removalStatements(db, postIds, hashes, ownerId, requestId, now),
    db.prepare(
      "UPDATE ncii_requests SET status = 'removed', decided_at = ?, decided_by = ?, removed_posts = ?, removed_copies = ? " +
        "WHERE id = ? AND status = 'open'",
    ).bind(now, ownerId, postIds.length, copies, requestId),
  ]);
  if (!wroteRow(results[results.length - 1])) {
    throw new HttpError(409, "someone already decided this request. reload the list.");
  }
  if (postIds.length) void syncSearchPosts(env, request, postIds);
  return json({ removed: true, posts: postIds.length, images: hashes.length, copies });
}

async function declineRequest(request: Request, env: Env, requestId: number): Promise<Response> {
  const session = await requireAdmin(request, env);
  const now = nowSeconds();
  const result = await forumDb(env).prepare(
    "UPDATE ncii_requests SET status = 'declined', decided_at = ?, decided_by = ? WHERE id = ? AND status = 'open'",
  ).bind(now, Number(session.user.id), requestId).run();
  if (!wroteRow(result)) throw new HttpError(404, "couldn't find an open request with that number.");
  return json({ declined: true });
}

// Daily: signature and contact go a year after the decision.
export async function clearOldTakeItDownContacts(env: Env, now: number = nowSeconds()): Promise<number> {
  const result = await forumDb(env).prepare(
    "UPDATE ncii_requests SET signature = NULL, contact = NULL, details = '', personal_cleared_at = ? " +
      "WHERE personal_cleared_at IS NULL AND decided_at IS NOT NULL AND decided_at < ? RETURNING id",
  ).bind(now, now - CONTACT_RETENTION_SECONDS).all();
  // Count the returned rows, not meta.changes (which also counts trigger
  // and cascade writes; see api/core/write-result.ts).
  return result.results?.length ?? 0;
}

// ---- legal holds -----------------------------------------------------------

async function listHolds(request: Request, env: Env): Promise<Response> {
  await requireAdmin(request, env, false);
  const { results = [] } = await forumDb(env).prepare(
    "SELECT h.id, h.target_kind, h.target_id, h.created_at, maker.username AS made_by, " +
      "CASE WHEN h.target_kind = 'user' THEN (SELECT username FROM users WHERE id = h.target_id) " +
      "ELSE (SELECT u.username FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id = h.target_id) END AS username " +
      "FROM legal_holds h LEFT JOIN users maker ON maker.id = h.created_by ORDER BY h.created_at DESC LIMIT 200",
  ).all<Row>();
  return json({
    holds: results.map((row) => ({
      id: Number(row.id),
      kind: row.target_kind,
      targetId: Number(row.target_id),
      username: row.username ?? null,
      madeBy: row.made_by ?? null,
      createdAt: iso(row.created_at),
    })),
  });
}

async function addHold(request: Request, env: Env): Promise<Response> {
  const session = await requireAdmin(request, env);
  const body = await readJson(request);
  const db = forumDb(env);
  let targetId: number;
  if (body.kind === "post") {
    targetId = Number(body.target);
    const post = Number.isSafeInteger(targetId) && targetId > 0
      ? await db.prepare("SELECT id FROM posts WHERE id = ? LIMIT 1").bind(targetId).first()
      : null;
    if (!post) throw new HttpError(404, ERROR_CODES.post_not_found);
  } else if (body.kind === "user") {
    const name = oneLine(body.target).replace(/^@/, "").toLowerCase();
    const user = name ? await db.prepare("SELECT id FROM users WHERE username_key = ? LIMIT 1").bind(name).first<Row>() : null;
    if (!user) throw new HttpError(404, ERROR_CODES.member_not_found);
    targetId = Number(user.id);
  } else {
    throw new HttpError(400, "pick a post or an account to hold.");
  }
  await db.prepare(
    "INSERT OR IGNORE INTO legal_holds (target_kind, target_id, created_by, created_at) VALUES (?, ?, ?, ?)",
  ).bind(body.kind, targetId, Number(session.user.id), nowSeconds()).run();
  return json({ held: true, kind: body.kind, targetId }, 201);
}

async function releaseHold(request: Request, env: Env, holdId: number): Promise<Response> {
  await requireAdmin(request, env);
  const result = await forumDb(env).prepare("DELETE FROM legal_holds WHERE id = ?").bind(holdId).run();
  if (!wroteRow(result)) throw new HttpError(404, "couldn't find that hold.");
  return json({ released: true });
}

const REQUEST_ACTION = /^\/api\/admin\/take-it-down\/([0-9]+)\/(remove|decline)$/;
const HOLD_ROUTE = /^\/api\/admin\/legal-holds\/([0-9]+)$/;

export async function handleTakeItDownRoutes(
  request: Request, env: Env, _url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === "/api/take-it-down") {
    if (method !== "POST") throw new HttpError(405, ERROR_CODES.method_not_supported);
    return submitRequest(request, env);
  }
  if (path === "/api/admin/take-it-down") {
    if (method !== "GET") throw new HttpError(405, ERROR_CODES.method_not_supported);
    return listRequests(request, env);
  }
  const action = path.match(REQUEST_ACTION);
  if (action) {
    if (method !== "POST") throw new HttpError(405, ERROR_CODES.method_not_supported);
    const id = Number(action[1]);
    return action[2] === "remove" ? removeForRequest(request, env, id) : declineRequest(request, env, id);
  }
  if (path === "/api/admin/legal-holds") {
    if (method === "GET") return listHolds(request, env);
    if (method === "POST") return addHold(request, env);
    throw new HttpError(405, ERROR_CODES.method_not_supported);
  }
  const hold = path.match(HOLD_ROUTE);
  if (hold) {
    if (method !== "DELETE") throw new HttpError(405, ERROR_CODES.method_not_supported);
    return releaseHold(request, env, Number(hold[1]));
  }
  return null;
}
