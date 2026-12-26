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

// One outside link on a post (module featured-link), set by its author or
// staff.
//   PUT    /api/posts/:id/featured-link  { url }
//   DELETE /api/posts/:id/featured-link
import { safeFeaturedLink } from "../public/js/shared/featured-link.js";
import { assertCanPublish, requireUser } from "./core/auth.js";
import { db, nowSeconds } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { assertNotKidAccount } from "./core/kid-limits.js";
import { isReply, postIdFrom, requireViewablePost } from "./core/post-access.js";
import { FEATURED_LINK_PREFIX } from "./core/post-flags.js";
import { isAdminOrOwner } from "./core/roles.js";

async function requireOwnPost(request, env, idText) {
  const { user } = await requireUser(request, env);
  await assertCanPublish(env, user.id);
  await assertNotKidAccount(env, user.id);
  await rateLimit(request, env, "write", `featured-link:${user.id}`);
  const post = await requireViewablePost(env, idText, user, "thread_not_found");
  if (isReply(post)) throw new HttpError(400, "only a post can have a link, not a reply.");
  if (!isAdminOrOwner(user.role)) {
    if (Number(post.author_id) !== user.id) throw new HttpError(403, "only the person who posted this (or an admin) can change its link.");
    if (Number(post.locked) === 1) throw new HttpError(403, "this post is locked, so its link can't change.");
  }
  return Number(post.id);
}

async function setLink(request, env, idText) {
  const postId = await requireOwnPost(request, env, idText);
  const link = safeFeaturedLink((await readJson(request)).url);
  if (!link) throw new HttpError(400, "that link doesn't work. paste a full web address.");
  await db(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(FEATURED_LINK_PREFIX + postId, link, nowSeconds()).run();
  return json({ ok: true, postId, featuredLink: link });
}

async function removeLink(request, env, idText) {
  const postId = await requireOwnPost(request, env, idText);
  await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(FEATURED_LINK_PREFIX + postId).run();
  return json({ ok: true, postId, featuredLink: null });
}

export function handleFeaturedLinkRoutes(request, env, url, path, method) {
  const match = /^\/api\/posts\/([0-9]+)\/featured-link$/.exec(path);
  if (!match) return null;
  postIdFrom(match[1], "thread_not_found");
  if (method === "PUT") return setLink(request, env, match[1]);
  return method === "DELETE" ? removeLink(request, env, match[1]) : fail(405, "method_not_supported");
}
