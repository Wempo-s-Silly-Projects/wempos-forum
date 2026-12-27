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

// Pictures removed under a take-it-down request (migration 0129,
// api/take-it-down.ts) stay down everywhere. Every route that stores or
// approves an image asks here.
import { type ForumDb, type ForumStatement } from "./forum-db.ts";
import { sha256Hex } from "./crypto.ts";

export const REMOVED_IMAGE_MESSAGE = "this image can't be posted here.";

// Hashes removed under a TAKE IT DOWN request.
export async function isNciiBlockedHash(db: ForumDb, hash: unknown): Promise<boolean> {
  if (typeof hash !== "string" || !hash) return false;
  return Boolean(await db.prepare("SELECT 1 FROM ncii_hashes WHERE hash = ? LIMIT 1").bind(hash).first());
}

export async function isRemovedUpload(db: ForumDb, image: { readonly bytes: Uint8Array }): Promise<boolean> {
  return isNciiBlockedHash(db, await sha256Hex(image.bytes));
}

const marks = (count: number): string => Array.from({ length: count }, () => "?").join(", ");
// Rows on held posts or by held accounts are never deleted (the triggers
// would refuse the whole batch); revocation already stops them being served.
const NOT_HELD_SQL =
  "NOT EXISTS (SELECT 1 FROM legal_holds h WHERE (h.target_kind = 'post' AND h.target_id = attachments.post_id) " +
  "OR (h.target_kind = 'user' AND h.target_id = attachments.created_by))";

// Revokes and blocks every hash, and deletes every same-hash upload, library
// GIF and community emoji.
export function removeCopiesStatements(
  db: ForumDb, hashes: readonly string[], ownerId: number | null, requestId: number | null, now: number,
): ForumStatement[] {
  if (hashes.length === 0) return [];
  const list = marks(hashes.length);
  return [
    ...hashes.flatMap((hash) => [
      db.prepare(
        "INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) VALUES (?, ?, ?) " +
          "ON CONFLICT(hash) DO UPDATE SET revoked_at = excluded.revoked_at, revoked_by = excluded.revoked_by",
      ).bind(hash, now, ownerId),
      db.prepare("INSERT OR IGNORE INTO ncii_hashes (hash, request_id, created_at) VALUES (?, ?, ?)").bind(hash, requestId, now),
    ]),
    db.prepare(`DELETE FROM attachments WHERE hash IN (${list}) AND ${NOT_HELD_SQL}`).bind(...hashes),
    db.prepare(`DELETE FROM gifs WHERE hash IN (${list})`).bind(...hashes),
    db.prepare(`DELETE FROM community_emoji WHERE hash IN (${list})`).bind(...hashes),
  ];
}
