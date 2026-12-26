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

// Watch or mute whole boards (Discourse-parity A18; Discourse's per-category
// notification levels), rebuilt for this forum (no Discourse code). A member
// picks, per board: normal (no row), 'first' (a ping for every new post),
// 'watch' (every new post and every reply, through the thread-subscription
// fan-out and its cap) or 'mute' (no board-level pings from it: board
// watches and follower "new thread" pings skip it). Pings aimed at you
// (direct replies, @mentions, threads you subscribed to) still arrive.
// Muted boards still show in the feed. Every fan-out here only joins in
// while the module is on (callers check isModuleOn), so the owner's switch
// and env kill switches both stop it. Off by default.
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { ACTIVE_BAN_SQL } from "./core/visibility.ts";
import { BOARD_VALUES } from "./boards.ts";
import { mutedKindSql, mutedThreadSql } from "./notifications.ts";

export const BOARD_WATCH_MODULE = "category-notification-levels";
export const BOARD_WATCH_LEVELS = Object.freeze(["watch", "first", "mute"]);
export const BOARD_WATCH_LABEL_PREFIX = "boardwatch:";
export const BOARD_WATCH_FANOUT_CAP = 500;
export const BOARD_WATCH_REPLY_CAP = 100;
const NOTIFICATIONS_PER_USER = 50;
const ROUTE = "/api/board-watch";
const NO_STORE = { "Cache-Control": "no-store" };

export const boardWatchLabel = (board: string): string => BOARD_WATCH_LABEL_PREFIX + board;

export function parseBoard(value: unknown): string {
  const board = String(value ?? "");
  if (!BOARD_VALUES.includes(board)) throw new HttpError(400, "that board doesn't exist.");
  return board;
}

// "normal" (or empty) clears the row; anything else must be a known level.
export function parseLevel(value: unknown): string | null {
  const level = String(value ?? "");
  if (level === "normal" || level === "") return null;
  if (!BOARD_WATCH_LEVELS.includes(level)) throw new HttpError(400, "pick normal, new posts, everything or muted.");
  return level;
}

// "The recipient muted the board this root post is in", for an INSERT…
// SELECT's WHERE. Both arguments are columns; adds no binds.
export function boardMutedSql(recipientExpr: string, rootPostExpr: string): string {
  return "EXISTS (SELECT 1 FROM posts bm_p JOIN board_watches bm ON bm.user_id = " + recipientExpr +
    " AND bm.board = COALESCE(bm_p.board, 'general') AND bm.level = 'mute' WHERE bm_p.id = " + rootPostExpr + ")";
}

const PAIR_SQL = (a: string, b: string): string =>
  "EXISTS (SELECT 1 FROM blocks bk WHERE (bk.blocker_id = " + a + " AND bk.blocked_id = " + b + ") " +
  "OR (bk.blocker_id = " + b + " AND bk.blocked_id = " + a + "))";

// Members watching a board for new posts, earliest first, capped. Binds (4):
// board, then the author id three times (self, then the block pair both ways).
const NEW_POST_WATCHERS_SQL =
  "SELECT w.user_id FROM board_watches w WHERE w.board = ? AND w.level IN ('watch', 'first') AND w.user_id <> ? " +
  "AND NOT " + ACTIVE_BAN_SQL("w.user_id") + " AND NOT " + PAIR_SQL("w.user_id", "?") +
  " AND NOT " + mutedKindSql("w.user_id", "subscription") +
  " ORDER BY w.updated_at ASC, w.user_id ASC LIMIT " + BOARD_WATCH_FANOUT_CAP;

// Binds (9): now, label, the watchers' 4, post id, author id, board. The post must be that author's public root in that board.
const NEW_POST_INSERT_SQL =
  "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) " +
  "SELECT e.user_id, p.id, p.id, ?, ? FROM posts p JOIN (" + NEW_POST_WATCHERS_SQL + ") e " +
  "WHERE p.id = ? AND p.author_id = ? AND p.parent_id IS NULL AND p.visibility = 'public' " +
  "AND COALESCE(p.board, 'general') = ? AND NOT " + ACTIVE_BAN_SQL("p.author_id") +
  " AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = e.user_id AND n.reply_id = p.id)" +
  " AND NOT " + mutedThreadSql("e.user_id", "p.id");

// Keeps each watcher's bell at its 50-row cap. Binds (4): the watchers'.
const NEW_POST_PRUNE_SQL =
  "DELETE FROM notifications WHERE user_id IN (" + NEW_POST_WATCHERS_SQL + ") AND id NOT IN (" +
  "SELECT n2.id FROM notifications n2 WHERE n2.user_id = notifications.user_id ORDER BY n2.id DESC LIMIT " +
  NOTIFICATIONS_PER_USER + ")";

// The new-post pings, for the post-create route (only while the module is on).
export function boardWatchNewPostStatements(
  db: ForumDb, { authorId, postId, board, now }: { authorId: unknown; postId: unknown; board: unknown; now: number },
): ForumStatement[] {
  const author = Number(authorId);
  const slug = typeof board === "string" && BOARD_VALUES.includes(board) ? board : "general";
  return [
    db.prepare(NEW_POST_INSERT_SQL).bind(now, boardWatchLabel(slug), slug, author, author, author, Number(postId), author, slug),
    db.prepare(NEW_POST_PRUNE_SQL).bind(slug, author, author, author),
  ];
}

// Members watching every reply in the board a thread root sits in, earliest
// first, capped; the subscription fan-out merges them in.
export async function boardReplyWatcherIds(db: ForumDb, rootPostId: unknown): Promise<number[]> {
  const { results = [] } = await db.prepare(
    "SELECT w.user_id FROM posts rp JOIN board_watches w ON w.board = COALESCE(rp.board, 'general') AND w.level = 'watch' " +
    "WHERE rp.id = ? AND rp.parent_id IS NULL ORDER BY w.updated_at ASC, w.user_id ASC LIMIT " + BOARD_WATCH_REPLY_CAP,
  ).bind(Number(rootPostId)).all<{ user_id: number }>();
  return results.map((row) => Number(row.user_id));
}

async function readLevels(request: Request, env: Env): Promise<Response> {
  const session = await readSession(request, env).catch(() => null);
  if (!session?.user) return json({ signedIn: false, levels: {} }, 200, NO_STORE);
  const { results = [] } = await forumDb(env).prepare(
    "SELECT board, level FROM board_watches WHERE user_id = ? ORDER BY board",
  ).bind(Number(session.user.id)).all<{ board: string; level: string }>();
  const levels: Record<string, string> = {};
  for (const row of results) if (BOARD_VALUES.includes(row.board)) levels[row.board] = row.level;
  return json({ signedIn: true, levels }, 200, NO_STORE);
}

async function saveLevel(request: Request, env: Env): Promise<Response> {
  const session = await requireUser(request, env);
  const userId = Number(session.user.id);
  await assertNotBanned(env, userId);
  await rateLimit(request, env, "write", "board-watch:" + userId);
  const body = await readJson(request);
  const board = parseBoard(body?.board);
  const level = parseLevel(body?.level);
  if (level === null) {
    await forumDb(env).prepare("DELETE FROM board_watches WHERE user_id = ? AND board = ?").bind(userId, board).run();
  } else {
    await forumDb(env).prepare(
      "INSERT INTO board_watches (user_id, board, level, updated_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(user_id, board) DO UPDATE SET level = excluded.level, updated_at = excluded.updated_at",
    ).bind(userId, board, level, nowSeconds()).run();
  }
  return json({ ok: true, board, level: level ?? "normal" });
}

export async function handleBoardWatchRoutes(request: Request, env: Env, url: URL, path: string, method: string): Promise<Response | null> {
  if (path !== ROUTE) return null;
  if (method === "GET") {
    await rateLimit(request, env, "read");
    return readLevels(request, env);
  }
  if (method === "PUT") return saveLevel(request, env);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
