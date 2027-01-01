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

import assert from "node:assert/strict";
import { test } from "node:test";
import { applyWordFilter, containsFilteredWord, isPatternTooSlow, normalizeUsernameForFilter, splitFilterEntries } from "../api/filter.js";
import { BUILTIN_FILTER_WORDS } from "../api/filterstore.js";
import { asciiPattern, compileRegexEntry, lazyPattern, patternsFor, requiredText } from "../api/core/filter-patterns.js";

test("exact pass masks whole words only, keeping length", () => {
  assert.equal(applyWordFilter("ill but not chill, my_ill", "ill"), "### but not chill, my_###");
  assert.equal(applyWordFilter("İll", "ill").length, 3);
});

test("skeleton pass sees leet, accents, lookalikes and stretched letters", () => {
  assert.equal(applyWordFilter("w0rd wórd wооrd wooooord", "word"), "#### #### ##### ########");
  assert.equal(applyWordFilter("w\u200Bord", "word"), "#####");
  assert.equal(applyWordFilter("coolword", "word"), "coolword");
});

test("scramble and stitching catch spaced and one-letter-off spellings", () => {
  assert.equal(applyWordFilter("badsword", "badword"), "########");
  assert.equal(applyWordFilter("i am b a d w o r d", "badword"), "i am #############");
  assert.equal(applyWordFilter("is land", "island"), "is land");
});

test("pattern entries see words spelled out in pieces", () => {
  const pattern = "/(?<![\\p{L}\\p{N}])[\\p{L}\\p{N}]*badger[\\p{L}\\p{N}]*(?![\\p{L}\\p{N}])/u";
  assert.equal(applyWordFilter("you b a d g e r", pattern), "you ###########");
  assert.equal(applyWordFilter("you ba dg er s ok bye", pattern), "you ######## s ok bye");
  assert.equal(applyWordFilter("b a d g e is fine", pattern), "b a d g e is fine");
  assert.equal(applyWordFilter("b a d g e r u n", "/badger/,/gerun/"), "###############");
  assert.equal(applyWordFilter("it is so, as so it is", "/asso/,/isso/"), "it is so, as so it is");
});

test("q and @ standing in for g are read as g", () => {
  const list = "/bigger/,stagger";
  for (const text of ["bi@@er", "biqqer", "bigqer", "BiQ@er", "b i q q e r", "bi @@ er", "sta@@er", "st4qqer"]) {
    assert.equal(applyWordFilter(text, list), "#".repeat(text.length), text);
  }
  for (const text of ["bi@gger.com", "hi @gger", "big @er", "biqer", "faq"]) {
    assert.equal(applyWordFilter(text, "/bigger/,stagger,fag"), text);
  }
  assert.equal(containsFilteredWord("xbiqqerx", list), true);
});

test("long texts stay cheap", () => {
  const size = 40_000;
  const long = (piece) => piece.repeat(Math.ceil(size / piece.length)).slice(0, size);
  applyWordFilter("warm up q@g b a d", BUILTIN_FILTER_WORDS);
  for (const piece of ["b a d g e ", "a@@ q q ", "a1", "a@", "a.", "a@b.", "q", "@", "g q ", "n i "]) {
    for (const text of ["q " + long(piece), "q a@" + long(piece)]) {
      const started = performance.now();
      applyWordFilter(text, BUILTIN_FILTER_WORDS);
      const took = performance.now() - started;
      assert.ok(took < 400, `${piece}: ${Math.round(took)} ms`);
    }
  }
});

test("regex and glob entries mask; slow patterns are dropped", () => {
  assert.equal(applyWordFilter("badwords coolscrub", "/badwords?/,*scrub*"), "######## #########");
  assert.equal(isPatternTooSlow("(a+)+"), true);
  assert.equal(isPatternTooSlow("(a|b)+"), false);
  assert.equal(applyWordFilter("aaaa", "(a+)+"), "aaaa");
  assert.deepEqual(splitFilterEntries("a{1,3}\nx\\,y,z"), ["a{1,3}", "x\\,y", "z"]);
});

test("the middle finger emoji is always masked", () => {
  assert.equal(applyWordFilter("hey \u{1F595}\u{1F3FB}", null), "hey #");
});

test("username and loose checks", () => {
  assert.equal(normalizeUsernameForFilter("B4d_W0rd"), "badword");
  assert.equal(containsFilteredWord("xxbadwordxx", "badword"), true);
  assert.equal(containsFilteredWord("fine", ""), false);
});

test("the slow-pattern check can't be hung itself", () => {
  const started = performance.now();
  isPatternTooSlow("[^" + "\\a".repeat(2000));
  isPatternTooSlow("[" + "\\a".repeat(2000));
  assert.ok(performance.now() - started < 200);
});

test("every built-in entry is a pattern the filter can build", () => {
  const patterns = splitFilterEntries(BUILTIN_FILTER_WORDS).filter((entry) => entry.startsWith("/"));
  assert.ok(patterns.length > 500);
  assert.deepEqual(patterns.filter((entry) => !compileRegexEntry(entry)), []);
});

test("an ordinary text only builds the patterns it could match", () => {
  const built = [];
  const patterns = splitFilterEntries(BUILTIN_FILTER_WORDS).filter((entry) => entry.startsWith("/"))
    .map((entry) => lazyPattern(entry.slice(1, entry.lastIndexOf("/")), () => built.push(entry)));
  patternsFor("hello everyone, today i made a new map and it is really cool", patterns);
  assert.ok(built.length < patterns.length / 20, `${built.length} of ${patterns.length}`);
});

test("the text a pattern needs is only ever text every match has", () => {
  const needs = {
    "colou?r": "colo", "k+?lm": "lm", "(?:one|two) three": " three", "x|yy": "", "\\u0041bcd": "", "ab{2}cde": "cde",
    "[^a]bcz": "bcz", "\u{1F600}?hi": "hi", "qu\\*x": "qu*x", "\\bend\\d+": "end", "a{3": "", "(?<![\\p{L}])fuk+er(?![\\p{L}])": "fuk", "\\p{L}abc": "",
  };
  for (const [pattern, text] of Object.entries(needs)) assert.equal(requiredText(pattern), text, pattern);
  assert.equal(applyWordFilter("a \u017Fhout and a STRA\u1E9EE", "/shout/u\n/stra\u00DFe/u"), "a ##### and a ######");
});

test("the cheap pattern for ASCII texts finds what the full one finds", () => {
  const texts = ["shit", "SHIT!", "xshit", "shits9", "9shit", "_shit_", "shit-shit shit", "bullshitter", "sh it"];
  for (const entry of ["/(?<![\\p{L}\\p{N}])shit(?![\\p{L}\\p{N}])/u", "/(?<![\\p{L}\\p{N}])[\\p{L}\\p{N}]*shit[\\p{L}\\p{N}]*(?![\\p{L}\\p{N}])/u"]) {
    assert.notEqual(asciiPattern(entry), entry);
    const hits = (source) => texts.map((text) => [...text.matchAll(compileRegexEntry(source))].map((match) => [match.index, match[0]]));
    assert.deepEqual(hits(asciiPattern(entry)), hits(entry));
  }
  // A text with a letter outside ASCII gets the full pattern.
  const either = lazyPattern("shit", () => "full", () => "ascii");
  assert.deepEqual(["shit", "\u00E9shit"].map((text) => patternsFor(text, [either])[0]), ["ascii", "full"]);
});
