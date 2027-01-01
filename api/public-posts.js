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
import { blockBinds, hiddenAuthors, openReplySql, replyCounts } from "./core/post-cards.js";
import { canViewPost } from "./core/visibility.js";
import { newestPackedEntries, packedRepliesBelow, packedReplyCount, packedRoots } from "./packed/lists.js";
import { packedPost } from "./packed/read.js";
import { hasPackedForums, isPackedPostId } from "./packed/store.js";
import { byActivity, listedPosts } from "./posts-feed.js";

const ROW_SQL = "SELECT p.id AS id, p.author_id, p.parent_id, p.body, p.visibility, p.board, p.created_at AS created_at, p.edited_at, p.last_activity_at, " +
  "u.username AS author_username FROM posts p";
const AUTHOR_SQL = " JOIN users u ON u.id = p.author_id ";

const postRow = (env, id) => db(env).prepare(`${ROW_SQL}${AUTHOR_SQL}WHERE p.id = ? LIMIT 1`).bind(id).first();

/** The post's row if this viewer (null: a guest) may see it, else null. The viewer may still be on their way. */
export async function openRow(env, id, viewerSoon) {
  const [viewer, row] = await Promise.all([viewerSoon, postRow(env, id)]);
  return await canViewPost(env, row, viewer) ? row : packedPost(env, id, viewer);
}

/** A list with the threads of an old forum that are still packed in it (api/packed/). */
async function withPacked(env, viewer, found, { scope, limit, order }) {
  if (!(await hasPackedForums(env))) return found;
  const packed = await packedRoots(env, { scope, after: null, limit, hidden: (await hiddenAuthors(env, viewer)).all });
  return [...found, ...packed].sort(order).slice(0, limit);
}

/**
 * A guest's list, latest activity first. The index is named because SQLite
 * otherwise sorts every post on the forum to show these few.
 */
export async function latestRoots(env, board, limit) {
  const index = board ? "idx_posts_root_board_activity" : "idx_posts_root_activity";
  const wanted = listedPosts(null);
  const found = await rows(db(env).prepare(
    `${ROW_SQL} INDEXED BY ${index}${AUTHOR_SQL}WHERE ${wanted.sql}${board ? " AND p.board = ?" : ""} ` +
      "ORDER BY p.last_activity_at DESC, p.id DESC LIMIT ?",
  ).bind(...wanted.binds, ...(board ? [board] : []), limit));
  return withPacked(env, null, found, { scope: board ? `board:${board}` : "all", limit, order: byActivity });
}

/** The ids of a guest's list, latest activity first. */
export async function listedRootIds(env, limit) {
  const wanted = listedPosts(null);
  const [awake, packed] = await Promise.all([
    rows(db(env).prepare(`SELECT p.id AS id, p.last_activity_at AS at FROM posts p INDEXED BY idx_posts_root_activity WHERE ${wanted.sql} ORDER BY p.last_activity_at DESC, p.id DESC LIMIT ?`).bind(...wanted.binds, limit)),
    // One that woke up, or doesn't show, may still be in this list. The page itself knows.
    newestPackedEntries(env, limit),
  ]);
  const found = [...awake.map(({ id, at }) => ({ id: Number(id), at: Number(at) })), ...packed].sort((a, b) => b.at - a.at || b.id - a.id);
  return [...new Set(found.map(({ id }) => id))].slice(0, limit);
}

/**
 * Newest first by id, on one board or with a word (in lower case) in them if
 * asked. A guest's list minus the viewer's blocks: staff see no unlisted posts.
 * Packed threads aren't looked through for a word here: that takes a search index.
 */
export async function newestRoots(env, viewer, { board = null, word = null, limit }) {
  const wanted = listedPosts(null);
  const extra = [...(board ? [["p.board = ?", board]] : []), ...(word ? [["instr(lower(p.body), ?) > 0", word]] : [])];
  const found = await rows(db(env).prepare(
    `${ROW_SQL}${AUTHOR_SQL}WHERE ${wanted.sql}${viewerBlockFilterSql(viewer, "p.author_id")}${extra.map(([sql]) => " AND " + sql).join("")} ORDER BY p.id DESC LIMIT ?`,
  ).bind(...wanted.binds, ...blockBinds(viewer), ...extra.map(([, value]) => value), limit));
  if (word) return found;
  return withPacked(env, viewer, found, { scope: board ? `new:board:${board}` : "new:all", limit, order: (a, b) => Number(b.id) - Number(a.id) });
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
export async function openReplies(env, viewer, postId, limit) {
  const { sql, binds } = repliesBelow(ROW_SQL + AUTHOR_SQL, viewer, postId);
  const found = await rows(db(env).prepare(`${sql} ORDER BY created_at, id LIMIT ?`).bind(...binds, limit));
  const packed = await packedBelow(env, viewer, postId, limit);
  return packed.length ? [...found, ...packed].sort((a, b) => a.created_at - b.created_at || a.id - b.id).slice(0, limit) : found;
}

const packedBelow = async (env, viewer, postId, limit) =>
  (await isPackedPostId(env, postId) ? packedRepliesBelow(env, postId, limit, (await hiddenAuthors(env, viewer)).all) : []);

const asCard = (row) => ({ id: Number(row.id), author: { id: Number(row.author_id) } });

/** Map of post id to how many replies this viewer could read. For posts, not replies. */
export async function replyCountsOf(env, viewer, roots) {
  const isCounted = (row) => row.replyCount !== undefined;
  const counts = await replyCounts(env, viewer, roots.filter((row) => !isCounted(row)).map(asCard));
  for (const row of roots.filter(isCounted)) counts.set(Number(row.id), row.replyCount);
  return counts;
}

/** How many replies this viewer could read under one post or reply. Only posts have kept totals. */
export async function replyCountOf(env, viewer, row) {
  const id = Number(row.id);
  if (row.parent_id === null) {
    const packed = await isPackedPostId(env, id) ? await packedReplyCount(env, id, (await hiddenAuthors(env, viewer)).all) : null;
    return packed ?? (await replyCountsOf(env, viewer, [row])).get(id) ?? 0;
  }
  const { sql, binds } = repliesBelow("SELECT p.id FROM posts p", viewer, id);
  const live = Number((await db(env).prepare(`SELECT COUNT(*) AS n FROM (${sql})`).bind(...binds).first()).n);
  return live + (await packedBelow(env, viewer, id, Infinity)).length;
}
