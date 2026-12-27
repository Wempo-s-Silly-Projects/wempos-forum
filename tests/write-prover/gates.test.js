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

// What stands in front of every action: nothing unlisted, no other website
// acting in a member's name, and a rate limit that really stops.
import assert from "node:assert/strict";
import test from "node:test";
import { covers, writeRoutes } from "./inventory.js";
import { attempt, didSomething } from "./prover.js";
import { RULES, UNSETTLED, gateOf, quietWhenLimited } from "./rulebook.js";
import { VIEWERS } from "./world.js";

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

/** Somebody the rulebook lets through, so that only the gate can say no. */
function somebodyAllowed(action) {
  if (RULES[action].guessers) return [RULES[action].guessers[0], "theirs"];
  for (const side of ["mine", "theirs"]) {
    const by = VIEWERS.find((name) => RULES[action][side].includes(name) && !UNSETTLED[action]?.includes(name));
    if (by) return [by, side];
  }
  return null;
}
const doable = Object.keys(RULES).filter(somebodyAllowed);

test("there's no way to change something that the rulebook doesn't know", async (t) => {
  const routes = await writeRoutes();
  const actions = Object.keys(RULES);
  const unlisted = routes.filter((route) => !actions.some((action) => covers(action, route)));
  t.diagnostic(`${routes.length} addresses take a write`);
  assert.ok(routes.length > 200, "the search for addresses found hardly any, so it's broken");
  assert.equal(unlisted.length, 0, `\nnot in rulebook.js:\n${unlisted.map(({ method, path, status }) => `${method} ${path} (${status})`).join("\n")}`);
});

test("no other website can do it in a member's name", async () => {
  const wrong = [];
  for (const action of doable) {
    for (const [forgery, headers] of Object.entries(FORGERIES[gateOf(action)])) {
      const result = await attempt(action, ...somebodyAllowed(action), { headers });
      if (didSomething(result)) wrong.push(`${action}: went through with ${forgery} (${result.status})`);
    }
  }
  assert.equal(wrong.length, 0, `\n${wrong.join("\n")}`);
});

test("over the limit means no", async () => {
  const wrong = [];
  for (const action of doable.filter((name) => RULES[name].limits.length)) {
    const result = await attempt(action, ...somebodyAllowed(action), { limitersRefuse: true });
    if (didSomething(result) || (result.status !== 429 && !quietWhenLimited(action))) wrong.push(`${action}: ${result.status}, changed ${result.changes.length} rows`);
  }
  assert.equal(wrong.length, 0, `\n${wrong.join("\n")}`);
});
