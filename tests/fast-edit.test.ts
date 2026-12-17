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
// Fast edit (Discourse-parity A24, module "fast-edit"): edit a selected bit
// of your own post. The pure helpers decide whether the selection maps back
// to exactly one place in the raw body; saving reuses the author edit route.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyFastEdit, askFastEdit, planFastEdit } from "../public/js/fast-edit.js";
import { SPOILER_MASK } from "../public/js/markdown.js";

test("planFastEdit only maps a selection found exactly once", () => {
  const body = "hello **world**, the cat sat on the mat";
  assert.deepEqual(planFastEdit(body, "world"), { start: 8, end: 13, text: "world" });
  assert.deepEqual(planFastEdit(body, "  cat sat "), { start: 21, end: 28, text: "cat sat" });
  assert.equal(planFastEdit(body, "at"), null, "appears more than once");
  assert.equal(planFastEdit(body, "dog"), null, "not there");
  assert.equal(planFastEdit(body, ""), null);
  assert.equal(planFastEdit(body, "   "), null);
  assert.equal(planFastEdit(body, null), null);
  assert.equal(planFastEdit("a ||secret|| b", "a " + SPOILER_MASK), null, "a masked spoiler never maps back");
});

test("applyFastEdit swaps only the planned span", () => {
  const body = "one two three";
  const plan = planFastEdit(body, "two");
  assert.equal(applyFastEdit(body, plan, "2"), "one 2 three");
  assert.equal(applyFastEdit(body, plan, ""), "one  three");
});

test("askFastEdit: cancel or no change sends nothing", () => {
  const body = "one two three";
  const plan = planFastEdit(body, "two");
  const win = (answer) => ({ prompt: (_label, value) => { assert.equal(value, "two"); return answer; } });
  assert.equal(askFastEdit(win(null), body, plan), null);
  assert.equal(askFastEdit(win("two"), body, plan), null);
  assert.equal(askFastEdit(win("TWO"), body, plan), "one TWO three");
});

test("the Edit handler saves through the normal author edit route", () => {
  const source = readFileSync(new URL("../public/js/routes/post.js", import.meta.url), "utf8");
  const handler = source.slice(source.indexOf('"edit-post": async'), source.indexOf('"cancel-edit"'));
  assert.match(handler, /fastEditOn\(document\)/);
  assert.match(handler, /method: "PATCH"/);
  assert.match(handler, /openEditForm\(article, document\)/);
  assert.doesNotMatch(handler, /innerHTML/);
});
