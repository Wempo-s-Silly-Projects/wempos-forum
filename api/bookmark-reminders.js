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

// "Remind me about this" on a saved post (module bookmark-reminders).
//
//   GET    /api/bookmark-reminders?posts=1,2   { reminders: { "1": time } }
//   PUT    /api/bookmark-reminders?post=1      { at }   unix seconds
//   DELETE /api/bookmark-reminders?post=1
//
// The every-minute job sends what's due, once. A post the member has unsaved
// or can't read anymore just loses its reminder.
import { requireSignedInRead, requireUser } from "./core/auth.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { requireViewablePost, sentPostId } from "./core/post-access.js";
import { ROLE_ADMIN_DB, ROLE_OWNER_DB } from "./core/roles.js";
import { ACTIVE_BAN_SQL, viewableBySql, viewablePostSql } from "./core/visibility.js";
import { startMemberWrite } from "./core/writers.js";
import { PRUNE_NOTIFICATIONS_SQL } from "./notifications.js";
import { rootIdSql } from "./user-summary.js";

const MODULE = "bookmark-reminders";
const LABEL = "bookmark:reminder";
const SOONEST_SECONDS = 60;
const LATEST_SECONDS = 366 * 86400;
const MOST_PENDING = 100;
const MOST_POSTS_ASKED = 50;
const SENT_PER_RUN = 25;

/** The reminders that are due. ?1 is now, in seconds. */
export const DUE_REMINDERS_SQL = "FROM bookmark_reminders WHERE remind_at <= ?1";

const SAVED_SQL = "EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id = r.user_id AND b.post_id = r.post_id)";

async function read(request, env, url) {
  await rateLimit(request, env, "read");
  const { user } = await requireSignedInRead(request, env);
  const asked = [...new Set((url.searchParams.get("posts") ?? "").split(",").filter(Boolean))];
  if (asked.length > MOST_POSTS_ASKED) throw new HttpError(400, "that's too many posts at once.");
  const ids = asked.map((id) => sentPostId(id, "send post ids as numbers."));
  const viewable = viewableBySql("p", user);
  const found = ids.length === 0 ? [] : await rows(db(env).prepare(
    "SELECT r.post_id, r.remind_at FROM bookmark_reminders r JOIN posts p ON p.id = r.post_id " +
      `WHERE r.user_id = ? AND r.post_id IN (SELECT value FROM json_each(?)) AND ${SAVED_SQL} AND ${viewable.sql}`,
  ).bind(user.id, JSON.stringify(ids), ...viewable.binds));
  return json({ reminders: Object.fromEntries(found.map((row) => [row.post_id, isoTime(row.remind_at)])) });
}

async function readTime(request, now) {
  const { at } = await readJson(request);
  if (!Number.isSafeInteger(at)) throw new HttpError(400, "send the reminder time as a whole number of seconds.");
  if (at < now + SOONEST_SECONDS) throw new HttpError(400, "pick a time at least a minute from now.");
  if (at > now + LATEST_SECONDS) throw new HttpError(400, "pick a time within the next year.");
  return at;
}

async function save(request, env, url) {
  const user = await startMemberWrite(request, env, "bmrem:");
  const postId = sentPostId(url.searchParams.get("post"));
  const now = nowSeconds();
  const at = await readTime(request, now);
  await requireViewablePost(env, postId, user);
  const saved = await db(env).prepare("SELECT 1 FROM bookmarks WHERE user_id = ? AND post_id = ?").bind(user.id, postId).first();
  if (!saved) throw new HttpError(409, "save the post first, then set a reminder.");
  const result = await db(env).prepare(
    "INSERT INTO bookmark_reminders (user_id, post_id, remind_at, set_at) SELECT ?1, ?2, ?3, ?4 " +
      "WHERE (SELECT COUNT(*) FROM bookmark_reminders WHERE user_id = ?1 AND post_id <> ?2) < ?5 " +
      "ON CONFLICT(user_id, post_id) DO UPDATE SET remind_at = excluded.remind_at, set_at = excluded.set_at",
  ).bind(user.id, postId, at, now, MOST_PENDING).run();
  if (!wroteRow(result)) throw new HttpError(409, "you've got a lot of reminders already. clear some first.");
  return json({ ok: true, at: isoTime(at) });
}

async function clear(request, env, url) {
  const { user } = await requireUser(request, env);
  const postId = sentPostId(url.searchParams.get("post"));
  await rateLimit(request, env, "write", "bmrem:" + user.id);
  await db(env).prepare("DELETE FROM bookmark_reminders WHERE user_id = ? AND post_id = ?").bind(user.id, postId).run();
  return json({ ok: true, at: null });
}

const METHODS = Object.freeze({ GET: read, PUT: save, DELETE: clear });

export function handleBookmarkReminderRoutes(request, env, url, path, method) {
  if (path !== "/api/bookmark-reminders") return null;
  return (METHODS[method] ?? fail(405, "method_not_supported"))(request, env, url);
}

// ---- the job --------------------------------------------------------------------

// Roles here are the database's words. Staff read hidden posts, so theirs only
// has to exist.
const SEND_SQL =
  "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) " +
    `SELECT r.user_id, ${rootIdSql("p")}, p.id, ?1, '${LABEL}' FROM json_each(?2) d ` +
    "JOIN bookmark_reminders r ON r.user_id = json_extract(d.value, '$[0]') AND r.post_id = json_extract(d.value, '$[1]') " +
    "AND r.remind_at = json_extract(d.value, '$[2]') JOIN posts p ON p.id = r.post_id JOIN users u ON u.id = r.user_id " +
    `WHERE ${SAVED_SQL} AND NOT ${ACTIVE_BAN_SQL("u.id")} ` +
    `AND (u.role IN ('${ROLE_OWNER_DB}', '${ROLE_ADMIN_DB}') OR ${viewablePostSql("p.id", "r.user_id")}) ` +
    `AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = r.user_id AND n.reply_id = p.id AND n.label = '${LABEL}' AND n.read_at IS NULL)`;

/** Sends what's due in one batch. A reminder moved to another time meanwhile stays. */
export async function sendDueReminders(env, now = nowSeconds()) {
  const due = await rows(db(env).prepare(`SELECT user_id, post_id, remind_at ${DUE_REMINDERS_SQL} ORDER BY remind_at LIMIT ?2`)
    .bind(now, SENT_PER_RUN));
  if (!due.length || !(await isModuleOn(env, MODULE))) return;
  const sent = JSON.stringify(due.map((row) => [row.user_id, row.post_id, row.remind_at]));
  const members = [...new Set(due.map((row) => row.user_id))];
  await db(env).batch([
    db(env).prepare(SEND_SQL).bind(now, sent),
    ...members.map((id) => db(env).prepare(PRUNE_NOTIFICATIONS_SQL).bind(id, id)),
    db(env).prepare(
      "DELETE FROM bookmark_reminders WHERE (user_id, post_id, remind_at) IN " +
        "(SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(?))",
    ).bind(sent),
  ]);
}
