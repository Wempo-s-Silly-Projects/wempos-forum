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

// How long a post can be edited, and which small fixes leave no trace.
//
// The edit history is there so nobody can quietly change what they said. So a
// quiet edit is only for a small fix right after posting, before anybody
// answered or reacted, and it never touches a version that was already saved.
import { db, nowSeconds, wroteRow } from "./db.js";
import { HttpError } from "./errors.js";
import { getNumberSetting } from "./settings.js";

const MINUTE = 60;

/** Is this post still young enough to edit? */
export async function isEditWindowOpen(env, request, createdAt) {
  const minutes = await getNumberSetting(env, "post_edit_time_limit", request);
  return !(minutes > 0 && nowSeconds() - Number(createdAt) > minutes * MINUTE);
}

export const tooOldToEdit = () => new HttpError(403, "this post is too old to edit now.");

/**
 * At most how many characters differ: what's left of the longer text without
 * the start and the end they share. An emoji counts as one.
 */
export function changedCharacters(before, after) {
  const [a, b] = [[...before], [...after]];
  const shortest = Math.min(a.length, b.length);
  let start = 0;
  while (start < shortest && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < shortest - start && a.at(-1 - end) === b.at(-1 - end)) end += 1;
  return Math.max(a.length, b.length) - start - end;
}

/** Saves a small early fix without a history entry. False: record it as usual. */
export async function tryQuietEdit(env, request, post, body) {
  const [seconds, most] = await Promise.all(
    ["editing_grace_period", "editing_grace_period_max_diff"].map((key) => getNumberSetting(env, key, request)),
  );
  if (!seconds || changedCharacters(String(post.body ?? ""), body) > most) return false;
  // The conditions are in the UPDATE, so a reply or another edit that lands
  // meanwhile wins, and this one goes into the history after all.
  return wroteRow(await db(env).prepare(
    "UPDATE posts SET body = ?1 WHERE id = ?2 AND author_id = ?3 AND body = ?5 AND COALESCE(edited_at, created_at) >= ?4 " +
      "AND NOT EXISTS (SELECT 1 FROM posts r WHERE r.parent_id = ?2) AND NOT EXISTS (SELECT 1 FROM reactions r WHERE r.post_id = ?2)",
  ).bind(body, Number(post.id), Number(post.author_id), nowSeconds() - seconds, post.body).run());
}
