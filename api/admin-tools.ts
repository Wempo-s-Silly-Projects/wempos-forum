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

// Staff tools (v5.43.0, migration 0069). Staff only:
//   GET    /api/admin/members/:id/notes          — notes about a member, newest first;
//   POST   /api/admin/members/:id/notes          — add one ({ body }, ≤ 500 chars);
//   DELETE /api/admin/members/:id/notes/:noteId  — remove one (any staff member);
//   POST   /api/admin/reports/:id/claim          — claim an open post report (atomic);
//   DELETE /api/admin/reports/:id/claim          — release it (any staff member);
//   PUT    /api/admin/threads/:id/slowmode       — { seconds } ∈ SLOW_MODE_CHOICES, roots only;
//   DELETE /api/admin/threads/:id/slowmode       — turn it off.
// Reads: requireStaff (signed-in read). Writes: requireStaff (mutating →
// same-origin + X-CSRF-Token, so anonymous is 401 and members 403),
// assertNotBanned and the write limiter. Notes never leave these routes: no
// member-facing read, export, feed, search, MCP tool or page head joins
// member_notes. Claims cover the main post `reports` table only —
// profile_reports and dm_reports are separate tables with their own queues.
// assertSlowModeAllows is the reply-time check shared by the web reply route
// and the MCP reply tool.
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff, type SignedInSession } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson, requiredText } from "./core/http.ts";
import { getSetting } from "./core/site-settings.ts";
import { wroteRow } from "./core/write-result.ts";

export const MEMBER_NOTE_MAX = 500;
export const MEMBER_NOTES_LIMIT = 50;
export const SLOW_MODE_CHOICES = Object.freeze([30, 60, 300, 900]);
export const SLOW_MODE_REFUSAL = "slow mode is on for this post. wait a little before replying again.";

const NOTES_ROUTE = /^\/api\/admin\/members\/([0-9]{1,15})\/notes$/;
const NOTE_ROUTE = /^\/api\/admin\/members\/([0-9]{1,15})\/notes\/([0-9]{1,15})$/;
const CLAIM_ROUTE = /^\/api\/admin\/reports\/([0-9]{1,15})\/claim$/;
const SLOW_MODE_ROUTE = /^\/api\/admin\/threads\/([0-9]{1,15})\/slowmode$/;

const iso = (seconds: unknown): string => new Date(Number(seconds) * 1000).toISOString();
const isStaffRole = (user: { readonly role?: unknown } | null | undefined): boolean => user?.role === "owner" || user?.role === "admin";

async function staffWrite(request: Request, env: Env) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", String(session.user.id));
  return session;
}

// ---------------------------------------------------------------- slow mode

// One statement, three binds (root id, author id, now): returns a row only
// when the thread is in slow mode AND the author has a reply in it (direct or
// level-2) younger than the cooldown. The thread row is a primary-key read;
// the author's replies come off idx_posts_author, their parents by rowid.
export const SLOW_MODE_CHECK_SQL =
  "SELECT s.seconds FROM thread_slowmode s WHERE s.post_id = ? AND EXISTS (" +
  "SELECT 1 FROM posts p LEFT JOIN posts par ON par.id = p.parent_id " +
  "WHERE p.author_id = ? AND p.parent_id IS NOT NULL " +
  "AND (p.parent_id = s.post_id OR par.parent_id = s.post_id) " +
  "AND p.created_at > ? - s.seconds) LIMIT 1";

// Staff are exempt (no query at all). Refused at elapsed < seconds; allowed
// from elapsed = seconds on.
type SlowModeUser = { readonly id?: unknown; readonly role?: unknown };

export async function assertSlowModeAllows(db: ForumDb, user: SlowModeUser, rootId: unknown): Promise<void> {
  if (isStaffRole(user)) return;
  const hit = await db.prepare(SLOW_MODE_CHECK_SQL).bind(Number(rootId), Number(user.id), nowSeconds()).first();
  if (hit) throw new HttpError(429, SLOW_MODE_REFUSAL);
}

// v5.54 (M1): the same predicate rides inside the reply INSERT's WHERE, so
// the cooldown is atomic with the write and parallel replies serialise on
// it. Appended after the INSERT's last clause; binds root id, author id, now.
export const SLOW_MODE_INSERT_GUARD_SQL = " AND NOT EXISTS (" + SLOW_MODE_CHECK_SQL + ")";

// Staff skip the guard (no extra binds), as they skip the early check.
export function withSlowModeGuard(
  sql: string, values: readonly unknown[], user: SlowModeUser, rootId: unknown, now: number,
): [string, readonly unknown[]] {
  if (isStaffRole(user)) return [sql, values];
  return [sql + SLOW_MODE_INSERT_GUARD_SQL, [...values, Number(rootId), Number(user.id), now]];
}

async function setSlowMode(request: Request, env: Env, postId: number, session: SignedInSession): Promise<Response> {
  const body = await readJson(request);
  const seconds = body.seconds;
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || !SLOW_MODE_CHOICES.includes(seconds)) {
    throw new HttpError(400, "pick 30 seconds, 1 minute, 5 minutes or 15 minutes.");
  }
  const db = forumDb(env);
  const thread = await db.prepare("SELECT id, parent_id FROM posts WHERE id = ? LIMIT 1").bind(postId).first();
  if (!thread) throw new HttpError(404, "that post doesn't seem to exist anymore.");
  if (thread.parent_id !== null && thread.parent_id !== undefined) {
    throw new HttpError(400, "only a post can have slow mode, not a reply.");
  }
  await db.prepare(
    "INSERT INTO thread_slowmode (post_id, seconds, set_by, set_at) VALUES (?, ?, ?, ?) " +
    "ON CONFLICT(post_id) DO UPDATE SET seconds = excluded.seconds, set_by = excluded.set_by, set_at = excluded.set_at",
  ).bind(postId, seconds, Number(session.user.id), nowSeconds()).run();
  return json({ ok: true, slowModeSeconds: seconds });
}

async function clearSlowMode(env: Env, postId: number): Promise<Response> {
  const removed = await forumDb(env).prepare("DELETE FROM thread_slowmode WHERE post_id = ?").bind(postId).run();
  if (Number(removed.meta?.changes) < 1) throw new HttpError(409, "slow mode isn't on for this post.");
  return json({ ok: true, slowModeSeconds: null });
}

async function handleSlowModeRoute(request: Request, env: Env, path: string, method: string) {
  const match = path.match(SLOW_MODE_ROUTE);
  if (!match) return null;
  if (method !== "PUT" && method !== "DELETE") throw new HttpError(405, "that method isn't supported.");
  const session = await staffWrite(request, env);
  const postId = Number(match[1]);
  return method === "PUT" ? setSlowMode(request, env, postId, session) : clearSlowMode(env, postId);
}

// ---------------------------------------------------------------- report claims

async function claimReport(env: Env, reportId: number, staffId: number): Promise<Response> {
  const db = forumDb(env);
  const inserted = await db.prepare(
    "INSERT INTO report_claims (report_id, staff_id, claimed_at) " +
    "SELECT r.id, ?, ? FROM reports r WHERE r.id = ? AND r.status = 'open' " +
    "ON CONFLICT(report_id) DO NOTHING",
  ).bind(staffId, nowSeconds(), reportId).run();
  if (wroteRow(inserted)) return json({ ok: true, claimed: true });
  const row = await db.prepare(
    "SELECT r.status, c.staff_id FROM reports r LEFT JOIN report_claims c ON c.report_id = r.id WHERE r.id = ? LIMIT 1",
  ).bind(reportId).first();
  if (!row || row.status !== "open") throw new HttpError(404, "couldn't find that open report.");
  if (Number(row.staff_id) === staffId) return json({ ok: true, claimed: true });
  throw new HttpError(409, "another admin already claimed this report.");
}

async function releaseReport(env: Env, reportId: number): Promise<Response> {
  const removed = await forumDb(env).prepare("DELETE FROM report_claims WHERE report_id = ?").bind(reportId).run();
  if (Number(removed.meta?.changes) < 1) throw new HttpError(409, "this report isn't claimed.");
  return json({ ok: true, claimed: false });
}

async function handleClaimRoute(request: Request, env: Env, path: string, method: string) {
  const match = path.match(CLAIM_ROUTE);
  if (!match) return null;
  if (method !== "POST" && method !== "DELETE") throw new HttpError(405, "that method isn't supported.");
  const session = await staffWrite(request, env);
  const reportId = Number(match[1]);
  // reviewable_claiming (F8): "disabled" refuses new claims; releasing an
  // old one still works so nothing gets stuck.
  if (method === "POST" && (await getSetting(env, "reviewable_claiming", request)) === "disabled") {
    throw new HttpError(409, "report claiming is turned off.");
  }
  return method === "POST" ? claimReport(env, reportId, Number(session.user.id)) : releaseReport(env, reportId);
}

// ---------------------------------------------------------------- staff notes

const shapeNote = (row: Readonly<Record<string, unknown>>) => ({
  id: Number(row.id),
  body: row.body,
  createdAt: iso(row.created_at),
  author: { id: Number(row.author_id), username: row.author_username ?? null },
});

async function listNotes(env: Env, memberId: number): Promise<Response> {
  const db = forumDb(env);
  const member = await db.prepare("SELECT id, username FROM users WHERE id = ? LIMIT 1").bind(memberId).first();
  if (!member) throw new HttpError(404, "couldn't find that member.");
  const rows = (await db.prepare(
    "SELECT n.id, n.body, n.created_at, n.author_id, a.username AS author_username FROM member_notes n " +
    "LEFT JOIN users a ON a.id = n.author_id WHERE n.member_id = ? " +
    "ORDER BY n.created_at DESC, n.id DESC LIMIT " + MEMBER_NOTES_LIMIT,
  ).bind(memberId).all()).results || [];
  return json({ member: { id: Number(member.id), username: member.username }, notes: rows.map(shapeNote) });
}

async function addNote(request: Request, env: Env, memberId: number, session: SignedInSession): Promise<Response> {
  const body = await readJson(request);
  const text = requiredText(body.body, "note", MEMBER_NOTE_MAX);
  const at = nowSeconds();
  const authorId = Number(session.user.id);
  const result = await forumDb(env).prepare(
    "INSERT INTO member_notes (member_id, author_id, body, created_at) " +
    "SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM users WHERE id = ?)",
  ).bind(memberId, authorId, text, at, memberId).run();
  if (!wroteRow(result)) throw new HttpError(404, "couldn't find that member.");
  const note = shapeNote({ id: result.meta.last_row_id, body: text, created_at: at, author_id: authorId, author_username: session.user.username });
  return json({ ok: true, note }, 201);
}

async function handleNotesRoute(request: Request, env: Env, path: string, method: string) {
  const match = path.match(NOTES_ROUTE);
  if (!match) return null;
  const memberId = Number(match[1]);
  if (method === "GET") {
    const session = await requireStaff(request, env, false);
    // Notes are about a member, for the other staff: an admin can't read the
    // notes written about themselves.
    if (Number(session.user.id) === memberId) throw new HttpError(403, "only admins can do that.");
    return listNotes(env, memberId);
  }
  if (method !== "POST") throw new HttpError(405, "that method isn't supported.");
  const session = await staffWrite(request, env);
  return addNote(request, env, memberId, session);
}

async function handleNoteRoute(request: Request, env: Env, path: string, method: string) {
  const match = path.match(NOTE_ROUTE);
  if (!match) return null;
  if (method !== "DELETE") throw new HttpError(405, "that method isn't supported.");
  await staffWrite(request, env);
  const removed = await forumDb(env).prepare("DELETE FROM member_notes WHERE id = ? AND member_id = ?")
    .bind(Number(match[2]), Number(match[1])).run();
  if (Number(removed.meta?.changes) < 1) throw new HttpError(404, "couldn't find that note.");
  return json({ ok: true });
}

export async function handleAdminToolRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  return (await handleNotesRoute(request, env, path, method))
    ?? (await handleNoteRoute(request, env, path, method))
    ?? (await handleClaimRoute(request, env, path, method))
    ?? handleSlowModeRoute(request, env, path, method);
}
