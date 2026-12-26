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

// v4.0 final sweep (spec step 8): the accountability-archive statement moves
// out of shared.mjs into its own core leaf — its only consumers are the
// posts-write and account-deletion batches in api/posts-write.ts and
// api/profiles.ts.
import { type ForumDb, type ForumStatement } from "./forum-db.ts";
import { publicChainSql } from "./visibility.ts";

// Accountability archive (v2.4.1): builds the INSERT..SELECT that copies the
// doomed post rows into post_archive — run FIRST in the same atomic batch as
// the deletion, while the rows are still present. whereSql selects the doomed
// set (by original post column alias `p`); the NOT EXISTS guard keeps a row
// from being archived twice (e.g. an own reply that is also a child of an own
// root). COALESCE keeps the name even when the users row is about to vanish.
//
// Wave 5.10: the archived visibility is judged at deletion time over the
// whole chain (publicChainSql) — a reply under a hidden or banned-author root,
// or a post by an actively-banned author, archives as 'hidden'. The read
// filter alone cannot judge these later: the ancestors are deleted with the
// thread, and an account wipe deletes the member's ban rows.

export function archivePostRowsStatement(
  db: ForumDb, whereSql: string, binds: readonly unknown[], reason: string, deletedAt: number,
  deletedByUserId: number | string | null = null, deletedByName: string | null = null,
): ForumStatement {
  // deleted_at is stored as INTEGER epoch seconds (post_archive.deleted_at)
  // and every caller passes nowSeconds() — a number. A refactor-era guard
  // here demanded a string, which 500s every author deletion before the
  // batch runs; the guard must match the column, not the other way around.
  if (
    typeof deletedAt !== "number" ||
    !Number.isInteger(deletedAt) ||
    deletedAt <= 0
  ) {
    throw new TypeError(
      "An archive deletion timestamp is required.",
    );
  }

  return db.prepare(
    "INSERT INTO post_archive (original_post_id, author_id, author_name, body, board, created_at, deleted_at, deleted_because, deleted_by_user_id, deleted_by_name, idempotency_key, idempotency_fingerprint, visibility) " +
    "SELECT p.id, p.author_id, COALESCE(u.username, 'removed'), p.body, p.board, p.created_at, ?, ?, ?, ?, p.idempotency_key, p.idempotency_fingerprint, " +
    "CASE WHEN " + publicChainSql("p") + " THEN 'public' ELSE 'hidden' END " +
    "FROM posts p LEFT JOIN users u ON u.id = p.author_id " +
    "WHERE (" + whereSql + ") AND NOT EXISTS (SELECT 1 FROM post_archive a WHERE a.original_post_id = p.id)",
  ).bind(deletedAt, reason, deletedByUserId, deletedByName, ...binds);
}
