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

// Limits for new members (module newuser-limits): how many links, pictures
// and mentions fit in one post, and how often they can reply under one post.
// "New" is an account younger than newuser_period_days. Edits count too, or an
// edit could add what a new post wasn't allowed.
import { db, scalar } from "./core/db.js";
import { fail } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { isAdminOrOwner } from "./core/roles.js";
import { getNumberSetting } from "./core/settings.js";
import { mentionedNames } from "./mentions.js";
import { linksIn } from "./screened-urls.js";
import { isNewMember } from "./welcome.js";

/** How many ![text](...) there are: a "](" with a "![" between it and the "]" or line break before it. */
function picturesIn(body) {
  const pieces = body.split(/(\]\(|\]|\n)/);
  return pieces.filter((piece, index) => piece === "](" && pieces[index - 1].includes("![")).length;
}

const repliesUnder = (env, userId, rootId) => scalar(db(env).prepare(
  "SELECT COUNT(*) AS n FROM posts WHERE author_id = ? AND (parent_id = ? OR parent_id IN (SELECT id FROM posts WHERE parent_id = ?))",
).bind(userId, rootId, rootId), "n");

/** Refuses with a 400 when a new member goes over a limit. `pictures` counts the attached ones. */
export async function assertNewUserLimits(env, request, user, { body, pictures = 0, rootId = null }) {
  if (isAdminOrOwner(user.role) || !(await isModuleOn(env, "newuser-limits", request))) return;
  const limit = (key) => getNumberSetting(env, key, request);
  if (!isNewMember(Date.parse(user.joinedAt) / 1000, await limit("newuser_period_days"))) return;
  if (linksIn(body).length > await limit("newuser_max_links")) fail(400, "newuser_too_many_links");
  if (pictures + picturesIn(body) > await limit("newuser_max_embedded_media")) fail(400, "newuser_too_much_media");
  if (mentionedNames(body).length > await limit("newuser_max_mentions_per_post")) fail(400, "newuser_too_many_mentions");
  if (rootId !== null && await repliesUnder(env, user.id, rootId) >= await limit("newuser_max_replies_per_topic")) {
    fail(400, "newuser_reply_limit");
  }
}
