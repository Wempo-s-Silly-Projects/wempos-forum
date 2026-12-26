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

// The accountability archive: deleted posts are copied to post_archive as the
// FIRST statement of the batch that deletes them. A post is archived once.
// Visibility is judged now, over the whole reply chain, because the parents
// and the author's bans may be gone by the time anyone reads the archive.
import { publicChainSql } from "./visibility.js";

const ARCHIVE_COLUMNS = "original_post_id, author_id, author_name, body, board, created_at, deleted_at, deleted_because, " +
  "deleted_by_user_id, deleted_by_name, idempotency_key, idempotency_fingerprint, visibility";

/**
 * The INSERT that archives every post matching `where` (alias p).
 * @param {{ where: string, binds: unknown[], reason: string, at: number, byId?: number | null, byName?: string | null }} what
 */
export function archivePostsStatement(database, { where, binds, reason, at, byId = null, byName = null }) {
  if (!Number.isInteger(at) || at <= 0) throw new TypeError("archiving posts needs the deletion time in seconds");
  return database.prepare(
    `INSERT INTO post_archive (${ARCHIVE_COLUMNS}) ` +
      "SELECT p.id, p.author_id, COALESCE(u.username, 'removed'), p.body, p.board, p.created_at, ?, ?, ?, ?, " +
      `p.idempotency_key, p.idempotency_fingerprint, CASE WHEN ${publicChainSql("p")} THEN 'public' ELSE 'hidden' END ` +
      "FROM posts p LEFT JOIN users u ON u.id = p.author_id " +
      `WHERE (${where}) AND NOT EXISTS (SELECT 1 FROM post_archive a WHERE a.original_post_id = p.id)`,
  ).bind(at, reason, byId, byName, ...binds);
}
