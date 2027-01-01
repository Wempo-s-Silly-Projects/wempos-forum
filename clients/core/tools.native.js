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

// The core's copies of the website's writing tools against the website's own:
// lowering capitals and finding emoji.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { isShouting, sentenceCase } from "../../public/js/write/caps.js";
import { EMOJI_GROUPS } from "../../public/js/write/emoji-data.js";
import { findEmoji, unpack, withTone } from "../../public/js/write/emoji-picker.js";
import { EMOJI_FILE, madeEmoji } from "./emoji.js";

const PIECES = ["WHY", "SO", "LOUD", "i", "I", "i'm", "ÉCOUTE", "ß", "ΣΑΣ", "水の音", "é", "_", "1", ".", "!", "?", "\n", " ", "\u00a0", "-", ",", "@Bob-1", "@", "x@YOU", "`", "`AS IT IS`", "HTTPS://A.example/B", "http://", "||hidden||",
  "**", "red", "heart", ":", "wave", "hand", "😀", "İ", "a".repeat(60)];
// Always the same "random", so a failure can be looked at again.
let at = 20261231;
const pick = (limit) => {
  at = (at * 48271) % 2147483647;
  return at % limit;
};
const TEXTS = ["", ..."WHY IS IT SO LOUD, BOB|red heart|HAND".split("|"), ...Array.from({ length: 4000 }, () => Array.from({ length: 1 + pick(14) }, () => PIECES[pick(PIECES.length)]).join(["", " "][pick(2)]))];
const TONES = ["", "\u{1F3FB}", "\u{1F3FF}"];

test("the committed emoji are up to date (node clients/core/emoji.js)", () => assert.equal(readFileSync(EMOJI_FILE, "utf8"), madeEmoji()));

test("the core's writing tools do what the website's do", () => {
  const run = spawnSync("cargo", ["run", "--quiet", "--package", "wempos-forum-core", "--example", "read_tools"], {
    cwd: join(import.meta.dirname, ".."), input: JSON.stringify(TEXTS), encoding: "utf8", maxBuffer: 1 << 28, env: process.env,
  });
  assert.equal(run.status, 0, run.stderr);
  const { texts, emoji } = JSON.parse(run.stdout);
  const all = Object.values(EMOJI_GROUPS).flatMap(unpack);
  assert.deepEqual(emoji, all.map(({ slug, char, tones }) => [slug, TONES.map((tone) => (tones ? withTone(char, tone) : char))]));
  TEXTS.forEach((text, index) => {
    assert.deepEqual(texts[index], [isShouting(text), sentenceCase(text), findEmoji(all, text).map(({ slug }) => slug)], JSON.stringify(text));
  });
});
