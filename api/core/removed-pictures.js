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

// Taking a picture off the forum for good: used by a TAKE IT DOWN request
// (api/take-it-down.js) and by the picture scanner (api/core/image-scan.js).

// A held upload stays in the database (its trigger would refuse the whole
// batch), but nobody is shown it: its file is shut out like the others.
const NOT_HELD = "NOT EXISTS (SELECT 1 FROM legal_holds h WHERE (h.target_kind = 'post' AND h.target_id = attachments.post_id) " +
  "OR (h.target_kind = 'user' AND h.target_id = attachments.created_by))";
const IN_LIST = "IN (SELECT value FROM json_each(?))";

/** Shuts these files out for good and deletes every copy of them. `requestId` is the take-down request, if there was one. */
export function removeCopiesStatements(database, hashes, { ownerId = null, requestId = null, now }) {
  const files = JSON.stringify(hashes);
  const run = (sql, ...binds) => database.prepare(sql).bind(...binds);
  return [
    // "WHERE true" is how SQLite tells an upsert after SELECT from a join.
    run("INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) SELECT value, ?, ? FROM json_each(?) WHERE true " +
      "ON CONFLICT(hash) DO UPDATE SET revoked_at = excluded.revoked_at, revoked_by = excluded.revoked_by", now, ownerId, files),
    run("INSERT OR IGNORE INTO ncii_hashes (hash, request_id, created_at) SELECT value, ?, ? FROM json_each(?)", requestId, now, files),
    run(`DELETE FROM attachments WHERE hash ${IN_LIST} AND ${NOT_HELD}`, files),
    run(`DELETE FROM gifs WHERE hash ${IN_LIST}`, files),
    run(`DELETE FROM community_emoji WHERE hash ${IN_LIST}`, files),
  ];
}
