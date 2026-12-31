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

// A few posts to read next, under a post (module suggested-topics).
//
//   GET /api/posts/:id/suggested   { posts: [{ id, board, lastActivityAt, author, excerpt }] }
//
// The same board first, then the rest, the busiest on top. Only posts this
// viewer's feed could show.
import { db, isoTime, nowSeconds, rows } from "./core/db.js";
import { fail, json } from "./core/http.js";
import { requireViewablePost } from "./core/post-access.js";
import { viewerOrGuest } from "./core/profile-gate.js";
import { getNumberSetting } from "./core/settings.js";
import { maskedExcerpt } from "./core/spoilers.js";
import { hiddenAuthors } from "./core/post-cards.js";
import { packedRoots } from "./packed/lists.js";
import { hasPackedForums } from "./packed/store.js";
import { byActivity, listedPosts } from "./posts-feed.js";

const MOST_POSTS = 25;
const EXCERPT_CHARS = 140;
const DAY_SECONDS = 86400;

/** When this board hasn't enough of its own, its packed old threads come before the other boards'. */
async function withPacked(env, viewer, post, found, { count, since }) {
  const near = found.filter(({ place }) => Number(place) === 0);
  if (near.length >= count || !(await hasPackedForums(env))) return found;
  // One more, for the post itself.
  const packed = await packedRoots(env, { scope: `board:${post.board}`, after: null, limit: count + 1, since, hidden: (await hiddenAuthors(env, viewer)).all });
  const old = packed.filter(({ id }) => id !== Number(post.id)).map((row) => ({ ...row, username: row.author_username }));
  return [...[...near, ...old].sort(byActivity), ...found.slice(near.length)].slice(0, count);
}

/** Two short walks down the activity indexes: this board's posts, then everyone else's. */
async function suggestions(env, viewer, post, { count, maxDays }) {
  if (count < 1) return [];
  const listed = listedPosts(viewer);
  const since = maxDays > 0 ? { sql: " AND p.last_activity_at >= ?", binds: [nowSeconds() - maxDays * DAY_SECONDS] } : { sql: "", binds: [] };
  const half = (place, isBoard) => `SELECT * FROM (SELECT p.id, p.body, p.board, p.last_activity_at, p.author_id, ${place} AS place FROM posts p ` +
    `WHERE ${listed.sql}${since.sql} AND p.id <> ? AND p.board ${isBoard} ? ORDER BY p.last_activity_at DESC, p.id DESC LIMIT ?)`;
  const binds = [...listed.binds, ...since.binds, post.id, post.board, count];
  const found = await rows(db(env).prepare(
    `SELECT s.*, u.username FROM (${half(0, "=")} UNION ALL ${half(1, "<>")}) s JOIN users u ON u.id = s.author_id ` +
      "ORDER BY s.place, s.last_activity_at DESC, s.id DESC LIMIT ?",
  ).bind(...binds, ...binds, count));
  return withPacked(env, viewer, post, found, { count, since: since.binds[0] ?? null });
}

export async function handleSuggestedPostRoutes(request, env, url, path, method) {
  const match = /^\/api\/posts\/(\d+)\/suggested$/.exec(path);
  if (!match) return null;
  if (method !== "GET") fail(405, "method_not_supported");
  const viewer = await viewerOrGuest(request, env);
  const post = await requireViewablePost(env, match[1], viewer, "thread_not_found");
  const count = Math.min(Math.trunc(await getNumberSetting(env, "suggested_topics", request)), MOST_POSTS);
  const maxDays = await getNumberSetting(env, "suggested_topics_max_days_old", request);
  return json({
    posts: (await suggestions(env, viewer, post, { count, maxDays })).map((row) => ({
      id: Number(row.id),
      board: row.board,
      lastActivityAt: isoTime(row.last_activity_at),
      author: row.username,
      excerpt: maskedExcerpt(row.body, EXCERPT_CHARS),
    })),
  });
}
