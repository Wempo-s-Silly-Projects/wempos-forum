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

// Move a post to another board (quiet boards, 12-17). Lots of posts that
// belong in help & bugs or show & tell sit in general chatter; an admin can
// re-home one so people browsing the right board find it. Staff only, always
// on (our own tool, not a Discourse-parity module):
//   POST /api/admin/move-board { postId, board, reason? } -> { ok, postId, from, to }
//   GET  /api/admin/move-board                       -> { moves: [{ id, postId, from, to, actor, at }],
//                                                        since, boards: [{ board, newPosts, authors, replies, baseline }] }
// Only the board changes. The post keeps its id, author, timestamps, replies
// (the whole reply tree follows it), reactions, attachments, bookmarks and
// notifications, all of which hang off post ids. Members' posts never go
// into the staff-only boards (updates, polls). The author gets a friendly
// bell ("moved your post to <board> so people looking there can find it more
// easily! 💚"); the move is logged to mod_staff_events (who, what, when) and
// the GET lists the latest ones for the desk. The guest edge cache is bumped
// by hand: its triggers (0116) don't watch the board column.
import { wroteRow } from "./core/write-result.ts";
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { BOARD_VALUES, isStaffOnlyBoard } from "./boards.ts";
import { syncSearchPosts } from "./search-index.ts";

export const MOVE_BOARD_PATH = "/api/admin/move-board";
export const MOVE_BOARD_LABEL_PREFIX = "move:board:";
export const MOVE_BOARD_HISTORY = 20;
// Quiet-boards scoreboard (batch 4). Success is NEW topics per board after the
// Dec 17 prod export, not totals, so the GET counts public root posts created
// since then and sends the export's per-board topic totals alongside for
// history. Aggregates only. Runs only when an admin opens the desk page.
export const QUIET_BOARDS_SINCE = 1797526800; // 2026-12-17 17:00 UTC, when the baseline export was taken
export const QUIET_BOARDS_BASELINE: Readonly<Record<string, number>> = Object.freeze({
  general: 459, "game-dev": 0, showcase: 1, help: 0, suggestions: 9, updates: 7, polls: 1,
});

const isId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 1;

// The root and every reply under it, however deep (replies carry the root's board).
const TREE_SQL = "WITH RECURSIVE tree(id) AS (SELECT ? UNION ALL SELECT p.id FROM posts p JOIN tree ON p.parent_id = tree.id) SELECT id FROM tree";

export async function handleMoveBoardRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname !== MOVE_BOARD_PATH) return null;
  if (request.method === "GET") return listMoves(request, env);
  if (request.method !== "POST") throw new HttpError(405, "that doesn't work here.");
  return moveBoard(request, env);
}

async function moveBoard(request: Request, env: Env): Promise<Response> {
  const session = await requireStaff(request, env);
  const me = Number(session.user.id);
  await assertNotBanned(env, me);
  await rateLimit(request, env, "write", "move-board:" + me);
  const body = ((await readJson(request)) ?? {}) as { postId?: unknown; board?: unknown; reason?: unknown };
  if (!isId(body.postId)) throw new HttpError(400, "send the post to move.");
  const to = typeof body.board === "string" && BOARD_VALUES.includes(body.board) ? body.board : null;
  if (!to) throw new HttpError(400, "that board isn't available.");
  if (isStaffOnlyBoard(to)) throw new HttpError(400, "posts can't be moved into admin-only boards.");
  const reason = typeof body.reason === "string" ? body.reason.normalize("NFC").trim().substring(0, 500) : "";
  const db = forumDb(env);
  const post = await db.prepare(
    "SELECT id, board, author_id FROM posts WHERE id = ? AND parent_id IS NULL AND staged_at IS NULL LIMIT 1",
  ).bind(body.postId).first<{ id: number; board: string | null; author_id: number | null }>();
  if (!post) throw new HttpError(404, "couldn't find that post.");
  const from = post.board || "general";
  if (from === to) throw new HttpError(409, "it's already on that board.");
  // Where the post was first made: the `from` of its earliest move, else now's.
  const first = await db.prepare(
    "SELECT json_extract(before_json, '$.board') AS board FROM mod_staff_events WHERE action = 'move' " +
    "AND json_valid(after_json) AND json_extract(after_json, '$.postId') = ? ORDER BY id LIMIT 1",
  ).bind(post.id).first<{ board: string | null }>();
  const original = typeof first?.board === "string" && first.board ? first.board : from;
  const now = nowSeconds();
  const [moved] = await db.batch([
    // The root first, guarded on the board we read, so two admins can't both
    // move it; then its replies, only if the root really is on `to` now (a
    // single guarded UPDATE would stop matching rows once the root flipped).
    db.prepare("UPDATE posts SET board = ? WHERE id = ? AND parent_id IS NULL AND COALESCE(board, 'general') = ?")
      .bind(to, post.id, from),
    db.prepare("UPDATE posts SET board = ? WHERE id IN (" + TREE_SQL + ") AND id <> ? AND EXISTS " +
      "(SELECT 1 FROM posts WHERE id = ? AND board = ?)").bind(to, post.id, post.id, post.id, to),
    db.prepare("UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1"),
  ]);
  if (!wroteRow(moved)) throw new HttpError(409, "that post moved while you were looking. reload and try again.");
  const writes = [
    db.prepare(
      "INSERT INTO mod_staff_events (actor_id, action, reason, before_json, after_json, created_at) VALUES (?, 'move', ?, ?, ?, ?)",
    ).bind(me, reason || null, JSON.stringify({ postId: post.id, board: from }), JSON.stringify({ postId: post.id, board: to, original }), now),
  ];
  // The author's bell; nothing for your own post.
  if (post.author_id !== null && Number(post.author_id) !== me) {
    writes.push(db.prepare(
      "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) VALUES (?, ?, ?, ?, ?)",
    ).bind(post.author_id, post.id, post.id, now, MOVE_BOARD_LABEL_PREFIX + to));
  }
  await db.batch(writes);
  void syncSearchPosts(env, request, [post.id]);
  return json({ ok: true, postId: post.id, from, to });
}

async function listMoves(request: Request, env: Env): Promise<Response> {
  await requireStaff(request, env, false);
  const rows = await forumDb(env).prepare(
    "SELECT e.id, e.before_json, e.after_json, e.created_at, u.username FROM mod_staff_events e " +
    "LEFT JOIN users u ON u.id = e.actor_id WHERE e.action = 'move' AND json_valid(e.after_json) " +
    "AND json_type(e.after_json, '$.board') = 'text' ORDER BY e.id DESC LIMIT ?",
  ).bind(MOVE_BOARD_HISTORY).all<{ id: number; before_json: string; after_json: string; created_at: number; username: string | null }>();
  const moves = (rows.results ?? []).map((row) => {
    const before = JSON.parse(row.before_json) as { board?: string };
    const after = JSON.parse(row.after_json) as { postId?: number; board?: string };
    return { id: row.id, postId: Number(after.postId), from: String(before.board ?? ""), to: String(after.board ?? ""), actor: row.username, at: row.created_at };
  });
  // Each new topic counts on the board it was POSTED in (the `from` of its
  // first move, else its board now), so admin moves never make a quiet board
  // look busier. Plus distinct authors and public replies under those topics:
  // five posts from five people beat fifteen from one.
  const counts = await forumDb(env).prepare(
    "WITH roots AS (SELECT p.id, p.author_id, COALESCE((SELECT json_extract(e.before_json, '$.board') FROM mod_staff_events e " +
    "WHERE e.action = 'move' AND json_valid(e.after_json) AND json_extract(e.after_json, '$.postId') = p.id ORDER BY e.id LIMIT 1), " +
    "p.board, 'general') AS board FROM posts p WHERE p.parent_id IS NULL AND p.staged_at IS NULL AND p.visibility = 'public' " +
    "AND p.created_at >= ? LIMIT 5000) " +
    "SELECT r.board, COUNT(*) AS n, COUNT(DISTINCT r.author_id) AS authors, " +
    "(SELECT COUNT(*) FROM posts c WHERE c.visibility = 'public' AND c.parent_id IN (SELECT id FROM roots x WHERE x.board = r.board)) AS replies " +
    "FROM roots r GROUP BY r.board LIMIT 50",
  ).bind(QUIET_BOARDS_SINCE).all<{ board: string; n: number; authors: number; replies: number }>();
  const fresh = new Map((counts.results ?? []).map((row) => [row.board, row]));
  const boards = BOARD_VALUES.map((board) => {
    const row = fresh.get(board);
    return { board, newPosts: Number(row?.n) || 0, authors: Number(row?.authors) || 0, replies: Number(row?.replies) || 0, baseline: QUIET_BOARDS_BASELINE[board] ?? 0 };
  });
  return json({ moves, since: QUIET_BOARDS_SINCE, boards });
}
