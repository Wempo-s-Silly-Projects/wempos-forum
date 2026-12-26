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

// Post timers (Discourse-parity A5; Discourse's topic timers, behind its
// topic_timers_allowed_groups setting), rebuilt for this forum (no
// Discourse code). v1 has two kinds: "close" locks a post at a set time and
// "open" unlocks it, through the same thread_locks rows the Lock button
// writes (api/thread-locks.ts). Admins only set them; everyone sees a
// neutral notice with the time (never who set it).
// Storage: one row per post and kind, "topic_timer.<postId>.<kind>" in
// site_settings holding { at, setBy, setAt } (seconds), so saving again
// replaces the timer. The Worker's every-minute cron runs runDuePostTimers:
// late timers fire on the next good tick. Firing re-checks everything:
// the setter must still be an admin and not banned, the post must still be
// a post (not a reply, not deleted), a close never overwrites an existing
// lock, and an open never lifts a lock placed after the timer was set (a
// manual lock wins). The timer row is removed only if it is unchanged, so a
// double run or a timer replaced mid-run is harmless.
// Off by default (the "topic-timers" module).
import { LOCK_SOURCES, postStatements, reverseStatements } from "./core/statements.ts";
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { canViewPost } from "./core/visibility.ts";
import { wroteRow } from "./core/write-result.ts";

export const POST_TIMERS_MODULE = "topic-timers";
export const POST_TIMER_PREFIX = "topic_timer.";
// The first key past every "topic_timer." key ("/" sorts right after ".").
const POST_TIMER_KEY_END = "topic_timer/";
export const POST_TIMER_KINDS = Object.freeze(["close", "open"]);
export const MIN_TIMER_LEAD_SECONDS = 60;
export const MAX_TIMER_LEAD_SECONDS = 366 * 24 * 60 * 60;
export const TIMER_BATCH = 25;
export const SCHEDULED_CLOSE_REASON = "scheduled close (post timer)";
const LIST_PATH = "/api/post-timers";
const ADMIN_PATH = "/api/admin/post-timers";
const NO_STORE = { "Cache-Control": "no-store" };

type TimerKind = "close" | "open";
type StoredTimer = { at: number; setBy: number; setAt: number };
type TimerRow = { key: string; value: string };
type PostRow = { id: number; author_id: number; parent_id: number | null; visibility: string };

const POST_SQL = "SELECT id, author_id, parent_id, visibility FROM posts WHERE id = ? LIMIT 1";
const ROOT_EXISTS = "EXISTS (SELECT 1 FROM posts WHERE id = ? AND parent_id IS NULL LIMIT 1)";

export const timerKey = (postId: number, kind: TimerKind): string => `${POST_TIMER_PREFIX}${postId}.${kind}`;

const isKind = (value: unknown): value is TimerKind => POST_TIMER_KINDS.includes(String(value));

function positiveId(value: unknown): number {
  const text = String(value ?? "");
  if (!/^[1-9][0-9]{0,14}$/.test(text)) throw new HttpError(400, "send the post's id.");
  return Number(text);
}

export function decodeTimer(value: unknown): StoredTimer | null {
  try {
    const data = JSON.parse(String(value));
    const at = Number(data?.at);
    const setBy = Number(data?.setBy);
    const setAt = Number(data?.setAt);
    return Number.isSafeInteger(at) && at > 0 && Number.isSafeInteger(setBy) && setBy > 0 && Number.isSafeInteger(setAt)
      ? { at, setBy, setAt } : null;
  } catch {
    return null;
  }
}

// parseTimerTime(raw, now) -> seconds: an ISO time or epoch seconds, at
// least a minute ahead and at most a year out.
export function parseTimerTime(raw: unknown, now: number): number {
  const seconds = typeof raw === "number" ? Math.floor(raw)
    : typeof raw === "string" && /^[0-9]{9,11}$/.test(raw) ? Number(raw)
      : Math.floor(Date.parse(String(raw ?? "")) / 1000);
  if (!Number.isSafeInteger(seconds)) throw new HttpError(400, "pick a date and time.");
  if (seconds < now + MIN_TIMER_LEAD_SECONDS) throw new HttpError(400, "pick a time at least a minute from now.");
  if (seconds > now + MAX_TIMER_LEAD_SECONDS) throw new HttpError(400, "pick a time within a year.");
  return seconds;
}

async function timersFor(env: Env, postId: number): Promise<{ kind: TimerKind; at: number; setBy: number }[]> {
  const { results = [] } = await forumDb(env).prepare("SELECT key, value FROM site_settings WHERE key IN (?, ?)")
    .bind(timerKey(postId, "close"), timerKey(postId, "open")).all<TimerRow>();
  const timers = [];
  for (const kind of POST_TIMER_KINDS as readonly TimerKind[]) {
    const row = results.find((item) => item.key === timerKey(postId, kind));
    const data = row ? decodeTimer(row.value) : null;
    if (data) timers.push({ kind, at: data.at, setBy: data.setBy });
  }
  return timers.sort((a, b) => a.at - b.at);
}

const iso = (seconds: number): string => new Date(seconds * 1000).toISOString();

async function readTimers(request: Request, env: Env, url: URL): Promise<Response> {
  await rateLimit(request, env, "read");
  const postId = positiveId(url.searchParams.get("post"));
  const row = await forumDb(env).prepare(POST_SQL).bind(postId).first<PostRow>();
  // A broken session read is a guest view, never an error (like the banner).
  const viewer = await readSession(request, env).then((session) => session?.user ?? null, () => null);
  const visible = row !== null && row.parent_id === null && await canViewPost(env, row, viewer);
  const timers = visible ? (await timersFor(env, postId)).map((timer) => ({ kind: timer.kind, at: iso(timer.at) })) : [];
  return json({ timers }, 200, NO_STORE);
}

async function staffWrite(request: Request, env: Env): Promise<{ id: number }> {
  const session = await requireStaff(request, env);
  if (!session.user) throw new HttpError(401, ERROR_CODES.sign_in_required);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "post-timers:" + session.user.id);
  return { id: Number(session.user.id) };
}

async function requireRoot(env: Env, postId: number): Promise<void> {
  const row = await forumDb(env).prepare(POST_SQL).bind(postId).first<PostRow>();
  if (!row) throw new HttpError(404, "that post doesn't seem to exist anymore.");
  if (row.parent_id !== null) throw new HttpError(400, "only a post can have a timer, not a reply.");
}

async function saveTimer(request: Request, env: Env, url: URL): Promise<Response> {
  const user = await staffWrite(request, env);
  const postId = positiveId(url.searchParams.get("post"));
  const kind = url.searchParams.get("kind");
  if (!isKind(kind)) throw new HttpError(400, "a timer either closes or opens a post.");
  await requireRoot(env, postId);
  const body = (await readJson(request)) as { at?: unknown } | null;
  const now = nowSeconds();
  const at = parseTimerTime(body?.at, now);
  const value = JSON.stringify({ at, setBy: user.id, setAt: now });
  await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(timerKey(postId, kind), value, now).run();
  return json({ ok: true, timer: { kind, at: iso(at) } });
}

async function cancelTimer(request: Request, env: Env, url: URL): Promise<Response> {
  await staffWrite(request, env);
  const postId = positiveId(url.searchParams.get("post"));
  const kind = url.searchParams.get("kind");
  if (!isKind(kind)) throw new HttpError(400, "a timer either closes or opens a post.");
  await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(timerKey(postId, kind)).run();
  return json({ ok: true });
}

// The module gate (paths in api/core/modules.ts) 404s every route here while
// the module is off, before this handler runs.
export async function handlePostTimerRoutes(request: Request, env: Env, url: URL, path: string, method: string): Promise<Response | null> {
  if (path === LIST_PATH) {
    if (method !== "GET") throw new HttpError(405, ERROR_CODES.method_not_supported);
    return readTimers(request, env, url);
  }
  if (path !== ADMIN_PATH) return null;
  if (method === "PUT") return saveTimer(request, env, url);
  if (method === "DELETE") return cancelTimer(request, env, url);
  if (method === "GET") {
    await requireStaff(request, env, false);
    const postId = positiveId(url.searchParams.get("post"));
    const timers = (await timersFor(env, postId)).map((timer) => ({ ...timer, at: iso(timer.at) }));
    return json({ timers }, 200, NO_STORE);
  }
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}

async function setterStillAllowed(env: Env, userId: number): Promise<boolean> {
  const row = await forumDb(env).prepare(
    "SELECT u.role FROM users u WHERE u.id = ? AND NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = u.id " +
    "AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > CAST(strftime('%s','now') AS INTEGER))) LIMIT 1",
  ).bind(userId).first<{ role: string }>();
  return row?.role === "owner" || row?.role === "admin";
}

async function fireTimer(env: Env, postId: number, kind: TimerKind, timer: StoredTimer, now: number): Promise<boolean> {
  if (!(await setterStillAllowed(env, timer.setBy))) return false;
  const db = forumDb(env);
  if (kind === "close") {
    const [result] = await db.batch([
      db.prepare(
        "INSERT INTO thread_locks (post_id, locked_by, reason, locked_at) SELECT ?, ?, ?, ? " +
        `WHERE ${ROOT_EXISTS} ON CONFLICT(post_id) DO NOTHING`,
      ).bind(postId, timer.setBy, SCHEDULED_CLOSE_REASON, now, postId),
      ...postStatements(db, "scheduled_lock", [postId], { decidedBy: Number(timer.setBy), now }, "chained"),
    ]);
    return wroteRow(result);
  }
  // A lock a close timer made can always be lifted by an open timer (so
  // "close in 1 hour, reopen tomorrow" works); a manual lock placed after
  // this timer was set wins.
  const [result] = await db.batch([
    db.prepare("DELETE FROM thread_locks WHERE post_id = ? AND (locked_at <= ? OR reason = ?)")
      .bind(postId, timer.setAt, SCHEDULED_CLOSE_REASON),
    reverseStatements(db, LOCK_SOURCES, "post", postId, "lifted", now),
  ]);
  return wroteRow(result);
}

// runDuePostTimers(env, now) -> { fired, skipped }: one bounded batch of due
// timers. Does nothing (one settings read) while the module is off.
export async function runDuePostTimers(env: Env, now: number = nowSeconds()): Promise<{ fired: number; skipped: number }> {
  const outcome = { fired: 0, skipped: 0 };
  // The timer rows first, by a key range the primary key answers (only the
  // timer rows are read), then the module switch only when something is due:
  // this runs 1,440 times a day. The old substr() test read every site_settings row on every tick.
  const { results = [] } = await forumDb(env).prepare(
    "SELECT key, value FROM site_settings WHERE key >= ? AND key < ? " +
    "AND CASE WHEN json_valid(value) THEN CAST(json_extract(value, '$.at') AS INTEGER) END <= ? " +
    "ORDER BY key LIMIT ?",
  ).bind(POST_TIMER_PREFIX, POST_TIMER_KEY_END, now, TIMER_BATCH).all<TimerRow>();
  if (results.length === 0 || !(await isModuleOn(env, POST_TIMERS_MODULE))) return outcome;
  for (const row of results) {
    const match = /^topic_timer\.([1-9][0-9]{0,14})\.(close|open)$/.exec(row.key);
    const timer = decodeTimer(row.value);
    if (match && timer && isKind(match[2]) && (await fireTimer(env, Number(match[1]), match[2], timer, now))) outcome.fired += 1;
    else outcome.skipped += 1;
    // Only the exact row we read goes: a timer replaced meanwhile stays.
    await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ? AND value = ?").bind(row.key, row.value).run();
  }
  return outcome;
}
