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
import { publicRole } from "./core/roles.ts";
import { ACTIVE_BAN_SQL, canViewPost, canViewPosts } from "./core/visibility.ts";
import { wroteRow } from "./core/write-result.ts";
import { PRUNE_NOTIFICATIONS_SQL } from "./notifications.ts";

export const BOOKMARK_REMINDERS_MODULE = "bookmark-reminders";
export const BOOKMARK_REMINDER_LABEL = "bookmark:reminder";
export const MIN_REMINDER_LEAD_SECONDS = 60;
export const MAX_REMINDER_LEAD_SECONDS = 366 * 24 * 60 * 60;
export const MAX_PENDING_REMINDERS = 100;
export const MAX_REMINDER_LIST = 50;
export const REMINDER_BATCH = 25;
const MEMBERS_PER_RUN = 6;
const ROUTE = "/api/bookmark-reminders";
const NO_STORE = { "Cache-Control": "no-store" };

type Viewer = { id: number; role: string };
type DueRow = {
  user_id: number; post_id: number; remind_at: number;
  role: string | null; saved: number; root: number | null;
  id: number | null; author_id: number; visibility: string; parent_id: number | null;
};

const BOOKMARK_LIVE_SQL = "EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id = r.user_id AND b.post_id = r.post_id)";
// Everything a due reminder needs in one read: the member's stored role (null
// when they're gone or banned), whether the bookmark is still there, and the
// post. Replies nest two levels at most: the root is the post itself, its
// parent, or its parent's parent.
const DUE_SQL =
  "SELECT r.user_id, r.post_id, r.remind_at, u.role, p.id, p.author_id, p.visibility, p.parent_id, " +
  `${BOOKMARK_LIVE_SQL} AS saved, ` +
  "COALESCE((SELECT COALESCE(pa.parent_id, pa.id) FROM posts pa WHERE pa.id = p.parent_id), p.id) AS root " +
  "FROM bookmark_reminders r LEFT JOIN posts p ON p.id = r.post_id " +
  `LEFT JOIN users u ON u.id = r.user_id AND NOT ${ACTIVE_BAN_SQL("u.id")} ` +
  "WHERE r.remind_at <= ? ORDER BY r.remind_at LIMIT ?";
// One unread reminder per (member, post); the reply-dedupe guard of the
// fan-out paths would swallow a reminder for a post that already pinged. The
// reminder must still be there (it goes with its post): one failed insert
// would hold up everyone else's in the batch.
const INSERT_REMINDER_SQL =
  "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) SELECT ?, ?, ?, ?, ? " +
  "WHERE NOT EXISTS (SELECT 1 FROM notifications WHERE user_id = ? AND reply_id = ? AND label = ? AND read_at IS NULL LIMIT 1) " +
  "AND EXISTS (SELECT 1 FROM bookmark_reminders WHERE user_id = ? AND post_id = ? AND remind_at = ?)";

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

// The rows of `due` (all one member's) that may still be sent.
async function sendable(env: Env, due: readonly DueRow[]): Promise<DueRow[]> {
  const live = due.filter((row) => row.role !== null && row.id !== null && Boolean(row.saved));
  const first = live.at(0);
  if (!first) return [];
  const visible = await canViewPosts(env, live, { id: Number(first.user_id), role: publicRole(String(first.role)) });
  return live.filter((_, index) => visible.at(index));
}

function reminderStatements(env: Env, row: DueRow, now: number): ForumStatement[] {
  const db = forumDb(env);
  return [
    db.prepare(INSERT_REMINDER_SQL).bind(
      row.user_id, row.root, row.post_id, now, BOOKMARK_REMINDER_LABEL, row.user_id, row.post_id, BOOKMARK_REMINDER_LABEL,
      row.user_id, row.post_id, row.remind_at,
    ),
    db.prepare(PRUNE_NOTIFICATIONS_SQL).bind(row.user_id, row.user_id),
  ];
}

// runDueBookmarkReminders(env, now) -> { sent, dropped }: one bounded batch
// of due reminders, read through the remind_at index. Sends nothing while the
// module is off.
export async function runDueBookmarkReminders(
  env: Env, now: number = nowSeconds(),
): Promise<{ sent: number; dropped: number }> {
  const outcome = { sent: 0, dropped: 0 };
  // Due rows first (idx_bookmark_reminders_due), then the module switch
  // only when something is due: this runs 1,440 times a day.
  const { results = [] } = await forumDb(env).prepare(DUE_SQL).bind(now, REMINDER_BATCH).all<DueRow>();
  if (!results.length || !(await isModuleOn(env, BOOKMARK_REMINDERS_MODULE))) return outcome;
  // The visibility check costs up to 4 queries per member, so one run serves a
  // few members (oldest reminders first) and the next minute takes the rest.
  const members = [...new Set(results.map((row) => Number(row.user_id)))].slice(0, MEMBERS_PER_RUN);
  const due = results.filter((row) => members.includes(Number(row.user_id)));
  const sending: DueRow[] = [];
  for (const member of members) sending.push(...await sendable(env, due.filter((row) => Number(row.user_id) === member)));
  // Only the exact rows we read go: a reminder moved meanwhile stays.
  const clears = due.map((row) => forumDb(env).prepare(
    "DELETE FROM bookmark_reminders WHERE user_id = ? AND post_id = ? AND remind_at = ?",
  ).bind(row.user_id, row.post_id, row.remind_at));
  const perReminder = sending.map((row) => reminderStatements(env, row, now));
  const written = await forumDb(env).batch([...perReminder.flat(), ...clears]);
  // A reminder cancelled meanwhile writes no notification, so count the writes.
  const inserts = perReminder.map((_, index) => perReminder.slice(0, index).flat().length);
  const sent = inserts.filter((index) => wroteRow(written[index])).length;
  return { sent, dropped: due.length - sent };
}
