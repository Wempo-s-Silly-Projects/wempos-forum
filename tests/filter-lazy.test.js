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

// The word filter builds its regexes only when a text needs them. These tests
// hold it to the answers it gave when it built all of them up front.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyWordFilter, containsFilteredWord } from "../api/filter.js";
import { WordIndex, holdsStretched, letterRuns, likelyRegexes, patternNeedles, lazyPattern, sameCase } from "../api/core/filter-lazy.js";
import { BUILTIN_FILTER_WORDS } from "../api/filterstore.js";

const entry = (skeleton) => ({ skeleton, ...letterRuns(skeleton) });
const stretchy = (word) => word.replace(/(.)\1*/g, (run, letter) => `${letter}{${run.length},}`);

test("the built-in patterns can wait until a text holds their letters", () => {
  const patterns = BUILTIN_FILTER_WORDS.split("\n").filter((line) => line.startsWith("/"));
  const waiting = patterns.filter((line) => patternNeedles(line.slice(1, line.lastIndexOf("/")), "u")?.length);
  assert.ok(patterns.length > 500);
  assert.ok(patterns.length - waiting.length <= 5, `${patterns.length - waiting.length} of ${patterns.length} always run`);
});

test("a pattern's needles are what it can't match without", () => {
  assert.deepEqual(patternNeedles("(?<![\\p{L}\\p{N}])Soup[\\p{L}\\p{N}]*er(?![\\p{L}\\p{N}])", "u"), ["soup", "er"]);
  assert.deepEqual(patternNeedles("so+up\\s+a\\+b", ""), ["a+b", "so", "up"]);
  for (const other of ["a|b", "a?b", "a{2}", "[ab]c", "(ab)c", "a.b", "\\bsoup", "^soup", "a*", "\\p{L}x"]) assert.equal(patternNeedles(other, ""), null, other);
  assert.equal(patternNeedles("soup", "y"), null);
});

test("letters that count as the same without case are spelled the same", () => {
  const cased = [];
  for (let code = 1; code < 0x3000; code++) {
    const unit = String.fromCharCode(code);
    if (unit.toLowerCase() !== unit || unit.toUpperCase() !== unit) cased.push(unit);
  }
  const all = cased.join("");
  for (const letter of "abcdefghijklmnopqrstuvwxyzßςσеорсухіјабвгґдёжзийклмнптуфцчшщъыьэюяąćęłńóśźżäöüéèêñç") {
    for (const flags of ["giu", "gi"]) {
      for (const [same] of all.matchAll(new RegExp(letter, flags))) assert.equal(sameCase(same), sameCase(letter), `${same} and ${letter}`);
    }
  }
});

test("runs of letters answer like the stretchy regex did", () => {
  const letters = "aab";
  const tokens = [""];
  for (const token of tokens) if (token.length < 7) for (const letter of new Set(letters)) tokens.push(token + letter);
  for (const word of ["ab", "aab", "abb", "aba", "abba", "bb"]) {
    const index = new WordIndex([entry(word)]);
    for (const token of tokens) {
      assert.equal(index.has(token), new RegExp(`^${stretchy(word)}$`).test(token), `${word} is ${token}`);
      assert.equal(holdsStretched(token, letterRuns(token).letters, entry(word)), new RegExp(stretchy(word)).test(token), `${word} in ${token}`);
    }
  }
});

test("a text without the letters builds nothing", () => {
  const broken = lazyPattern(["soup"], "(", "giu");
  assert.deepEqual(likelyRegexes([broken], "bread and butter"), []);
  assert.throws(() => likelyRegexes([broken], "SOUP"), SyntaxError);
});

test("a list ending in the built-in one still holds the owner's own words", () => {
  const list = `soup\n/k+ale/\n${BUILTIN_FILTER_WORDS}`;
  assert.equal(applyWordFilter("sooup, kkale and shit", list), "#####, ##### and ####");
  assert.equal(applyWordFilter("sooup, kkale and shit", BUILTIN_FILTER_WORDS), "sooup, kkale and ####");
});

test("lookalike capitals, other alphabets and owner patterns still mask", () => {
  assert.equal(applyWordFilter("a \u017Foup!", "/soup/u"), "a ####!");
  assert.equal(applyWordFilter("\u212Aale", "/kale/u"), "####");
  assert.equal(applyWordFilter("ΣΑΣ σας", "/σασ/u"), "### ###");
  assert.equal(applyWordFilter("\u00E9soup soup", "/(?<![\\p{L}\\p{N}])soup/u"), "\u00E9soup ####");
  assert.equal(applyWordFilter("soooup s.o.u.p saoup", "soup"), "###### ####### #####");
  assert.equal(applyWordFilter("minestrone soups", "*soup*\n*nest*"), "########## #####");
  assert.equal(containsFilteredWord("bigsooupfan", "soup"), true);
  assert.equal(containsFilteredWord("bigsopfan", "soup"), false);
});
