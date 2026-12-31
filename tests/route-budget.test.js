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

// What every GET route may cost (scripts/cost/route-budget.js): makes up a
// forum, asks the real Worker for each route as a guest, a member, a member
// with blocks, an admin and the owner, and holds D1's own count of statements
// and rows read against tests/route-budgets.json. A new route without a budget
// fails too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bootRequestsFor, FREE_PLAN_QUERIES, gapLines, overBudget, readBudgets, runBudget, withMargin } from "../scripts/cost/route-budget.js";
import { contractProblems } from "./helpers/contract.js";
import { samplePath } from "../scripts/cost/routes.js";

const MOST_COLD_QUERIES = FREE_PLAN_QUERIES - 10;
const HINT = "\nMade a route cheaper, or dearer on purpose? node scripts/cost/route-budget.js --scale ci --write";

test("every GET route stays within its budget, and every one has a budget", async () => {
  const data = readBudgets();
  const run = await runBudget({ scale: "ci", routes: data.routes });
  assert.deepEqual(overBudget(data, run, "ci"), [], "over budget" + HINT);
  assert.deepEqual(gapLines(run.gaps), [], "add these to tests/route-budgets.json: node scripts/cost/route-budget.js --discover, then --write");
  // Every address there is, on a full forum: what guests and members get is what /openapi.json says.
  const unwritten = run.answers.filter(({ viewer }) => ["guest", "member", "blocker"].includes(viewer)).flatMap(({ viewer, path, status, type, body }) =>
    contractProblems({ method: "GET", path, status, type, body: type.includes("json") ? JSON.parse(body) : body, isGuest: viewer === "guest" })
      .map((problem) => `${path} [${viewer}]: ${problem}`));
  assert.deepEqual([...new Set(unwritten)], [], "say it in api/public-api/operations.js");
  // The free plan's limit with room to spare, also when no cache has anything yet.
  const cold = Object.entries(run.cold).flatMap(([name, byViewer]) => Object.entries(byViewer).map(([viewer, queries]) => ({ name, viewer, queries })));
  assert.ok(cold.length > 0);
  assert.deepEqual(cold.filter(({ queries }) => queries > MOST_COLD_QUERIES), [], "a page asks the database too often on a fresh copy of the Worker");
});

test("a forum with no budgets at all is told about every route, page and document", async () => {
  const { gaps } = await runBudget({ scale: "ci", routes: {} });
  assert.ok(gaps.api.some(({ sample }) => sample === "/api/version"), "a route from a table or a path check");
  assert.ok(gaps.api.some(({ sample }) => /^\/api\/posts\/\d+$/.test(sample ?? "")), "a route with an id in it");
  assert.ok(gaps.pages.length > 0 && gaps.documents.length > 0);
});

// The first test only means something if the meter can fail.
const runOf = (cost) => ({ costs: { r: { guest: { queries: 2, statements: 2, rowsRead: 10, ...cost } } } });
const budgetOf = (more) => ({ routes: { r: { path: "/r", budget: { ci: { guest: { statements: 60, rowsRead: 10 } } }, ...more } } });

test("too many rows, statements, queries or page requests each fail", () => {
  assert.deepEqual(overBudget(budgetOf(), runOf({}), "ci"), []);
  assert.match(overBudget(budgetOf(), runOf({ rowsRead: 11 }), "ci").join(), /11 rows read > budget 10/);
  assert.match(overBudget(budgetOf(), runOf({ statements: 61 }), "ci").join(), /61 statements > budget 60/);
  assert.match(overBudget(budgetOf(), runOf({ queries: FREE_PLAN_QUERIES + 1 }), "ci").join(), /free plan/);
  assert.match(overBudget(budgetOf({ bootRequests: 1 }), runOf({ bootRequests: 2 }), "ci").join(), /2 Worker requests, budget 1/);
  assert.match(overBudget(budgetOf(), runOf({}), "prod").join(), /no prod budget/);
});

test("a budget leaves a little room, never none", () => {
  assert.deepEqual(withMargin({ statements: 1, rowsRead: 0 }), { statements: 2, rowsRead: 20 });
  assert.deepEqual(withMargin({ statements: 30, rowsRead: 1000 }), { statements: 33, rowsRead: 1120 });
});

test("a route's pattern gives an address to ask for", () => {
  assert.equal(samplePath(/^\/api\/posts\/([0-9]+)$/), "/api/posts/1");
});

test("a page view counts the page plus the start-up reads it didn't bring the answer to", () => {
  const page = (paths) => `<script type="application/json" id="boot-data">${JSON.stringify(Object.fromEntries(paths.map((path) => [path, {}])))}</script>`;
  const alone = bootRequestsFor("/posts/5", "");
  assert.ok(alone > 1, "a bare page still has to ask");
  assert.equal(bootRequestsFor("/posts/5", page(["/api/session"])), alone - 1);
  assert.equal(bootRequestsFor("/", ""), alone + 1, "the home page also asks for its feed");
});
