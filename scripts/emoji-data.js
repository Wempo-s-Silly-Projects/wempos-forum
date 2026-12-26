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

// Writes public/js/write/emoji-data.js, the emoji picker's list, from
// Unicode's own scripts/emoji/emoji-test.txt: pnpm emoji:data
import { readFileSync, writeFileSync } from "node:fs";

const at = (path) => new URL(`../${path}`, import.meta.url);
const SOURCE = "scripts/emoji/emoji-test.txt";
const TARGET = "public/js/write/emoji-data.js";

const GROUPS = Object.freeze({
  "Smileys & Emotion": "smileys", "People & Body": "people", "Animals & Nature": "animals", "Food & Drink": "food", "Travel & Places": "travel",
  Activities: "activities", Objects: "objects", Symbols: "symbols", Flags: "flags",
});
const LIGHT = "1F3FB";
const TONES = [LIGHT, "1F3FC", "1F3FD", "1F3FE", "1F3FF"];
const IN_COLOUR = "FE0F";
// The middle finger isn't on offer; the server stops it in posts and chat too.
const NOT_OFFERED = ["1F595"];

/** "man's shoe" -> "man_s_shoe", "keycap: #" -> "keycap_hash" */
const slugOf = (name) => name.replaceAll("#", "hash").replaceAll("*", "asterisk").normalize("NFKD").replace(/\p{Mn}/gu, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

const inLightTone = ([first, ...rest]) => [first, LIGHT, ...(rest[0] === IN_COLOUR ? rest.slice(1) : rest)].join(" ");

/** { smileys: "😀~grinning_face|...", ... }; an emoji that comes in skin tones ends in "~t". */
export function emojiGroups(text) {
  const found = [];
  let group;
  for (const line of text.split("\n")) {
    if (line.startsWith("# group: ")) group = GROUPS[line.slice("# group: ".length).trim()];
    const [, codes, name] = /^([0-9A-F ]+?) *; fully-qualified +# \S+ E[\d.]+ (.+)$/.exec(line) ?? [];
    if (codes && group) found.push({ group, codes: codes.split(" "), name });
  }
  const known = new Set(found.map(({ codes }) => codes.join(" ")));
  const listed = found.filter(({ codes }) => !codes.some((code) => TONES.includes(code) || NOT_OFFERED.includes(code)));
  const pack = ({ codes, name }) => String.fromCodePoint(...codes.map((code) => parseInt(code, 16))) + `~${slugOf(name)}` + (known.has(inLightTone(codes)) ? "~t" : "");
  return Object.fromEntries(Object.values(GROUPS).map((key) => [key, listed.filter((entry) => entry.group === key).map(pack).join("|")]));
}

export function emojiModule(text) {
  const notice = readFileSync(at("public/js/app.js"), "utf8").split("\n\n")[0];
  const version = /^# Version: ([\d.]+)/m.exec(text)[1];
  const groups = Object.entries(emojiGroups(text)).map(([key, packed]) => `  ${key}: ${JSON.stringify(packed)},\n`);
  return `${notice}

// The emoji picker's list: Unicode ${version}'s characters and names (Unicode
// License v3, https://www.unicode.org/license.txt). Don't edit it by hand:
// pnpm emoji:data writes it. "~t": it comes in skin tones.
export const EMOJI_GROUPS = Object.freeze({
${groups.join("")}});
`;
}

export const readSource = () => readFileSync(at(SOURCE), "utf8");

if (import.meta.main) writeFileSync(at(TARGET), emojiModule(readSource()));
