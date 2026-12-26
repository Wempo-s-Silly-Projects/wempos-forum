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

// Edit rules (Discourse-parity A22): post_edit_time_limit, editing_grace_period
// and editing_grace_period_max_diff. All start at "no change": no time limit,
// and every edit keeps the replaced version in the public edit history.
//
// The edit history here is an anti-abuse record (edits can't quietly rewrite
// context), so the grace period is narrower than Discourse's: a quiet edit
// never deletes or hides a stored version (cf. GHSA-6rw5-7wfj-29mw,
// GHSA-fq69-f929-wp96, GHSA-q456-4f8q-42vx), it only skips recording the draft
// it replaces, and only while nobody has replied to or reacted to the post.
// Those guards run inside the UPDATE itself, so a reply landing mid-edit sends
// the edit down the normal, recorded path.
import { wroteRow } from "./write-result.ts";
import { forumDb } from "./forum-db.ts";
import { HttpError } from "./http.ts";
import { nowSeconds } from "./crypto.ts";
import { getNumberSetting } from "./site-settings.ts";

// Characters changed between two versions, as an upper bound: strip the
// shared prefix and suffix, then take the longer of what's left. Code points,
// so an emoji counts once.
export function changedCharacters(before: unknown, after: unknown): number {
  const a = [...String(before)];
  const b = [...String(after)];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  return Math.max(endA - start, endB - start);
}

// Throws 403 once the post is past post_edit_time_limit (minutes; 0 = never).
export async function assertEditWindow(
  env: Env, request: Request, post: { readonly created_at?: unknown },
): Promise<void> {
  const minutes = await getNumberSetting(env, "post_edit_time_limit", request);
  if (minutes > 0 && nowSeconds() - Number(post.created_at) > minutes * 60) {
    throw new HttpError(403, "this post is too old to edit now.");
  }
}

// Tries a quiet edit (no history row, no "edited" stamp). Returns true when it
// applied; false means the caller records the edit as usual.
export async function tryQuietEdit(
  env: Env,
  request: Request,
  post: { readonly id?: unknown; readonly body?: unknown },
  editorId: number,
  message: string,
): Promise<boolean> {
  const [grace, maxDiff] = await Promise.all([
    getNumberSetting(env, "editing_grace_period", request),
    getNumberSetting(env, "editing_grace_period_max_diff", request),
  ]);
  if (!grace) return false;
  if (changedCharacters(post.body ?? "", message) > maxDiff) return false;
  const since = nowSeconds() - grace;
  const result = await forumDb(env).prepare(
    "UPDATE posts SET body = ?1 WHERE id = ?2 AND author_id = ?3 " +
    "AND COALESCE(edited_at, created_at) >= ?4 " +
    "AND NOT EXISTS (SELECT 1 FROM posts child WHERE child.parent_id = ?2) " +
    "AND NOT EXISTS (SELECT 1 FROM reactions WHERE reactions.post_id = ?2)",
  ).bind(message, Number(post.id), editorId, since).run();
  return wroteRow(result);
}
