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

// users.auth_epoch (migration 0133): a counter that moves whenever a
// member's sign-ins elsewhere must end: a new password, sign out
// everywhere, a role change or a ban. Wempo Accounts stores the epoch in
// its sessions and the blog and chat store it from a ticket redeem; any of
// them that sees a different number treats its session as over. The forum's
// own sessions are deleted directly by the same writes.
import type { ForumDb, ForumStatement } from "./forum-db.ts";

// The one bump. Returns the statement so callers put it in the same batch
// as the write that caused it.
export function bumpAuthEpoch(db: ForumDb, userId: number): ForumStatement {
  return db.prepare("UPDATE users SET auth_epoch = auth_epoch + 1 WHERE id = ?").bind(userId);
}

// The SET clause fragment for a write that already updates the users row
// (set-password does, so the bump can't be split from the new hash).
export const AUTH_EPOCH_BUMP_SQL = "auth_epoch = auth_epoch + 1";
