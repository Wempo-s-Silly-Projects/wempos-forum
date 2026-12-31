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

// The actions, shared out by address over AREAS test files (area-1.test.js and
// on). Each file proves everything about its own: who may do it, what it
// changes, that no other website can, that the limit stops it, and that
// nonsense doesn't crash it. So an edit to one part of the forum brings back
// the files that ask for that part, not all of them.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { asked } from "./asked.js";
import { EFFECTS } from "./effects.js";
import { ODD_VALUES, turns } from "./odd.js";
import { attempt, didSomething, somebodyAllowed, wentThrough } from "./prover.js";
import { ANSWERS_ONLY, RULES, UNSETTLED, gateOf, quietWhenLimited } from "./rulebook.js";
import { PEOPLE, VIEWERS, effectOf } from "./world.js";

export const AREAS = 8;
// By address, so what belongs together is asked together.
const addressFirst = (action) => `${action.slice(action.indexOf(" ") + 1)} ${action}`;
const byAddress = Object.keys(RULES).sort((a, b) => (addressFirst(a) < addressFirst(b) ? -1 : 1));
const SIZE = Math.ceil(byAddress.length / AREAS);
/** The actions that test file number `area` (from 1) asks about. */
export const actionsOf = (area) => byAddress.slice((area - 1) * SIZE, area * SIZE);

const told = ({ status, changes, sent }) => `${status}, changed ${[...new Set(changes.map(({ table }) => table))].join(", ") || "nothing"}${sent.length ? ", sent something" : ""}`;

/** What each action really changed, whoever was allowed to ask: { action: Set of "changed posts body, edited_at" }. */
const seen = {};

/** Answers that /openapi.json doesn't tell guests and members about. Staff get answers of their own, and another build has a document of its own. */
const unwritten = new Set();
const isStaff = (by) => PEOPLE[by]?.role !== undefined;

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

const without = (...names) => (headers) => Object.fromEntries(Object.entries(headers).filter(([name]) => !names.includes(name)));
const FORGED_TOKEN = {
  "no form token": without("X-CSRF-Token"),
  "somebody else's form token": (headers) => ({ ...headers, "X-CSRF-Token": "x".repeat(32) }),
};
const FORGED_ORIGIN = {
  "another website": (headers) => ({ ...headers, Origin: "https://evil.test" }),
  "a cross-site request": (headers) => ({ ...headers, "Sec-Fetch-Site": "cross-site" }),
  "another subdomain": (headers) => ({ ...headers, "Sec-Fetch-Site": "same-site" }),
  "no origin at all": without("Origin", "Sec-Fetch-Site"),
};
const FORGERIES = { browser: { ...FORGED_TOKEN, ...FORGED_ORIGIN }, origin: FORGED_ORIGIN, key: {}, open: {} };


/** Who may do what, and what it changes then. With `note`, what it changes is written down instead of held against effects.js. */
export async function proveAnswers(actions, note = false) {
  for (const action of actions) seen[action] = new Set();
  const answers = await asked(async () => {
    const wrong = [];
    let proven = 0;
    for (const action of actions) {
      for (const side of ["mine", "theirs"]) {
        for (const by of VIEWERS) {
          if ((side === "mine" && by === "guest") || UNSETTLED[action]?.includes(by)) continue;
          const problem = await judge(action, by, side);
          if (problem) wrong.push(problem);
          else proven += 1;
        }
      }
    }
    return { wrong, proven };
  });

  test("everybody gets the rulebook's answer, everywhere", (t) => {
    const { wrong, proven } = answers();
    t.diagnostic(`${proven} answers proven over ${actions.length} actions`);
    assert.equal(wrong.length, 0, `\n${wrong.join("\n")}`);
  });

  test("what they got back is what the API's document says", () => {
    answers();
    assert.deepEqual([...unwritten], []);
  });

  // Goes by what the first one saw. A yes that does half of the job, or
  // writes something it never wrote before, is a mistake or a decision. For a
  // decision: WRITE_PROVER_NOTE=1 node --test tests/write-prover/cells.test.js,
  // and read the difference in effects.js like any other change.
  test("a yes changes what it always changed, no more and no less", () => {
    if (note) {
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
}

async function forgeriesThatWork(doable) {
  const wrong = [];
  for (const action of doable) {
    for (const [forgery, headers] of Object.entries(FORGERIES[gateOf(action)])) {
      const result = await attempt(action, ...somebodyAllowed(action), { headers });
      if (didSomething(result)) wrong.push(`${action}: went through with ${forgery} (${result.status})`);
    }
  }
  return wrong;
}

async function limitsThatDontStop(doable) {
  const wrong = [];
  for (const action of doable.filter((name) => RULES[name].limits.length)) {
    const result = await attempt(action, ...somebodyAllowed(action), { limitersRefuse: true });
    if (didSomething(result) || (result.status !== 429 && !quietWhenLimited(action))) wrong.push(`${action}: ${result.status}, changed ${result.changes.length} rows`);
  }
  return wrong;
}

async function askNonsense(doable) {
  const crashed = [];
  let tried = 0;
  const ask = async (action, what, spoil) => {
    const { status, text } = await attempt(action, ...somebodyAllowed(action), { spoil });
    tried += 1;
    if (status === 500) crashed.push(`${action} with ${what}: ${text.slice(0, 120)}`);
  };
  for (const action of doable) {
    const odd = turns(ODD_VALUES, Object.keys(RULES).indexOf(action));
    let fields = null;
    await ask(action, "nothing changed", (body) => {
      if (body && Object.getPrototypeOf(body) === Object.prototype) fields = Object.keys(body);
      return body;
    });
    if (!fields) continue;
    for (const field of fields) {
      for (let n = 0; n < 4; n += 1) {
        const value = odd();
        await ask(action, `${field} = ${String(JSON.stringify(value)).slice(0, 40)}`, (body) => ({ ...body, [field]: value }));
      }
    }
    await ask(action, "a list instead", () => [1]);
    await ask(action, "nothing in it", () => ({}));
  }
  return { crashed, tried };
}

/** All tests of file number `area`. */
export async function proveArea(area) {
  const actions = actionsOf(area);
  const doable = actions.filter(somebodyAllowed);
  const forged = await asked(() => forgeriesThatWork(doable));
  const unlimited = await asked(() => limitsThatDontStop(doable));
  const nonsense = await asked(() => askNonsense(doable));
  await proveAnswers(actions);

  test("no other website can do it in a member's name", () => {
    assert.equal(forged().length, 0, `\n${forged().join("\n")}`);
  });

  test("over the limit means no", () => {
    assert.equal(unlimited().length, 0, `\n${unlimited().join("\n")}`);
  });

  test("no field of any action crashes on nonsense", (t) => {
    const { crashed, tried } = nonsense();
    t.diagnostic(`${tried} requests`);
    assert.equal(crashed.length, 0, `\n${crashed.join("\n")}`);
  });
}
