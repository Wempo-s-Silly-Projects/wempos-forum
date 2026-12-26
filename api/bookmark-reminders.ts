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

// Bookmark reminders (Discourse-parity A29, module bookmark-reminders, off by
// default; migration 0110). A member who saved a post can ask to be reminded
// about it later. The every-minute cron (worker.ts scheduled) sends one
// notification when the time comes, then drops the row.
//
//   GET    /api/bookmark-reminders?posts=1,2   -> { reminders: { "1": iso } }
//   PUT    /api/bookmark-reminders?post=1 {at}  -> { ok, at }  (at = unix seconds)
//   DELETE /api/bookmark-reminders?post=1       -> { ok, at: null }
//
// Discourse lessons (GHSA-rw95-54qr-qrw8: bookmarks on things the member
// can't see; GHSA-9xhf-wvjx-f5w9: bookmark serializer leaked private
// fields): setting a reminder needs a live bookmark AND canViewPost, the
// cron re-checks both (plus the member's ban) before it notifies, and
// answers only ever carry post ids and times.
import { forumDb, type ForumStatement } from "./core/forum-db.ts";
import { assertNotBanned, requireSignedInRead, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { postById } from "./core/shapers.ts";
import { canViewPost } from "./core/visibility.ts";
import { PRUNE_NOTIFICATIONS_SQL } from "./notifications.ts";

export const BOOKMARK_REMINDERS_MODULE = "bookmark-reminders";
export const BOOKMARK_REMINDER_LABEL = "bookmark:reminder";
export const MIN_REMINDER_LEAD_SECONDS = 60;
export const MAX_REMINDER_LEAD_SECONDS = 366 * 24 * 60 * 60;
export const MAX_PENDING_REMINDERS = 100;
export const MAX_REMINDER_LIST = 50;
export const REMINDER_BATCH = 25;
const ROUTE = "/api/bookmark-reminders";
const NO_STORE = { "Cache-Control": "no-store" };

type Viewer = { id: number; role: string };
type DueRow = { user_id: number; post_id: number; remind_at: number };

const BOOKMARK_LIVE_SQL = "EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id = r.user_id AND b.post_id = r.post_id)";
// Replies nest two levels at most: the root is the post itself, its parent,
// or its parent's parent.
const ROOT_SQL =
  "SELECT COALESCE((SELECT COALESCE(pa.parent_id, pa.id) FROM posts pa WHERE pa.id = p.parent_id), p.id) AS root " +
  "FROM posts p WHERE p.id = ? LIMIT 1";
const MEMBER_SQL =
  "SELECT u.id, u.role FROM users u WHERE u.id = ? AND NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = u.id " +
  "AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > CAST(strftime('%s','now') AS INTEGER))) LIMIT 1";
// One unread reminder per (member, post); the reply-dedupe guard of the
// fan-out paths would swallow a reminder for a post that already pinged.
const INSERT_REMINDER_SQL =
  "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) SELECT ?, ?, ?, ?, ? " +
  "WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE user_id = ? AND reply_id = ? AND label = ? AND read_at IS NULL LIMIT 1)";

const iso = (seconds: number): string => new Date(seconds * 1000).toISOString();

function positiveId(value: unknown, message: string): number {
  const text = String(value ?? "");
  if (!/^[1-9][0-9]{0,14}$/.test(text)) throw new HttpError(400, message);
  return Number(text);
}

export function parseReminderTime(raw: unknown, now: number): number {
  const at = typeof raw === "number" ? raw : Number.NaN;
  if (!Number.isSafeInteger(at)) throw new HttpError(400, "send the reminder time as a whole number of seconds.");
  if (at < now + MIN_REMINDER_LEAD_SECONDS) throw new HttpError(400, "pick a time at least a minute from now.");
  if (at > now + MAX_REMINDER_LEAD_SECONDS) throw new HttpError(400, "pick a time within the next year.");
  return at;
}

async function signedIn(request: Request, env: Env): Promise<Viewer> {
  const session = await requireUser(request, env);
  return { id: Number(session.user.id), role: String(session.user.role) };
}

async function readMany(request: Request, env: Env, raw: string): Promise<Response> {
  // A read: the signed-in read check, not the write-origin one.
  const session = await requireSignedInRead(request, env);
  const viewer = { id: Number(session.user.id), role: String(session.user.role) };
  const ids = [...new Set(raw.split(",").filter(Boolean))];
  if (!ids.length) return json({ reminders: {} }, 200, NO_STORE);
  if (ids.length > MAX_REMINDER_LIST) throw new HttpError(400, "that's too many posts at once.");
  const postIds = ids.map((id) => positiveId(id, "send post ids as numbers."));
  const { results = [] } = await forumDb(env).prepare(
    "SELECT r.post_id, r.remind_at FROM bookmark_reminders r WHERE r.user_id = ? AND r.post_id IN (" +
    postIds.map(() => "?").join(", ") + ") AND " + BOOKMARK_LIVE_SQL,
  ).bind(viewer.id, ...postIds).all<{ post_id: number; remind_at: number }>();
  const reminders: Record<string, string> = {};
  for (const row of results) reminders[String(row.post_id)] = iso(Number(row.remind_at));
  return json({ reminders }, 200, NO_STORE);
}

async function saveReminder(request: Request, env: Env, url: URL): Promise<Response> {
  const viewer = await signedIn(request, env);
  await assertNotBanned(env, viewer.id);
  const postId = positiveId(url.searchParams.get("post"), "send the post's id.");
  await rateLimit(request, env, "write", "bmrem:" + viewer.id);
  const now = nowSeconds();
  const at = parseReminderTime((await readJson(request)).at, now);
  const post = await postById(env, postId, viewer.id);
  if (!(await canViewPost(env, post, viewer))) throw new HttpError(404, ERROR_CODES.post_not_found);
  const bookmark = await forumDb(env).prepare("SELECT 1 AS saved FROM bookmarks WHERE user_id = ? AND post_id = ? LIMIT 1")
    .bind(viewer.id, postId).first();
  if (!bookmark) throw new HttpError(409, "save the post first, then set a reminder.");
  const pending = await forumDb(env).prepare(
    "SELECT COUNT(*) AS n FROM bookmark_reminders WHERE user_id = ? AND post_id != ?",
  ).bind(viewer.id, postId).first<{ n: number }>();
  if (Number(pending?.n ?? 0) >= MAX_PENDING_REMINDERS) {
    throw new HttpError(409, "you've got a lot of reminders already. clear some first.");
  }
  await forumDb(env).prepare(
    "INSERT INTO bookmark_reminders (user_id, post_id, remind_at, set_at) VALUES (?, ?, ?, ?) " +
    "ON CONFLICT(user_id, post_id) DO UPDATE SET remind_at = excluded.remind_at, set_at = excluded.set_at",
  ).bind(viewer.id, postId, at, now).run();
  return json({ ok: true, at: iso(at) }, 200, NO_STORE);
}

async function clearReminder(request: Request, env: Env, url: URL): Promise<Response> {
  const viewer = await signedIn(request, env);
  const postId = positiveId(url.searchParams.get("post"), "send the post's id.");
  await rateLimit(request, env, "write", "bmrem:" + viewer.id);
  await forumDb(env).prepare("DELETE FROM bookmark_reminders WHERE user_id = ? AND post_id = ?").bind(viewer.id, postId).run();
  return json({ ok: true, at: null }, 200, NO_STORE);
}

// The module gate (paths in api/core/modules.ts) 404s every route here while
// the module is off, before this handler runs.
export async function handleBookmarkReminderRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== ROUTE) return null;
  if (method === "GET") {
    await rateLimit(request, env, "read");
    return readMany(request, env, url.searchParams.get("posts") ?? "");
  }
  if (method === "PUT") return saveReminder(request, env, url);
  if (method === "DELETE") return clearReminder(request, env, url);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}

async function reminderStatements(env: Env, row: DueRow, now: number): Promise<ForumStatement[]> {
  const db = forumDb(env);
  const saved = await db.prepare("SELECT 1 AS saved FROM bookmarks WHERE user_id = ? AND post_id = ? LIMIT 1")
    .bind(row.user_id, row.post_id).first();
  if (!saved) return [];
  const member = await db.prepare(MEMBER_SQL).bind(row.user_id).first<{ id: number; role: string }>();
  if (!member) return [];
  const viewer = { id: Number(member.id), role: String(member.role) };
  if (!(await canViewPost(env, await postById(env, row.post_id, viewer.id), viewer))) return [];
  const root = await db.prepare(ROOT_SQL).bind(row.post_id).first<{ root: number }>();
  if (!root) return [];
  return [
    db.prepare(INSERT_REMINDER_SQL).bind(
      viewer.id, Number(root.root), row.post_id, now, BOOKMARK_REMINDER_LABEL, viewer.id, row.post_id, BOOKMARK_REMINDER_LABEL,
    ),
    db.prepare(PRUNE_NOTIFICATIONS_SQL).bind(viewer.id, viewer.id),
  ];
}

// runDueBookmarkReminders(env, now) -> { sent, dropped }: one bounded batch
// of due reminders, read through the remind_at index. Does nothing (one
// settings read) while the module is off, so the table is never touched on a
// database that hasn't had 0110 yet.
export async function runDueBookmarkReminders(
  env: Env, now: number = nowSeconds(),
): Promise<{ sent: number; dropped: number }> {
  const outcome = { sent: 0, dropped: 0 };
  // Due rows first (idx_bookmark_reminders_due), then the module switch
  // only when something is due: this runs 1,440 times a day.
  const { results = [] } = await forumDb(env).prepare(
    "SELECT user_id, post_id, remind_at FROM bookmark_reminders WHERE remind_at <= ? ORDER BY remind_at LIMIT ?",
  ).bind(now, REMINDER_BATCH).all<DueRow>();
  if (results.length === 0 || !(await isModuleOn(env, BOOKMARK_REMINDERS_MODULE))) return outcome;
  for (const row of results) {
    const statements = await reminderStatements(env, row, now);
    if (statements.length) outcome.sent += 1;
    else outcome.dropped += 1;
    // Only the exact row we read goes: a reminder moved meanwhile stays.
    statements.push(forumDb(env).prepare(
      "DELETE FROM bookmark_reminders WHERE user_id = ? AND post_id = ? AND remind_at = ?",
    ).bind(row.user_id, row.post_id, row.remind_at));
    await forumDb(env).batch(statements);
  }
  return outcome;
}
