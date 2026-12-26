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

// A member's own marks on a post: saved it, follows it, muted it. Each is one
// row (member, post), private to them, and setting or clearing it twice is
// fine.
//
//   PUT,  DELETE /api/posts/:id/bookmark    any post or reply
//   POST, DELETE /api/posts/:id/subscribe   posts only
//   PUT,  DELETE /api/posts/:id/mute        posts only
import { assertNotBanned, requireUser } from "./core/auth.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { HttpError, fail, json, rateLimit } from "./core/http.js";
import { isReply, requireViewablePost } from "./core/post-access.js";

const MARKS = Object.freeze([
  { path: /^\/api\/posts\/([0-9]+)\/bookmark$/, set: "PUT", table: "bookmarks", field: "bookmarked" },
  {
    path: /^\/api\/posts\/([0-9]+)\/subscribe$/, set: "POST", table: "thread_subscriptions", field: "subscribed",
    refuseReply: "only a post can be subscribed to, not a reply.",
  },
  {
    path: /^\/api\/posts\/([0-9]{1,15})\/mute$/, set: "PUT", table: "thread_mutes", field: "muted",
    refuseReply: "only a post can be muted, not a reply.",
  },
]);

async function changeMark(request, env, mark, idText, wanted) {
  const { user } = await requireUser(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", String(user.id));
  const post = await requireViewablePost(env, idText, user);
  if (mark.refuseReply && isReply(post)) throw new HttpError(400, mark.refuseReply);
  const database = db(env);
  const change = wanted
    ? database.prepare(`INSERT INTO ${mark.table} (user_id, post_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`)
      .bind(user.id, post.id, nowSeconds())
    : database.prepare(`DELETE FROM ${mark.table} WHERE user_id = ? AND post_id = ?`).bind(user.id, post.id);
  await change.run();
  return json({ ok: true, [mark.field]: wanted });
}

export function handlePostMarkRoutes(request, env, url, path, method) {
  for (const mark of MARKS) {
    const match = mark.path.exec(path);
    if (!match) continue;
    if (method !== mark.set && method !== "DELETE") fail(405, "method_not_supported");
    return changeMark(request, env, mark, match[1], method === mark.set);
  }
  return null;
}

// ---- for the pages that show posts ------------------------------------------

const markedIds = async (env, table, viewer, postIds) => new Set((await rows(db(env).prepare(
  `SELECT post_id FROM ${table} WHERE user_id = ? AND post_id IN (SELECT value FROM json_each(?))`,
).bind(viewer.id, JSON.stringify(postIds)))).map((row) => Number(row.post_id)));

/** Adds `viewerBookmarked` and `subscribed` to a page of posts. Guests get neither. */
export async function withViewerMarks(env, viewer, posts) {
  if (!posts.length || !viewer) return posts;
  const ids = [...new Set(posts.map(({ id }) => Number(id)))];
  const [saved, followed] = await Promise.all(
    ["bookmarks", "thread_subscriptions"].map((table) => markedIds(env, table, viewer, ids)),
  );
  return posts.map((post) => ({ ...post, viewerBookmarked: saved.has(Number(post.id)), subscribed: followed.has(Number(post.id)) }));
}

/**
 * The same marks for one opened post. `subscribed` is always there; guests
 * don't get the other two, and replies can't be muted.
 */
export async function viewerMarksOn(env, viewer, post) {
  if (!viewer) return { subscribed: false };
  const has = (table) => `EXISTS (SELECT 1 FROM ${table} WHERE user_id = ?1 AND post_id = ?2)`;
  const marks = await db(env).prepare(
    `SELECT ${has("thread_subscriptions")} AS followed, ${has("bookmarks")} AS saved, ${has("thread_mutes")} AS muted`,
  ).bind(viewer.id, Number(post.id)).first();
  const viewerBookmarked = marks.saved === 1;
  if (isReply(post)) return { subscribed: false, viewerBookmarked };
  return { subscribed: marks.followed === 1, viewerBookmarked, viewerMuted: marks.muted === 1 };
}
