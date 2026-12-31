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

// Post timers (module topic-timers): staff lock or unlock a post at a set
// time, with the same thread_locks rows the lock button writes.
//
//   GET    /api/post-timers?post=1                    { timers: [{ kind, at }] }
//   GET    /api/admin/post-timers?post=1              with who set each (staff)
//   PUT    /api/admin/post-timers?post=1&kind=close   { at }
//   DELETE /api/admin/post-timers?post=1&kind=close
//
// A timer is a site_settings row, "topic_timer.<post>.<close|open>" = { at,
// setBy, setAt } in seconds. The minute cron runs the due ones. It asks again
// whether whoever set it is still staff, a close never replaces a lock, and an
// open leaves a lock alone that somebody placed by hand after setting it.
import { readSession, requireStaff } from "./core/auth.js";
import { db, nowSeconds, parsedRow, rows, saveSettingRow, wroteRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { isReply, sentPostId, viewablePost } from "./core/post-access.js";
import { ROLE_ADMIN_DB, ROLE_OWNER_DB } from "./core/roles.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { startStaffWrite } from "./core/writers.js";

const PREFIX = "topic_timer.";
const KINDS = Object.freeze(["close", "open"]);
const SOONEST_SECONDS = 60;
const LATEST_SECONDS = 366 * 24 * 60 * 60;
// Two statements each, and a run may use 50 on the free plan.
const TIMERS_PER_RUN = 15;
const LOCK_REASON = "scheduled close (post timer)";

/** The timers that are due. ?1 is now, in seconds. */
export const DUE_TIMERS_SQL =
  `FROM site_settings WHERE key >= '${PREFIX}' AND key < 'topic_timer/' ` +
  "AND CASE WHEN json_valid(value) THEN CAST(json_extract(value, '$.at') AS INTEGER) END <= ?1";

const timerKey = (postId, kind) => `${PREFIX}${postId}.${kind}`;
const toIso = (seconds) => new Date(seconds * 1000).toISOString();

function readTimer({ key, value }) {
  const [, postId, kind] = /^topic_timer\.([1-9][0-9]{0,14})\.(close|open)$/.exec(key) ?? [];
  const { at, setBy, setAt } = parsedRow(value);
  const valid = kind && [at, setBy, setAt].every((number) => Number.isSafeInteger(number)) && at > 0 && setBy > 0;
  return valid ? { postId: Number(postId), kind, at, setBy, setAt } : null;
}

async function timersOf(env, postId) {
  const stored = await rows(db(env).prepare("SELECT key, value FROM site_settings WHERE key IN (?, ?)")
    .bind(...KINDS.map((kind) => timerKey(postId, kind))));
  return stored.map(readTimer).filter(Boolean).sort((a, b) => a.at - b.at || a.kind.localeCompare(b.kind));
}

async function readForEveryone(request, env, url) {
  await rateLimit(request, env, "read");
  const postId = sentPostId(url.searchParams.get("post"));
  const post = await viewablePost(env, postId, (await readSession(request, env))?.user ?? null);
  const timers = post && !isReply(post) ? await timersOf(env, postId) : [];
  return json({ timers: timers.map(({ kind, at }) => ({ kind, at: toIso(at) })) });
}

async function readForStaff(request, env, url) {
  await requireStaff(request, env, false);
  const timers = await timersOf(env, sentPostId(url.searchParams.get("post")));
  return json({ timers: timers.map(({ kind, at, setBy }) => ({ kind, at: toIso(at), setBy })) });
}

function readTime(raw, now) {
  const isSeconds = typeof raw === "number" || (typeof raw === "string" && /^[0-9]{9,11}$/.test(raw));
  const at = Math.floor(isSeconds ? Number(raw) : Date.parse(String(raw ?? "")) / 1000);
  if (!Number.isSafeInteger(at)) throw new HttpError(400, "pick a date and time.");
  if (at < now + SOONEST_SECONDS) throw new HttpError(400, "pick a time at least a minute from now.");
  if (at > now + LATEST_SECONDS) throw new HttpError(400, "pick a time within a year.");
  return at;
}

async function startChange(request, env, url) {
  const user = await startStaffWrite(request, env, "post-timers:");
  const postId = sentPostId(url.searchParams.get("post"));
  const kind = url.searchParams.get("kind");
  if (!KINDS.includes(kind)) throw new HttpError(400, "a timer either closes or opens a post.");
  return { user, postId, kind };
}

async function save(request, env, url) {
  const { user, postId, kind } = await startChange(request, env, url);
  const post = await db(env).prepare("SELECT parent_id FROM posts WHERE id = ?").bind(postId).first() ?? fail(404, "thread_not_found");
  if (isReply(post)) throw new HttpError(400, "only a post can have a timer, not a reply.");
  const now = nowSeconds();
  const at = readTime((await readJson(request)).at, now);
  await saveSettingRow(db(env), timerKey(postId, kind), JSON.stringify({ at, setBy: user.id, setAt: now }), now).run();
  return json({ ok: true, timer: { kind, at: toIso(at) } });
}

async function cancel(request, env, url) {
  const { postId, kind } = await startChange(request, env, url);
  await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(timerKey(postId, kind)).run();
  return json({ ok: true });
}

const ROUTES = Object.freeze({
  "/api/post-timers": { GET: readForEveryone },
  "/api/admin/post-timers": { GET: readForStaff, PUT: save, DELETE: cancel },
});

export function handlePostTimerRoutes(request, env, url, path, method) {
  if (!Object.hasOwn(ROUTES, path)) return null;
  return (ROUTES[path][method] ?? fail(405, "method_not_supported"))(request, env, url);
}

// ---- the minute cron ------------------------------------------------------------

/** The statement that does what a timer says, if it's still allowed and still the same timer. */
function fire(database, { key, value }, { postId, kind, setBy, setAt }, now) {
  const stillCounts = "EXISTS (SELECT 1 FROM site_settings WHERE key = ? AND value = ?) AND EXISTS (SELECT 1 FROM users u WHERE u.id = ? " +
    `AND u.role IN ('${ROLE_OWNER_DB}', '${ROLE_ADMIN_DB}') AND NOT ${ACTIVE_BAN_SQL("u.id")})`;
  if (kind === "close") {
    return database.prepare(
      "INSERT INTO thread_locks (post_id, locked_by, reason, locked_at) SELECT p.id, ?, ?, ? FROM posts p " +
        `WHERE p.id = ? AND p.parent_id IS NULL AND ${stillCounts} ON CONFLICT(post_id) DO NOTHING`,
    ).bind(setBy, LOCK_REASON, now, postId, key, value, setBy);
  }
  // A lock made by a timer always opens, so "close tonight, open tomorrow" works.
  return database.prepare(`DELETE FROM thread_locks WHERE post_id = ? AND (locked_at <= ? OR reason = ?) AND ${stillCounts}`)
    .bind(postId, setAt, LOCK_REASON, key, value, setBy);
}

/** Runs the timers that are due and says how many locked or unlocked something. */
export async function runDueTimers(env, now = nowSeconds()) {
  const database = db(env);
  const due = await rows(database.prepare(
    `SELECT key, value ${DUE_TIMERS_SQL} ` +
      // Oldest first, so of two on one post the later one has the last word.
      "ORDER BY CAST(json_extract(value, '$.at') AS INTEGER), key LIMIT ?2",
  ).bind(now, TIMERS_PER_RUN));
  // The switch is only read when something is due: most minutes nothing is.
  if (due.length === 0 || !(await isModuleOn(env, "topic-timers"))) return 0;
  const firing = due.map((row) => ({ row, timer: readTimer(row) })).filter(({ timer }) => timer);
  const results = await database.batch([
    ...firing.map(({ row, timer }) => fire(database, row, timer, now)),
    // Only the exact rows read above: a timer set again meanwhile stays.
    ...due.map(({ key, value }) => database.prepare("DELETE FROM site_settings WHERE key = ? AND value = ?").bind(key, value)),
  ]);
  return results.slice(0, firing.length).filter(wroteRow).length;
}
