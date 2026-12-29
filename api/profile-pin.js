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

// One of your own public posts pinned to the top of your profile. The read
// re-checks everything, so a post that later goes private, gets moved under
// someone else or belongs to a banned author just stops showing.
import { db, nowSeconds } from "./core/db.js";
import { HttpError } from "./core/errors.js";
import { json, readJson } from "./core/http.js";
import { requireProfileWriter } from "./core/profile-write.js";
import { banFilterSql } from "./core/visibility.js";

/** The pinned post for a profile, or null. */
export async function readPinnedThread(env, userId) {
  const row = await db(env).prepare(
    "SELECT p.id, p.body, p.board, p.created_at FROM profile_pins pin JOIN posts p ON p.id = pin.post_id " +
      "WHERE pin.user_id = ? AND p.author_id = pin.user_id AND p.parent_id IS NULL AND p.visibility = 'public' AND " +
      banFilterSql("p") + " LIMIT 1",
  ).bind(Number(userId)).first();
  if (!row) return null;
  return { id: Number(row.id), body: String(row.body ?? ""), board: row.board || "general", createdAt: new Date(Number(row.created_at) * 1000).toISOString() };
}

function postIdFrom(body) {
  const postId = body?.postId;
  if (typeof postId !== "number" || !Number.isSafeInteger(postId) || postId < 1) throw new HttpError(400, "pick one of your posts to pin.");
  return postId;
}

async function assertPinnable(env, userId, postId) {
  const post = await db(env).prepare("SELECT author_id, parent_id, visibility FROM posts WHERE id = ? LIMIT 1").bind(postId).first();
  if (!post || Number(post.author_id) !== userId) throw new HttpError(404, "couldn't find that post.");
  if (post.parent_id !== null && post.parent_id !== undefined) throw new HttpError(400, "only a post you wrote can be pinned.");
  if (post.visibility !== "public") throw new HttpError(400, "only a public post can be pinned.");
}

async function pin(request, env) {
  const userId = await requireProfileWriter(request, env);
  const postId = postIdFrom(await readJson(request));
  await assertPinnable(env, userId, postId);
  await db(env).prepare(
    "INSERT INTO profile_pins (user_id, post_id, pinned_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET post_id = excluded.post_id, pinned_at = excluded.pinned_at",
  ).bind(userId, postId, nowSeconds()).run();
  return json({ pinned: await readPinnedThread(env, userId) });
}

async function unpin(request, env) {
  const userId = await requireProfileWriter(request, env);
  await db(env).prepare("DELETE FROM profile_pins WHERE user_id = ?").bind(userId).run();
  return json({ ok: true });
}

/** PUT and DELETE /api/me/profile-pin. */
export function handleProfilePinRoutes(request, env, url, path, method) {
  if (path !== "/api/me/profile-pin") return null;
  if (method === "PUT") return pin(request, env);
  if (method === "DELETE") return unpin(request, env);
  return null;
}
