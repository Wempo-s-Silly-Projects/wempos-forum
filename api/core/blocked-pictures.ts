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

import type { ForumDb } from "./forum-db.ts";

// Pictures removed under a TAKE IT DOWN request (api/take-it-down.ts), or taken
// down by a request's clock while a person still has to decide.
export async function isNciiBlockedHash(db: ForumDb, hash: unknown): Promise<boolean> {
  if (typeof hash !== "string" || !hash) return false;
  return Boolean(await db.prepare(
    "SELECT 1 FROM ncii_hashes WHERE hash = ?1 " +
      "UNION ALL SELECT 1 FROM removal_targets WHERE image_key = ?1 AND revoked = 1 " +
      "UNION ALL SELECT 1 FROM removal_suspects WHERE image_key = ?1 AND revoked = 1 LIMIT 1",
  ).bind(hash).first());
}
