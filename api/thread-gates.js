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

// What staff can do to the replies under a post: close them, or slow them
// down. Neither holds back staff.
//
//   GET    /api/admin/threads/:id/lock        who locked it, when and why
//   PUT    /api/admin/threads/:id/lock        { reason? }  no new replies
//   DELETE /api/admin/threads/:id/lock
//   PUT    /api/admin/threads/:id/slowmode    { seconds }  a wait between two replies
//   DELETE /api/admin/threads/:id/slowmode
//
// Members see that a post is locked, but never the reason or who did it.
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { isReply } from "./core/post-access.js";
import { isAdminOrOwner } from "./core/roles.js";
import { isRefusedChar } from "./core/text.js";

const MAX_REASON_CHARS = 200;
const SLOW_MODE_SECONDS = Object.freeze([30, 60, 300, 900]);

// ---- for new replies ------------------------------------------------------------

/** For the INSERT of a member's reply; binds the post it hangs under. */
export const UNLOCKED_SQL = "NOT EXISTS (SELECT 1 FROM thread_locks WHERE post_id = ?)";

export async function assertUnlocked(env, user, rootId) {
  if (isAdminOrOwner(user.role)) return;
  if (await db(env).prepare("SELECT 1 FROM thread_locks WHERE post_id = ?").bind(rootId).first()) fail(423, "thread_locked");
}

/**
 * "This member replied under this post too recently", as { sql, binds }, or
 * null for staff. It goes into the reply's own INSERT too, so two replies sent
 * at once can't both get in.
 */
export function tooSoonSql(user, rootId, now) {
  if (isAdminOrOwner(user.role)) return null;
  return {
    sql: "EXISTS (SELECT 1 FROM thread_slowmode s JOIN posts mine ON mine.author_id = ? AND mine.created_at > ? - s.seconds " +
      "LEFT JOIN posts above ON above.id = mine.parent_id WHERE s.post_id = ? AND s.post_id IN (mine.parent_id, above.parent_id))",
    binds: [user.id, now, rootId],
  };
}

export async function assertNotTooSoon(env, user, rootId) {
  const tooSoon = tooSoonSql(user, rootId, nowSeconds());
  if (!tooSoon) return;
  const { hit, seconds } = await db(env).prepare(`SELECT ${tooSoon.sql} AS hit, (SELECT seconds FROM thread_slowmode WHERE post_id = ?) AS seconds`)
    .bind(...tooSoon.binds, rootId).first();
  if (Number(hit) === 1) fail(429, "slow_mode", { headers: { "Retry-After": String(seconds) } });
}

// ---- for staff ------------------------------------------------------------------

function lockReason(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") throw new HttpError(400, "a lock reason has to be text.");
  const characters = [...raw.trim()];
  if (characters.length > MAX_REASON_CHARS) throw new HttpError(400, `a lock reason can be up to ${MAX_REASON_CHARS} characters.`);
  if (characters.some((character) => isRefusedChar(character.codePointAt(0)))) {
    throw new HttpError(400, "a lock reason is one line of plain text.");
  }
  return characters.join("") || null;
}

async function assertIsPost(env, postId, replyMessage) {
  const post = await db(env).prepare("SELECT parent_id FROM posts WHERE id = ?").bind(postId).first();
  if (!post) fail(404, "thread_not_found");
  if (isReply(post)) throw new HttpError(400, replyMessage);
}

const LOCKS_POSTS_ONLY = "only a post can be locked, not a reply.";

async function readLock(env, postId) {
  await assertIsPost(env, postId, LOCKS_POSTS_ONLY);
  const lock = await db(env).prepare(
    "SELECT l.reason, l.locked_at, l.locked_by, u.username FROM thread_locks l LEFT JOIN users u ON u.id = l.locked_by WHERE l.post_id = ?",
  ).bind(postId).first();
  if (!lock) return json({ locked: false, reason: null, lockedBy: null, lockedAt: null });
  return json({
    locked: true,
    reason: lock.reason,
    lockedBy: { id: Number(lock.locked_by), username: lock.username },
    lockedAt: new Date(Number(lock.locked_at) * 1000).toISOString(),
  });
}

async function lock(request, env, postId, staffId) {
  const reason = lockReason((await readJson(request)).reason);
  await assertIsPost(env, postId, LOCKS_POSTS_ONLY);
  // Read again while writing: the post may have been deleted just now.
  const saved = await db(env).prepare(
    "INSERT INTO thread_locks (post_id, locked_by, reason, locked_at) SELECT id, ?, ?, ? FROM posts WHERE id = ? AND parent_id IS NULL " +
      "ON CONFLICT(post_id) DO UPDATE SET locked_by = excluded.locked_by, reason = excluded.reason, locked_at = excluded.locked_at",
  ).bind(staffId, reason, nowSeconds(), postId).run();
  if (!wroteRow(saved)) fail(404, "thread_not_found");
  return json({ ok: true, locked: true });
}

async function unlock(request, env, postId) {
  const gone = await db(env).prepare("DELETE FROM thread_locks WHERE post_id = ?").bind(postId).run();
  if (!wroteRow(gone)) throw new HttpError(409, "this post isn't locked.");
  return json({ ok: true, locked: false });
}

async function slowDown(request, env, postId, staffId) {
  const { seconds } = await readJson(request);
  if (!SLOW_MODE_SECONDS.includes(seconds)) throw new HttpError(400, "pick 30 seconds, 1 minute, 5 minutes or 15 minutes.");
  await assertIsPost(env, postId, "only a post can have slow mode, not a reply.");
  await db(env).prepare(
    "INSERT INTO thread_slowmode (post_id, seconds, set_by, set_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(post_id) DO UPDATE SET seconds = excluded.seconds, set_by = excluded.set_by, set_at = excluded.set_at",
  ).bind(postId, seconds, staffId, nowSeconds()).run();
  return json({ ok: true, slowModeSeconds: seconds });
}

async function stopSlowMode(request, env, postId) {
  const gone = await db(env).prepare("DELETE FROM thread_slowmode WHERE post_id = ?").bind(postId).run();
  if (!wroteRow(gone)) throw new HttpError(409, "slow mode isn't on for this post.");
  return json({ ok: true, slowModeSeconds: null });
}

const CHANGES = Object.freeze({
  lock: { PUT: lock, DELETE: unlock },
  slowmode: { PUT: slowDown, DELETE: stopSlowMode },
});

export async function handleThreadGateRoutes(request, env, url, path, method) {
  const match = /^\/api\/admin\/threads\/([0-9]{1,15})\/(lock|slowmode)$/.exec(path);
  if (!match) return null;
  const postId = Number(match[1]);
  if (match[2] === "lock" && method === "GET") {
    await requireStaff(request, env, false);
    return readLock(env, postId);
  }
  const change = CHANGES[match[2]][method] ?? fail(405, "method_not_supported");
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", String(user.id));
  return change(request, env, postId, user.id);
}
