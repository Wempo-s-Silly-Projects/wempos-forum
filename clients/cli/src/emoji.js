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

// The emoji picker, for a terminal: find one by its name. The emoji and their
// names are the website's (emoji-data.js and shortcodes.js are copies).
import { EMOJI_GROUPS } from "./emoji-data.js";
import { FACES, FORUM_EMOJI, MORE_FLAGS, PRIDE_FLAGS, shortcodePicture } from "./shortcodes.js";

// None, then light to dark.
const TONES = Object.freeze(["", "\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"]);
export const DARKEST = TONES.length - 1;
const MOST_RECENT = 24;
const MOST_FOUND = 120;

/** The tone goes right behind the first character, in place of its "draw me in colour" mark. */
export function withTone(char, tone) {
  if (!TONES[tone]) return char;
  const [first, ...rest] = char;
  return first + TONES[tone] + rest.slice(rest[0] === "\u{FE0F}" ? 1 : 0).join("");
}

const unpack = (packed) => packed.split("|").map((entry) => {
  const [char, slug, tones] = entry.split("~");
  return { slug, char, tones: tones === "t" };
});
/** The ones that only exist here are written as :name:. */
const named = (names) => [...names].sort().map((slug) => ({ slug, char: `:${slug}:` }));

/** { group: [{ slug, char, tones }] }. community: what GET /api/emoji gives. */
export function emojiGroups(community = []) {
  const theirs = community.map(({ name }) => name).filter((name) => /^[a-z0-9_]{1,80}$/.test(name) && !shortcodePicture(name));
  return {
    ...Object.fromEntries(Object.entries(EMOJI_GROUPS).map(([name, packed]) => [name, unpack(packed)])),
    pride: named([...PRIDE_FLAGS, ...MORE_FLAGS]),
    custom: [...named(FORUM_EMOJI), ...named(FACES)],
    ...(theirs.length && { community: named(theirs) }),
  };
}

/** Every word has to be in the name: "red heart" finds red_heart. */
export function findEmoji(entries, typed) {
  const words = typed.toLowerCase().split(/[\s_:]+/).filter(Boolean);
  return words.length ? entries.filter(({ slug }) => words.every((word) => slug.includes(word))).slice(0, MOST_FOUND) : [];
}

export const remembered = (slug, before = []) => [slug, ...before.filter((other) => other !== slug)].slice(0, MOST_RECENT);
export const emojiLines = (entries, tone = 0) => entries.map(({ slug, char, tones }) => `${tones ? withTone(char, tone) : char}  ${slug}`);
