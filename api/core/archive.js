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

// What stays behind when a post is deleted: no text and no names, only an empty
// marker for a post that was sent with an idempotency key, so a retry of that
// same send hears "deleted since" (410) instead of posting it again. It's the
// FIRST statement of the batch that deletes the posts, and a post is marked
// once. Always 'hidden': nothing may ever show these rows.
// (Before December 2026 the whole post was copied here. Those rows are still there.)

const MARKER_COLUMNS = "original_post_id, author_id, author_name, body, board, created_at, deleted_at, deleted_because, " +
  "deleted_by_user_id, deleted_by_name, idempotency_key, idempotency_fingerprint, visibility";

/**
 * The INSERT that marks every post matching `where` (alias p).
 * @param {{ where: string, binds: unknown[], reason: string, at: number, byId?: number | null }} what
 */
export function markDeletedPostsStatement(database, { where, binds, reason, at, byId = null }) {
  if (!Number.isInteger(at) || at <= 0) throw new TypeError("marking deleted posts needs the deletion time in seconds");
  return database.prepare(
    `INSERT INTO post_archive (${MARKER_COLUMNS}) ` +
      "SELECT p.id, p.author_id, 'removed', '', NULL, p.created_at, ?, ?, ?, NULL, p.idempotency_key, p.idempotency_fingerprint, 'hidden' " +
      `FROM posts p WHERE p.idempotency_key IS NOT NULL AND (${where}) ` +
      "AND NOT EXISTS (SELECT 1 FROM post_archive a WHERE a.original_post_id = p.id)",
  ).bind(at, reason, byId, ...binds);
}
