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

// Old names -> forum usernames and tags. No database here: the writer finds
// out whether a name is still free.
import { isAiAgentLookalike } from "../core/username-rules.js";

const USERNAME_MIN = 3;
const USERNAME_MAX = 24;
const TAG_MIN = 2;
const TAG_MAX = 24;

// Letters NFKD doesn't take apart into a plain letter and an accent.
const SPELLED_OUT = Object.freeze({
  ß: "ss", ẞ: "SS", æ: "ae", Æ: "AE", œ: "oe", Œ: "OE", ø: "o", Ø: "O", đ: "d", Đ: "D",
  ł: "l", Ł: "L", þ: "th", Þ: "Th", ð: "d", Ð: "D", ı: "i", ħ: "h", Ħ: "H",
});

/** "Zoë Łukasz" -> "Zoe Lukasz". */
export const transliterate = (text) =>
  Array.from(text.normalize("NFKD"), (char) => SPELLED_OUT[char] ?? char).join("").replace(/\p{M}+/gu, "");

const fold = (text) => transliterate(text || "")
  .replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, USERNAME_MAX).replace(/_+$/g, "");

/** base + suffix, with base cut so the whole still fits. */
export const withSuffix = (base, suffix) => base.slice(0, USERNAME_MAX - suffix.length) + suffix;

/**
 * The name an old member gets when it is free: 3 to 24 of [A-Za-z0-9_]. A
 * lookalike of the forum's AI agents gets "_old", so nobody imported wears
 * their badge.
 */
export function baseUsername(displayName, sourceUsername) {
  const name = (fold(displayName) || fold(sourceUsername) || "member").padEnd(USERNAME_MIN, "_");
  return isAiAgentLookalike(name) ? withSuffix(name, "_old") : name;
}

/** Try 1 is the name itself, try 2 is name_2, and so on. */
export const usernameCandidate = (base, attempt) => (attempt <= 1 ? base : withSuffix(base, "_" + attempt));

/** A place's name as a tag address: 2 to 24 lowercase letters, digits and hyphens. */
export function tagSlug(name) {
  const slug = transliterate(name || "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, TAG_MAX).replace(/-+$/g, "") || "imported";
  return slug.length < TAG_MIN ? slug + "-x" : slug;
}

/** A tag's label: the place's name in 24 characters at most, never empty. */
export const tagLabel = (name) =>
  Array.from((name || "").replace(/[\s\0]+/g, " ").trim()).slice(0, TAG_MAX).join("").trim() || "imported";
