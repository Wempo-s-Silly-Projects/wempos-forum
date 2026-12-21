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

// Username rules for new accounts (Discourse-parity D10): Discourse's
// min_username_length, max_username_length and reserved_usernames. They only
// apply when an account is made, so existing names keep working. The hard
// shape (3-24 of A-Z, a-z, 0-9, _) still comes first; these can only narrow
// it. Unicode usernames are deliberately not offered: lookalike letters make
// impersonation too easy.
import { HttpError } from "./http.ts";
import { getNumberSetting, getSetting } from "./site-settings.ts";
import { normalizeUsernameForFilter } from "../filter.ts";

// The forum's AI agents (2026-12-20, coordinator call): their names wear the
// "AI" badge (src/client/bots.ts), so nobody may sign up as them or as a
// lookalike, whatever reserved_usernames says. Compared by skeleton: case,
// invisible characters, homoglyphs and leet folded (the word filter's
// normalizer), separators dropped, and l/1/i treated as one letter. Existing
// accounts are untouched; this only runs at sign-up.
export const AI_AGENT_USERNAMES = Object.freeze(["WemposClaude", "WempoGPT"]);
const agentSkeleton = (value: unknown): string =>
  normalizeUsernameForFilter(value).replace(/[^\p{L}\p{N}]/gu, "").replace(/l/g, "i");
const AI_AGENT_SKELETONS = new Set(AI_AGENT_USERNAMES.map(agentSkeleton));

export function isAiAgentLookalike(username: unknown): boolean {
  return AI_AGENT_SKELETONS.has(agentSkeleton(username));
}

// One reserved entry: letters, numbers, _ and * (any run of characters).
export const RESERVED_ENTRY = /^[A-Za-z0-9_*]{1,24}$/;

// "admin|mod*|*bot" -> ["admin", "mod*", "*bot"], lowercased. Throws 400 on a
// bad entry so the settings page can say what's wrong.
export function cleanReservedList(text: unknown): string {
  const entries = String(text).split("|").map((entry) => entry.trim().toLowerCase()).filter(Boolean);
  for (const entry of entries) {
    if (!RESERVED_ENTRY.test(entry) || entry.replaceAll("*", "") === "") {
      throw new HttpError(400, "list names with | between them, using letters, numbers, _ and *.");
    }
  }
  return [...new Set(entries)].join("|");
}

// Plain glob match, no RegExp: a list of "a*a*a*..." entries can't make a
// sign-up backtrack. Two pointers, remembering the last * to fall back to.
function globMatch(pattern: string, name: string): boolean {
  let p = 0, n = 0, star = -1, mark = 0;
  while (n < name.length) {
    if (p < pattern.length && pattern[p] === name[n]) { p += 1; n += 1; }
    else if (p < pattern.length && pattern[p] === "*") { star = p; mark = n; p += 1; }
    else if (star !== -1) { p = star + 1; mark += 1; n = mark; }
    else return false;
  }
  while (pattern[p] === "*") p += 1;
  return p === pattern.length;
}

export function isReserved(username: unknown, list: unknown): boolean {
  const name = String(username).toLowerCase();
  return String(list).split("|").filter(Boolean).some((entry) => globMatch(entry, name));
}

export async function assertUsernameRules(env: Env, request: Request, username: unknown): Promise<void> {
  const [minimum, maximum, reserved] = await Promise.all([
    getNumberSetting(env, "min_username_length", request),
    getNumberSetting(env, "max_username_length", request),
    getSetting(env, "reserved_usernames", request),
  ]);
  const length = String(username).length;
  // A max set below the min can't lock sign-ups out: the min wins.
  const ceiling = Math.max(minimum, maximum);
  if (length < minimum || length > ceiling) {
    throw new HttpError(400, `usernames here need ${minimum}–${ceiling} characters.`);
  }
  // Same generic answer as the word filter: no hint at the list.
  if (isAiAgentLookalike(username)) throw new HttpError(400, "that username isn't allowed.");
  if (reserved && isReserved(username, reserved)) throw new HttpError(400, "that username isn't allowed.");
}
