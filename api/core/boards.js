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

// The boards, and the one check every board name goes through.
import { BOARDS } from "../../public/js/shared/boards.js";
import { HttpError } from "./errors.js";
import { ACTIVE_BAN_SQL } from "./visibility.js";

export { BOARDS };

export const GENERAL_BOARD = "general";
export const SUGGESTIONS_BOARD = "suggestions";

// Own keys only, so a name like "constructor" is never a board.
export const boardNamed = (name) => (typeof name === "string" && Object.hasOwn(BOARDS, name) ? BOARDS[name] : null);

/** Everyone reads and replies there, but only staff start posts. */
export const isStaffOnlyBoard = (name) => boardNamed(name)?.staffOnly === true;

export const boardHead = (name) => boardNamed(name) ?? BOARDS[GENERAL_BOARD];

/** The board a request names: general when it names none, 400 for a made-up one. */
export function boardField(value) {
  if (value === undefined || value === null || value === "") return GENERAL_BOARD;
  if (!boardNamed(value)) throw new HttpError(400, "that board isn't available.");
  return value;
}

/** Likes minus dislikes on post `p`, leaving out banned members' reactions. */
export const SUGGESTION_SCORE_SQL =
  "(SELECT COALESCE(SUM(CASE r.value WHEN 'like' THEN 1 ELSE -1 END), 0) " +
  `FROM reactions r WHERE r.post_id = p.id AND NOT ${ACTIVE_BAN_SQL("r.user_id")})`;
