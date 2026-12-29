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

// Emoji reactions on posts (module discourse-reactions): one emoji per member
// per post, from the set staff picked. Likes are something else
// (api/post-edit.js) and stay as they are.
//
//   GET    /api/post-reactions?posts=1,2   { reactions: { id: [{ emoji, count, mine }] } }
//   PUT    /api/post-reactions?post=1      { emoji }
//   DELETE /api/post-reactions?post=1
//
// An emoji that leaves the set still shows where it was used, but nobody can
// add it anymore. Reactions by banned members don't count.
import { readSession } from "./core/auth.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { requireViewablePost, sentPostId } from "./core/post-access.js";
import { getSetting } from "./core/settings.js";
import { ACTIVE_BAN_SQL, viewableBySql } from "./core/visibility.js";
import { startMemberWrite } from "./core/writers.js";

const MAX_POSTS = 50;

function askedPosts(url) {
  const parts = (url.searchParams.get("posts") ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  const message = `send up to ${MAX_POSTS} post ids, separated by commas.`;
  if (parts.length === 0 || parts.length > MAX_POSTS) throw new HttpError(400, message);
  return parts.map((part) => sentPostId(part, message));
}

async function readReactions(request, env, url) {
  await rateLimit(request, env, "read");
  const ids = askedPosts(url);
  const viewer = (await readSession(request, env))?.user ?? null;
  const viewable = viewableBySql("p", viewer);
  // Most used first; the one used first wins a tie.
  const counts = await rows(db(env).prepare(
    "SELECT r.post_id, r.emoji, COUNT(*) AS count, MAX(r.user_id = ?) AS mine FROM post_emoji_reactions r " +
      `WHERE r.post_id IN (SELECT p.id FROM posts p WHERE p.id IN (SELECT value FROM json_each(?)) AND ${viewable.sql}) ` +
      `AND NOT ${ACTIVE_BAN_SQL("r.user_id")} GROUP BY r.post_id, r.emoji ORDER BY r.post_id, count DESC, MIN(r.created_at)`,
  ).bind(viewer?.id ?? 0, JSON.stringify(ids), ...viewable.binds));
  const byPost = Map.groupBy(counts, ({ post_id: postId }) => postId);
  return json({
    reactions: Object.fromEntries([...byPost].map(([postId, list]) =>
      [postId, list.map(({ emoji, count, mine }) => ({ emoji, count: Number(count), mine: Number(mine) === 1 }))])),
  });
}

async function startReacting(request, env, url) {
  const user = await startMemberWrite(request, env, "", "reaction");
  const { id } = await requireViewablePost(env, url.searchParams.get("post"), user);
  return { userId: user.id, postId: Number(id) };
}

async function react(request, env, url) {
  const { userId, postId } = await startReacting(request, env, url);
  const { emoji: sent } = await readJson(request);
  const emoji = typeof sent === "string" ? sent.trim() : "";
  const allowed = String(await getSetting(env, "discourse_reactions_enabled_reactions", request) ?? "").split(" ").filter(Boolean);
  if (!allowed.includes(emoji)) throw new HttpError(400, "that reaction isn't available right now.");
  await db(env).prepare(
    "INSERT INTO post_emoji_reactions (post_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(post_id, user_id) DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at",
  ).bind(postId, userId, emoji, nowSeconds()).run();
  return json({ ok: true, emoji });
}

async function unreact(request, env, url) {
  const { userId, postId } = await startReacting(request, env, url);
  await db(env).prepare("DELETE FROM post_emoji_reactions WHERE post_id = ? AND user_id = ?").bind(postId, userId).run();
  return json({ ok: true });
}

const METHODS = Object.freeze({ GET: readReactions, PUT: react, DELETE: unreact });

export function handleEmojiReactionRoutes(request, env, url, path, method) {
  if (path !== "/api/post-reactions") return null;
  return (METHODS[method] ?? fail(405, "method_not_supported"))(request, env, url);
}
