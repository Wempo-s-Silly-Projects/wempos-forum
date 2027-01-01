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

// Posts and replies the way robots read them: the markdown pages, the feeds,
// the sitemap and the /mcp tools. Every row here passes the same visibility
// rules as the site's own lists.
import { viewerBlockFilterSql } from "./core/blocks.js";
import { db, rows } from "./core/db.js";
import { blockBinds, openReplySql, replyCounts } from "./core/post-cards.js";
import { listedPosts } from "./posts-feed.js";

const ROW_SQL = "SELECT p.id AS id, p.author_id, p.parent_id, p.body, p.visibility, p.board, p.created_at AS created_at, p.edited_at, " +
  "u.username AS author_username FROM posts p";
const AUTHOR_SQL = " JOIN users u ON u.id = p.author_id ";

/** The post's row whoever asks: check canViewPost before showing any of it. */
export const postRow = (env, id) => db(env).prepare(`${ROW_SQL}${AUTHOR_SQL}WHERE p.id = ? LIMIT 1`).bind(id).first();

/**
 * A guest's list, latest activity first. The index is named because SQLite
 * otherwise sorts every post on the forum to show these few.
 */
export function latestRoots(env, board, limit) {
  const index = board ? "idx_posts_root_board_activity" : "idx_posts_root_activity";
  const wanted = listedPosts(null);
  return rows(db(env).prepare(
    `${ROW_SQL} INDEXED BY ${index}${AUTHOR_SQL}WHERE ${wanted.sql}${board ? " AND p.board = ?" : ""} ` +
      "ORDER BY p.last_activity_at DESC, p.id DESC LIMIT ?",
  ).bind(...wanted.binds, ...(board ? [board] : []), limit));
}

/** The ids of a guest's list, latest activity first. */
export async function listedRootIds(env, limit) {
  const wanted = listedPosts(null);
  const found = await rows(db(env).prepare(`SELECT p.id AS id FROM posts p INDEXED BY idx_posts_root_activity WHERE ${wanted.sql} ORDER BY p.last_activity_at DESC, p.id DESC LIMIT ?`).bind(...wanted.binds, limit));
  return found.map(({ id }) => Number(id));
}

/**
 * Newest first by id, on one board or with a word (in lower case) in them if
 * asked. A guest's list minus the viewer's blocks: staff see no unlisted posts.
 */
export function newestRoots(env, viewer, { board = null, word = null, limit }) {
  const wanted = listedPosts(null);
  const extra = [...(board ? [["p.board = ?", board]] : []), ...(word ? [["instr(lower(p.body), ?) > 0", word]] : [])];
  return rows(db(env).prepare(
    `${ROW_SQL}${AUTHOR_SQL}WHERE ${wanted.sql}${viewerBlockFilterSql(viewer, "p.author_id")}${extra.map(([sql]) => " AND " + sql).join("")} ORDER BY p.id DESC LIMIT ?`,
  ).bind(...wanted.binds, ...blockBinds(viewer), ...extra.map(([, value]) => value), limit));
}

/**
 * The replies to a post and the replies to those. Two halves instead of one
 * OR: an OR over both tables reads every post there is.
 */
function repliesBelow(select, viewer, postId) {
  const reply = openReplySql("p", viewer);
  const blocks = blockBinds(viewer);
  return {
    sql: `${select} WHERE p.parent_id = ? AND ${reply} UNION ALL ${select} JOIN posts above ON above.id = p.parent_id ` +
      `WHERE above.parent_id = ? AND ${openReplySql("above", viewer)} AND ${reply}`,
    binds: [postId, ...blocks, postId, ...blocks, ...blocks],
  };
}

/** Those replies, oldest first. The post itself has to be checked before. */
export function openReplies(env, viewer, postId, limit) {
  const { sql, binds } = repliesBelow(ROW_SQL + AUTHOR_SQL, viewer, postId);
  return rows(db(env).prepare(`${sql} ORDER BY created_at, id LIMIT ?`).bind(...binds, limit));
}

const asCard = (row) => ({ id: Number(row.id), author: { id: Number(row.author_id) } });

/** Map of post id to how many replies this viewer could read. For posts, not replies. */
export const replyCountsOf = (env, viewer, roots) => replyCounts(env, viewer, roots.map(asCard));

/** How many replies this viewer could read under one post or reply. Only posts have kept totals. */
export async function replyCountOf(env, viewer, row) {
  if (row.parent_id === null) return (await replyCountsOf(env, viewer, [row])).get(Number(row.id)) ?? 0;
  const { sql, binds } = repliesBelow("SELECT p.id FROM posts p", viewer, Number(row.id));
  return Number((await db(env).prepare(`SELECT COUNT(*) AS n FROM (${sql})`).bind(...binds).first()).n);
}
