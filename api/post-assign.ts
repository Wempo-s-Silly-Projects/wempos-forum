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

// Assign a post to an admin (Discourse-parity C2, module discourse-assign;
// Discourse's assign plugin rebuilt for this forum, no Discourse code).
// Staff only, end to end: members never see who is handling a post (naming
// the admin looking into a report invites pile-ons), and every payload names
// people by id + username only (Discourse CVE-2022-24866 /
// GHSA-9xhf-wvjx-f5w9 leaked whole user objects through assignment data).
//
//   GET    /api/admin/assignments            -> { mine, all }
//   GET    /api/admin/assignments/post/<id>  -> { assignee, admins }
//   PUT    /api/admin/assignments/post/<id>  { username } -> { assignee }
//   DELETE /api/admin/assignments/post/<id>  -> { ok }
//
// An assignee who is no longer an admin, or is banned, drops out of every
// list and can't be picked. max_assigned_topics caps each admin's open
// assignments inside the INSERT itself, so two racing assigns can't overshoot.
// Every change writes a post_assignment_events row; the assignee gets a bell
// unless they assigned themselves.
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { getSetting } from "./core/site-settings.ts";
import { maskSpoilers } from "./core/spoilers.ts";
import { ACTIVE_BAN_SQL } from "./core/visibility.ts";
import { wroteRow } from "./core/write-result.ts";

export const ASSIGN_MODULE = "discourse-assign";
export const ASSIGN_ROUTE = "/api/admin/assignments";
export const ASSIGNED_LABEL = "assign:post";
export const ASSIGN_LIST_LIMIT = 100;
const PREVIEW_CHARS = 300;
const NO_STORE = { "Cache-Control": "no-store" };
// Stored roles: 'admin' is the owner, 'moderator' a public admin.
const STAFF_ROLE_SQL = (column: string): string => column + " IN ('admin', 'moderator')";
const LIVE_ASSIGNEE_SQL = (column: string): string =>
  "EXISTS (SELECT 1 FROM users su WHERE su.id = " + column + " AND " + STAFF_ROLE_SQL("su.role") + ") AND NOT " + ACTIVE_BAN_SQL(column);

export interface AssignPerson { id: number; username: string }
export interface AssignmentEntry {
  id: number;
  rootId: number;
  isReply: boolean;
  author: string;
  preview: string;
  assignee: AssignPerson;
  assignedBy: string | null;
  assignedAt: string;
}

interface AssignmentRow {
  post_id: number;
  parent_id: number | null;
  root_id: number;
  body: string;
  author: string;
  assignee_id: number;
  assignee: string;
  assigned_by: string | null;
  assigned_at: number;
}

const ROOT_SQL = "CASE WHEN p.parent_id IS NULL THEN p.id ELSE " +
  "COALESCE((SELECT pp.parent_id FROM posts pp WHERE pp.id = p.parent_id), p.parent_id) END";

const LIST_SQL =
  "SELECT a.post_id, p.parent_id, " + ROOT_SQL + " AS root_id, p.body, au.username AS author, " +
  "a.assignee_id, ua.username AS assignee, ub.username AS assigned_by, a.assigned_at FROM post_assignments a " +
  "JOIN posts p ON p.id = a.post_id JOIN users au ON au.id = p.author_id JOIN users ua ON ua.id = a.assignee_id " +
  "LEFT JOIN users ub ON ub.id = a.assigned_by WHERE " + LIVE_ASSIGNEE_SQL("a.assignee_id");

const shape = (row: AssignmentRow): AssignmentEntry => ({
  id: Number(row.post_id),
  rootId: Number(row.root_id),
  isReply: row.parent_id !== null && row.parent_id !== undefined,
  author: String(row.author),
  // Spoilers stay masked in the list too (the post is one click away).
  preview: maskSpoilers(String(row.body ?? "")).slice(0, PREVIEW_CHARS),
  assignee: { id: Number(row.assignee_id), username: String(row.assignee) },
  assignedBy: row.assigned_by ?? null,
  assignedAt: new Date(Number(row.assigned_at) * 1000).toISOString(),
});

async function listAssignments(request: Request, env: Env): Promise<Response> {
  const session = await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
  const db = forumDb(env);
  const [mine, all] = await Promise.all([
    db.prepare(LIST_SQL + " AND a.assignee_id = ? ORDER BY a.assigned_at DESC, a.post_id DESC LIMIT ?")
      .bind(Number(session.user.id), ASSIGN_LIST_LIMIT).all<AssignmentRow>(),
    db.prepare(LIST_SQL + " ORDER BY a.assigned_at DESC, a.post_id DESC LIMIT ?").bind(ASSIGN_LIST_LIMIT).all<AssignmentRow>(),
  ]);
  return json({ mine: (mine?.results ?? []).map(shape), all: (all?.results ?? []).map(shape) }, 200, NO_STORE);
}

async function currentAssignee(db: ForumDb, postId: number): Promise<AssignPerson | null> {
  const row = await db.prepare(
    "SELECT u.id, u.username FROM post_assignments a JOIN users u ON u.id = a.assignee_id WHERE a.post_id = ? AND " +
    LIVE_ASSIGNEE_SQL("a.assignee_id"),
  ).bind(postId).first<{ id: number; username: string }>();
  return row ? { id: Number(row.id), username: String(row.username) } : null;
}

async function requirePost(db: ForumDb, postId: number): Promise<void> {
  const row = await db.prepare("SELECT 1 AS found FROM posts WHERE id = ?").bind(postId).first();
  if (!row) throw new HttpError(404, ERROR_CODES.not_found);
}

async function showPost(request: Request, env: Env, postId: number): Promise<Response> {
  await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
  const db = forumDb(env);
  await requirePost(db, postId);
  const [assignee, admins] = await Promise.all([
    currentAssignee(db, postId),
    db.prepare(
      "SELECT u.id, u.username FROM users u WHERE " + STAFF_ROLE_SQL("u.role") + " AND NOT " + ACTIVE_BAN_SQL("u.id") +
      " ORDER BY u.username COLLATE NOCASE LIMIT ?",
    ).bind(ASSIGN_LIST_LIMIT).all<{ id: number; username: string }>(),
  ]);
  return json({
    assignee,
    admins: (admins?.results ?? []).map((row) => ({ id: Number(row.id), username: String(row.username) })),
  }, 200, NO_STORE);
}

// The upsert only lands while the assignee is under the cap (not counting
// this post); the event and bell rows key on the exact row it wrote.
const ASSIGN_SQL =
  "INSERT INTO post_assignments (post_id, assignee_id, assigned_by, assigned_at) SELECT ?, ?, ?, ? " +
  "WHERE (SELECT COUNT(*) FROM post_assignments WHERE assignee_id = ? AND post_id <> ?) < ? " +
  "ON CONFLICT(post_id) DO UPDATE SET assignee_id = excluded.assignee_id, assigned_by = excluded.assigned_by, " +
  "assigned_at = excluded.assigned_at";
const WROTE_SQL = "EXISTS (SELECT 1 FROM post_assignments WHERE post_id = ? AND assignee_id = ? AND assigned_by = ? AND assigned_at = ?)";
const ASSIGN_EVENT_SQL =
  "INSERT INTO post_assignment_events (post_id, actor_id, assignee_id, action, created_at) SELECT ?, ?, ?, 'assign', ? WHERE " + WROTE_SQL;
const ASSIGN_BELL_SQL =
  "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) " +
  "SELECT ?, " + ROOT_SQL + ", p.id, ?, ? FROM posts p WHERE p.id = ? AND " + WROTE_SQL +
  " AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = ? AND n.reply_id = p.id AND n.label = ? AND n.created_at = ?)";

async function assign(request: Request, env: Env, postId: number): Promise<Response> {
  const session = await requireStaff(request, env);
  const actorId = Number(session.user.id);
  await assertNotBanned(env, actorId);
  await rateLimit(request, env, "write", "assign:" + actorId);
  const payload = (await readJson(request)) as { username?: unknown } | null;
  const username = typeof payload?.username === "string" ? payload.username.trim() : "";
  if (!username || username.length > 64) throw new HttpError(400, "pick an admin to hand this to.");
  const db = forumDb(env);
  await requirePost(db, postId);
  const target = await db.prepare(
    // Qualified on purpose: a bare "id" inside the ban subquery is bans.id.
    "SELECT u.id, u.username FROM users u WHERE u.username = ? COLLATE NOCASE AND " + STAFF_ROLE_SQL("u.role") +
    " AND NOT " + ACTIVE_BAN_SQL("u.id"),
  ).bind(username).first<{ id: number; username: string }>();
  if (!target) throw new HttpError(400, "you can only hand a post to an admin.");
  const assigneeId = Number(target.id);
  const cap = Number(await getSetting(env, "max_assigned_topics", request));
  const now = nowSeconds();
  const statements = [
    db.prepare(ASSIGN_SQL).bind(postId, assigneeId, actorId, now, assigneeId, postId, cap),
    db.prepare(ASSIGN_EVENT_SQL).bind(postId, actorId, assigneeId, now, postId, assigneeId, actorId, now),
  ];
  if (assigneeId !== actorId) {
    statements.push(db.prepare(ASSIGN_BELL_SQL).bind(
      assigneeId, now, ASSIGNED_LABEL, postId, postId, assigneeId, actorId, now, assigneeId, ASSIGNED_LABEL, now,
    ));
  }
  const [wrote] = await db.batch(statements);
  if (!wroteRow(wrote)) {
    throw new HttpError(409, `${target.username} already has ${cap} posts to look at. unassign one first.`);
  }
  return json({ assignee: { id: assigneeId, username: String(target.username) } });
}

async function unassign(request: Request, env: Env, postId: number): Promise<Response> {
  const session = await requireStaff(request, env);
  const actorId = Number(session.user.id);
  await assertNotBanned(env, actorId);
  await rateLimit(request, env, "write", "assign:" + actorId);
  const db = forumDb(env);
  const row = await db.prepare("SELECT assignee_id FROM post_assignments WHERE post_id = ?").bind(postId).first<{ assignee_id: number }>();
  if (!row) throw new HttpError(404, ERROR_CODES.not_found);
  const assigneeId = Number(row.assignee_id);
  const now = nowSeconds();
  const [removed] = await db.batch([
    db.prepare("DELETE FROM post_assignments WHERE post_id = ? AND assignee_id = ?").bind(postId, assigneeId),
    db.prepare(
      "INSERT INTO post_assignment_events (post_id, actor_id, assignee_id, action, created_at) SELECT ?, ?, ?, 'unassign', ? WHERE changes() = 1",
    ).bind(postId, actorId, assigneeId, now),
  ]);
  if (!wroteRow(removed)) throw new HttpError(404, ERROR_CODES.not_found);
  return json({ ok: true });
}

export async function handlePostAssignRoutes(
  request: Request, env: Env, _url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === ASSIGN_ROUTE) {
    if (method === "GET") return listAssignments(request, env);
    throw new HttpError(405, ERROR_CODES.method_not_supported);
  }
  if (!path.startsWith(ASSIGN_ROUTE + "/")) return null;
  const match = path.match(/^\/api\/admin\/assignments\/post\/([1-9]\d{0,14})$/);
  if (!match) throw new HttpError(404, ERROR_CODES.not_found);
  const postId = Number(match[1]);
  if (method === "GET") return showPost(request, env, postId);
  if (method === "PUT") return assign(request, env, postId);
  if (method === "DELETE") return unassign(request, env, postId);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
