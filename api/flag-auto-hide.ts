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

// Auto-hide after flags (Discourse-parity F3, module hide-post-sensitivity;
// Discourse's hide_post_sensitivity rebuilt for this forum, no Discourse
// code). Discourse weighs flags by trust level; there are no trust levels
// here, so the score is the number of DISTINCT members with an open report on
// the post: low = 5, medium = 3 (the default), high = 2. Flaggers who are the
// author, actively banned, or under a day old don't count (sock-puppet guard).
// At the threshold one batch hides the post, writes the flag hold
// (holder_kind 'automod', holder_id -1 so it never shares a live-hold key
// with an automod keyword hold, whose holder_id is NULL -> ifnull 0) and
// rings the author. Every step is changes()-guarded. Posts by staff are
// never auto-hidden. When staff dismiss the last open report on the post,
// the flag hold is released and the post comes back if nothing else holds it
// (Discourse's "disagree").
import { wroteRow } from "./core/write-result.ts";
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { isModuleOn } from "./core/modules.ts";
import { getSetting } from "./core/site-settings.ts";
import { ACTIVE_BAN_SQL } from "./core/visibility.ts";
import { publishableSql } from "./publish-gate.ts";
import { recomputeRootActivity } from "./core/thread-activity.ts";

export const FLAG_HIDE_MODULE = "hide-post-sensitivity";
export const FLAG_HOLD_ID = -1;
export const FLAG_HIDDEN_LABEL = "flags:hidden";
const DAY_SECONDS = 86400;
export const FLAGGERS_NEEDED = Object.freeze({ low: 5, medium: 3, high: 2 } as const);
export type HideSensitivity = keyof typeof FLAGGERS_NEEDED;

export const flaggersNeeded = (sensitivity: unknown): number =>
  Object.hasOwn(FLAGGERS_NEEDED, String(sensitivity))
    ? FLAGGERS_NEEDED[String(sensitivity) as HideSensitivity]
    : FLAGGERS_NEEDED.medium;

const FLAGGER_COUNT_SQL =
  "SELECT COUNT(DISTINCT r.reporter_id) AS n FROM reports r JOIN posts p ON p.id = r.post_id " +
  "JOIN users u ON u.id = r.reporter_id WHERE r.post_id = ? AND r.status = 'open' " +
  "AND r.reporter_id != p.author_id AND u.created_at <= ? AND NOT " + ACTIVE_BAN_SQL("r.reporter_id");

// Hide only a public, settled post whose author isn't staff (stored roles).
const HIDE_SQL =
  "UPDATE posts SET visibility = 'hidden' WHERE id = ? AND visibility = 'public' AND staged_at IS NULL " +
  "AND NOT EXISTS (SELECT 1 FROM users a WHERE a.id = posts.author_id AND a.role IN ('admin', 'moderator'))";
const HOLD_SQL =
  "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, target_field, holder_kind, holder_id, created_at) " +
  "SELECT CASE WHEN parent_id IS NULL THEN 'post' ELSE 'reply' END, id, NULL, 'automod', ?, ? " +
  "FROM posts WHERE id = ? AND visibility = 'hidden' AND changes() = 1";
const NOTIFY_SQL =
  "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) " +
  "SELECT author_id, NULL, NULL, ?, ? FROM posts WHERE id = ? AND changes() = 1";

// Called after a report lands. Returns true when this report hid the post.
export async function autoHideFlaggedPost(env: Env, request: Request | null, postId: number, now: number): Promise<boolean> {
  if (!(await isModuleOn(env, FLAG_HIDE_MODULE, request))) return false;
  const needed = flaggersNeeded(await getSetting(env, "hide_post_sensitivity", request));
  const db = forumDb(env);
  const row = await db.prepare(FLAGGER_COUNT_SQL).bind(postId, now - DAY_SECONDS).first<{ n: number }>();
  if (Number(row?.n ?? 0) < needed) return false;
  const [hidden] = await db.batch([
    db.prepare(HIDE_SQL).bind(postId),
    db.prepare(HOLD_SQL).bind(FLAG_HOLD_ID, now, postId),
    db.prepare(NOTIFY_SQL).bind(now, FLAG_HIDDEN_LABEL, postId),
    // Last, after the changes()-guarded statements: a hidden reply stops
    // floating its thread.
    recomputeRootActivity(db, [postId]),
  ]);
  return wroteRow(hidden);
}

// Appended to the dismiss batch: once no open report is left on the post,
// lift the flag hold and restore the post if no other live hold remains.
export function releaseFlagHoldStatements(db: ForumDb, reportId: number, staffId: unknown, now: number): ForumStatement[] {
  const target = "(SELECT post_id FROM reports WHERE id = ?)";
  return [
    db.prepare(
      "UPDATE mod_holds SET released_at = ?, released_by = ?, release_reason = 'flags dismissed' " +
      "WHERE target_kind IN ('post', 'reply') AND target_id = " + target + " AND holder_kind = 'automod' " +
      "AND holder_id = ? AND released_at IS NULL AND NOT EXISTS (SELECT 1 FROM reports r2 WHERE r2.post_id = " +
      target + " AND r2.status = 'open')",
    ).bind(now, staffId, reportId, FLAG_HOLD_ID, reportId),
    db.prepare(
      "UPDATE posts SET visibility = 'public' WHERE id = " + target + " AND visibility = 'hidden' AND staged_at IS NULL " +
      "AND changes() = 1 AND " + publishableSql("posts"),
    ).bind(reportId),
  ];
}
