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

// Unlisting a post (module unlist): it keeps its link but leaves every list.
// What that hides, and why: api/core/post-flags.js. Staff only.
//   PUT    /api/admin/threads/:id/unlist
//   DELETE /api/admin/threads/:id/unlist
import { db, nowSeconds, saveSettingRow } from "./core/db.js";
import { HttpError, fail, json } from "./core/http.js";
import { isReply, postIdFrom } from "./core/post-access.js";
import { UNLISTED_PREFIX } from "./core/post-flags.js";
import { startStaffWrite } from "./core/writers.js";

async function setUnlisted(request, env, postId, unlisted) {
  await startStaffWrite(request, env, "unlist:");
  const post = await db(env).prepare("SELECT parent_id FROM posts WHERE id = ?").bind(postId).first() ?? fail(404, "thread_not_found");
  if (isReply(post)) throw new HttpError(400, "only a post can be unlisted, not a reply.");
  const now = nowSeconds();
  await (unlisted
    ? saveSettingRow(db(env), UNLISTED_PREFIX + postId, String(now), now)
    : db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(UNLISTED_PREFIX + postId)
  ).run();
  return json({ ok: true, postId, unlisted });
}

export async function handleUnlistRoutes(request, env, url, path, method) {
  const [, id] = /^\/api\/admin\/threads\/(\d+)\/unlist$/.exec(path) ?? [];
  if (!id) return null;
  const postId = postIdFrom(id, "thread_not_found");
  if (method !== "PUT" && method !== "DELETE") fail(405, "method_not_supported");
  return setUnlisted(request, env, postId, method === "PUT");
}
