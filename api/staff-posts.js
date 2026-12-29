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

// What the desk does with posts themselves: looking at what is hidden, hiding
// several at once, bringing them back, and the plain pin.
//
//   GET  /api/admin/hidden                       the newest 100 hidden posts, and those of banned members
//   GET  /api/admin/users/:id/recent-posts       a member's newest 10, hidden ones too
//   POST /api/admin/users/:id/hide-recent        { count }  their newest public posts, 50 at most
//   POST /api/admin/bulk-hide                    { ids, reason? }  (module bulk-actions)
//   POST /api/admin/posts/unhide                 { ids, release?, reason? }
//   POST /api/admin/threads/:id/pin | unpin
//
// Restoring lets go of your own hold on a post. Somebody else's is let go only
// when it was ticked (`release`, the ids of holds) and with a reason, which is
// logged. The post shows again once nobody holds it (core/holds.js).
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { hidePublicPosts, liveHolds, mayRelease, releaseHold, settleActivity, showUnheldPosts, thesePosts } from "./core/holds.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { forgetPinStatements } from "./core/pins.js";
import { isPostId, isReply, postIdFrom } from "./core/post-access.js";
import { ROLE_MEMBER_DB, ROLE_OWNER_DB, publicRole } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { startStaffWrite } from "./core/writers.js";
import { updateSearchIndex } from "./search-index.js";
import { forgetHiddenAnswer } from "./solved.js";

const PEEK_LIMIT = 10;
const HIDDEN_LIMIT = 100;
const MOST_POSTS = 50;
const MAX_REASON = 500;
const GENERAL_BOARD = "general";
const ROOT_ID = "COALESCE((SELECT above.parent_id FROM posts above WHERE above.id = p.parent_id), p.parent_id, p.id) AS root_id";

const deskPost = (row) => ({
  id: Number(row.id), body: row.body, board: row.board || GENERAL_BOARD, createdAt: isoTime(row.created_at), threadId: Number(row.root_id),
});

// ---- looking ------------------------------------------------------------------------

async function hidden(request, env) {
  await requireStaff(request, env, false);
  const posts = await rows(db(env).prepare(
    `SELECT p.id, p.body, p.visibility, p.board, p.created_at, p.staged_at, p.author_id, u.username, ${ROOT_ID}, ` +
      "b.id AS ban_id, b.reason AS ban_reason, b.expires_at AS ban_expires_at, (SELECT a.reason FROM automod_actions a WHERE a.action = 'hide' " +
      "AND a.target_type = 'post' AND a.target_id = p.id ORDER BY a.id DESC LIMIT 1) AS automod_reason " +
      // The 100 posts are picked first, so names and bans are only read for those.
      "FROM (SELECT * FROM posts WHERE visibility <> 'public' OR author_id IN (SELECT user_id FROM bans WHERE revoked_at IS NULL " +
      `AND (expires_at IS NULL OR expires_at > CAST(strftime('%s','now') AS INTEGER))) ORDER BY created_at DESC LIMIT ${HIDDEN_LIMIT}) p ` +
      "JOIN users u ON u.id = p.author_id LEFT JOIN bans b ON b.id = (SELECT id FROM bans WHERE user_id = p.author_id AND revoked_at IS NULL " +
      "AND (expires_at IS NULL OR expires_at > CAST(strftime('%s','now') AS INTEGER)) LIMIT 1) ORDER BY p.created_at DESC",
  ));
  return json({
    hidden: posts.map((row) => ({
      ...deskPost(row),
      visibility: row.visibility,
      // Its author is still adding pictures; there is nothing to restore.
      staged: row.staged_at !== null,
      author: { id: Number(row.author_id), username: row.username },
      banReason: row.ban_reason || null,
      autoModReason: (row.visibility === "hidden" && row.automod_reason) || null,
      banExpiresAt: isoTime(row.ban_expires_at),
    })),
  });
}

async function requireMember(env, idText) {
  const member = await db(env).prepare("SELECT id, username, role FROM users WHERE id = ?").bind(Number(idText)).first();
  return member ? { id: Number(member.id), username: member.username, role: member.role } : fail(404, "member_not_found");
}

async function peek(request, env, ctx, idText) {
  await requireStaff(request, env, false);
  const member = await requireMember(env, idText);
  const [posts, counts] = await Promise.all([
    rows(db(env).prepare(
      `SELECT p.id, p.body, p.visibility, p.board, p.created_at, ${ROOT_ID} FROM posts p WHERE p.author_id = ? ORDER BY p.created_at DESC, p.id DESC LIMIT ${PEEK_LIMIT}`,
    ).bind(member.id)),
    db(env).prepare(
      `SELECT (SELECT COUNT(*) FROM posts WHERE author_id = u.id AND visibility = 'public') AS public_posts, ${ACTIVE_BAN_SQL("u.id")} AS banned FROM users u WHERE u.id = ?`,
    ).bind(member.id).first(),
  ]);
  return json({
    member: { ...member, role: publicRole(member.role) },
    posts: posts.map((row) => ({ ...deskPost(row), hidden: row.visibility !== "public" })),
    publicCount: Number(counts?.public_posts) || 0,
    activeBan: Number(counts?.banned) === 1,
  });
}

// ---- hiding -------------------------------------------------------------------------

// Hides those that are still public. `log` runs right behind the hide. Returns
// the ids it hid, in the order they were asked for.
async function hideAll(database, ids, staffId, now, log = []) {
  const hide = hidePublicPosts(database, ids, staffId, now);
  const results = await database.batch([...hide, ...log, settleActivity(database, thesePosts(ids))]);
  const hiddenNow = new Set(results[hide.length - 1].results.map((row) => Number(row.id)));
  if (!hiddenNow.size) throw new HttpError(409, "another admin already hid those posts.");
  return ids.filter((id) => hiddenNow.has(id));
}

async function hideRecent(request, env, ctx, idText) {
  const staff = await startStaffWrite(request, env, "");
  const member = await requireMember(env, idText);
  if (member.role === ROLE_OWNER_DB || member.id === staff.id) throw new HttpError(403, "that account's posts can't be hidden here.");
  if (member.role !== ROLE_MEMBER_DB && staff.role !== "owner") throw new HttpError(403, "only the owner can hide an admin's posts.");
  const { count } = await readJson(request);
  if (!Number.isInteger(count) || count < 1 || count > MOST_POSTS) throw new HttpError(400, `Choose between 1 and ${MOST_POSTS} posts.`);
  const database = db(env);
  const picked = await rows(database.prepare("SELECT id FROM posts WHERE author_id = ? AND visibility = 'public' ORDER BY created_at DESC, id DESC LIMIT ?").bind(member.id, count));
  if (!picked.length) throw new HttpError(409, "this member has no public posts left to hide.");
  const postIds = await hideAll(database, picked.map((row) => Number(row.id)), staff.id, nowSeconds());
  updateSearchIndex(env, request, ctx, postIds);
  return json({ ok: true, hidden: postIds.length, postIds });
}

const isIdList = (value) => Array.isArray(value) && value.length <= MOST_POSTS && value.every(isPostId);

function idsIn({ ids }, message) {
  if (!isIdList(ids) || !ids.length) throw new HttpError(400, message);
  return [...new Set(ids)];
}

const optionalReason = (value) => (typeof value === "string" ? value.normalize("NFC").trim().slice(0, MAX_REASON) : "");

async function bulkHide(request, env, ctx) {
  const staff = await startStaffWrite(request, env, "bulk:");
  const body = await readJson(request);
  const ids = idsIn(body, `send between 1 and ${MOST_POSTS} post ids.`);
  const database = db(env);
  // Posts by admins and the owner are left alone, and so are hidden ones.
  const eligible = await rows(database.prepare(
    "SELECT p.id FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id IN (SELECT value FROM json_each(?)) " +
      `AND p.visibility = 'public' AND p.staged_at IS NULL AND u.role = '${ROLE_MEMBER_DB}'`,
  ).bind(JSON.stringify(ids)));
  if (!eligible.length) throw new HttpError(409, "none of those posts can be hidden here.");
  const picked = eligible.map((row) => Number(row.id));
  const now = nowSeconds();
  const postIds = await hideAll(database, picked, staff.id, now, [
    database.prepare("INSERT INTO mod_staff_events (actor_id, action, reason, before_json, after_json, created_at) SELECT ?, 'bulk_hide', ?, ?, ?, ? WHERE changes() > 0")
      .bind(staff.id, optionalReason(body.reason) || null, JSON.stringify({ asked: ids.length }), JSON.stringify({ postIds: picked }), now),
  ]);
  updateSearchIndex(env, request, ctx, postIds);
  return json({ ok: true, hidden: postIds.length, postIds, skipped: ids.length - postIds.length });
}

// ---- bringing back ------------------------------------------------------------------

function releaseStatements(database, { postId, hold }, { staffId, reason, ticked }, now) {
  const { id, holderKind, holderId } = hold;
  const before = { postId, hold: { id, holderKind, holderId }, released: false };
  const after = { postId, hold: { id }, released: true };
  return [
    releaseHold(database, id, staffId, ticked ? reason : "restore", now),
    database.prepare("INSERT INTO mod_case_events (actor_id, actor_kind, action, reason, before_json, after_json, created_at) VALUES (?, 'staff', 'restore', ?, ?, ?, ?)")
      .bind(staffId, ticked ? reason : null, JSON.stringify(before), JSON.stringify(after), now),
  ];
}

async function unhide(request, env, ctx) {
  const staff = await startStaffWrite(request, env, "");
  const body = await readJson(request);
  const ids = idsIn(body, `Send between 1 and ${MOST_POSTS} post ids.`);
  const { release = [] } = body;
  if (!isIdList(release)) throw new HttpError(400, "pick the holds to release.");
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, MAX_REASON) : "";
  if (release.length && !reason) throw new HttpError(400, "give a reason for releasing someone else's hold.");
  const database = db(env);
  const now = nowSeconds();
  const holds = (await liveHolds(database, thesePosts(ids))).map((held) => {
    const own = held.hold.holderKind === "staff" && held.hold.holderId === staff.id;
    const ticked = release.includes(held.hold.id);
    return { ...held, ticked, letGo: (own || ticked) && mayRelease(held, staff) };
  });
  const stillHeld = ids
    .map((postId) => ({ postId, holds: holds.filter((held) => held.postId === postId && !held.letGo).map(({ hold }) => hold) }))
    .filter((post) => post.holds.length);
  const results = await database.batch([
    ...holds.filter(({ letGo }) => letGo).flatMap((held) => releaseStatements(database, held, { staffId: staff.id, reason, ticked: held.ticked }, now)),
    ...ids.map((id) => forgetHiddenAnswer(database, id)),
    showUnheldPosts(database, thesePosts(ids)),
  ]);
  const restored = results.at(-1).results?.length ?? 0;
  if (!restored && stillHeld.length) {
    return json({ error: "Someone else still holds that content. Tick their holds and give a reason to release them.", stillHeld }, 409);
  }
  if (!restored) throw new HttpError(409, "nothing there is waiting to be restored.");
  updateSearchIndex(env, request, ctx, ids);
  return json({ ok: true, restored, stillHeld });
}

// ---- pinning ------------------------------------------------------------------------

const setPin = (pinned) => async (request, env, ctx, idText) => {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", String(user.id));
  const postId = postIdFrom(idText, "thread_not_found");
  const find = async () => await db(env).prepare("SELECT parent_id, pinned_at FROM posts WHERE id = ?").bind(postId).first() ?? fail(404, "thread_not_found");
  const post = await find();
  if (isReply(post)) throw new HttpError(400, "only a post can be pinned, not a reply.");
  const [changed] = await db(env).batch([
    pinned
      ? db(env).prepare("UPDATE posts SET pinned_at = ? WHERE id = ? AND pinned_at IS NULL").bind(nowSeconds(), postId)
      : db(env).prepare("UPDATE posts SET pinned_at = NULL WHERE id = ? AND pinned_at IS NOT NULL").bind(postId),
    // A later pin starts without this one's end date and "not for me"s.
    ...(pinned ? [] : forgetPinStatements(env, postId)),
  ]);
  if (!wroteRow(changed)) {
    // Gone in the meantime, or it was like that already.
    await find();
    throw new HttpError(409, pinned ? "this post is already pinned." : "this post isn't pinned.");
  }
  return json({ ok: true, pinned });
};

export const handleStaffPostRoutes = routesFrom([
  { path: /^\/api\/admin\/hidden$/, GET: hidden },
  { path: /^\/api\/admin\/users\/(\d{1,15})\/recent-posts$/, GET: peek },
  { path: /^\/api\/admin\/users\/(\d{1,15})\/hide-recent$/, POST: hideRecent },
  { path: /^\/api\/admin\/bulk-hide$/, POST: bulkHide, strict: "that doesn't work here." },
  { path: /^\/api\/admin\/posts\/unhide$/, POST: unhide },
  { path: /^\/api\/admin\/threads\/(\d+)\/pin$/, POST: setPin(true) },
  { path: /^\/api\/admin\/threads\/(\d+)\/unpin$/, POST: setPin(false) },
]);
