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

// What stays behind when a post is deleted. Its only consumers are the
// posts-write and account-deletion batches in api/posts-write.ts and
// api/profiles.ts.
import { type ForumDb, type ForumStatement } from "./forum-db.ts";

// Until December 2026 this copied the whole post (text, username, board) into
// post_archive. Now it leaves a marker with no text and no names, and only for
// a post that was sent with an idempotency key: a retry of that same send has
// to answer "deleted since" (410) instead of posting it again. Run it FIRST in
// the same atomic batch as the deletion, while the rows are still there.
// whereSql selects the doomed set (post alias `p`); the NOT EXISTS guard keeps
// a row from being marked twice. visibility is 'hidden' because nothing may
// ever show these rows.
export function deletedPostMarkerStatement(
  db: ForumDb, whereSql: string, binds: readonly unknown[], reason: string, deletedAt: number,
  deletedByUserId: number | string | null = null,
): ForumStatement {
  // deleted_at is INTEGER epoch seconds, and every caller passes nowSeconds().
  if (typeof deletedAt !== "number" || !Number.isInteger(deletedAt) || deletedAt <= 0) {
    throw new TypeError("A deletion timestamp is required.");
  }
  return db.prepare(
    "INSERT INTO post_archive (original_post_id, author_id, author_name, body, board, created_at, deleted_at, deleted_because, deleted_by_user_id, deleted_by_name, idempotency_key, idempotency_fingerprint, visibility) " +
    "SELECT p.id, p.author_id, 'removed', '', NULL, p.created_at, ?, ?, ?, NULL, p.idempotency_key, p.idempotency_fingerprint, 'hidden' " +
    "FROM posts p WHERE p.idempotency_key IS NOT NULL AND (" + whereSql + ") " +
    "AND NOT EXISTS (SELECT 1 FROM post_archive a WHERE a.original_post_id = p.id)",
  ).bind(deletedAt, reason, deletedByUserId, ...binds);
}
