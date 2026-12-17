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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Security audit #31: the word-filter pattern guard also refuses overlapping
// quantified alternation and polynomial quantifier runs. A refused pattern
// drops to its literal spelling (which the literal matcher still folds), so
// the guard itself is what these pin.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyWordFilter, isPatternTooSlow } from "../api/filter.ts";

test("safe patterns pass the guard and still mask, including the doc's own example", () => {
  for (const pattern of ["fu\\s*(u|c)+k", ".*sn[a4]k[e3].*", "fr(o|0)b", "(?:cat|dog)s?", "b[a4]d+"]) {
    assert.equal(isPatternTooSlow(pattern), false, pattern);
  }
  assert.notEqual(applyWordFilter("fuuuck", "/fu\\s*(u|c)+k/"), "fuuuck");
});

test("the old nested-quantifier guard still holds", () => {
  for (const pattern of ["(a+)+x", "(a*b)+", "(?:.*a*)+"]) assert.equal(isPatternTooSlow(pattern), true, pattern);
});

test("overlapping alternation under a quantifier is refused", () => {
  for (const pattern of ["(a|ab)+x", "(a|a)+x", "(\\w|\\d)+x", "(?:ab|a)*x", "(a|A){2,}"]) {
    assert.equal(isPatternTooSlow(pattern), true, pattern);
  }
});

test("polynomial quantifier runs are refused", () => {
  for (const pattern of [".*a.*b.*c.*d", "\\s*\\s*x", "a+a+x", "\\S+\\S+\\S+", "[^x]*y[^x]*z[^x]*"]) {
    assert.equal(isPatternTooSlow(pattern), true, pattern);
  }
});
