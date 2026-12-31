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

// That the write prover asks about everything. What it asks is in areas.js.
// To write down anew what every action changes, in effects.js:
// WRITE_PROVER_NOTE=1 node --test tests/write-prover/cells.test.js
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AREAS, actionsOf, proveAnswers } from "./areas.js";
import { RECIPES } from "./recipes.js";
import { RULES } from "./rulebook.js";

const areas = Array.from({ length: AREAS }, (_, index) => index + 1);

test("every action has a rule, and every rule an action", () => {
  assert.deepEqual(Object.keys(RULES).sort(), Object.keys(RECIPES).sort());
});

test("every action is asked about in one of the files", () => {
  assert.deepEqual(areas.flatMap(actionsOf).sort(), Object.keys(RULES).sort());
  for (const area of areas) {
    assert.match(readFileSync(new URL(`area-${area}.test.js`, import.meta.url), "utf8"), new RegExp(`^await proveArea\\(${area}\\);$`, "m"));
  }
});

if (process.env.WRITE_PROVER_NOTE) await proveAnswers(Object.keys(RULES), true);
