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

// Moving a post to another board (module move-board), and how the quiet boards
// are doing. Staff only.
//
//   GET  /api/admin/move-board   { moves, since, boards }
//   POST /api/admin/move-board   { postId, board, reason? }
//
// The replies go along, the author hears about it, and the move is noted in
// mod_staff_events with the board the post was first made on.
import { requireStaff } from "./core/auth.js";
import { BOARDS, GENERAL_BOARD, boardNamed, isStaffOnlyBoard } from "./core/boards.js";
import { db, nowSeconds, parsedRow, rows } from "./core/db.js";
import { HttpError, json, readJson } from "./core/http.js";
import { isPostId } from "./core/post-access.js";
import { staffReason } from "./core/text.js";
import { startStaffWrite } from "./core/writers.js";
import { updateSearchIndex } from "./search-index.js";

const HISTORY = 20;
const MOST_POSTS_COUNTED = 5000;
// What the boards held on 2026-12-17 at 17:00 UTC; new posts count from there.
const SINCE = 1797526800;
const BASELINE = Object.freeze({ general: 459, "game-dev": 0, showcase: 1, help: 0, suggestions: 9, updates: 7, polls: 1 });

// Move events of whole posts (moved replies are 'move' too, but name no post).
const POST_MOVES = "action = 'move' AND json_valid(before_json) AND json_valid(after_json) AND json_type(after_json, '$.postId') = 'integer'";
const FIRST_BOARD_SQL = `SELECT json_extract(after_json, '$.postId') AS post_id, json_extract(before_json, '$.board') AS board, MIN(id) FROM mod_staff_events WHERE ${POST_MOVES}`;

/** Where a post was made: the board its first move took it from. */
async function firstBoard(env, post) {
  const first = await db(env).prepare(`${FIRST_BOARD_SQL} AND json_extract(after_json, '$.postId') = ?`).bind(post.id).first();
  return typeof first?.board === "string" && first.board ? first.board : post.board;
}

/**
 * The whole move in one batch. Every statement checks that the post is still
 * on the board it was read from, and the post itself moves last, so when two
 * admins move it at once only one of them moves, notes or announces anything.
 */
async function movePost(env, post, to, { staffId, reason }) {
  const now = nowSeconds();
  const from = post.board;
  const original = await firstBoard(env, post);
  const still = `EXISTS (SELECT 1 FROM posts WHERE id = ? AND parent_id IS NULL AND COALESCE(board, '${GENERAL_BOARD}') = ?)`;
  const guard = [post.id, from];
  const [noted] = await db(env).batch([
    db(env).prepare(
      "INSERT INTO mod_staff_events (actor_id, action, reason, before_json, after_json, created_at) " +
        `SELECT ?, 'move', ?, ?, ?, ? WHERE ${still} RETURNING id`,
    ).bind(staffId, reason, JSON.stringify({ postId: post.id, board: from }), JSON.stringify({ postId: post.id, board: to, original }), now, ...guard),
    db(env).prepare(
      "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) " +
        `SELECT p.author_id, p.id, p.id, ?, ? FROM posts p WHERE p.id = ? AND p.author_id <> ? AND ${still}`,
    ).bind(now, "move:board:" + to, post.id, staffId, ...guard),
    db(env).prepare(
      `UPDATE posts SET board = ? WHERE (parent_id = ? OR parent_id IN (SELECT id FROM posts WHERE parent_id = ?)) AND ${still}`,
    ).bind(to, post.id, post.id, ...guard),
    db(env).prepare(`UPDATE posts SET board = ? WHERE id = ? AND parent_id IS NULL AND COALESCE(board, '${GENERAL_BOARD}') = ?`).bind(to, ...guard),
    db(env).prepare("UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1"),
  ]);
  if (!noted.results?.length) throw new HttpError(409, "that post moved while you were looking. reload and try again.");
}

async function move(request, env, ctx) {
  const user = await startStaffWrite(request, env, "move-board:");
  const sent = await readJson(request);
  if (!isPostId(sent.postId)) throw new HttpError(400, "send the post to move.");
  if (!boardNamed(sent.board)) throw new HttpError(400, "that board isn't available.");
  if (isStaffOnlyBoard(sent.board)) throw new HttpError(400, "posts can't be moved into admin-only boards.");
  const post = await db(env).prepare(
    `SELECT id, COALESCE(board, '${GENERAL_BOARD}') AS board FROM posts WHERE id = ? AND parent_id IS NULL AND staged_at IS NULL`,
  ).bind(sent.postId).first();
  if (!post) throw new HttpError(404, "couldn't find that post.");
  if (post.board === sent.board) throw new HttpError(409, "it's already on that board.");
  await movePost(env, post, sent.board, { staffId: user.id, reason: staffReason(sent.reason) });
  updateSearchIndex(env, request, ctx, [post.id]);
  return json({ ok: true, postId: post.id, from: post.board, to: sent.board });
}

function readMove({ id, before_json: before, after_json: after, username, created_at: at }) {
  const to = parsedRow(after);
  return { id, postId: Number(to.postId), from: String(parsedRow(before).board ?? ""), to: String(to.board ?? ""), actor: username, at };
}

// A post counts for the board it was made on, so moving posts around never
// makes a quiet board look busier. Authors are counted too: five posts from
// five people beat fifteen from one.
const SCORES_SQL =
  `WITH moved AS (${FIRST_BOARD_SQL} GROUP BY 1), roots AS (` +
    `SELECT p.id, p.author_id, COALESCE(m.board, p.board, '${GENERAL_BOARD}') AS board FROM posts p LEFT JOIN moved m ON m.post_id = p.id ` +
    "WHERE p.parent_id IS NULL AND p.staged_at IS NULL AND p.visibility = 'public' AND p.created_at >= ? " +
    `ORDER BY p.created_at DESC, p.id DESC LIMIT ${MOST_POSTS_COUNTED}) ` +
  "SELECT r.board, COUNT(*) AS posts, COUNT(DISTINCT r.author_id) AS authors, " +
    "SUM((SELECT COUNT(*) FROM posts c WHERE c.parent_id = r.id AND c.visibility = 'public')) AS replies FROM roots r GROUP BY r.board";

async function readScores(env) {
  const scores = new Map((await rows(db(env).prepare(SCORES_SQL).bind(SINCE))).map((row) => [row.board, row]));
  const count = (board, name) => Number(scores.get(board)?.[name] ?? 0);
  return Object.keys(BOARDS).map((board) => ({
    board, newPosts: count(board, "posts"), authors: count(board, "authors"), replies: count(board, "replies"), baseline: BASELINE[board] ?? 0,
  }));
}

async function list(request, env) {
  await requireStaff(request, env, false);
  const moves = await rows(db(env).prepare(
    "SELECT e.id, e.before_json, e.after_json, e.created_at, u.username FROM mod_staff_events e LEFT JOIN users u ON u.id = e.actor_id " +
      "WHERE e.action = 'move' AND json_valid(e.after_json) AND json_type(e.after_json, '$.board') = 'text' ORDER BY e.id DESC LIMIT ?",
  ).bind(HISTORY));
  return json({ moves: moves.map(readMove), since: SINCE, boards: await readScores(env) });
}

export function handleMoveBoardRoutes(request, env, url, path, method, ctx) {
  if (path !== "/api/admin/move-board") return null;
  if (method === "GET") return list(request, env);
  if (method === "POST") return move(request, env, ctx);
  throw new HttpError(405, "that doesn't work here.");
}
