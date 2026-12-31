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

// Erasing an account, as one list of statements for a single atomic batch.
// Most rows would cascade off the user row; the ones here either can't
// (attachments and post_edits have no ON DELETE, banned_ips has no foreign key), must run in
// this order, or are personal enough that the erase shouldn't lean on foreign
// keys being on. The user row goes last, so callers check the last result.
import { markDeletedPostsStatement } from "./archive.js";
import { AUTO_TRANSLATE_OFF_PREFIX, HIDE_PROFILE_PREFIX } from "./member-prefs.js";

// Other members' replies and sub-replies that the cascade takes along. The
// member's own posts leave nothing: nobody is left to send them again.
const REPLIES_TAKEN_ALONG = "p.author_id != ? AND (p.parent_id IN (SELECT id FROM posts WHERE author_id = ?) " +
  "OR p.parent_id IN (SELECT id FROM posts WHERE parent_id IN (SELECT id FROM posts WHERE author_id = ?)))";

// Tags belong to the forum: they move to the owner, or else another admin.
const TAG_HEIR = "SELECT id FROM users WHERE id != ? AND role IN ('admin', 'moderator') ORDER BY (role = 'admin') DESC, id LIMIT 1";

// The forum always has an owner. For the owner's id this path isn't valid JSON
// path syntax, so the statement fails with that text in its error and the whole
// batch is undone. errors.js turns it into a 409. For anyone else it reads nothing.
const OWNER_STAYS = "SELECT json_extract('{}', 'owner_must_stay') FROM users WHERE id = ? AND role = 'admin'";

// One bind each: the member's id. banned_ips goes before the bans it points at.
const ERASE_SQL = Object.freeze([
  "DELETE FROM attachments WHERE created_by = ?",
  // Old versions of other people's wiki posts stay, under the post's author.
  "UPDATE post_edits SET editor_id = (SELECT p.author_id FROM posts p WHERE p.id = post_edits.post_id) WHERE editor_id = ?",
  "DELETE FROM notifications WHERE user_id = ?",
  "DELETE FROM reactions WHERE user_id = ?",
  "DELETE FROM reports WHERE reporter_id = ?",
  "DELETE FROM banned_ips WHERE ban_id IN (SELECT id FROM bans WHERE user_id = ?)",
  "DELETE FROM known_ips WHERE user_id = ?",
  "DELETE FROM appeals WHERE user_id = ?",
  "DELETE FROM bans WHERE user_id = ?",
  "DELETE FROM sessions WHERE user_id = ?",
  "DELETE FROM email_tokens WHERE user_id = ?",
  "DELETE FROM email_sends WHERE user_id = ?",
  "DELETE FROM account_emails WHERE user_id = ?",
  "DELETE FROM kid_tokens WHERE user_id = ?",
  "DELETE FROM kid_limit_log WHERE user_id = ?",
  "DELETE FROM kid_accounts WHERE user_id = ?",
]);

/**
 * @param {number} userId
 * @param {{ at: number, mark?: { reason: string, byId?: number | null } }} options
 *   `at` is the deletion time in seconds; `mark` leaves an empty marker
 *   for other members' replies that go too (core/archive.js).
 */
export function accountDeletionStatements(database, userId, { at, mark = null }) {
  const run = (sql, ...binds) => database.prepare(sql).bind(...binds);
  return [
    run(OWNER_STAYS, userId),
    ...(mark ? [markDeletedPostsStatement(database, { where: REPLIES_TAKEN_ALONG, binds: [userId, userId, userId], at, ...mark })] : []),
    ...ERASE_SQL.map((sql) => run(sql, userId)),
    // The consent record stays (it holds nothing about the child but the id);
    // closing it starts its 3-year clock.
    run("UPDATE parental_consents SET closed_at = ? WHERE user_id = ? AND closed_at IS NULL", at, userId),
    run("DELETE FROM site_settings WHERE key IN (?, ?)", AUTO_TRANSLATE_OFF_PREFIX + userId, HIDE_PROFILE_PREFIX + userId),
    run(`UPDATE forum_tags SET created_by = (${TAG_HEIR}) WHERE created_by = ? AND EXISTS (${TAG_HEIR})`, userId, userId, userId),
    run("DELETE FROM users WHERE id = ?", userId),
  ];
}
