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

// The fun extras: the parts that work without a browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isNewBadge } from "../public/js/fun/effects.js";
import { gagFor, localDay, runnerOf } from "../public/js/fun/fools.js";
import { riseWatcher, secretReader } from "../public/js/fun/index.js";
import { escaped } from "../public/js/fun/tour.js";

const SECRET = "ArrowUp ArrowUp ArrowDown ArrowDown ArrowLeft ArrowRight ArrowLeft ArrowRight b a".split(" ");

test("the secret keys work in a row, also with Caps Lock or one key too many first", () => {
  const read = secretReader();
  const type = (keys) => keys.map(read).at(-1);
  assert.equal(type(SECRET), true);
  assert.equal(type(["a"]), false);
  assert.equal(type(["ArrowUp", ...SECRET.slice(0, -2), "B", "A"]), true);
  assert.equal(type([...SECRET.slice(0, 4), "x", ...SECRET.slice(4)]), false);
});

test("only a count that goes up makes a sound, never the first one", () => {
  const rose = riseWatcher();
  assert.deepEqual([3, 3, 4, 2, 3].map(rose), [false, false, true, false, true]);
});

test("confetti is for a higher badge than the last one seen here", () => {
  assert.equal(isNewBadge("profile.badgeBig", "profile.badgeStandard"), true);
  assert.equal(isNewBadge("profile.badgeBig", "profile.badgeBig"), false);
  assert.equal(isNewBadge("profile.badgeNew", "profile.badgeBig"), false);
  assert.equal(isNewBadge("profile.badgeBig", null), false);
  assert.equal(isNewBadge("profile.badgeBig", "something old"), false);
});

test("a gag runs on its own Saturday, by the visitor's clock", () => {
  const gags = [{ date: "2026-12-05", apply: () => {} }, { date: "2026-12-06", apply: () => {} }];
  assert.equal(gagFor(new Date(2026, 11, 5, 23, 59), gags), gags[0]);
  assert.equal(gagFor(new Date(2026, 11, 12), gags), null);
  assert.equal(gagFor(new Date(2026, 11, 6), gags), null, "a Sunday");
  assert.equal(gagFor(new Date(2026, 11, 5)), null, "nothing planned");
  assert.equal(localDay(new Date(2027, 0, 2)), "2027-01-02");
});

test("less motion: the still version, or none for a gag that has to move", () => {
  const [apply, stillApply] = [() => {}, () => {}];
  assert.equal(runnerOf({ apply, stillApply }, false), apply);
  assert.equal(runnerOf({ apply, stillApply }, true), stillApply);
  assert.equal(runnerOf({ apply }, true), apply);
  assert.equal(runnerOf({ apply, stillApply: null }, true), null);
});

test("the tour's texts can't become markup", () => {
  assert.equal(escaped(`<b onclick="x('&')">`), "&lt;b onclick=&quot;x(&#39;&amp;&#39;)&quot;&gt;");
});
