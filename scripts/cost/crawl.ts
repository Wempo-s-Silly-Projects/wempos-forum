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

// A simulated crawl against a local copy (docs/crawler-budget.md). One colo's
// edge cache is modelled in memory; between rounds a "member write" bumps
// guest_cache_gen, as every new post or edit does on the real site. Prints
// the D1 rows read per crawler request, then spends a tiny crawler share and
// shows what bots and a member get past it.
//
//   node scripts/cost/crawl.ts <repo-root> <forum.sqlite> <work-dir> [rounds]
//
// <repo-root> can be the old code (/tmp/claude-0/cost/base) for the before
// numbers; the cut-off part only runs where api/core/crawler-budget.ts exists.

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { countingDb, openLocalD1 } from "./measure.ts";

const CRAWLER = "Mozilla/5.0 (compatible; ExampleBot/1.0; +https://example.com/bot)";
const BROWSER = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";

function installColoCache(): void {
  const store = new Map<string, { body: string; until: number }>();
  (globalThis as unknown as { caches: unknown }).caches = { default: {
    async match(request: Request) {
      const hit = store.get(request.url);
      return hit && hit.until > Date.now() ? new Response(hit.body) : undefined;
    },
    async put(request: Request, response: Response) {
      const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get("Cache-Control") ?? "")?.[1] ?? 0);
      store.set(request.url, { body: await response.text(), until: Date.now() + maxAge * 1000 });
    },
  } };
}

export async function crawl(root: string, sqliteFile: string, workDir: string, rounds: number) {
  const absRoot = resolve(root);
  const meta = JSON.parse(readFileSync(sqliteFile + ".viewers.json", "utf8")) as { viewers: Record<string, string | null>; roots: number[] };
  const { db, dispose } = await openLocalD1(absRoot, sqliteFile, join(workDir, ".work"));
  const worker = (await import(pathToFileURL(join(absRoot, "worker.ts")).href) as { default: ExportedHandler<Env> }).default;
  const fetchHandler = worker.fetch;
  if (!fetchHandler) throw new Error("worker.ts has no fetch handler");
  const { makeEnv } = await import(pathToFileURL(join(absRoot, "tests/helpers/d1.ts")).href) as typeof import("../../tests/helpers/d1.ts");
  const budgetPath = join(absRoot, "api/core/crawler-budget.ts");
  const budget = existsSync(budgetPath) ? await import(pathToFileURL(budgetPath).href) as typeof import("../../api/core/crawler-budget.ts") : null;
  installColoCache();
  const counter = { rowsRead: 0, rowsWritten: 0, statements: 0 };
  const env = makeEnv({ CRAWLER_BUDGET: "on", FORUM_DB: countingDb(db, counter) });
  const fetchOne = async (path: string, headers: Record<string, string>) => {
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException() {} } as unknown as ExecutionContext;
    const before = counter.rowsRead;
    const response = await fetchHandler(new Request("https://wempos-forum.com" + path, { headers: { "CF-Connecting-IP": "203.0.113.5", ...headers } }) as never, env, ctx);
    await response.text();
    await Promise.allSettled(pending);
    await budget?.settleCrawlerBudget();
    return { status: response.status, rows: counter.rowsRead - before };
  };
  const pages = meta.roots.slice(0, 40);
  const crawlRound = (round: number): [string, Record<string, string>][] => [
    ["/sitemap.xml", { "User-Agent": CRAWLER }],
    ["/feed.xml", { "User-Agent": CRAWLER }],
    ["/", { "User-Agent": CRAWLER, Accept: "text/markdown" }],
    ...pages.slice((round * 10) % pages.length, (round * 10) % pages.length + 10)
      .map((id): [string, Record<string, string>] => ["/posts/" + id, { "User-Agent": CRAWLER, Accept: "text/markdown" }]),
    ["/api/posts", { "User-Agent": "python-requests/2.32" }],
  ];
  let requests = 0;
  let rows = 0;
  for (let round = 0; round < rounds; round += 1) {
    // A member posts: every guest copy keyed on the generation goes stale.
    await db.prepare("UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1").run();
    for (const [path, headers] of crawlRound(round)) {
      const result = await fetchOne(path, headers);
      requests += 1;
      rows += result.rows;
    }
  }
  console.log(`crawl: ${requests} crawler requests over ${rounds} rounds (a member write before each), ${rows} rows read, ${(rows / requests).toFixed(1)} rows/request`);
  if (budget) {
    // Spend the share: 1% = 1,000 requests; the day's total says 995 already.
    await db.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('setting.crawler_share_percent', '1', 0)").run();
    await db.prepare("INSERT OR REPLACE INTO crawler_budget (day, requests, rows_read, blocked) VALUES (?, 995, 0, 0)").bind(budget.utcDay(Date.now())).run();
    budget.resetCrawlerBudget();
    const statuses: string[] = [];
    for (let i = 0; i < 40; i += 1) {
      const result = await fetchOne("/sitemap.xml", { "User-Agent": CRAWLER });
      statuses.push(result.status + (result.rows ? "/" + result.rows + "r" : ""));
    }
    console.log("past the share (status/rows read per request):", statuses.join(" "));
    const memberCookie = meta.viewers.member ?? "";
    const member = await fetchOne("/feed.xml", { "User-Agent": CRAWLER, Cookie: memberCookie });
    const memberApi = await fetchOne("/api/posts", { "User-Agent": BROWSER, Cookie: memberCookie });
    const guest = await fetchOne("/api/posts", { "User-Agent": BROWSER });
    console.log(`member with a robot UA on /feed.xml: ${member.status}; member on /api/posts: ${memberApi.status}; guest browser on /api/posts: ${guest.status}`);
    const day = await db.prepare("SELECT requests, rows_read, blocked FROM crawler_budget WHERE day = ?").bind(budget.utcDay(Date.now())).first();
    console.log("crawler_budget today:", JSON.stringify(day), "| D1 writes for the whole run:", counter.rowsWritten);
  }
  await dispose();
}

if (import.meta.main) {
  const [root, file, work, rounds] = process.argv.slice(2);
  if (!root || !file || !work) throw new Error("usage: node scripts/cost/crawl.ts <repo-root> <forum.sqlite> <work-dir> [rounds]");
  await crawl(root, file, work, Number(rounds ?? 10));
}
