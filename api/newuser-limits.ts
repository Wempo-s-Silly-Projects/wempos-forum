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

// New-member limits (Discourse-parity F4, module newuser-limits; Discourse's
// newuser_max_links, newuser_max_embedded_media, newuser_max_mentions_per_post
// and newuser_max_replies_per_topic). There are no trust levels here, so a
// "new member" is an account younger than newuser_period_days. Staff are never
// limited. The checks run on new posts, new replies AND edits (an edit could
// otherwise add the links a fresh post wasn't allowed), on the filtered body.
// Nothing is read unless the module is on.
import { forumDb } from "./core/forum-db.ts";
import { HttpError } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { getSetting } from "./core/site-settings.ts";
import { linksIn } from "./screened-urls.ts";
import { scanMentions } from "./mentions.ts";

export const NEWUSER_LIMITS_MODULE = "newuser-limits";
const DAY_SECONDS = 86400;
const MARKDOWN_IMAGE = /!\[[^\]\n]*\]\(/g;

export interface LimitedUser { id: number; role: string; joinedAt?: string | null }
export interface PostShape {
  body: string;
  // Images and GIFs attached to this submission (0 on edits).
  attachments?: number;
  // The conversation root a reply lands in; null for a new post or an edit.
  rootId?: number | null;
}

const isStaff = (role: string): boolean => role === "admin" || role === "owner";

// isNewMember(user, periodDays, now) -> true while the account is younger
// than periodDays. 0 days, a missing join date or staff: never new.
export function isNewMember(user: LimitedUser, periodDays: number, nowMs: number = Date.now()): boolean {
  if (isStaff(user.role) || !(periodDays > 0) || !user.joinedAt) return false;
  const joined = Date.parse(user.joinedAt);
  if (Number.isNaN(joined)) return false;
  return nowMs - joined < periodDays * DAY_SECONDS * 1000;
}

// mediaIn(body) -> markdown images in the text (![alt](url)).
export const mediaIn = (body: string): number => (body.match(MARKDOWN_IMAGE) ?? []).length;

const limitOf = async (env: Env, key: string, request: Request | null): Promise<number> => Number(await getSetting(env, key, request));

// assertNewUserLimits(env, request, user, post): throws 400 with a coded
// message when a new member goes over a limit; returns quietly otherwise.
export async function assertNewUserLimits(env: Env, request: Request | null, user: LimitedUser, post: PostShape): Promise<void> {
  if (isStaff(user.role)) return;
  if (!(await isModuleOn(env, NEWUSER_LIMITS_MODULE, request))) return;
  if (!isNewMember(user, await limitOf(env, "newuser_period_days", request))) return;
  const body = String(post.body ?? "");
  if (linksIn(body).length > await limitOf(env, "newuser_max_links", request)) {
    throw new HttpError(400, "new members can't add that many links yet. take a few out and try again.");
  }
  if ((post.attachments ?? 0) + mediaIn(body) > await limitOf(env, "newuser_max_embedded_media", request)) {
    throw new HttpError(400, "new members can't add that many images yet. take a few out and try again.");
  }
  if (scanMentions(body).length > await limitOf(env, "newuser_max_mentions_per_post", request)) {
    throw new HttpError(400, "new members can't mention that many people yet. take a few out and try again.");
  }
  if (post.rootId) {
    const row = await forumDb(env).prepare(
      "SELECT COUNT(*) AS n FROM posts WHERE author_id = ? AND (parent_id = ? OR parent_id IN (SELECT id FROM posts WHERE parent_id = ?))",
    ).bind(user.id, post.rootId, post.rootId).first<{ n: number }>();
    if (Number(row?.n ?? 0) >= await limitOf(env, "newuser_max_replies_per_topic", request)) {
      throw new HttpError(400, "new members can only reply a few times on each post for now.");
    }
  }
}
