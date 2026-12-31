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

// The profile's summary section: GET /api/user-summary/<username>.
// Everyone gets the same public face, staff and the member too: public posts
// only (the whole chain), no banned authors, nothing unlisted. So a number
// never hints at a hidden post. Likes are counts; who liked whom is never
// sent. The "user-summary" module (off by default) 404s the path.
import { db } from "./core/db.js";
import { HttpError, json, rateLimit } from "./core/http.js";
import { unlistedFilterSql } from "./core/post-flags.js";
import { memberNameFrom, readGatedMember, viewerOrGuest } from "./core/profile-gate.js";
import { isStaffViewer } from "./core/roles.js";
import { ACTIVE_BAN_SQL, VIEWABLE_POST_BINDS, publicChainSql, viewablePostSql } from "./core/visibility.js";

const PREFIX = "/api/user-summary/";
export const SUMMARY_TOP_LIMIT = 5;

/** The root id of a post at any depth (replies go two deep), over a posts alias. */
export const rootIdSql = (alias) =>
  `COALESCE((SELECT pr.parent_id FROM posts pr WHERE pr.id = ${alias}.parent_id), ${alias}.parent_id, ${alias}.id)`;

/** "Anyone could open this post and it isn't unlisted", over a posts alias. Only a root can be unlisted, and the chain ends there. */
export const publicFaceSql = (alias) => publicChainSql(alias, (level) => unlistedFilterSql(level + ".id"));

/** How many other members liked a post, over a posts alias. Like every like count, without banned members' likes. */
export const likesOfSql = (alias) =>
  `(SELECT COUNT(*) FROM reactions lr WHERE lr.post_id = ${alias}.id AND lr.value = 'like' AND lr.user_id <> ${alias}.author_id ` +
    `AND NOT ${ACTIVE_BAN_SQL("lr.user_id")})`;

const FACE = publicFaceSql("p");

const countPostsSql = (parent) =>
  `(SELECT COUNT(*) FROM posts p WHERE p.author_id = ?1 AND p.parent_id IS ${parent} AND ${FACE})`;

/**
 * Reactions r with their posts p, read from the member's side: what somebody
 * got from their own posts, what they gave from their own reactions. Left to
 * itself SQLite reads every post to find what one member gave.
 */
export const likesFrom = (whose) =>
  (whose === "r.user_id" ? "reactions r CROSS JOIN posts p ON p.id = r.post_id" : "posts p CROSS JOIN reactions r ON r.post_id = p.id");

const countLikesSql = (whose) =>
  `(SELECT COUNT(*) FROM ${likesFrom(whose)} WHERE ${whose} = ?1 ` +
    `AND r.value = 'like' AND r.user_id <> p.author_id AND NOT ${ACTIVE_BAN_SQL("r.user_id")} AND ${FACE})`;

const STATS_SQL =
  `SELECT ${countPostsSql("NULL")} AS posts, ${countPostsSql("NOT NULL")} AS replies, ` +
    `${countLikesSql("p.author_id")} AS likesReceived, ${countLikesSql("r.user_id")} AS likesGiven`;

// The listed posts also have to open for this reader: not one inside a thread
// by someone they have a block with. The totals stay the same for everyone.
const openToSql = (viewer) => (viewer?.id && !isStaffViewer(viewer) ? ` AND ${viewablePostSql("p.id")}` : "");
const openToBinds = (viewer) => (openToSql(viewer) ? Array(VIEWABLE_POST_BINDS).fill(viewer.id) : []);

const topSql = (parent, viewer) =>
  `SELECT * FROM (SELECT p.id, ${rootIdSql("p")} AS root_id, p.body, p.board, p.created_at, ${likesOfSql("p")} AS likes ` +
    `FROM posts p WHERE p.author_id = ? AND p.parent_id IS ${parent} AND ${FACE}${openToSql(viewer)}) ` +
    `WHERE likes > 0 ORDER BY likes DESC, id DESC LIMIT ${SUMMARY_TOP_LIMIT}`;

const BOARDS_SQL =
  `SELECT COALESCE(p.board, 'general') AS board, COUNT(*) AS n FROM posts p WHERE p.author_id = ? AND ${FACE} ` +
    `GROUP BY COALESCE(p.board, 'general') ORDER BY n DESC, board ASC LIMIT ${SUMMARY_TOP_LIMIT}`;

const toItem = (row) => ({
  id: Number(row.id), rootId: Number(row.root_id), body: String(row.body ?? ""), board: row.board || "general",
  createdAt: new Date(Number(row.created_at) * 1000).toISOString(), likes: Number(row.likes),
});

async function readUserSummary(env, username, viewer) {
  const { member, closed } = await readGatedMember(env, username, viewer);
  const id = Number(member.id);
  if (closed) return { available: false, id, username: member.username };
  const [stats, posts, replies, boards] = (await db(env).batch(
    [[STATS_SQL], [topSql("NULL", viewer), openToBinds(viewer)], [topSql("NOT NULL", viewer), openToBinds(viewer)], [BOARDS_SQL]]
      .map(([sql, binds = []]) => db(env).prepare(sql).bind(id, ...binds)),
  )).map((result) => result.results ?? []);
  const count = (name) => Number(stats[0]?.[name] ?? 0);
  return {
    available: true, id, username: member.username,
    stats: { posts: count("posts"), replies: count("replies"), likesReceived: count("likesReceived"), likesGiven: count("likesGiven") },
    topPosts: posts.map(toItem),
    topReplies: replies.map(toItem),
    topBoards: boards.map((row) => ({ board: String(row.board), count: Number(row.n) })),
  };
}

export async function handleUserSummaryRoutes(request, env, url, path, method) {
  if (!path.startsWith(PREFIX)) return null;
  if (method !== "GET") throw new HttpError(405, "that doesn't work here.");
  await rateLimit(request, env, "read");
  const summary = await readUserSummary(env, memberNameFrom(path, PREFIX), await viewerOrGuest(request, env));
  return json(summary, 200, { "Cache-Control": "no-store" });
}
