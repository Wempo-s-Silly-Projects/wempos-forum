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

// Every action, asked by every kind of person, about their own thing and
// somebody else's: the answer has to be the rulebook's.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { EFFECTS } from "./effects.js";
import { attempt, didSomething, wentThrough } from "./prover.js";
import { RECIPES } from "./recipes.js";
import { ANSWERS_ONLY, RULES, UNSETTLED } from "./rulebook.js";
import { PEOPLE, VIEWERS, effectOf } from "./world.js";

const told = ({ status, changes, sent }) => `${status}, changed ${[...new Set(changes.map(({ table }) => table))].join(", ") || "nothing"}${sent.length ? ", sent something" : ""}`;

/** Answers that /openapi.json doesn't tell guests and members about. Staff get answers of their own, and another build has a document of its own. */
const unwritten = new Set();
const isStaff = (by) => PEOPLE[by]?.role !== undefined;

/** What each action really changed, whoever was allowed to ask: { action: Set of "changed posts body, edited_at" }. */
const seen = Object.fromEntries(Object.keys(RULES).map((action) => [action, new Set()]));

/** What's wrong with one cell, or null. */
async function judge(action, by, side) {
  const allowed = RULES[action][side].includes(by);
  const result = await attempt(action, by, side, { withBystander: allowed });
  if (!isStaff(by) && !process.env.WRITE_PROVER_BUILD) for (const problem of result.unwritten) unwritten.add(`${action}: ${problem}`);
  const cell = `${action} as ${by} (${side}): `;
  const limits = result.limits.join(" ");
  const limitsWrong = limits === RULES[action].limits.join(" ") ? null : `${cell}should spend [${RULES[action].limits.join(" ")}], but spent [${limits}]`;
  if (!allowed) {
    if (didSomething(result)) return `${cell}should be refused, but ${told(result)}`;
    return RULES[action].guessers?.includes(by) ? limitsWrong : null;
  }
  if (!wentThrough(result) || (!ANSWERS_ONLY.includes(action) && !didSomething(result))) return `${cell}should go through, but ${told(result)} ${result.text.slice(0, 160)}`;
  for (const change of result.changes) seen[action].add(effectOf(change));
  if (result.touched.length) return `${cell}also changed somebody else's ${[...new Set(result.touched.map(({ table }) => table))].join(", ")}`;
  return result.leftOver ? `${cell}${result.leftOver}` : limitsWrong;
}

test("every action has a rule, and every rule an action", () => {
  assert.deepEqual(Object.keys(RULES).sort(), Object.keys(RECIPES).sort());
});

test("everybody gets the rulebook's answer, everywhere", async (t) => {
  const wrong = [];
  let proven = 0;
  for (const action of Object.keys(RULES)) {
    for (const side of ["mine", "theirs"]) {
      for (const by of VIEWERS) {
        if ((side === "mine" && by === "guest") || UNSETTLED[action]?.includes(by)) continue;
        const problem = await judge(action, by, side);
        if (problem) wrong.push(problem);
        else proven += 1;
      }
    }
  }
  t.diagnostic(`${proven} answers proven over ${Object.keys(RULES).length} actions`);
  assert.equal(wrong.length, 0, `\n${wrong.join("\n")}`);
});

// Runs after the one above, on what it saw. A yes that does half of the job, or
// writes something it never wrote before, is a mistake or a decision. For a
// decision: WRITE_PROVER_NOTE=1 node --test tests/write-prover/cells.test.js,
// and read the difference in effects.js like any other change.
test("a yes changes what it always changed, no more and no less", async () => {
  if (process.env.WRITE_PROVER_NOTE) {
    const file = new URL("effects.js", import.meta.url);
    const lines = Object.entries(seen).filter(([, effects]) => effects.size).map(([action, effects]) => `  ${JSON.stringify(action)}: ${JSON.stringify([...effects].sort(), null, 1).replace(/\n */g, " ").replace(/^\[ | \]$/g, (edge) => edge.trim())},`);
    const text = readFileSync(file, "utf8");
    writeFileSync(file, `${text.slice(0, text.indexOf("export const EFFECTS"))}export const EFFECTS = Object.freeze({\n${lines.join("\n")}\n});\n`);
    return;
  }
  const wrong = Object.entries(seen).flatMap(([action, effects]) => {
    const noted = new Set(EFFECTS[action]);
    return [...[...noted].filter((effect) => !effects.has(effect)).map((effect) => `${action}: not any more: ${effect}`), ...[...effects].filter((effect) => !noted.has(effect)).map((effect) => `${action}: new: ${effect}`)];
  });
  assert.equal(wrong.length, 0, `\n${wrong.join("\n")}\nOn purpose? WRITE_PROVER_NOTE=1 node --test tests/write-prover/cells.test.js`);
});

test("what they got back is what the API's document says", () => {
  assert.deepEqual([...unwritten], []);
});
