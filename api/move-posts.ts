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

// Move replies (Discourse-parity A10; Discourse's move/split replies, rebuilt
// with no Discourse code). Module move-posts, off by default, admin/owner
// only. Moves ONE reply (with its own child replies) under a different
// PUBLIC root post:
//   POST /api/admin/move-reply  { replyId, rootId, reason? } -> { ok, replyId, rootId }
// Deliberately NOT here: changing a post's author or timestamp (history
// integrity). The source must be a reply and the target a public, published
// root post that is not the thread it already sits in (a root can never sit
// inside a reply's subtree, so no loops). Publish gate (api/publish-gate.ts):
// both ends must be readable by a guest right now — the reply, its parent and
// its root public, by unbanned authors and free of live mod holds, and the
// same for the target root — so a move never lifts a reply out of a hidden,
// held or banned-author thread. The reply and its children take the
// target's board, the target root's last_activity_at is bumped, a solved mark
// pointing at the moved reply is cleared, the search index is resynced, and
// the move is logged to mod_staff_events with before/after parents.
import { wroteRow } from "./core/write-result.ts";
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { SOLVED_PREFIX } from "./solved.ts";
import { syncSearchPosts } from "./search-index.ts";
import { guestViewableUnheldSql } from "./publish-gate.ts";

export const MOVE_MODULE = "move-posts";
export const MOVE_PATH = "/api/admin/move-reply";

const isId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 1;

export async function handleMoveRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname !== MOVE_PATH) return null;
  if (request.method !== "POST") throw new HttpError(405, "that doesn't work here.");
  const session = await requireStaff(request, env);
  const me = Number(session.user.id);
  await assertNotBanned(env, me);
  await rateLimit(request, env, "write", "move:" + me);
  const body = ((await readJson(request)) ?? {}) as { replyId?: unknown; rootId?: unknown; reason?: unknown };
  if (!isId(body.replyId) || !isId(body.rootId)) throw new HttpError(400, "send a reply id and the post to move it under.");
  const reason = typeof body.reason === "string" ? body.reason.normalize("NFC").trim().substring(0, 500) : "";
  const db = forumDb(env);
  const reply = await db.prepare(
    "SELECT r.id, r.parent_id, p.parent_id AS grand_id FROM posts r JOIN posts p ON p.id = r.parent_id " +
    "WHERE r.id = ? AND r.parent_id IS NOT NULL AND r.staged_at IS NULL AND " + guestViewableUnheldSql("r") + " LIMIT 1",
  ).bind(body.replyId).first<{ id: number; parent_id: number; grand_id: number | null }>();
  if (!reply) throw new HttpError(404, "couldn't find that reply.");
  const currentRoot = reply.grand_id === null ? Number(reply.parent_id) : Number(reply.grand_id);
  if (currentRoot === body.rootId) throw new HttpError(409, "that reply is already in that post.");
  const target = await db.prepare(
    "SELECT t.id, t.board FROM posts t WHERE t.id = ? AND t.parent_id IS NULL AND t.staged_at IS NULL AND " +
    guestViewableUnheldSql("t") + " LIMIT 1",
  ).bind(body.rootId).first<{ id: number; board: string }>();
  if (!target) throw new HttpError(404, "couldn't find a public post to move it under.");
  const now = nowSeconds();
  const [moved] = await db.batch([
    // Guarded on the parent we read, so two admins can't both move it.
    db.prepare("UPDATE posts SET parent_id = ?, board = ? WHERE id = ? AND parent_id = ?")
      .bind(target.id, target.board, reply.id, reply.parent_id),
    db.prepare("UPDATE posts SET board = ? WHERE parent_id = ? AND EXISTS (SELECT 1 FROM posts WHERE id = ? AND parent_id = ?)")
      .bind(target.board, reply.id, reply.id, target.id),
    db.prepare("UPDATE posts SET last_activity_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM posts WHERE id = ? AND parent_id = ?)")
      .bind(now, target.id, reply.id, target.id),
    db.prepare(
      "DELETE FROM site_settings WHERE substr(key, 1, ?) = ? AND " +
      "CASE WHEN json_valid(value) THEN CAST(json_extract(value, '$.answer') AS INTEGER) END = ? " +
      "AND EXISTS (SELECT 1 FROM posts WHERE id = ? AND parent_id = ?)",
    ).bind(SOLVED_PREFIX.length, SOLVED_PREFIX, reply.id, reply.id, target.id),
  ]);
  if (!wroteRow(moved)) throw new HttpError(409, "that reply moved while you were looking. reload and try again.");
  await db.prepare(
    "INSERT INTO mod_staff_events (actor_id, action, reason, before_json, after_json, created_at) VALUES (?, 'move', ?, ?, ?, ?)",
  ).bind(me, reason || null, JSON.stringify({ replyId: reply.id, parentId: Number(reply.parent_id), rootId: currentRoot }),
    JSON.stringify({ replyId: reply.id, parentId: target.id, rootId: target.id }), now).run();
  void syncSearchPosts(env, request, [reply.id]);
  return json({ ok: true, replyId: reply.id, rootId: target.id });
}
