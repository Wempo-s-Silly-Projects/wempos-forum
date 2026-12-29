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

// The cost harness. Runs the forum's real Worker code in Node against a
// LOCAL D1 database (workerd via wrangler's getPlatformProxy), so every
// query's meta.rows_read is counted exactly the way D1 bills it. Nothing here
// ever touches the live or beta site.
//
// Usage: node scripts/cost/measure.ts <repo-root> <forum.sqlite> <out-dir>
//   <repo-root>   the checkout whose code to run (this one, or a worktree of
//                 origin/development to compare against)
//   <forum.sqlite> from seed-forum.ts (copied; the original is not changed)
//   <out-dir>     gets report.json (rows read + statements per request) and
//                 one body file per request, for compare.ts
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

type Viewers = Record<string, string | null>;
export interface Counter { rowsRead: number; rowsWritten: number; statements: number; queries?: number }

const DB_ID = "00000000-0000-0000-0000-00000000c057";

// Wraps a D1 binding so every statement's meta adds to `counter`.
export function countingDb(db: D1Database, counter: Counter, log?: (sql: string, rows: number) => void): D1Database {
  const sqlOf = new WeakMap<object, string>();
  const add = (meta: { rows_read?: number; rows_written?: number } | undefined, sql = "") => {
    log?.(sql, Number(meta?.rows_read ?? 0));
    counter.statements += 1;
    counter.queries = (counter.queries ?? 0) + 1;
    counter.rowsRead += Number(meta?.rows_read ?? 0);
    counter.rowsWritten += Number(meta?.rows_written ?? 0);
  };
  const wrap = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => new Proxy(statement, {
    get(target, prop) {
      if (prop === "bind") return (...values: unknown[]) => wrap(target.bind(...values), sql);
      if (prop === "all" || prop === "run") {
        return async () => { const r: D1Result = await (prop === "all" ? target.all() : target.run()); add(r.meta, sql); return r; };
      }
      if (prop === "first") {
        // first() hides meta, so run all() and take row 0 the same way D1 does.
        return async (column?: string) => {
          const r = await target.all(); add(r.meta, sql);
          const row = r.results[0] ?? null;
          if (row === null) return null;
          return column === undefined ? row : (row[column] ?? null);
        };
      }
      if (prop === "raw") return async (o?: unknown) => { const r = await target.all(); add(r.meta, sql); return (target as never as { raw: (o?: unknown) => unknown }).raw(o); };
      const value = Reflect.get(target, prop) as unknown;
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
  // Statements handed to batch() must be the real ones.
  const unwrap = new WeakMap<object, D1PreparedStatement>();
  const prepare = (sql: string) => {
    const real = db.prepare(sql);
    const fake = wrap(real, sql);
    unwrap.set(fake, real);
    sqlOf.set(real, sql);
    return new Proxy(fake, {
      get(target, prop) {
        if (prop === "bind") {
          return (...values: unknown[]) => { const bound = real.bind(...values); const w = wrap(bound, sql); unwrap.set(w, bound); sqlOf.set(bound, sql); return w; };
        }
        return Reflect.get(target, prop) as unknown;
      },
    });
  };
  return {
    prepare,
    async batch(statements: D1PreparedStatement[]) {
      const reals = statements.map((s) => unwrap.get(s) ?? s);
      const results = await db.batch(reals);
      // Cloudflare counts a batch() as one query against the per-request limit.
      counter.queries = (counter.queries ?? 0) + 1 - results.length;
      results.forEach((r, i) => add(r.meta, "[batch] " + (sqlOf.get(reals[i] as object) ?? "")));
      return results;
    },
    exec: (sql: string) => db.exec(sql),
    withSession: () => { throw new Error("not used"); },
    dump: () => db.dump(),
  } as unknown as D1Database;
}

// Puts a copy of forum.sqlite where a fresh local D1 binding will find it.
export async function openLocalD1(root: string, sqliteFile: string, workDir: string) {
  const { getPlatformProxy } = await import(pathToFileURL(resolve(root, "node_modules/wrangler/wrangler-dist/cli.js")).href) as typeof import("wrangler");
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });
  writeFileSync(join(workDir, "w.mjs"), "export default { fetch() { return new Response('cost'); } };\n");
  writeFileSync(join(workDir, "wrangler.toml"),
    'name = "cost-harness"\nmain = "w.mjs"\ncompatibility_date = "2026-12-01"\n' +
    '[[d1_databases]]\nbinding = "FORUM_DB"\ndatabase_name = "cost"\ndatabase_id = "' + DB_ID + '"\n');
  const persist = { path: join(workDir, "persist") };
  const first = await getPlatformProxy({ configPath: join(workDir, "wrangler.toml"), persist });
  await (first.env as { FORUM_DB: D1Database }).FORUM_DB.prepare("SELECT 1").all();
  await first.dispose();
  const dir = join(persist.path, "d1", "miniflare-D1DatabaseObject");
  const file = readdirSync(dir).find((name) => name.endsWith(".sqlite") && name !== "metadata.sqlite");
  if (!file) throw new Error("local D1 file not found under " + dir);
  for (const suffix of ["-wal", "-shm"]) rmSync(join(dir, file + suffix), { force: true });
  copyFileSync(sqliteFile, join(dir, file));
  const proxy = await getPlatformProxy({ configPath: join(workDir, "wrangler.toml"), persist });
  // Presence is "seen in the last few minutes": bring the made-up forum's
  // online members up to the time of this run, so runs minutes apart agree.
  await (proxy.env as { FORUM_DB: D1Database }).FORUM_DB
    .prepare("UPDATE presence SET last_seen = CAST(strftime('%s','now') AS INTEGER) - (user_id % 120)").run();
  return { db: (proxy.env as { FORUM_DB: D1Database }).FORUM_DB, dispose: proxy.dispose };
}

export interface Probe { name: string; path: string; headers?: Record<string, string>; method?: string; body?: string }

const MCP_HEADERS = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
const mcpCall = (name: string, args: Record<string, unknown>): Pick<Probe, "path" | "method" | "headers" | "body"> => ({
  path: "/mcp", method: "POST", headers: MCP_HEADERS,
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
});

// The requests a viewer's page loads make, plus the server-rendered pages.
// `next:` paths are filled from an earlier response's cursor at run time.
export const CRAWL_UA = "Mozilla/5.0 (compatible; ExampleBot/1.0; +https://example.com/bot)";
export const BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";

export function probesFor(roots: number[], usernames: string[], long: number | null = null): Probe[] {
  const recent = roots.slice(-1)[0] ?? 1;
  const busy = roots[Math.floor(roots.length * 0.9)] ?? 1;
  const old = roots[5] ?? 1;
  const list: Probe[] = [
    { name: "session", path: "/api/session" },
    { name: "home", path: "/api/posts" },
    { name: "home-page2", path: "next:home" },
    { name: "board-general", path: "/api/posts?board=general" },
    { name: "board-help", path: "/api/posts?board=help" },
    { name: "board-suggestions", path: "/api/posts?board=suggestions" },
    { name: "home-new", path: "/api/posts?sort=new" },
    { name: "home-unanswered", path: "/api/posts?unanswered=1" },
    { name: "mine", path: "/api/posts?mine=1" },
    { name: "post-recent", path: "/api/posts/" + recent },
    { name: "post-busy", path: "/api/posts/" + busy },
    { name: "post-old", path: "/api/posts/" + old },
    { name: "presence", path: "/api/presence" },
    { name: "search", path: "/api/search?q=texture" },
    { name: "tags", path: "/api/tags" },
    { name: "me", path: "/api/me" },
    { name: "version", path: "/api/version" },
    { name: "md-home", path: "/", headers: { Accept: "text/markdown" } },
    { name: "md-post", path: "/posts/" + busy, headers: { Accept: "text/markdown" } },
    { name: "rss", path: "/feed.xml" },
    { name: "sitemap", path: "/sitemap.xml" },
    { name: "llms", path: "/llms.txt" },
    // Crawler / agent surfaces (cost work 2026-12).
    { name: "rss-board-general", path: "/c/general/feed.xml" },
    { name: "rss-board-help", path: "/c/help/feed.xml" },
    { name: "md-board-general", path: "/c/general", headers: { Accept: "text/markdown" } },
    { name: "md-board-help", path: "/c/help", headers: { Accept: "text/markdown" } },
    { name: "md-post-old", path: "/posts/" + old, headers: { Accept: "text/markdown" } },
    { name: "robots", path: "/robots.txt" },
    { name: "agent-card", path: "/.well-known/agent-card.json" },
    { name: "mcp-card", path: "/.well-known/mcp/server-card.json" },
    { name: "api-catalog", path: "/.well-known/api-catalog" },
    { name: "openapi", path: "/openapi.json" },
    { name: "mcp-tools-list", path: "/mcp", method: "POST", headers: MCP_HEADERS, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) },
    { name: "mcp-recent", ...mcpCall("recent_posts", { limit: 10 }) },
    { name: "mcp-board-help", ...mcpCall("list_board", { board: "help", limit: 10 }) },
    { name: "mcp-search", ...mcpCall("search_posts", { query: "texture" }) },
    { name: "mcp-get-post", ...mcpCall("get_post", { id: busy }) },
    { name: "tag-page", path: "/api/tags/help/posts" },
    { name: "user-directory", path: "/api/user-directory" },
    // A crawl (docs/crawler-budget.md): a robot user agent on pages and agent
    // surfaces, plus a browser on the same post page for comparison. With a
    // viewer's cookie these show that members are not counted.
    { name: "crawl-html-home", path: "/", headers: { "User-Agent": CRAWL_UA, Accept: "text/html" } },
    { name: "crawl-html-post", path: "/posts/" + busy, headers: { "User-Agent": CRAWL_UA, Accept: "text/html" } },
    { name: "browser-html-post", path: "/posts/" + busy, headers: { "User-Agent": BROWSER_UA, Accept: "text/html" } },
    { name: "crawl-md-post", path: "/posts/" + old, headers: { "User-Agent": CRAWL_UA, Accept: "text/markdown" } },
    { name: "crawl-api-post", path: "/api/posts/" + old, headers: { "User-Agent": "python-requests/2.32" } },
    { name: "crawl-feed", path: "/feed.xml", headers: { "User-Agent": CRAWL_UA } },
    { name: "crawl-sitemap", path: "/sitemap.xml", headers: { "User-Agent": CRAWL_UA } },
  ];
  for (const name of usernames) list.push({ name: "profile-" + name, path: "/api/users/" + name });
  // The long thread (seed-forum.ts --long N): the thread view at its worst.
  if (long !== null) {
    list.push({ name: "post-long", path: "/api/posts/" + long });
    list.push({ name: "post-long-again", path: "/api/posts/" + long });
    list.push({ name: "md-post-long", path: "/posts/" + long, headers: { Accept: "text/markdown" } });
    list.push({ name: "mcp-get-post-long", ...mcpCall("get_post", { id: long }) });
  }
  return list;
}

function nextPath(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { nextBefore?: unknown };
    return parsed.nextBefore ? "/api/posts?before=" + encodeURIComponent(String(parsed.nextBefore)) : null;
  } catch { return null; }
}

export async function measure(root: string, sqliteFile: string, outDir: string) {
  const absRoot = resolve(root);
  const meta = JSON.parse(readFileSync(sqliteFile + ".viewers.json", "utf8")) as { viewers: Viewers; roots: number[]; long?: number };
  const { db, dispose } = await openLocalD1(absRoot, sqliteFile, join(outDir, ".work"));
  const worker = (await import(pathToFileURL(join(absRoot, "worker.ts")).href) as { default: ExportedHandler<Env> }).default;
  const fetchHandler = worker.fetch;
  if (!fetchHandler) throw new Error("worker.ts has no fetch handler");
  const { makeEnv } = await import(pathToFileURL(join(absRoot, "tests/helpers/d1.ts")).href) as typeof import("../../tests/helpers/d1.ts");
  const report: Record<string, Record<string, Counter & { status: number; hash: string }>> = {};
  mkdirSync(join(outDir, "bodies"), { recursive: true });
  // One binding for the whole run, as an isolate keeps one: per-isolate
  // caches (api/core/config-cache.ts) then behave as in production. Each
  // request swaps in its own counter.
  let current: Counter = { rowsRead: 0, rowsWritten: 0, statements: 0 };
  let currentLog: ((sql: string, rows: number) => void) | undefined;
  const live: Counter = {
    get rowsRead() { return current.rowsRead; }, set rowsRead(n) { current.rowsRead = n; },
    get rowsWritten() { return current.rowsWritten; }, set rowsWritten(n) { current.rowsWritten = n; },
    get statements() { return current.statements; }, set statements(n) { current.statements = n; },
  };
  const forumDb = countingDb(db, live, (sql, rows) => currentLog?.(sql, rows));
  for (const [viewer, cookie] of Object.entries(meta.viewers)) {
    report[viewer] = {};
    const cursors: Record<string, string> = {};
    for (const probe of probesFor(meta.roots, ["member1", "user6", "user8"], meta.long ?? null)) {
      const path = probe.path.startsWith("next:") ? cursors[probe.path.slice(5)] : probe.path;
      if (!path) continue;
      const counter: Counter = { rowsRead: 0, rowsWritten: 0, statements: 0 };
      const verbose = process.env.COST_LOG && (process.env.COST_LOG === probe.name + ":" + viewer);
      // The crawler budget runs as in production (COST_CRAWLER_BUDGET=off to compare without).
      current = counter;
      currentLog = verbose ? (sql, rows) => console.log(String(rows).padStart(7), sql.replace(/\s+/g, " ")) : undefined;
      const env = makeEnv({ CRAWLER_BUDGET: process.env.COST_CRAWLER_BUDGET ?? "on", FORUM_DB: forumDb });
      const pending: Promise<unknown>[] = [];
      const ctx = { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException() {} } as unknown as ExecutionContext;
      // People's requests come from a browser; crawl probes set their own user agent.
      const headers = new Headers({ "User-Agent": BROWSER_UA, ...probe.headers });
      if (cookie) headers.set("Cookie", cookie);
      const response = await fetchHandler(new Request("https://wempos-forum.com" + path, { headers, method: probe.method ?? "GET", ...(probe.body === undefined ? {} : { body: probe.body }) }), env, ctx);
      const body = await response.text();
      await Promise.allSettled(pending);
      if (probe.name === "home") { const n = nextPath(body); if (n) cursors.home = n; }
      const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
      writeFileSync(join(outDir, "bodies", viewer + "__" + probe.name + ".txt"), body);
      report[viewer][probe.name] = { ...counter, status: response.status, hash };
    }
  }
  await dispose();
  writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 1));
  return report;
}

if (import.meta.main) {
  const [root, file, out] = process.argv.slice(2);
  if (!root || !file || !out) throw new Error("usage: node scripts/cost/measure.ts <repo-root> <forum.sqlite> <out-dir>");
  if (!existsSync(file)) throw new Error("no such file: " + file);
  const report = await measure(root, file, out);
  for (const [viewer, rows] of Object.entries(report)) {
    const total = Object.values(rows).reduce((sum, r) => sum + r.rowsRead, 0);
    console.log(viewer.padEnd(8), "total rows read", total);
    for (const [name, r] of Object.entries(rows)) console.log("  ", name.padEnd(22), String(r.status).padEnd(4), String(r.rowsRead).padStart(8), "rows", String(r.statements).padStart(4), "stmts");
  }
}
