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

// The gag for Saturday, January 2, 2027. It leaves with the gag on Sunday.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { gagFor, runnerOf } from "../public/js/fun/fools.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const SATURDAY = new Date(2027, 0, 2, 12);
const CLASS = "fools-2027-01-02";

test("profile pictures are upside down on January 2 and on no other day", () => {
  assert.equal(gagFor(SATURDAY)?.name, "fools.20270102.name");
  for (const day of [1, 3, 9]) assert.equal(gagFor(new Date(2027, 0, day, 12)), null, `January ${day}`);
});

test("it only puts a class on the page, and takes it off again", (t) => {
  const classes = new Set(["dark"]);
  // Nothing else is there: a gag that reaches for a form, a label or a listener fails here.
  globalThis.document = { documentElement: { classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name) } } };
  t.after(() => { delete globalThis.document; });
  for (const still of [false, true]) {
    const undo = runnerOf(gagFor(SATURDAY), still)();
    assert.deepEqual([...classes], ["dark", CLASS], `less motion: ${still}`);
    undo();
    assert.deepEqual([...classes], ["dark"]);
  }
});

test("its styles stay behind its class, and only move for people who like that", () => {
  const block = read("../public/styles.css").match(/\/\* saturday-fools:2027-01-02 start \*\/([\s\S]*?)\/\* saturday-fools:2027-01-02 end \*\//)?.[1] ?? "";
  const rules = block.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{/g, "");
  const selectors = [...rules.matchAll(/([^{}]+)\{/g)].flatMap(([, list]) => list.split(",")).map((one) => one.trim());
  assert.ok(selectors.length > 0);
  for (const selector of selectors) assert.ok(selector.startsWith(`.${CLASS} `), selector);
  // Staff look at waiting pictures the right way up.
  for (const selector of selectors) assert.ok(selector.includes(":not(.avatar-preview)"), selector);
  const [always] = block.split("@media (prefers-reduced-motion: no-preference)");
  assert.doesNotMatch(always, /transition|animation/);
});

test("every language has its name", () => {
  for (const file of readdirSync(new URL("../public/locales/", import.meta.url))) {
    assert.ok(JSON.parse(read(`../public/locales/${file}`))["fools.20270102.name"], file);
  }
});
