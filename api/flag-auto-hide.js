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

// Hiding a post by itself once enough members reported it (module
// hide-post-sensitivity). It stays hidden until an admin looks at it: when the
// last open report is dismissed, the post comes back.
//
// Reports count once per member, and not at all from the author, a banned
// member or an account that is less than a day old. Posts by admins and the
// owner are never hidden this way.
import { db, wroteRow } from "./core/db.js";
import { REPORTED_HOLD_ID, settleActivity, showUnheldPosts, thesePosts } from "./core/holds.js";
import { isModuleOn } from "./core/modules.js";
import { ROLE_MEMBER_DB } from "./core/roles.js";
import { getSetting } from "./core/settings.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";

const MODULE = "hide-post-sensitivity";
const LABEL = "flags:hidden";
const REPORTS_NEEDED = Object.freeze({ low: 5, medium: 3, high: 2 });
const NEW_ACCOUNT_SECONDS = 24 * 60 * 60;

/** After a report: hides the post if this was the one that did it. True when it did. */
export async function hideIfOftenReported(env, request, postId, now) {
  if (!(await isModuleOn(env, MODULE, request))) return false;
  const needed = REPORTS_NEEDED[await getSetting(env, "hide_post_sensitivity", request)] ?? REPORTS_NEEDED.medium;
  const database = db(env);
  const [hidden] = await database.batch([
    database.prepare(
      "UPDATE posts SET visibility = 'hidden' WHERE id = ? AND visibility = 'public' AND staged_at IS NULL " +
        `AND EXISTS (SELECT 1 FROM users a WHERE a.id = posts.author_id AND a.role = '${ROLE_MEMBER_DB}') ` +
        "AND (SELECT COUNT(DISTINCT r.reporter_id) FROM reports r JOIN users u ON u.id = r.reporter_id WHERE r.post_id = posts.id " +
        `AND r.status = 'open' AND r.reporter_id <> posts.author_id AND u.created_at <= ? AND NOT ${ACTIVE_BAN_SQL("r.reporter_id")}) >= ?`,
    ).bind(postId, now - NEW_ACCOUNT_SECONDS, needed),
    // Each of these two only if the one before it did something.
    database.prepare(
      "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) " +
        "SELECT CASE WHEN parent_id IS NULL THEN 'post' ELSE 'reply' END, id, 'automod', ?, ? FROM posts WHERE id = ? AND changes() = 1",
    ).bind(REPORTED_HOLD_ID, now, postId),
    database.prepare("INSERT INTO notifications (user_id, created_at, label) SELECT author_id, ?, ? FROM posts WHERE id = ? AND changes() = 1")
      .bind(now, LABEL, postId),
    settleActivity(database, thesePosts([postId])),
  ]);
  return wroteRow(hidden);
}

/** Batch this behind a dismissed report. With no open report left, this hold ends. */
export const letReportedPostGo = (database, postId, staffId, now) => {
  const { sql, binds } = thesePosts([postId]);
  return [
    database.prepare(
      "UPDATE mod_holds SET released_at = ?, released_by = ?, release_reason = 'flags dismissed' WHERE target_kind IN ('post', 'reply') " +
        "AND target_id = ? AND holder_kind = 'automod' AND holder_id = ? AND released_at IS NULL " +
        "AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.post_id = target_id AND r.status = 'open')",
    ).bind(now, staffId, postId, REPORTED_HOLD_ID),
    // Nothing was let go of: a post that is hidden for another reason stays that way.
    showUnheldPosts(database, { sql: `${sql} WHERE changes() >= 1`, binds }),
  ];
};
