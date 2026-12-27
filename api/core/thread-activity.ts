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

// A thread's activity clock after a hide. last_activity_at is a stored column
// bumped when a public reply lands (REPLY_BUMP_SQL in constants.ts); left
// alone, a reply hidden later would keep its thread floated at the time it
// was written, so the feed order would still say "someone replied at T".
// Every hide path appends this statement to its batch, AFTER the hide:
// each touched root falls back to its newest remaining public reply (a
// level-2 reply counts only under a public level-1 parent; replies by
// actively-banned authors don't count), or to the root's own created_at.
// It only ever moves the clock back (MIN), never forward, and roots or
// unknown ids among the targets are no-ops.
// Documented exception: a ban doesn't trigger a recompute, so a banned
// author's newest reply keeps floating its thread until something else
// hides a reply there.
import type { ForumDb, ForumStatement } from "./forum-db.ts";
import { ACTIVE_BAN_SQL } from "./visibility.ts";

// targetsSql: a subquery listing the hidden post ids.
export function rootActivityRecomputeSql(targetsSql: string): string {
  return "UPDATE posts SET last_activity_at = MIN(COALESCE(last_activity_at, created_at), MAX(created_at, COALESCE((" +
    "SELECT MAX(r.created_at) FROM posts r LEFT JOIN posts rp ON rp.id = r.parent_id " +
    "WHERE r.visibility = 'public' AND NOT " + ACTIVE_BAN_SQL("r.author_id") + " AND (r.parent_id = posts.id OR " +
    "(rp.parent_id = posts.id AND rp.visibility = 'public' AND NOT " + ACTIVE_BAN_SQL("rp.author_id") + "))), 0))) " +
    "WHERE parent_id IS NULL AND id IN (SELECT COALESCE(tp.parent_id, t.parent_id) FROM posts t " +
    "JOIN posts tp ON tp.id = t.parent_id WHERE t.id IN (" + targetsSql + "))";
}

export function recomputeRootActivity(db: ForumDb, postIds: readonly unknown[]): ForumStatement {
  return db.prepare(rootActivityRecomputeSql("SELECT value FROM json_each(?)"))
    .bind(JSON.stringify(postIds.map(Number)));
}
