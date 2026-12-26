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

// Community import: turning old names into forum usernames and tag slugs.
// Pure functions, no database: the writer adds collision suffixes.
import { isAiAgentLookalike } from "../core/username-rules.ts";

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 24;
export const TAG_SLUG_MIN = 2;
export const TAG_SLUG_MAX = 24;

// Letters NFKD doesn't take apart into a base letter + accent.
const SPECIAL_LETTERS: Readonly<Record<string, string>> = Object.freeze({
  ß: "ss", ẞ: "SS", æ: "ae", Æ: "AE", œ: "oe", Œ: "OE", ø: "o", Ø: "O", đ: "d", Đ: "D",
  ł: "l", Ł: "L", þ: "th", Þ: "Th", ð: "d", Ð: "D", ı: "i", ħ: "h", Ħ: "H",
});

/** Accents off, special letters spelled out: "Zoë Łukasz" -> "Zoe Lukasz". */
export function transliterate(text: string): string {
  return [...text.normalize("NFKD")]
    .map((char) => SPECIAL_LETTERS[char] ?? char)
    .join("")
    .replace(/\p{M}+/gu, "");
}

/** Text -> [A-Za-z0-9_] with single underscores between words, no edges. */
function foldToUsernameChars(text: string): string {
  return transliterate(text)
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, USERNAME_MAX)
    .replace(/_+$/g, "");
}

/** The username an old member gets before collision suffixes:
 *  displayName folded, else sourceUsername folded, else "member". Always
 *  3-24 characters of [A-Za-z0-9_]. Lookalikes of the forum's AI agents
 *  get "_old" so nobody imported wears the AI badge. */
export function baseUsername(displayName: string, sourceUsername: string): string {
  let name = foldToUsernameChars(displayName || "");
  if (name === "") name = foldToUsernameChars(sourceUsername || "");
  if (name === "") name = "member";
  while (name.length < USERNAME_MIN) name += "_";
  if (isAiAgentLookalike(name)) name = withSuffix(name, "_old");
  return name;
}

/** base + suffix, cutting base so the whole stays within 24 characters. */
export function withSuffix(base: string, suffix: string): string {
  return base.slice(0, USERNAME_MAX - suffix.length) + suffix;
}

/** Candidate n (1 = the base itself, 2 = base_2, ...). */
export function usernameCandidate(base: string, attempt: number): string {
  return attempt <= 1 ? base : withSuffix(base, "_" + attempt);
}

/** A place name -> tag slug: lowercase letters, digits and hyphens, 2-24. */
export function tagSlug(name: string): string {
  let slug = transliterate(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, TAG_SLUG_MAX)
    .replace(/-+$/g, "");
  if (slug === "") slug = "imported";
  while (slug.length < TAG_SLUG_MIN) slug += "-x";
  return slug.slice(0, TAG_SLUG_MAX);
}

/** A tag label: the place name trimmed to 24 characters, never empty. */
export function tagLabel(name: string): string {
  const label = [...(name || "").replace(/\s+/g, " ").trim()].slice(0, TAG_SLUG_MAX).join("").trim();
  return label === "" ? "imported" : label;
}
