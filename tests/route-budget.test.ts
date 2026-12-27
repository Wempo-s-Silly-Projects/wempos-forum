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

// The cost ceiling of every GET route (scripts/cost/route-budget.ts): seeds a
// made-up forum, asks the real worker for each route as a guest, a member, a
// member with blocks, an admin and the owner, and checks D1's own count of
// statements and rows read against tests/route-budgets.json. A new route
// without a budget fails too.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bootRequestsFor, FREE_PLAN_QUERIES, overBudget, readBudgets, runBudget, uncovered,
  type BudgetFile, type Measured, type RunResult,
} from "../scripts/cost/route-budget.ts";

const HINT = "\nMade a route cheaper, or cost it on purpose? node scripts/cost/route-budget.ts --scale ci --write";

test("every GET route stays within its budget, and every one has a budget", async () => {
  const data = readBudgets();
  const probePaths = uncovered(data).api.flatMap((gap) => (gap.probe ? [gap.probe] : []));
  const run = await runBudget({ scale: "ci", routes: data.routes, probePaths });
  assert.deepEqual(overBudget(data, run, "ci"), [], "over budget" + HINT);
  const gaps = uncovered(data, run.probes);
  assert.deepEqual(gaps.unbudgetedApi.map((gap) => gap.pattern), [], "API routes with no budget");
  assert.deepEqual(gaps.pages, [], "pages with no budget");
  assert.deepEqual(gaps.surfaces, [], "documents and feeds with no budget");
});

// The checks above only mean something if the meter can fail.
const fakeRun = (cost: Partial<Measured>): RunResult => ({
  costs: { r: { guest: { status: 200, ms: 1, queries: 2, statements: 2, rowsRead: 10, ...cost } } }, probes: {}, ms: 1,
});
const fakeBudget = (bootRequests?: number): BudgetFile => ({
  about: [], routes: { r: { path: "/r", ...(bootRequests === undefined ? {} : { bootRequests }), budget: { ci: { guest: { statements: 60, rowsRead: 10 } } } } },
});

test("too many rows, statements, queries or page requests each fail", () => {
  assert.deepEqual(overBudget(fakeBudget(), fakeRun({}), "ci"), []);
  assert.match(overBudget(fakeBudget(), fakeRun({ rowsRead: 11 }), "ci").join(), /11 rows read > budget 10/);
  assert.match(overBudget(fakeBudget(), fakeRun({ statements: 61 }), "ci").join(), /61 statements > budget 60/);
  assert.match(overBudget(fakeBudget(), fakeRun({ queries: FREE_PLAN_QUERIES + 1 }), "ci").join(), /free plan/);
  assert.match(overBudget(fakeBudget(1), fakeRun({ bootRequests: 2 }), "ci").join(), /2 Worker requests, budget 1/);
  assert.match(overBudget(fakeBudget(), fakeRun({}), "prod").join(), /no prod budget/);
});

test("a route without a budget is reported", () => {
  const gaps = uncovered({ about: [], routes: {} });
  assert.ok(gaps.api.some((gap) => gap.pattern === "/api/version"));
  assert.ok(gaps.pages.length > 0 && gaps.surfaces.length > 0);
});

test("a page view counts the document plus the reads its data island left out", () => {
  const island = (paths: string[]) => '<script type="application/json" id="boot-data">' +
    JSON.stringify(Object.fromEntries(paths.map((path) => [path, { s: 200, t: "application/json", b: "{}" }]))) + "</script>";
  assert.equal(bootRequestsFor("/posts/5", ""), 4);
  assert.equal(bootRequestsFor("/posts/5", island(["/api/setup/status", "/api/version", "/api/session"])), 1);
  assert.equal(bootRequestsFor("/", island(["/api/setup/status", "/api/version", "/api/session"])), 2);
});
