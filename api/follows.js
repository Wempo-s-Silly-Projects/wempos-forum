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

// Following members. Follows are private: nobody else's follows, followers
// or counts are ever served. A member you can't follow — missing, banned, or
// across a block — gives the same 404.
import { assertNotBanned, requireSignedInRead, requireUser } from "./core/auth.js";
import { blockPairSql } from "./core/blocks.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, json, rateLimit } from "./core/http.js";
import { isStaffViewer } from "./core/roles.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { mutedBoardSql, mutedKindSql } from "./notifications.js";

export const FOLLOW_FANOUT_CAP = 500;
export const FOLLOWING_MAX = 200;

export const newPostLabel = (username) => "New thread from " + username;

const notFound = () => new HttpError(404, "couldn't find that member.");
const tooMany = () => new HttpError(400, `you can follow up to ${FOLLOWING_MAX} members.`);

// ---- the bell for a new post ------------------------------------------------

/**
 * One author's followers who hear about a new post, earliest first, for
 * pingMany. With `boardMutesFor` (a post id), those who muted its board don't.
 */
export const newPostFollowers = (authorId, boardMutesFor = null) => ({
  sql: "SELECT f.follower_id AS user_id FROM user_follows f JOIN (SELECT ? AS id) post WHERE f.followee_id = ? " +
    `AND f.follower_id <> f.followee_id AND NOT ${ACTIVE_BAN_SQL("f.follower_id")} AND NOT ${blockPairSql("f.follower_id", "f.followee_id")} ` +
    `AND NOT ${mutedKindSql("f.follower_id", "follow_thread")} AND NOT ${mutedBoardSql("f.follower_id", "post.id")} ` +
    `ORDER BY f.created_at, f.follower_id LIMIT ${FOLLOW_FANOUT_CAP}`,
  binds: [boardMutesFor === null ? null : Number(boardMutesFor), Number(authorId)],
});

/** A new block ends the pair's follows, both ways. */
export const unfollowPairStatement = (database, a, b) => database.prepare(
  "DELETE FROM user_follows WHERE (follower_id = ?1 AND followee_id = ?2) OR (follower_id = ?2 AND followee_id = ?1)",
).bind(Number(a), Number(b));

// ---- routes -----------------------------------------------------------------

// Resolves the target and the viewer's relation to it in ONE query, so a name
// that isn't a member and one the viewer can't follow (banned, or a block
// between the two) do the same work and throw the same 404.
async function resolveTarget(env, encodedName, viewerId) {
  let username;
  try {
    username = decodeURIComponent(encodedName);
  } catch {
    throw notFound();
  }
  const row = await db(env).prepare(
    `SELECT u.id, ${ACTIVE_BAN_SQL("u.id")} AS banned, ${blockPairSql("u.id", "?2")} AS blocked, ` +
      "EXISTS (SELECT 1 FROM user_follows f WHERE f.follower_id = ?2 AND f.followee_id = u.id) AS following " +
      "FROM users u WHERE u.username_key = ?1 LIMIT 1",
  ).bind(username.toLowerCase(), viewerId).first();
  if (!row) throw notFound();
  return { id: Number(row.id), banned: Boolean(row.banned), blocked: Boolean(row.blocked), following: Boolean(row.following) };
}

const isFollowing = async (env, followerId, followeeId) => Boolean(await db(env).prepare(
  "SELECT 1 FROM user_follows WHERE follower_id = ? AND followee_id = ? LIMIT 1",
).bind(followerId, followeeId).first());

async function follow(env, userId, target) {
  if (target.id === userId) throw new HttpError(400, "you can't follow yourself, silly.");
  if (target.banned || target.blocked) throw notFound();
  if (target.following) return json({ following: true });
  // The cap is in the INSERT, so two requests at once can't slip past it.
  const saved = await db(env).prepare(
    "INSERT INTO user_follows (follower_id, followee_id, created_at) SELECT ?1, ?2, ?3 " +
      `WHERE (SELECT COUNT(*) FROM user_follows WHERE follower_id = ?1) < ${FOLLOWING_MAX} ON CONFLICT DO NOTHING`,
  ).bind(userId, target.id, nowSeconds()).run();
  if (!wroteRow(saved) && !(await isFollowing(env, userId, target.id))) throw tooMany();
  return json({ following: true });
}

async function readFollow(request, env, name) {
  const { user } = await requireSignedInRead(request, env);
  const target = await resolveTarget(env, name, Number(user.id));
  const others = !isStaffViewer(user) && target.id !== Number(user.id);
  if (others && target.blocked) throw notFound();
  return json({ following: target.following });
}

async function changeFollow(request, env, name, method) {
  const { user } = await requireUser(request, env);
  const userId = Number(user.id);
  await assertNotBanned(env, userId);
  await rateLimit(request, env, "write", String(userId));
  const target = await resolveTarget(env, name, userId);
  if (method === "POST") return follow(env, userId, target);
  await db(env).prepare("DELETE FROM user_follows WHERE follower_id = ? AND followee_id = ?").bind(userId, target.id).run();
  return json({ following: false });
}

// Newest first. Banned and blocked members drop at read time, so an unban or
// unblock brings them back.
async function listFollowing(request, env) {
  const { user } = await requireSignedInRead(request, env);
  const found = await rows(db(env).prepare(
    "SELECT u.id, u.username, f.created_at FROM user_follows f JOIN users u ON u.id = f.followee_id " +
      `WHERE f.follower_id = ? AND NOT ${ACTIVE_BAN_SQL("u.id")} AND NOT ${blockPairSql("f.follower_id", "u.id")} ` +
      `ORDER BY f.created_at DESC, u.id DESC LIMIT ${FOLLOWING_MAX}`,
  ).bind(user.id));
  return json({
    following: found.map((row) => ({
      id: Number(row.id), username: row.username, followedAt: new Date(Number(row.created_at) * 1000).toISOString(),
    })),
  });
}

/** GET, POST and DELETE /api/users/:name/follow; GET /api/me/following. */
export function handleFollowRoutes(request, env, url, path, method) {
  const list = path === "/api/me/following";
  const match = list ? null : path.match(/^\/api\/users\/([^/]+)\/follow$/);
  if (!list && !match) return null;
  if (method === "GET") return list ? listFollowing(request, env) : readFollow(request, env, match[1]);
  if (list || (method !== "POST" && method !== "DELETE")) throw new HttpError(405, "that method isn't supported.");
  return changeFollow(request, env, match[1], method);
}
