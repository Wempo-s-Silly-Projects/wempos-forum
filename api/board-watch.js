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

// Watching or muting a whole board (module category-notification-levels).
//
//   first   a ping for every new post
//   watch   the same, plus every reply
//   mute    no pings for new posts there, not even from people you follow
//
// Pings meant for you (replies to you, mentions, posts you follow) still come,
// and a muted board still shows in the feed. No row means normal.
//
//   GET /api/board-watch                   { signedIn, levels: { board: level } }
//   PUT /api/board-watch  { board, level }
import { assertNotBanned, readSession, requireUser } from "./core/auth.js";
import { blockPairSql } from "./core/blocks.js";
import { BOARDS } from "./core/boards.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { mutedKindSql } from "./notifications.js";

export const BOARD_WATCH_MODULE = "category-notification-levels";
const LEVELS = Object.freeze(["watch", "first", "mute"]);
const NORMAL = "normal";
const MOST_PINGS = 500;
const NO_STORE = Object.freeze({ "Cache-Control": "no-store" });

/** The browser translates this. */
export const boardWatchLabel = (board) => `boardwatch:${board}`;

/** Who hears about a new post on this board, for pingMany. */
export const newPostWatchers = (board, authorId) => ({
  sql: "SELECT w.user_id FROM board_watches w JOIN (SELECT ? AS id) author WHERE w.board = ? AND w.level IN ('watch', 'first') " +
    `AND w.user_id <> author.id AND NOT ${ACTIVE_BAN_SQL("w.user_id")} AND NOT ${blockPairSql("w.user_id", "author.id")} ` +
    `AND NOT ${mutedKindSql("w.user_id", "subscription")} ORDER BY w.updated_at, w.user_id LIMIT ${MOST_PINGS}`,
  binds: [Number(authorId), board],
});

async function readLevels(request, env) {
  const { user } = (await readSession(request, env)) ?? {};
  if (!user) return json({ signedIn: false, levels: {} }, 200, NO_STORE);
  const found = await rows(db(env).prepare("SELECT board, level FROM board_watches WHERE user_id = ? ORDER BY board").bind(user.id));
  const levels = Object.fromEntries(found.filter(({ board }) => Object.hasOwn(BOARDS, board)).map(({ board, level }) => [board, level]));
  return json({ signedIn: true, levels }, 200, NO_STORE);
}

async function saveLevel(request, env) {
  const { user } = await requireUser(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", `board-watch:${user.id}`);
  const body = await readJson(request);
  const board = String(body.board ?? "");
  if (!Object.hasOwn(BOARDS, board)) throw new HttpError(400, "that board doesn't exist.");
  const level = String(body.level ?? "") || NORMAL;
  if (level !== NORMAL && !LEVELS.includes(level)) throw new HttpError(400, "pick normal, new posts, everything or muted.");
  const database = db(env);
  await (level === NORMAL
    ? database.prepare("DELETE FROM board_watches WHERE user_id = ? AND board = ?").bind(user.id, board)
    : database.prepare("INSERT INTO board_watches (user_id, board, level, updated_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(user_id, board) DO UPDATE SET level = excluded.level, updated_at = excluded.updated_at").bind(user.id, board, level, nowSeconds())
  ).run();
  return json({ ok: true, board, level });
}

export async function handleBoardWatchRoutes(request, env, url, path, method) {
  if (path !== "/api/board-watch") return null;
  if (method === "PUT") return saveLevel(request, env);
  if (method !== "GET") fail(405, "method_not_supported");
  await rateLimit(request, env, "read");
  return readLevels(request, env);
}
