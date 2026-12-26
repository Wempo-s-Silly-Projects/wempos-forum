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

// Finding the post a request is about. A post the viewer can't see answers
// exactly like one that doesn't exist.
import { db } from "./db.js";
import { fail } from "./errors.js";
import { POST_SELECT } from "./shapers.js";
import { viewableBySql } from "./visibility.js";

/** The number in the path, or a 404. */
export function postIdFrom(text, missing = "post_not_found") {
  const postId = Number(text);
  if (!Number.isSafeInteger(postId) || postId < 1) fail(404, missing);
  return postId;
}

export const isReply = (post) => post.parent_id !== null && post.parent_id !== undefined;

/** The post's row, or a 404 when it's missing or hidden from this viewer (null: a guest). */
export async function requireViewablePost(env, idText, user, missing = "post_not_found") {
  const viewable = viewableBySql("p", user);
  const post = await db(env).prepare(`${POST_SELECT}WHERE p.id = ? AND ${viewable.sql} LIMIT 1`)
    .bind(user?.id ?? -1, postIdFrom(idText, missing), ...viewable.binds).first();
  return post ?? fail(404, missing);
}
