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

// The route budget: a request, statement and rows-read ceiling for every GET
// route, per viewer kind, held in tests/route-budgets.json.
//
// The meter is exact: the forum's real worker code runs in Node, and every
// statement goes to a LOCAL D1 in workerd (scripts/cost/workerd-d1.ts:
// Miniflare, the engine `wrangler dev` uses), whose meta.rows_read counts
// rows the way D1 bills them, scanned rows included. The node:sqlite test
// fake can't: node:sqlite exposes no per-statement scan counter (no
// sqlite3_stmt_status), so its rows_read is the number of rows RETURNED,
// and @libsql/client's local results carry no rows_read either.
//
// Usage: node scripts/cost/route-budget.ts [--scale ci|prod] [--write] [--discover]
//   (default)   seed a forum at that scale, measure every route, print the
//               table and every route over its budget (exit 1 if any)
//   --write     store the measured numbers plus the margin as the budget
//   --discover  add an entry (with a made-up sample path) for every GET
//               route the budget file doesn't cover yet
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { countingDb, BROWSER_UA, type Counter } from "./measure.ts";
import { startLocalD1 } from "./workerd-d1.ts";
import { moduleIds, SCALES, seedForum } from "./seed-forum.ts";
import { apiPatterns, pageRouteNames, pageRouteOf, samplePath, surfacePaths } from "./routes.ts";
import { BOOT_ISLAND_ID, bootPaths, homeFeedPath } from "../../src/client/early-fetch.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, "..", "..");
export const BUDGET_FILE = join(REPO_ROOT, "tests", "route-budgets.json");
export const VIEWERS = ["guest", "member", "blocker", "admin", "owner"] as const;
export type Viewer = (typeof VIEWERS)[number];

export interface Cost { statements: number; rowsRead: number }
export interface Measured extends Cost { queries: number; status: number; ms: number; bootRequests?: number }

// Workers Free stops a request at 50 D1 queries; a batch() counts as one.
export const FREE_PLAN_QUERIES = 50;
export interface Entry {
  path: string;
  headers?: Record<string, string>;
  // Worker requests a view of this page starts before app.js runs: the shell
  // plus the boot reads the document didn't already answer (pages only).
  bootRequests?: number;
  budget?: Record<string, Partial<Record<Viewer, Cost>>>;
}
export interface BudgetFile { about: string[]; routes: Record<string, Entry> }

// Margin over the measured number: small, so a regression shows, but enough
// that a run minutes later (presence windows, timestamps) doesn't flap.
export const withMargin = (cost: Cost): Cost => ({
  statements: cost.statements + Math.max(1, Math.ceil(cost.statements * 0.1)),
  rowsRead: Math.ceil(cost.rowsRead * 1.1) + 20,
});

export function readBudgets(file = BUDGET_FILE): BudgetFile {
  return JSON.parse(readFileSync(file, "utf8")) as BudgetFile;
}

// One line per viewer keeps the file readable and the diffs small.
export function writeBudgets(data: BudgetFile, file = BUDGET_FILE): void {
  const lines = ["{", '  "about": ' + JSON.stringify(data.about, null, 4).replace(/\n/g, "\n  ") + ",", '  "routes": {'];
  const names = Object.keys(data.routes).sort();
  names.forEach((name, i) => {
    const entry = data.routes[name] as Entry;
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

interface ForumMeta { viewers: Record<Viewer, string | null>; roots: number[]; longRoots?: number[] }

// {placeholders} in budget paths, filled from the seeded forum.
export function placeholders(meta: ForumMeta): Record<string, string> {
  const roots = meta.roots;
  return {
    recent: String(roots.at(-1) ?? 1), busy: String(roots[Math.floor(roots.length * 0.9)] ?? 1),
    old: String(roots[5] ?? 1), long: String(meta.longRoots?.[0] ?? roots.at(-1) ?? 1),
    board: "general", user: "member1", userId: "5",
  };
}

export const fillPath = (path: string, values: Record<string, string>): string =>
  path.replace(/\{([a-zA-Z]+)\}/g, (whole, key: string) => values[key] ?? whole);

// A route answers GET unless the worker says the endpoint or method doesn't exist.
export function answersGet(status: number, body: string): boolean {
  if (status === 405) return false;
  return !(status === 404 && body.includes("that API endpoint doesn't exist"));
}

const ISLAND = new RegExp(`<script type="application/json" id="${BOOT_ISLAND_ID}">([^<]*)</script>`);

// Worker requests a page view starts before app.js: the document, plus each
// boot read its data island (api/boot-island.ts) didn't already answer.
export function bootRequestsFor(path: string, html: string): number {
  const url = new URL(path, "https://forum.test");
  const loc = { pathname: url.pathname, search: url.search };
  const answered = new Set(Object.keys(JSON.parse(html.match(ISLAND)?.[1] ?? "{}") as Record<string, unknown>));
  const feed = homeFeedPath(loc, null);
  const reads = [...bootPaths(loc, null).filter((p) => p.startsWith("/api/")), ...(feed ? [feed] : [])];
  return 1 + reads.filter((p) => !answered.has(p)).length;
}

// Page entries are the ones that ask for the HTML shell.
export const isPageEntry = (entry: Entry): boolean => entry.headers?.Accept === "text/html";

export interface RunResult {
  costs: Record<string, Partial<Record<Viewer, Measured>>>;
  probes: Record<string, { status: number; answersGet: boolean }>;
  ms: number;
}

// Seeds a forum at `scale`, measures every entry for every viewer, then asks
// the worker (as the owner) whether each extra path answers GET.
export async function runBudget(opts: { scale: string; routes: Record<string, Entry>; probePaths?: string[]; root?: string; dir?: string }): Promise<RunResult> {
  const started = Date.now();
  const root = opts.root ?? REPO_ROOT;
  const preset = SCALES[opts.scale];
  if (!preset) throw new Error("unknown scale " + opts.scale);
  const dir = opts.dir ?? mkdtempSync(join(tmpdir(), "route-budget-"));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "forum.sqlite");
  seedForum(file, preset, await moduleIds());
  const meta = JSON.parse(readFileSync(file + ".viewers.json", "utf8")) as ForumMeta;
  const values = placeholders(meta);
  const { db, dispose } = await startLocalD1(root, file, join(dir, "work"));
  try {
    // Presence is "seen in the last few minutes": bring the made-up forum's
    // online members up to now, so runs minutes apart agree.
    await db.prepare("UPDATE presence SET last_seen = CAST(strftime('%s','now') AS INTEGER) - (user_id % 120)").run();
    const worker = (await import(pathToFileURL(join(root, "worker.ts")).href) as { default: ExportedHandler<Env> }).default;
    const { makeEnv } = await import(pathToFileURL(join(root, "tests/helpers/d1.ts")).href) as typeof import("../../tests/helpers/d1.ts");
    // One wrapper for the whole run: the settings cache is keyed by the
    // database object, as in a real isolate, so a new one per call would
    // measure every request as the first of a cold isolate.
    const shell = readFileSync(join(root, "public/index.html"), "utf8");
    // The real HTML shell, so the worker builds the page's data island too.
    const ASSETS = { fetch: async () => new Response(shell, { headers: { "Content-Type": "text/html; charset=utf-8" } }) };
    const live: Counter = { queries: 0, rowsRead: 0, rowsWritten: 0, statements: 0 };
    const forumDb = countingDb(db, live);
    const call = async (path: string, viewer: Viewer, headers: Record<string, string> = {}) => {
      Object.assign(live, { queries: 0, rowsRead: 0, rowsWritten: 0, statements: 0 });
      const env = makeEnv({ CRAWLER_BUDGET: "on", FORUM_DB: forumDb, ASSETS });
      const pending: Promise<unknown>[] = [];
      const ctx = { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException() {} } as unknown as ExecutionContext;
      const sent = new Headers({ "User-Agent": BROWSER_UA, ...headers });
      const cookie = meta.viewers[viewer];
      if (cookie) sent.set("Cookie", cookie);
      const response = await (worker.fetch as NonNullable<ExportedHandler<Env>["fetch"]>)(
        new Request("https://wempos-forum.com" + path, { headers: sent }) as never, env, ctx);
      const body = await response.text();
      await Promise.allSettled(pending);
      return { status: response.status, body, queries: live.queries ?? 0, statements: live.statements, rowsRead: live.rowsRead };
    };
    const costs: RunResult["costs"] = {};
    // The isolate caches (filter words 30 s, maintenance state 2-5 s, ...)
    // expire by Date.now(); a clock that moved during the run would make a
    // cache reload land on whichever route ran at that moment. Frozen, each
    // cache loads once, on the first route that needs it, and every run
    // gives the same numbers (warm-isolate costs, in a fixed order).
    const realNow = Date.now;
    const frozen = realNow();
    Date.now = () => frozen;
    try {
    for (const viewer of VIEWERS) {
      for (const [name, entry] of Object.entries(opts.routes).sort(([a], [b]) => a.localeCompare(b))) {
        const t0 = performance.now();
        const r = await call(fillPath(entry.path, values), viewer, entry.headers);
        (costs[name] ??= {})[viewer] = { status: r.status, queries: r.queries, statements: r.statements, rowsRead: r.rowsRead, ms: Math.round(performance.now() - t0),
          ...(isPageEntry(entry) ? { bootRequests: bootRequestsFor(fillPath(entry.path, values), r.body) } : {}) };
      }
    }
    } finally {
      Date.now = realNow;
    }
    const probes: RunResult["probes"] = {};
    for (const path of opts.probePaths ?? []) {
      const r = await call(path, "owner", { Accept: "application/json" });
      probes[path] = { status: r.status, answersGet: answersGet(r.status, r.body) };
    }
    return { costs, probes, ms: Date.now() - started };
  } finally {
    await dispose();
    if (!opts.dir) rmSync(dir, { recursive: true, force: true });
  }
}

const SAMPLE_VALUES = { recent: "1", busy: "1", old: "1", long: "1", board: "general", user: "member1", userId: "1" };

// Every route the budget file doesn't cover yet, by kind. API patterns need
// a probe answer (from runBudget) to tell GET routes from write-only ones.
export function uncovered(data: BudgetFile, probes: RunResult["probes"] = {}) {
  const entries = Object.values(data.routes);
  const apiPaths = entries.map((e) => e.path).filter((p) => p.startsWith("/api/"))
    .map((p) => new URL(fillPath(p, SAMPLE_VALUES), "https://f.test").pathname);
  const api: { pattern: string; sample: string | null; probe?: string }[] = [];
  for (const pattern of apiPatterns()) {
    if (apiPaths.some((p) => pattern.matches(p))) continue;
    const sample = samplePath(pattern);
    api.push({ pattern: pattern.source, sample, ...(sample ? { probe: sample } : {}) });
  }
  const unbudgetedApi = api.filter((a) => !a.sample || !probes[a.probe as string] || probes[a.probe as string]?.answersGet);
  const pagesSeen = new Set(entries.filter(isPageEntry).map((e) => pageRouteOf(fillPath(e.path, SAMPLE_VALUES))));
  const pages = pageRouteNames().filter((name) => !pagesSeen.has(name));
  const surfaceSeen = new Set(entries.map((e) => e.path));
  const surfaces = surfacePaths().filter((path) => !surfaceSeen.has(path));
  return { api, unbudgetedApi, pages, surfaces };
}

// Every (route, viewer) over its budget, or with no budget at this scale.
export function overBudget(data: BudgetFile, run: RunResult, scale: string): string[] {
  const out: string[] = [];
  for (const [name, byViewer] of Object.entries(run.costs)) {
    const entry = data.routes[name] as Entry;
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

function printTable(run: RunResult): void {
  console.log("route".padEnd(52) + VIEWERS.map((v) => v.padStart(16)).join(""));
  for (const [name, byViewer] of Object.entries(run.costs)) {
    console.log(name.slice(0, 51).padEnd(52) + VIEWERS.map((v) => {
      const c = byViewer[v];
      return (c ? `${c.statements}s/${c.rowsRead}r` : "-").padStart(16);
    }).join(""));
  }
}

function flag(name: string): boolean { return process.argv.includes("--" + name); }
function option(name: string, fallback: string): string {
  const at = process.argv.indexOf("--" + name);
  return at > 0 ? (process.argv[at + 1] ?? fallback) : fallback;
}

if (import.meta.main) {
  const scale = option("scale", "ci");
  const data = readBudgets();
  const probePaths = uncovered(data).api.flatMap((a) => (a.probe ? [a.probe] : []));
  const run = await runBudget({ scale, routes: data.routes, probePaths });
  printTable(run);
  if (flag("timing")) {
    const slow = Object.entries(run.costs).map(([name, byViewer]) => [name, Object.values(byViewer).reduce((sum, c) => sum + (c?.ms ?? 0), 0)] as const)
      .sort((a, b) => b[1] - a[1]).slice(0, 25);
    for (const [name, ms] of slow) console.log("SLOW", String(ms).padStart(7), name);
  }
  const gaps = uncovered(data, run.probes);
  if (flag("discover")) {
    for (const gap of gaps.unbudgetedApi) if (gap.sample) data.routes[gap.sample] = { path: gap.sample };
    for (const path of gaps.surfaces) data.routes[path] = { path };
    writeBudgets(data);
    console.log(`added ${gaps.unbudgetedApi.length} API and ${gaps.surfaces.length} surface entries; pages still missing: ${gaps.pages.join(", ") || "none"}`);
  } else if (flag("write")) {
    for (const [name, byViewer] of Object.entries(run.costs)) {
      const entry = data.routes[name] as Entry;
      entry.budget = { ...entry.budget, [scale]: Object.fromEntries(Object.entries(byViewer).map(([v, c]) => [v, withMargin(c)])) };
      if (isPageEntry(entry)) entry.bootRequests = Math.max(...Object.values(byViewer).map((c) => c.bootRequests ?? 1));
    }
    writeBudgets(data);
    console.log(`wrote ${scale} budgets for ${Object.keys(run.costs).length} routes`);
  } else {
    const over = overBudget(data, run, scale);
    for (const line of over) console.log("OVER  " + line);
    for (const gap of gaps.unbudgetedApi) console.log("NO BUDGET  " + gap.pattern);
    for (const page of gaps.pages) console.log("NO BUDGET  page " + page);
    for (const path of gaps.surfaces) console.log("NO BUDGET  " + path);
    console.log(`${Object.keys(run.costs).length} routes x ${VIEWERS.length} viewers in ${run.ms} ms; ${over.length} over budget`);
    if (over.length || gaps.unbudgetedApi.length || gaps.pages.length || gaps.surfaces.length) process.exitCode = 1;
  }
}
