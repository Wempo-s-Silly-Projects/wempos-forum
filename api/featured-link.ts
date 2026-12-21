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

// Link posts routes (Discourse-parity A11):
//   PUT    /api/posts/:id/featured-link  { url }  set or replace
//   DELETE /api/posts/:id/featured-link           remove
// The post's author or staff, root posts only. Authors can't change a
// locked post's link; banned members can't change anything. 404 while the
// "featured-link" module is off (its path).
import { forumDb } from "./core/forum-db.ts";
import { assertCanPublish, requireUser } from "./core/auth.ts";
import { assertNotKidAccount } from "./core/kid-limits.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson, requireMutationApplied } from "./core/http.ts";
import { nowSeconds } from "./core/crypto.ts";
import { postById } from "./core/shapers.ts";
import { canViewPost } from "./core/visibility.ts";
import { FEATURED_LINK_PREFIX } from "./core/featured-link.ts";
import { safeFeaturedLink } from "../src/client/featured-link-url.ts";

export const FEATURED_LINK_ROUTE = /^\/api\/posts\/(\d+)\/featured-link$/;

async function guardedRoot(request: Request, env: Env, postId: number): Promise<void> {
  const session = await requireUser(request, env);
  const viewer = session.user;
  // The same gate as a post edit (a ban or an unread warning stops it).
  await assertCanPublish(env, viewer.id);
  await assertNotKidAccount(env, viewer.id);
  await rateLimit(request, env, "write", "featured-link:" + viewer.id);
  const row = await postById(env, postId, viewer.id);
  if (!row || !(await canViewPost(env, row, viewer))) throw new HttpError(404, ERROR_CODES.thread_not_found);
  if (row.parent_id !== null) throw new HttpError(400, "only a post can have a link, not a reply.");
  const isStaff = viewer.role === "owner" || viewer.role === "admin";
  if (!isStaff && Number(row.author_id) !== Number(viewer.id)) {
    throw new HttpError(403, "only the person who posted this (or an admin) can change its link.");
  }
  if (!isStaff && Number(row.locked) === 1) throw new HttpError(403, "this post is locked, so its link can't change.");
}

export async function handleFeaturedLinkRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  const match = path.match(FEATURED_LINK_ROUTE);
  if (!match) return null;
  const postId = Number(match[1]);
  if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, ERROR_CODES.thread_not_found);
  if (method === "PUT") {
    await guardedRoot(request, env, postId);
    const link = safeFeaturedLink((await readJson(request))?.url);
    if (!link) throw new HttpError(400, "that link doesn't work. paste a full web address.");
    const result = await forumDb(env).prepare(
      "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    ).bind(FEATURED_LINK_PREFIX + postId, link, nowSeconds()).run();
    requireMutationApplied(result);
    return json({ ok: true, postId, featuredLink: link });
  }
  if (method === "DELETE") {
    await guardedRoot(request, env, postId);
    await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(FEATURED_LINK_PREFIX + postId).run();
    return json({ ok: true, postId, featuredLink: null });
  }
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
