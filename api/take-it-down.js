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

// Requests to remove an intimate picture shared without consent (TAKE IT DOWN
// Act, 47 U.S.C. § 223a). What the owner does step by step, within 48 hours, is
// in docs/take-it-down-runbook.md; change it together with this file.
//
//   POST /api/take-it-down                      anyone, no account needed
//   GET  /api/admin/take-it-down                the owner's list, soonest deadline first
//   POST /api/admin/take-it-down/:id/remove     { postIds }
//   POST /api/admin/take-it-down/:id/decline
//
// We ask only for what the law asks for: where it is, who it shows, the
// good-faith statement, a typed signature and a way to reach them. Never an
// age, never the picture itself. A year after the decision the signature, the
// contact and the details are cleared.
import { requireAdmin, requireCsrf } from "./core/auth.js";
import { db, isoTime, nowSeconds, rows, scalar, wroteRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { removeCopiesStatements } from "./core/removed-pictures.js";
import { ROLE_OWNER_DB } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { notifyStatement } from "./notifications.js";
import { fileRemovalRequest, isClockReady } from "./removal-clock.js";
import { updateSearchIndex } from "./search-index.js";

const DEADLINE_SECONDS = 48 * 60 * 60;
const PERSONAL_KEPT_SECONDS = 365 * 24 * 60 * 60;
export const MAX_LENGTH = Object.freeze({ locations: 2000, details: 2000, signature: 200, contact: 320 });
const MAX_POSTS = 20;
const MAX_FILES = 100;
const LIST_LIMIT = 100;
// The page turns this label into a sentence in the owner's language.
const OWNER_NOTICE = "takeitdown:new";

// ---- asking ----------------------------------------------------------------

// Control characters become spaces. Line breaks stay where a list of links may be.
const manyLines = (value) => (typeof value === "string" ? value.replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n\u0080-\u009f]+/gu, " ").trim() : "");
const oneLine = (value) => (typeof value === "string" ? value.replace(/[^\P{Cc}\u0080-\u009f]+/gu, " ").replace(/\s+/g, " ").trim() : "");

export function cleanRequest(body) {
  const clean = {
    locations: manyLines(body.locations), details: manyLines(body.details),
    signature: oneLine(body.signature), contact: oneLine(body.contact), actingFor: body.actingFor,
  };
  if (!clean.locations) fail(400, "tid_locations");
  if (clean.actingFor !== "self" && clean.actingFor !== "behalf") fail(400, "tid_acting_for");
  if (body.goodFaith !== true) fail(400, "tid_good_faith");
  if (!clean.signature) fail(400, "tid_signature");
  if (!clean.contact) fail(400, "tid_contact");
  if (Object.entries(MAX_LENGTH).some(([field, most]) => clean[field].length > most)) fail(400, "tid_too_long");
  return clean;
}

async function ask(request, env, ctx) {
  // Guests have a session with a CSRF token too.
  await requireCsrf(request, env);
  await rateLimit(request, env, "report");
  const { locations, details, actingFor, signature, contact } = cleanRequest(await readJson(request));
  if (await isClockReady(env)) {
    const filed = await fileRemovalRequest(env, ctx, { locations, details, actingFor, signature, contact, source: "form", missing: [], mailKey: null, drill: false });
    return json({ id: filed.id, dueAt: isoTime(filed.dueAt) }, 201);
  }
  const database = db(env);
  const owners = await rows(database.prepare("SELECT id FROM users WHERE role = ? LIMIT 5").bind(ROLE_OWNER_DB));
  const now = nowSeconds();
  const [saved] = await database.batch([
    database.prepare(
      "INSERT INTO ncii_requests (locations, details, acting_for, good_faith, signature, contact, created_at, due_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?) RETURNING id, due_at",
    ).bind(locations, details, actingFor, signature, contact, now, now + DEADLINE_SECONDS),
    // The 48 hours have started, so the owner hears about it right away.
    ...owners.map(({ id }) => notifyStatement(database, Number(id), OWNER_NOTICE)),
  ]);
  const [row] = saved.results;
  return json({ id: Number(row.id), dueAt: isoTime(row.due_at) }, 201);
}

// With migration 0180 the list and the decisions below are api/removal-desk.js's,
// which comes first. Without it, these still do the job.
// ---- the owner's list ------------------------------------------------------

async function list(request, env) {
  await requireAdmin(request, env, false);
  const now = nowSeconds();
  const requests = await rows(db(env).prepare(
    "SELECT r.*, u.username AS decider FROM ncii_requests r LEFT JOIN users u ON u.id = r.decided_by " +
      `ORDER BY r.status = 'open' DESC, CASE r.status WHEN 'open' THEN r.due_at ELSE -r.decided_at END LIMIT ${LIST_LIMIT}`,
  ));
  return json({
    requests: requests.map((row) => ({
      id: Number(row.id),
      status: row.status,
      locations: row.locations,
      details: row.details,
      actingFor: row.acting_for,
      signature: row.signature,
      contact: row.contact,
      submittedAt: isoTime(row.created_at),
      dueAt: isoTime(row.due_at),
      overdue: row.status === "open" && Number(row.due_at) < now,
      decidedAt: isoTime(row.decided_at),
      decidedBy: row.decider,
      removedPosts: Number(row.removed_posts),
      removedCopies: Number(row.removed_copies),
    })),
  });
}

// ---- removing --------------------------------------------------------------

export function readPostIds(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new HttpError(400, "give the post numbers as a list.");
  const ids = [...new Set(value.map(Number))];
  if (!ids.every((id) => Number.isSafeInteger(id) && id > 0)) throw new HttpError(400, "post numbers have to be whole numbers.");
  if (ids.length > MAX_POSTS) throw new HttpError(400, `remove up to ${MAX_POSTS} posts at a time.`);
  return ids;
}

const noOpenRequest = () => { throw new HttpError(404, "couldn't find an open request with that number."); };
const IN_LIST = "IN (SELECT value FROM json_each(?))";

async function assertPostsExist(database, ids) {
  const found = await rows(database.prepare(`SELECT id FROM posts WHERE id ${IN_LIST}`).bind(JSON.stringify(ids)));
  const known = new Set(found.map(({ id }) => Number(id)));
  const missing = ids.filter((id) => !known.has(id));
  if (missing.length) throw new HttpError(404, `couldn't find post ${missing.join(", ")}.`);
}

// Hides the posts, with a hold so nothing brings them back by itself; shuts
// their files out for good; and deletes every copy of those files.
function removalStatements(database, { posts, hashes, ownerId, requestId, now }) {
  const run = (sql, ...binds) => database.prepare(sql).bind(...binds);
  return [
    run(`UPDATE posts SET visibility = 'hidden' WHERE id ${IN_LIST}`, posts),
    run("INSERT OR IGNORE INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) " +
      `SELECT CASE WHEN parent_id IS NULL THEN 'post' ELSE 'reply' END, id, 'staff', ?, ? FROM posts WHERE id ${IN_LIST}`, ownerId, now, posts),
    ...removeCopiesStatements(database, hashes, { ownerId, requestId, now }),
  ];
}

async function remove(request, env, ctx, idText) {
  const { user } = await requireAdmin(request, env);
  const body = await readJson(request);
  const database = db(env);
  const requestId = Number(idText);
  if (!(await database.prepare("SELECT id FROM ncii_requests WHERE id = ? AND status = 'open'").bind(requestId).first())) noOpenRequest();
  const ids = readPostIds(body.postIds);
  await assertPostsExist(database, ids);
  const posts = JSON.stringify(ids);
  const hashes = (await rows(database.prepare(
    `SELECT DISTINCT hash FROM attachments WHERE post_id ${IN_LIST} AND hash <> '' LIMIT ${MAX_FILES}`,
  ).bind(posts))).map(({ hash }) => hash);
  const files = JSON.stringify(hashes);
  const copies = Number(await scalar(database.prepare(
    `SELECT COUNT(DISTINCT post_id) FROM attachments WHERE hash ${IN_LIST} AND post_id NOT ${IN_LIST}`,
  ).bind(files, posts)));
  const [ownerId, now] = [Number(user.id), nowSeconds()];
  const results = await database.batch([
    ...removalStatements(database, { posts, hashes, ownerId, requestId, now }),
    database.prepare("UPDATE ncii_requests SET status = 'removed', decided_at = ?, decided_by = ?, removed_posts = ?, removed_copies = ? WHERE id = ? AND status = 'open'")
      .bind(now, ownerId, ids.length, copies, requestId),
  ]);
  if (!wroteRow(results.at(-1))) throw new HttpError(409, "someone already decided this request. reload the list.");
  updateSearchIndex(env, request, ctx, ids);
  return json({ removed: true, posts: ids.length, images: hashes.length, copies });
}

async function decline(request, env, ctx, idText) {
  const { user } = await requireAdmin(request, env);
  const declined = await db(env).prepare("UPDATE ncii_requests SET status = 'declined', decided_at = ?, decided_by = ? WHERE id = ? AND status = 'open'")
    .bind(nowSeconds(), Number(user.id), Number(idText)).run();
  if (!wroteRow(declined)) noOpenRequest();
  return json({ declined: true });
}

/** Daily: what says who asked goes a year after the decision. */
export async function clearOldTakeItDownContacts(env) {
  const now = nowSeconds();
  await db(env).prepare(
    "UPDATE ncii_requests SET signature = NULL, contact = NULL, details = '', personal_cleared_at = ? WHERE personal_cleared_at IS NULL AND decided_at < ?",
  ).bind(now, now - PERSONAL_KEPT_SECONDS).run();
}

export const handleTakeItDownRoutes = routesFrom([
  { path: /^\/api\/take-it-down$/, strict: true, POST: ask },
  { path: /^\/api\/admin\/take-it-down$/, strict: true, GET: list },
  { path: /^\/api\/admin\/take-it-down\/(\d+)\/remove$/, strict: true, POST: remove },
  { path: /^\/api\/admin\/take-it-down\/(\d+)\/decline$/, strict: true, POST: decline },
]);
