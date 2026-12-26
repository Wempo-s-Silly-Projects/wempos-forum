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
