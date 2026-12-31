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

// The route budget: how many Worker requests, statements and rows each GET
// route may cost, for each kind of viewer, held in tests/route-budgets.json.
//
// The count is exact. The forum's real Worker runs in Node and every statement
// goes to a local D1 on Cloudflare's own engine (workerd-d1.js), whose
// meta.rows_read counts rows the way D1 bills them, scanned rows included.
// The tests' own database can't: node:sqlite only knows how many rows came back.
//
// Usage: node scripts/cost/route-budget.js [--scale ci|prod] [--write] [--discover]
//   (default)   make up a forum of that size, measure every route, print the
//               table and every route over its budget (exit 1 if any)
//   --write     keep the measured numbers plus the margin as the budget
//   --discover  add an entry (with a made-up address) for every GET route the
//               budget doesn't cover yet
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { homeFeedPath, startPaths } from "../../public/js/early-fetch.js";
import { startCostForum } from "./cost-forum.js";
import { apiRoutes, documentPaths, pageNameOf, pageNames } from "./routes.js";
import { moduleIds, SCALES, seedForum } from "./seed-forum.js";

export const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const BUDGET_FILE = join(REPO_ROOT, "tests", "route-budgets.json");
export const VIEWERS = ["guest", "member", "blocker", "admin", "owner"];

// Workers Free stops a request at 50 D1 queries; a batch() counts as one.
export const FREE_PLAN_QUERIES = 50;

// Margin over the measured number: small, so a regression shows, but enough
// that a run minutes later (who's online, timestamps) doesn't flap.
export const withMargin = (cost) => ({
  statements: cost.statements + Math.max(1, Math.ceil(cost.statements * 0.1)),
  rowsRead: Math.ceil(cost.rowsRead * 1.1) + 20,
});

export const readBudgets = (file = BUDGET_FILE) => JSON.parse(readFileSync(file, "utf8"));

// One line per viewer keeps the file readable and the diffs small.
export function writeBudgets(data, file = BUDGET_FILE) {
  const lines = ["{", '  "about": ' + JSON.stringify(data.about, null, 4).replace(/\n/g, "\n  ") + ",", '  "routes": {'];
  const names = Object.keys(data.routes).sort();
  names.forEach((name, i) => {
    const entry = data.routes[name];
    const head = { path: entry.path, ...(entry.headers ? { headers: entry.headers } : {}), ...(entry.bootRequests === undefined ? {} : { bootRequests: entry.bootRequests }) };
    const parts = Object.entries(head).map(([k, v]) => "      " + JSON.stringify(k) + ": " + JSON.stringify(v));
    if (entry.budget) {
      const scales = Object.keys(entry.budget).sort().map((scale) => {
        const rows = VIEWERS.filter((v) => entry.budget?.[scale]?.[v]).map((v) => "          " + JSON.stringify(v) + ": " + JSON.stringify(entry.budget?.[scale]?.[v]));
        return "        " + JSON.stringify(scale) + ": {\n" + rows.join(",\n") + "\n        }";
      });
      parts.push('      "budget": {\n' + scales.join(",\n") + "\n      }");
    }
    lines.push("    " + JSON.stringify(name) + ": {\n" + parts.join(",\n") + "\n    }" + (i < names.length - 1 ? "," : ""));
  });
  lines.push("  }", "}", "");
  writeFileSync(file, lines.join("\n"));
}

// {placeholders} in budget paths, filled from the seeded forum.
export function placeholders(meta) {
  const roots = meta.roots;
  return {
    recent: String(roots.at(-1) ?? 1), busy: String(roots[Math.floor(roots.length * 0.9)] ?? 1),
    old: String(roots[5] ?? 1), long: String(meta.longRoots?.[0] ?? roots.at(-1) ?? 1),
    board: "general", user: "member1", userId: "5",
  };
}

const fillPath = (path, values) =>
  path.replace(/\{([a-zA-Z]+)\}/g, (whole, key) => values[key] ?? whole);

// A route answers a GET unless the Worker says it or the method isn't there.
const answersGet = ({ status, body }) => status !== 405 && !(status === 404 && body.includes("that API endpoint doesn't exist"));

const START_ANSWERS = /<script type="application\/json" id="boot-data">([^<]*)<\/script>/;

/** Worker requests a page view starts by itself: the page, plus each start-up read the page didn't bring the answer to. */
export function bootRequestsFor(address, html) {
  const { pathname, search } = new URL(address, "https://forum.test");
  const answered = JSON.parse(START_ANSWERS.exec(html)?.[1] ?? "{}");
  const reads = [...startPaths(""), homeFeedPath(pathname, search, [])].filter((path) => path?.startsWith("/api/"));
  return 1 + reads.filter((path) => !Object.hasOwn(answered, path)).length;
}

const isPage = (entry) => entry.headers?.Accept === "text/html";

// Every address, for every viewer: what it cost and what came back.
async function measureRoutes(forum, routes, values) {
  const costs = {};
  const answers = [];
  for (const viewer of VIEWERS) {
    for (const [name, entry] of Object.entries(routes).sort(([a], [b]) => a.localeCompare(b))) {
      const address = fillPath(entry.path, values);
      const { status, type, body, cost } = await forum.ask(address, { viewer, headers: entry.headers });
      costs[name] = { ...costs[name], [viewer]: { status, ...cost, ...(isPage(entry) ? { bootRequests: bootRequestsFor(address, body) } : {}) } };
      if (!isPage(entry)) answers.push({ viewer, path: address, status, type, body });
    }
  }
  return { costs, answers };
}

// The made-up posts are as old as their distance to Date.now(), and
// /api/admin/move-board counts since a fixed day: on the real date it gets
// dearer every day. The caches (filter words for 30 seconds, the maintenance
// state for a few) run on it too. A clock that stands still on one day gives
// every run the same numbers.
const BUDGET_DAY = Date.UTC(2026, 11, 26, 12);
// Longer than any of those caches keeps anything.
const COLD_AFTER_MS = 10 * 60_000;
async function onBudgetDay(work) {
  const realNow = Date.now;
  let now = BUDGET_DAY;
  Date.now = () => now;
  try {
    return await work(() => { now += COLD_AFTER_MS; });
  } finally {
    Date.now = realNow;
  }
}

// The queries a page view takes when every cache has run out, as on a fresh
// copy of the Worker: { page: { viewer: queries } }.
async function measureColdPages(forum, routes, values, forgetCaches) {
  const cold = {};
  for (const [name, entry] of Object.entries(routes).filter(([, one]) => isPage(one))) {
    for (const viewer of VIEWERS) {
      forgetCaches();
      const { cost } = await forum.ask(fillPath(entry.path, values), { viewer, headers: entry.headers });
      cold[name] = { ...cold[name], [viewer]: cost.queries };
    }
  }
  return cold;
}

/** What has no budget yet: { api: [{ source, sample }], pages, documents }. */
export async function findGaps(forum, routes, values) {
  const entries = Object.values(routes);
  const known = entries.map((entry) => new URL(fillPath(entry.path, values), "https://forum.test").pathname);
  const api = [];
  for (const { source, sample, matches } of await apiRoutes(forum.ask)) {
    if (known.some(matches)) continue;
    // One nobody can make an address for has to be added by hand.
    if (sample && !answersGet(await forum.ask(sample, { viewer: "owner", headers: { Accept: "application/json" } }))) continue;
    api.push({ source, sample });
  }
  const pages = new Set(entries.filter(isPage).map((entry) => pageNameOf(fillPath(entry.path, values))));
  const paths = new Set(entries.map((entry) => entry.path));
  return { api, pages: pageNames().filter((name) => !pages.has(name)), documents: documentPaths().filter((path) => !paths.has(path)) };
}

/** Makes up a forum of this size and measures every route: { costs, answers, cold, gaps, ms }. `also(forum, values)` gets the forum after that. */
export async function runBudget({ scale, routes, also }) {
  if (!Object.hasOwn(SCALES, scale)) throw new Error("--scale must be one of: " + Object.keys(SCALES).join(", "));
  const started = performance.now();
  const dir = mkdtempSync(join(tmpdir(), "route-budget-"));
  try {
    const file = join(dir, "forum.sqlite");
    return await onBudgetDay(async (forgetCaches) => {
      await seedForum(file, SCALES[scale], await moduleIds());
      const forum = await startCostForum(REPO_ROOT, file, join(dir, "work"), { reuseReplies: true });
      try {
        // Both forums are big enough for stored member counts; minute 1 is when the job makes them.
        await forum.tick("* * * * *", Date.UTC(2026, 0, 1, 0, 1));
        const values = placeholders(forum.meta);
        const { costs, answers } = await measureRoutes(forum, routes, values);
        const gaps = await findGaps(forum, routes, values);
        const cold = await measureColdPages(forum, routes, values, forgetCaches);
        await also?.(forum, values);
        return { costs, answers, cold, gaps, ms: Math.round(performance.now() - started) };
      } finally {
        await forum.dispose();
      }
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Every (route, viewer) over its budget, or with no budget at this scale.
export function overBudget(data, run, scale) {
  const out = [];
  for (const [name, byViewer] of Object.entries(run.costs)) {
    const entry = data.routes[name];
    for (const viewer of VIEWERS) {
      const got = byViewer[viewer];
      const max = entry.budget?.[scale]?.[viewer];
      if (!got) continue;
      if (got.queries > FREE_PLAN_QUERIES) out.push(`${name} [${viewer}]: ${got.queries} queries > the free plan's ${FREE_PLAN_QUERIES} per request`);
      if (got.bootRequests !== undefined && got.bootRequests > (entry.bootRequests ?? 0)) {
        out.push(`${name} [${viewer}]: a page view starts ${got.bootRequests} Worker requests, budget ${entry.bootRequests ?? "missing"}`);
      }
      if (!max) { out.push(`${name} [${viewer}]: no ${scale} budget (measured ${got.statements} statements, ${got.rowsRead} rows)`); continue; }
      if (got.statements > max.statements) out.push(`${name} [${viewer}]: ${got.statements} statements > budget ${max.statements}`);
      if (got.rowsRead > max.rowsRead) out.push(`${name} [${viewer}]: ${got.rowsRead} rows read > budget ${max.rowsRead}`);
    }
  }
  return out;
}

function printTable(run) {
  console.log("route".padEnd(52) + VIEWERS.map((v) => v.padStart(16)).join(""));
  for (const [name, byViewer] of Object.entries(run.costs)) {
    console.log(name.slice(0, 51).padEnd(52) + VIEWERS.map((v) => {
      const c = byViewer[v];
      return (c ? `${c.statements}s/${c.rowsRead}r` : "-").padStart(16);
    }).join(""));
  }
}

/** One line for everything that has no budget. */
export const gapLines = ({ api, pages, documents }) => [
  ...api.map(({ source }) => "no budget: " + source), ...pages.map((name) => "no budget: page " + name), ...documents.map((path) => "no budget: " + path),
];

function addGaps(data, { api, pages, documents }) {
  const added = [...api.flatMap(({ sample }) => (sample ? [sample] : [])), ...documents].map((path) => [path, { path }]);
  writeBudgets({ ...data, routes: { ...data.routes, ...Object.fromEntries(added) } });
  console.log(`added ${added.length} routes; pages to add by hand: ${pages.join(", ") || "none"}`);
}

function keepAsBudget(data, costs, scale) {
  const routes = Object.fromEntries(Object.entries(costs).map(([name, byViewer]) => {
    const budget = { ...data.routes[name].budget, [scale]: Object.fromEntries(Object.entries(byViewer).map(([viewer, cost]) => [viewer, withMargin(cost)])) };
    const bootRequests = isPage(data.routes[name]) ? { bootRequests: Math.max(...Object.values(byViewer).map((cost) => cost.bootRequests)) } : {};
    return [name, { ...data.routes[name], ...bootRequests, budget }];
  }));
  writeBudgets({ ...data, routes });
  console.log(`wrote ${scale} budgets for ${Object.keys(routes).length} routes`);
}

if (import.meta.main) {
  const { values: options } = parseArgs({ options: { scale: { type: "string", default: "ci" }, write: { type: "boolean" }, discover: { type: "boolean" } } });
  const data = readBudgets();
  const run = await runBudget({ scale: options.scale, routes: data.routes });
  printTable(run);
  if (options.discover) addGaps(data, run.gaps);
  else if (options.write) keepAsBudget(data, run.costs, options.scale);
  else {
    const problems = [...overBudget(data, run, options.scale), ...gapLines(run.gaps)];
    for (const line of problems) console.log(line);
    console.log(`${Object.keys(run.costs).length} routes x ${VIEWERS.length} viewers in ${run.ms} ms; ${problems.length} problems`);
    if (problems.length) process.exitCode = 1;
  }
}
