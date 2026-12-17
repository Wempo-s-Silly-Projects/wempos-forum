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

// v4.0 split: the board vocabulary and its single whitelist gate. Moved
// verbatim from api/posts.ts (which read it before any SQL ran — the same
// contract holds here: every writer must pass through boardField).
import { HttpError } from "./core/http.ts";
import { ACTIVE_BAN_SQL } from "./core/visibility.ts";

// Board whitelist (categories, v3.1, Discourse-style): general chatter,
// game dev/work, showing things off, bugs & troubleshooting, suggestions
// (score-sorted, resolvable), and Updates — a staff-only-topics site-news
// category (everyone reads and replies; only admins/owners may start
// topics). The whitelist lives here because SQLite cannot gain a CHECK via
// ALTER TABLE ADD COLUMN — the handler layer is the gate.
export const BOARD_VALUES = ["general", "suggestions", "game-dev", "showcase", "help", "updates", "polls"];
export const SUGGESTIONS_BOARD = "suggestions";
export const UPDATES_BOARD = "updates";
export const POLLS_BOARD = "polls";
// Staff-only boards (v5.15): everyone reads and replies, only the owner and
// admins start topics. One list, checked by every topic-creating path
// (posts-write.mjs and the MCP create_post tool), so a new staff-only board
// can never be gated in one place and open in another.
export const STAFF_ONLY_BOARDS = Object.freeze([UPDATES_BOARD, POLLS_BOARD]);
export const isStaffOnlyBoard = (board: unknown): boolean =>
  typeof board === "string" && (STAFF_ONLY_BOARDS as readonly string[]).includes(board);
export const GENERAL_BOARD_DEFAULT = "general";

// Board heads (v5.96.0): the English display label and description the
// server writes into /c/<board> titles and thread descriptions (the client
// translates its own from public/locales). Pinned to en.json's
// boards.*Label / boards.*Blurb by tests/wave596-search.test.mjs.
export const BOARD_HEADS = Object.freeze({
  general: {
    label: "general chatter",
    blurb: "everyday chatter. talk about whatever's on your mind :3",
  },
  "game-dev": {
    label: "game dev stuff",
    blurb: "devlogs, works in progress and hangout builds. come see what everyone's cooking!",
  },
  showcase: {
    label: "show & tell",
    blurb: "made something cool? show it off! games, art, sites, anything goes.",
  },
  help: {
    label: "help & bugs",
    blurb: "something broke or you're stuck? ask here and we'll figure it out!",
  },
  suggestions: {
    label: "ideas & suggestions",
    blurb: "got an idea for the forum? drop it here! sorted by likes, and admins mark them resolved or declined.",
  },
  updates: {
    label: "forum news",
    blurb: "what's new on the forum, straight from the admins. everyone can reply, only admins can post.",
  },
  polls: {
    label: "polls",
    blurb: "vote on stuff and help decide what changes on the forum!",
  },
});
// Own keys only, so a name like "constructor" falls back to general too.
const HEADS_BY_NAME: Readonly<Record<string, (typeof BOARD_HEADS)[keyof typeof BOARD_HEADS]>> = BOARD_HEADS;
export const boardHead = (board: unknown) =>
  (typeof board === "string" && Object.hasOwn(HEADS_BY_NAME, board) ? HEADS_BY_NAME[board] : undefined) ??
  BOARD_HEADS[GENERAL_BOARD_DEFAULT];

export function boardField(value: unknown): string {
  if (value === undefined || value === null || value === "") return GENERAL_BOARD_DEFAULT;
  if (typeof value === "string" && BOARD_VALUES.includes(value)) return value;
  throw new HttpError(400, "that board isn't available.");
}

// Net reaction score for the Suggestions feed: likes minus dislikes, computed
// from the reactions rows themselves (reactions.value CHECK-constrains to
// 'like'/'dislike'; one row per post+user, so the score is the net of both
// directions — dislikes count against). A zero-score thread is a real page
// row: COALESCE keeps every thread visible even with no reactions at all.
// (v4.0 ledger — plan resolved this constant's home to boards.mjs at Task 2
// implementation: it is the "p" table alias contract of the Suggestions
// feed's ORDER BY, pure board semantics.)
export const SUGGESTION_SCORE_SQL =
  "(SELECT COALESCE(SUM(CASE r.value WHEN 'like' THEN 1 ELSE -1 END), 0) " +
  // Wave 40: banned reactors drop out, matching POST_SELECT's like/dislike
  // counts (the score cursor is encoded from those).
  "FROM reactions r WHERE r.post_id = p.id AND NOT " + ACTIVE_BAN_SQL("r.user_id") + ")";
