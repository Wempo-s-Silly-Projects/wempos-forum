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

// A report AutoMod files about something a member wrote, for staff to look at.
// One each: a second reason for the same post adds nothing. Without an author
// it's about the words only, and goes on nobody's record.
const MAX_REASON = 480;

export const automodReport = (database, { type = "post", targetId, authorId, reason, now }) => database.prepare(
  "INSERT INTO automod_actions (actor, action, target_type, target_id, target_user_id, reason, created_at) " +
    "SELECT 'AutoMod', 'report', ?1, ?2, ?3, ?4, ?5 WHERE NOT EXISTS (" +
    "SELECT 1 FROM automod_actions WHERE action = 'report' AND target_type = ?1 AND target_id = ?2)",
).bind(type, targetId, authorId, reason.slice(0, MAX_REASON), now);
