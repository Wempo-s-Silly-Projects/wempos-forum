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

// The reserved_usernames list (Discourse's setting of the same name):
// "admin|mod*|*bot", lowercase, with * standing for any run of characters.
// Sign-up checks (length limits, AI-agent lookalikes) live with sign-up.

import { HttpError } from "./errors.js";
import { getNumberSetting, getSetting } from "./settings.js";
import { normalizeUsernameForFilter } from "../filter.js";

// The forum's AI agents wear the "AI" badge, so nobody may sign up as them or
// as a lookalike, whatever reserved_usernames says. Compared by skeleton: the
// word filter's normalizer (case, invisible characters, homoglyphs, leet),
// separators dropped, and l folded into i. Only runs at sign-up.
export const AI_AGENT_USERNAMES = Object.freeze(["WemposClaude", "WempoGPT"]);
const agentSkeleton = (value) => normalizeUsernameForFilter(value).replace(/[^\p{L}\p{N}]/gu, "").replace(/l/g, "i");
const AI_AGENT_SKELETONS = new Set(AI_AGENT_USERNAMES.map(agentSkeleton));

export const isAiAgentLookalike = (username) => AI_AGENT_SKELETONS.has(agentSkeleton(username));

// One entry: letters, numbers, _ and *.
export const RESERVED_ENTRY = /^[A-Za-z0-9_*]{1,24}$/;

/** The list to store, lowercased and deduplicated; 400 on a bad entry. */
export function cleanReservedList(text) {
  const entries = String(text).split("|").map((entry) => entry.trim().toLowerCase()).filter(Boolean);
  for (const entry of entries) {
    if (!RESERVED_ENTRY.test(entry) || entry.replaceAll("*", "") === "") {
      throw new HttpError(400, "list names with | between them, using letters, numbers, _ and *.");
    }
  }
  return [...new Set(entries)].join("|");
}

// A plain glob match with no RegExp, so "a*a*a*..." can't make sign-up
// backtrack: two pointers, falling back to the last * seen.
function globMatch(pattern, name) {
  let p = 0;
  let n = 0;
  let star = -1;
  let mark = 0;
  while (n < name.length) {
    if (p < pattern.length && pattern[p] === name[n]) {
      p += 1;
      n += 1;
    } else if (p < pattern.length && pattern[p] === "*") {
      star = p;
      mark = n;
      p += 1;
    } else if (star !== -1) {
      p = star + 1;
      mark += 1;
      n = mark;
    } else {
      return false;
    }
  }
  while (pattern[p] === "*") p += 1;
  return p === pattern.length;
}

/** True when the name matches an entry of the stored list. */
export function isReserved(username, list) {
  const name = String(username).toLowerCase();
  return String(list).split("|").filter(Boolean).some((entry) => globMatch(entry, name));
}

/** The owner's sign-up name rules (length range, reserved list, AI lookalikes). */
export async function assertUsernameRules(env, request, username) {
  const [minimum, maximum, reserved] = await Promise.all([
    getNumberSetting(env, "min_username_length", request),
    getNumberSetting(env, "max_username_length", request),
    getSetting(env, "reserved_usernames", request),
  ]);
  const length = String(username).length;
  const ceiling = Math.max(minimum, maximum);
  if (length < minimum || length > ceiling) throw new HttpError(400, `usernames here need ${minimum}–${ceiling} characters.`, { code: "username_length" });
  if (isAiAgentLookalike(username)) throw new HttpError(400, "that username isn't allowed.");
  if (reserved && isReserved(username, reserved)) throw new HttpError(400, "that username isn't allowed.");
}
