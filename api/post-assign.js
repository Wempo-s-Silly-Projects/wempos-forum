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

// Handing a post to an admin (module discourse-assign). Staff only from end
// to end: a member never learns who is looking into a post.
//
//   GET    /api/admin/assignments             { mine, all }
//   GET    /api/admin/assignments/post/<id>   { assignee, admins }
//   PUT    /api/admin/assignments/post/<id>   { username }
//   DELETE /api/admin/assignments/post/<id>
//
// Somebody who isn't staff anymore, or is banned, drops out of every list.
// max_assigned_topics is checked inside the INSERT, so two at once can't both
// get in. Every change leaves a post_assignment_events row.
import { requireStaff } from "./core/auth.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { isReply } from "./core/post-access.js";
import { ROLE_ADMIN_DB, ROLE_OWNER_DB } from "./core/roles.js";
import { getSetting } from "./core/settings.js";
import { maskSpoilers } from "./core/spoilers.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { startStaffWrite } from "./core/writers.js";

const PATH = "/api/admin/assignments";
const BELL_LABEL = "assign:post";
const LIST_LIMIT = 100;
const PREVIEW_CHARS = 300;
const MAX_NAME_CHARS = 64;

const activeStaffSql = (alias) => `${alias}.role IN ('${ROLE_OWNER_DB}', '${ROLE_ADMIN_DB}') AND NOT ${ACTIVE_BAN_SQL(alias + ".id")}`;
const ROOT_SQL = "CASE WHEN p.parent_id IS NULL THEN p.id ELSE " +
  "COALESCE((SELECT above.parent_id FROM posts above WHERE above.id = p.parent_id), p.parent_id) END";

const person = ({ id, username }) => ({ id: Number(id), username });

const readList = (env, onlyFor = null) => rows(db(env).prepare(
  `SELECT a.post_id, p.parent_id, ${ROOT_SQL} AS root_id, p.body, author.username AS author, who.id, who.username, ` +
    "giver.username AS given_by, a.assigned_at FROM post_assignments a JOIN posts p ON p.id = a.post_id " +
    "JOIN users author ON author.id = p.author_id JOIN users who ON who.id = a.assignee_id LEFT JOIN users giver ON giver.id = a.assigned_by " +
    `WHERE ${activeStaffSql("who")} AND a.assignee_id = COALESCE(?, a.assignee_id) ORDER BY a.assigned_at DESC, a.post_id DESC LIMIT ?`,
).bind(onlyFor, LIST_LIMIT));

const entry = (row) => ({
  id: Number(row.post_id),
  rootId: Number(row.root_id),
  isReply: isReply(row),
  author: row.author,
  preview: maskSpoilers(String(row.body ?? "")).slice(0, PREVIEW_CHARS),
  assignee: person(row),
  assignedBy: row.given_by,
  assignedAt: new Date(Number(row.assigned_at) * 1000).toISOString(),
});

async function list(request, env) {
  const { user } = await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
  const [mine, all] = await Promise.all([readList(env, user.id), readList(env)]);
  return json({ mine: mine.map(entry), all: all.map(entry) });
}

async function requirePost(env, postId) {
  if (!(await db(env).prepare("SELECT 1 FROM posts WHERE id = ?").bind(postId).first())) fail(404, "not_found");
}

async function show(request, env, postId) {
  await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
  await requirePost(env, postId);
  const [assignee, admins] = await Promise.all([
    db(env).prepare(`SELECT u.id, u.username FROM post_assignments a JOIN users u ON u.id = a.assignee_id WHERE a.post_id = ? AND ${activeStaffSql("u")}`)
      .bind(postId).first(),
    rows(db(env).prepare(`SELECT u.id, u.username FROM users u WHERE ${activeStaffSql("u")} ORDER BY u.username COLLATE NOCASE LIMIT ?`).bind(LIST_LIMIT)),
  ]);
  return json({ assignee: assignee ? person(assignee) : null, admins: admins.map(person) });
}

async function assign(request, env, postId) {
  const { id: giverId } = await startStaffWrite(request, env, "assign:");
  const { username: sent } = await readJson(request);
  const username = typeof sent === "string" ? sent.trim() : "";
  if (!username || username.length > MAX_NAME_CHARS) throw new HttpError(400, "pick an admin to hand this to.");
  await requirePost(env, postId);
  const target = await db(env).prepare(`SELECT u.id, u.username FROM users u WHERE u.username = ? COLLATE NOCASE AND ${activeStaffSql("u")}`)
    .bind(username).first();
  if (!target) throw new HttpError(400, "you can only hand a post to an admin.");
  const assignee = person(target);
  const most = Number(await getSetting(env, "max_assigned_topics", request));
  const now = nowSeconds();
  // The event and the ping only happen if exactly this assignment went in.
  const wentIn = "EXISTS (SELECT 1 FROM post_assignments WHERE post_id = ?1 AND assignee_id = ?2 AND assigned_by = ?3 AND assigned_at = ?4)";
  const [saved] = await db(env).batch([
    db(env).prepare(
      "INSERT INTO post_assignments (post_id, assignee_id, assigned_by, assigned_at) SELECT ?1, ?2, ?3, ?4 " +
        "WHERE (SELECT COUNT(*) FROM post_assignments WHERE assignee_id = ?2 AND post_id <> ?1) < ?5 " +
        "ON CONFLICT(post_id) DO UPDATE SET assignee_id = excluded.assignee_id, assigned_by = excluded.assigned_by, assigned_at = excluded.assigned_at",
    ).bind(postId, assignee.id, giverId, now, most),
    db(env).prepare(
      "INSERT INTO post_assignment_events (post_id, actor_id, assignee_id, action, created_at) " +
        `SELECT ?1, ?3, ?2, 'assign', ?4 WHERE ${wentIn}`,
    ).bind(postId, assignee.id, giverId, now),
    ...(assignee.id === giverId ? [] : [db(env).prepare(
      `INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) SELECT ?2, ${ROOT_SQL}, p.id, ?4, ?5 ` +
        `FROM posts p WHERE p.id = ?1 AND ${wentIn} ` +
        "AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = ?2 AND n.reply_id = p.id AND n.label = ?5 AND n.created_at = ?4)",
    ).bind(postId, assignee.id, giverId, now, BELL_LABEL)]),
  ]);
  if (!wroteRow(saved)) throw new HttpError(409, `${assignee.username} already has ${most} posts to look at. unassign one first.`);
  return json({ assignee });
}

async function unassign(request, env, postId) {
  const user = await startStaffWrite(request, env, "assign:");
  const [logged] = await db(env).batch([
    db(env).prepare(
      "INSERT INTO post_assignment_events (post_id, actor_id, assignee_id, action, created_at) " +
        "SELECT post_id, ?, assignee_id, 'unassign', ? FROM post_assignments WHERE post_id = ?",
    ).bind(user.id, nowSeconds(), postId),
    db(env).prepare("DELETE FROM post_assignments WHERE post_id = ?").bind(postId),
  ]);
  if (!wroteRow(logged)) fail(404, "not_found");
  return json({ ok: true });
}

const METHODS = Object.freeze({ GET: show, PUT: assign, DELETE: unassign });

export function handlePostAssignRoutes(request, env, url, path, method) {
  if (path === PATH) return method === "GET" ? list(request, env) : fail(405, "method_not_supported");
  if (!path.startsWith(PATH + "/")) return null;
  const [, postId] = /^\/post\/([1-9]\d{0,14})$/.exec(path.slice(PATH.length)) ?? fail(404, "not_found");
  return (METHODS[method] ?? fail(405, "method_not_supported"))(request, env, Number(postId));
}
