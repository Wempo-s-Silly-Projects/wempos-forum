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

// A member's own saved posts and replies, last saved first:
//   GET /api/me/bookmarks?before=<seconds>_<id>
// Something saved earlier that the member can't read any more (hidden, a ban,
// a block, or any of those on what it replies to) is left out.
import { withAttachments } from "./attachments.js";
import { requireSignedInRead } from "./core/auth.js";
import { db, rows } from "./core/db.js";
import { fail, json } from "./core/http.js";
import { loadPosts } from "./core/post-cards.js";
import { isStaffViewer } from "./core/roles.js";
import { publicPost } from "./core/shapers.js";
import { VIEWABLE_POST_BINDS, publicChainSql, viewablePostSql } from "./core/visibility.js";

const PAGE_SIZE = 20;

/** Which saved posts still show, over a posts alias `p`. Staff skip blocks, not hidden posts. */
export function savedPostsFilter(user) {
  return isStaffViewer(user)
    ? { sql: publicChainSql("p"), binds: [] }
    : { sql: viewablePostSql("p.id"), binds: Array(VIEWABLE_POST_BINDS).fill(user.id) };
}

// The cursor is the last row's own place in the list: when it was saved, then
// its id.
function parseCursor(raw) {
  if (raw === null) return null;
  const match = /^([0-9]{1,10})_([0-9]{1,10})$/.exec(raw);
  if (!match) fail(400, "invalid_cursor");
  return { savedAt: Number(match[1]), id: Number(match[2]) };
}

async function savedPosts(request, env, url) {
  const { user } = await requireSignedInRead(request, env);
  const cursor = parseCursor(url.searchParams.get("before"));
  const filter = savedPostsFilter(user);
  const picked = await rows(db(env).prepare(
    `SELECT p.id, b.created_at FROM bookmarks b JOIN posts p ON p.id = b.post_id WHERE b.user_id = ? AND ${filter.sql} ` +
      (cursor ? "AND (b.created_at < ? OR (b.created_at = ? AND p.id < ?)) " : "") +
      `ORDER BY b.created_at DESC, p.id DESC LIMIT ${PAGE_SIZE + 1}`,
  ).bind(user.id, ...filter.binds, ...(cursor ? [cursor.savedAt, cursor.savedAt, cursor.id] : [])));
  const shown = picked.slice(0, PAGE_SIZE);
  const last = picked.length > PAGE_SIZE ? shown.at(-1) : null;
  const posts = (await loadPosts(env, user, shown.map(({ id }) => Number(id))))
    .map((row) => ({ ...publicPost(row), viewerBookmarked: true }));
  return json({
    bookmarks: await withAttachments(env, user, posts),
    nextBefore: last ? `${Number(last.created_at)}_${Number(last.id)}` : null,
  });
}

export function handleSavedPostRoutes(request, env, url, path, method) {
  if (path !== "/api/me/bookmarks") return null;
  if (method !== "GET") fail(405, "method_not_supported");
  return savedPosts(request, env, url);
}
