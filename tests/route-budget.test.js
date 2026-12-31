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
import { bootRequestsFor, findGaps, FREE_PLAN_QUERIES, gapLines, overBudget, readBudgets, runBudget, withMargin } from "../scripts/cost/route-budget.js";
import { contractProblems } from "./helpers/contract.js";
import { samplePath } from "../scripts/cost/routes.js";
import { rememberReads } from "../scripts/cost/workerd-d1.js";

const MOST_COLD_QUERIES = FREE_PLAN_QUERIES - 10;
const HINT = "\nMade a route cheaper, or dearer on purpose? node scripts/cost/route-budget.js --scale ci --write";

// Making up a forum takes a while, so the first two tests ask the same one.
const data = readBudgets();
let gapsWithoutBudgets;
const measuring = runBudget({
  scale: "ci", routes: data.routes,
  also: async (forum, values) => { gapsWithoutBudgets = await findGaps(forum, {}, values); },
});
measuring.catch(() => { /* the tests below wait for it and say why */ });

test("every GET route stays within its budget, and every one has a budget", async () => {
  const run = await measuring;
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
  await measuring;
  const gaps = gapsWithoutBudgets;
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

test("the meter reuses a reply only while asking again would give the same one", async () => {
  const sent = [];
  const waiting = [];
  let hold = false;
  const send = rememberReads(async (body) => {
    sent.push(body);
    if (hold) await new Promise((go) => { waiting.push(go); });
    return JSON.stringify({ ok: sent.length });
  });
  const all = (sql, ...params) => ({ op: "all", sql, params });
  const asks = async (...bodies) => {
    const before = sent.length;
    for (const body of bodies) await send(body);
    return sent.length - before;
  };
  const posts = all("SELECT id FROM posts WHERE board = ?", "general");
  assert.equal(await asks(posts, posts, all(posts.sql, "general")), 1, "the same question");
  assert.equal(await asks(all(posts.sql, "other")), 1, "another value");
  assert.equal(await asks({ op: "batch", statements: [posts, posts] }, { op: "batch", statements: [posts, posts] }), 1, "a batch that only reads");
  for (const change of [
    { op: "run", sql: "UPDATE posts SET hidden = 1", params: [] },
    all("INSERT INTO posts (id) VALUES (1) RETURNING id"),
    all("WITH old AS (SELECT 1) DELETE FROM posts RETURNING id"),
    { op: "batch", statements: [posts, { sql: "DELETE FROM posts", params: [] }] },
    { op: "exec", sql: "DROP TABLE posts" },
  ]) {
    await send(posts);
    assert.equal(await asks(posts, change, posts, posts), 2, `asks again after ${JSON.stringify(change)}`);
  }
  for (const sql of ["SELECT random()", "SELECT hex(randomblob(4))", "SELECT changes()", "SELECT last_insert_rowid()"]) {
    assert.equal(await asks(all(sql), all(sql)), 2, sql);
  }
  // A read that was still on its way when a write started may be too old.
  hold = true;
  const late = send(all("SELECT 2"));
  const write = send({ op: "run", sql: "UPDATE posts SET hidden = 0", params: [] });
  const during = send(all("SELECT 2"));
  hold = false;
  while (waiting.length > 0) waiting.pop()();
  await Promise.all([late, write, during]);
  assert.equal(await asks(all("SELECT 2")), 1);
});
