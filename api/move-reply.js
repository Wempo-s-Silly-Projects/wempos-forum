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

// Moving a reply, with the replies under it, to another public post (module
// move-posts). Staff only.
//
//   POST /api/admin/move-reply   { replyId, rootId, reason? }
//
// Both have to be out in the open, with nobody holding them. Who wrote it and when never change. If it
// was the old post's answer, it isn't anymore.
import { GENERAL_BOARD } from "./core/boards.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { openAndUnheldSql } from "./core/holds.js";
import { HttpError, json, readJson } from "./core/http.js";
import { isPostId } from "./core/post-access.js";
import { staffReason } from "./core/text.js";
import { startStaffWrite } from "./core/writers.js";
import { updateSearchIndex } from "./search-index.js";
import { forgetMovedAnswer } from "./solved.js";

const TARGET_SQL = `SELECT t.id, COALESCE(t.board, '${GENERAL_BOARD}') AS board FROM posts t WHERE t.id = ? AND t.parent_id IS NULL AND t.staged_at IS NULL AND ${openAndUnheldSql("t")}`;

/**
 * One batch. Every statement checks that the reply is still where it was read
 * and the target still takes replies; the reply itself moves after the rest,
 * so of two admins moving it at once only one does anything.
 */
async function moveReply(env, reply, target, { staffId, reason }) {
  const now = nowSeconds();
  const still = `EXISTS (SELECT 1 FROM posts r WHERE r.id = ? AND r.parent_id = ? AND ${openAndUnheldSql("r")}) AND EXISTS (${TARGET_SQL})`;
  const guard = [reply.id, reply.parent_id, target.id];
  const before = JSON.stringify({ replyId: reply.id, parentId: reply.parent_id, rootId: reply.root_id });
  const after = JSON.stringify({ replyId: reply.id, parentId: target.id, rootId: target.id });
  const [noted] = await db(env).batch([
    db(env).prepare(
      "INSERT INTO mod_staff_events (actor_id, action, reason, before_json, after_json, created_at) " +
        `SELECT ?, 'move', ?, ?, ?, ? WHERE ${still} RETURNING id`,
    ).bind(staffId, reason, before, after, now, ...guard),
    db(env).prepare(`UPDATE posts SET board = ? WHERE parent_id = ? AND ${still}`).bind(target.board, reply.id, ...guard),
    db(env).prepare(`UPDATE posts SET last_activity_at = ? WHERE id = ? AND ${still}`).bind(now, target.id, ...guard),
    db(env).prepare(`UPDATE posts SET parent_id = ?, board = ? WHERE id = ? AND ${still}`).bind(target.id, target.board, reply.id, ...guard),
    forgetMovedAnswer(db(env), reply.id),
  ]);
  if (!noted.results?.length) throw new HttpError(409, "that reply moved while you were looking. reload and try again.");
}

export async function handleMoveReplyRoutes(request, env, url, path, method, ctx) {
  if (path !== "/api/admin/move-reply") return null;
  if (method !== "POST") throw new HttpError(405, "that doesn't work here.");
  const user = await startStaffWrite(request, env, "move:");
  const { replyId, rootId, reason } = await readJson(request);
  if (!isPostId(replyId) || !isPostId(rootId)) throw new HttpError(400, "send a reply id and the post to move it under.");
  const reply = await db(env).prepare(
    "SELECT r.id, r.parent_id, COALESCE(p.parent_id, p.id) AS root_id FROM posts r JOIN posts p ON p.id = r.parent_id " +
      `WHERE r.id = ? AND r.staged_at IS NULL AND ${openAndUnheldSql("r")}`,
  ).bind(replyId).first();
  if (!reply) throw new HttpError(404, "couldn't find that reply.");
  if (reply.root_id === rootId) throw new HttpError(409, "that reply is already in that post.");
  const target = await db(env).prepare(TARGET_SQL).bind(rootId).first();
  if (!target) throw new HttpError(404, "couldn't find a public post to move it under.");
  await moveReply(env, reply, target, { staffId: user.id, reason: staffReason(reason) });
  // Whether the replies under it may be read depends on where they hang now.
  const under = await rows(db(env).prepare("SELECT id FROM posts WHERE parent_id = ?").bind(replyId));
  updateSearchIndex(env, request, ctx, [replyId, ...under.map(({ id }) => id)]);
  return json({ ok: true, replyId, rootId });
}
