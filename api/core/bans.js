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

// Putting a ban in force and lifting it. Staff do it by hand (bans.js), a case
// does it (case-store.js), and AutoMod does it.
import { ACTIVE_BAN_SQL } from "./visibility.js";

/** The case with this public id. Binds the id. */
export const CASE_ID_SQL = "(SELECT id FROM mod_cases WHERE public_id = ?)";

/** The member's ban that counts right now, or null. */
export const activeBan = (database, userId) => database.prepare(
  "SELECT id, case_id FROM bans WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > CAST(strftime('%s','now') AS INTEGER)) " +
    "ORDER BY id DESC LIMIT 1",
).bind(userId).first();

/**
 * Bans a member and signs them out everywhere. Someone who is banned already
 * stays banned as they were: then the second result wrote no row. `networks`
 * also keeps the networks they used from signing in or up.
 */
export const banStatements = (database, { userId, staffId, reason, expiresAt, networks = false, publicId = null }, now) => [
  database.prepare(
    "UPDATE bans SET revoked_at = ?, revoked_by = ?, revocation_reason = 'Expired automatically' " +
      "WHERE user_id = ? AND revoked_at IS NULL AND expires_at IS NOT NULL AND expires_at <= ?",
  ).bind(now, staffId, userId, now),
  database.prepare(
    `INSERT INTO bans (user_id, reason, created_at, created_by, expires_at, case_id) SELECT ?, ?, ?, ?, ?, ${CASE_ID_SQL} WHERE NOT ${ACTIVE_BAN_SQL("?")}`,
  ).bind(userId, reason, now, staffId, expiresAt, publicId, userId),
  // Right behind the ban, because it asks whether that wrote a row.
  ...(networks ? [database.prepare(
    "INSERT OR IGNORE INTO banned_ips (ip_hash, ban_id, created_at) SELECT ip_hash, (SELECT MAX(id) FROM bans WHERE user_id = ?), ? FROM known_ips WHERE user_id = ? AND changes() = 1",
  ).bind(userId, now, userId)] : []),
  database.prepare(`DELETE FROM sessions WHERE user_id = ? AND ${ACTIVE_BAN_SQL("?")}`).bind(userId, userId),
];

/** Lifts one ban, and gives back the networks that ban took. The first result says whether it was still there. */
export const liftBanStatements = (database, { banId, staffId, reason }, now) => [
  database.prepare("UPDATE bans SET revoked_at = ?, revoked_by = ?, revocation_reason = ? WHERE id = ? AND revoked_at IS NULL")
    .bind(now, staffId, reason, banId),
  database.prepare("DELETE FROM banned_ips WHERE ban_id = ?").bind(banId),
];
