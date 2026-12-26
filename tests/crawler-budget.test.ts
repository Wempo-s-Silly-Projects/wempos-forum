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

// The daily crawler budget (api/core/crawler-budget.ts, docs/crawler-budget.md):
// classification, the cut-off, members never blocked, Anubis never skipped,
// and the cost of the counting itself.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import worker from "../worker.ts";
import {
  FLUSH_EVERY_REQUESTS, classifyRequest, crawlerBudgetSnapshot, dailyLimits, resetCrawlerBudget, robotUserAgent,
  secondsUntilUtcMidnight, settleCrawlerBudget, utcDay, withCrawlerBudget,
} from "../api/core/crawler-budget.ts";
import { ANUBIS_CHECK_PATH } from "../api/core/anubis.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { ORIGIN, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";

const BROWSER = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const CRAWLER = "Mozilla/5.0 (compatible; ExampleBot/1.0; +https://example.com/bot)";
const ctx = () => {
  const pending: Promise<unknown>[] = [];
  return { pending, waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException() {} } as unknown as ExecutionContext & { pending: Promise<unknown>[] };
};

function budgetEnv(extra: Record<string, unknown> = {}): TestEnv {
  return makeEnv({ CRAWLER_BUDGET: "on", ...extra });
}

function req(path: string, headers: Record<string, string> = {}): Request {
  return new Request(ORIGIN + path, { headers: { "CF-Connecting-IP": "198.51.100.9", ...headers } });
}

async function fetchVia(env: TestEnv, request: Request): Promise<Response> {
  const context = ctx();
  const response = await worker.fetch(request, env, context);
  await Promise.allSettled(context.pending);
  await settleCrawlerBudget();
  return response;
}

function setShare(env: TestEnv, percent: number): void {
  env.__sqlite.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('setting.crawler_share_percent', ?, 0)").run(String(percent));
}

function spentToday(env: TestEnv, requests: number, rowsRead: number): void {
  env.__sqlite.prepare("INSERT OR REPLACE INTO crawler_budget (day, requests, rows_read, blocked) VALUES (?, ?, ?, 0)")
    .run(utcDay(Date.now()), requests, rowsRead);
}

function todayRow(env: TestEnv): { requests: number; rows_read: number; blocked: number } | undefined {
  return env.__sqlite.prepare("SELECT requests, rows_read, blocked FROM crawler_budget WHERE day = ?").get(utcDay(Date.now())) as never;
}

// Spends the budget: one bot request to learn the total, after which bots are refused.
async function exhaust(env: TestEnv): Promise<void> {
  setShare(env, 1);
  spentToday(env, dailyLimits(1).requests, 0);
  await fetchVia(env, req("/robots.txt", { "User-Agent": CRAWLER }));
}

test("classification: browsers on pages are guests, robots and agent surfaces are bots, sessions are members", async () => {
  const env = budgetEnv();
  const id = await seedUser(env.__sqlite, { username: "member1" });
  const session = forgeSession(env.__sqlite, id);
  const cases: [string, Record<string, string>, string][] = [
    ["/", { "User-Agent": BROWSER }, "guest"],
    ["/posts/1", { "User-Agent": BROWSER }, "guest"],
    ["/api/posts", { "User-Agent": BROWSER }, "guest"],
    ["/feed.xml", { "User-Agent": BROWSER }, "bot"],
    ["/c/general/feed.xml", { "User-Agent": BROWSER }, "bot"],
    ["/sitemap.xml", { "User-Agent": BROWSER }, "bot"],
    ["/mcp", { "User-Agent": BROWSER }, "bot"],
    ["/.well-known/agent-card.json", { "User-Agent": BROWSER }, "bot"],
    ["/posts/1", { "User-Agent": BROWSER, Accept: "text/markdown" }, "bot"],
    ["/", { "User-Agent": CRAWLER }, "bot"],
    ["/api/posts", { "User-Agent": "python-requests/2.32" }, "bot"],
    ["/", {}, "bot"],
    ["/", { "User-Agent": "curl/8.5.0" }, "bot"],
    ["/feed.xml", { "User-Agent": CRAWLER, Cookie: session.cookie }, "member"],
    ["/api/posts", { "User-Agent": "", Cookie: session.cookie }, "member"],
    // A made-up or expired session cookie is not a member.
    ["/feed.xml", { "User-Agent": CRAWLER, Cookie: "__Host-wempo_session=" + "x".repeat(44) }, "bot"],
  ];
  for (const [path, headers, expected] of cases) {
    assert.equal(await classifyRequest(req(path, headers), env), expected, path + " " + JSON.stringify(headers));
  }
});

test("a guest or member request costs the budget no D1 read and no write", async () => {
  resetCrawlerBudget();
  const env = budgetEnv();
  const id = await seedUser(env.__sqlite, { username: "member1" });
  const session = forgeSession(env.__sqlite, id);
  const browser = await classifyRequest(req("/api/posts", { "User-Agent": BROWSER, Cookie: session.cookie }), env);
  assert.equal(browser, "guest", "a browser on a page is decided without reading the session");
  await fetchVia(env, req("/api/posts", { "User-Agent": BROWSER, Cookie: session.cookie }));
  await fetchVia(env, req("/api/posts", { "User-Agent": BROWSER }));
  assert.equal(todayRow(env), undefined);
  assert.deepEqual(crawlerBudgetSnapshot().pending, { requests: 0, rowsRead: 0, blocked: 0 });
});

test("bot requests and their rows are counted and shared through one upsert per flush", async () => {
  resetCrawlerBudget();
  const env = budgetEnv();
  const author = await seedUser(env.__sqlite, { username: "author" });
  seedPost(env.__sqlite, { authorId: author, body: "hello crawlers" });
  // The first bot request in an isolate flushes at once to learn the day's total.
  await fetchVia(env, req("/feed.xml", { "User-Agent": CRAWLER }));
  const first = todayRow(env);
  assert.equal(first?.requests, 1);
  assert.ok((first?.rows_read ?? 0) > 0, "the feed's D1 rows are counted");
  // The next ones wait for FLUSH_EVERY_REQUESTS.
  for (let i = 1; i < FLUSH_EVERY_REQUESTS; i += 1) await fetchVia(env, req("/feed.xml", { "User-Agent": CRAWLER }));
  assert.equal(todayRow(env)?.requests, 1, "no write until the batch is full");
  await fetchVia(env, req("/feed.xml", { "User-Agent": CRAWLER }));
  assert.equal(todayRow(env)?.requests, 1 + FLUSH_EVERY_REQUESTS);
});

test("past the share, bots get 503 + Retry-After until 00:00 UTC and read no D1", async () => {
  resetCrawlerBudget();
  const env = budgetEnv();
  await exhaust(env);
  let reads = 0;
  const db = env.FORUM_DB as unknown as { prepare: (sql: string) => unknown };
  const prepare = db.prepare.bind(db);
  db.prepare = (sql: string) => { reads += 1; return prepare(sql); };
  for (const [path, headers] of [
    ["/feed.xml", { "User-Agent": CRAWLER }], ["/sitemap.xml", { "User-Agent": BROWSER }],
    ["/posts/1", { "User-Agent": BROWSER, Accept: "text/markdown" }], ["/", { "User-Agent": "curl/8.5.0" }],
  ] as const) {
    const response = await fetchVia(env, req(path, headers));
    assert.equal(response.status, 503, path);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const retry = Number(response.headers.get("Retry-After"));
    assert.ok(retry > 0 && retry <= 86_400 && Math.abs(retry - secondsUntilUtcMidnight(Date.now())) <= 1, path);
  }
  assert.equal(reads, 0, "a refused crawler costs D1 nothing (the next flush is batched)");
  const api = await fetchVia(env, req("/api/posts", { "User-Agent": "python-requests/2.32" }));
  assert.equal(api.status, 503);
  assert.equal((await api.json<{ code: string }>()).code, "crawler_budget");
  const mcp = await fetchVia(env, new Request(ORIGIN + "/mcp", { method: "POST", headers: { "User-Agent": "agent/1" }, body: "{}" }));
  assert.equal(mcp.status, 503);
  assert.equal((await mcp.json<{ jsonrpc: string }>()).jsonrpc, "2.0");
});

test("bots that arrive together are counted before they are answered, so a burst stops at the share", async () => {
  resetCrawlerBudget();
  const LEFT = 3;
  const BURST = 20;
  const env = budgetEnv({ BOT_RATE_LIMITER: { limit: async () => ({ success: true }) } });
  setShare(env, 1);
  spentToday(env, dailyLimits(1).requests - LEFT - 1, 0);
  // One request on its own teaches the isolate the day's total.
  await fetchVia(env, req("/robots.txt", { "User-Agent": CRAWLER }));
  let answered = 0;
  const context = ctx();
  const responses = await Promise.all(Array.from({ length: BURST }, () =>
    withCrawlerBudget(req("/robots.txt", { "User-Agent": CRAWLER }), env, context, async () => {
      answered += 1;
      await new Promise((resolve) => { setTimeout(resolve, 5); });
      return new Response("ok");
    })));
  await Promise.allSettled(context.pending);
  assert.equal(answered, LEFT);
  assert.equal(responses.filter((response) => response.status === 503).length, BURST - LEFT);
});

test("the rows share cuts off too, and share 0 turns every crawler away", async () => {
  resetCrawlerBudget();
  const env = budgetEnv();
  setShare(env, 10);
  spentToday(env, 0, dailyLimits(10).rowsRead);
  assert.equal((await fetchVia(env, req("/robots.txt", { "User-Agent": CRAWLER }))).status, 200, "the first one is let through while the isolate learns");
  assert.equal((await fetchVia(env, req("/robots.txt", { "User-Agent": CRAWLER }))).status, 503);
  resetCrawlerBudget();
  const closed = budgetEnv();
  setShare(closed, 0);
  await fetchVia(closed, req("/robots.txt", { "User-Agent": CRAWLER }));
  assert.equal((await fetchVia(closed, req("/robots.txt", { "User-Agent": CRAWLER }))).status, 503);
});

test("members are never blocked or counted, even with a robot user agent on an agent surface", async () => {
  resetCrawlerBudget();
  const env = budgetEnv();
  const id = await seedUser(env.__sqlite, { username: "member1" });
  const session = forgeSession(env.__sqlite, id);
  await exhaust(env);
  const before = crawlerBudgetSnapshot().pending.requests;
  for (const [path, headers] of [
    ["/feed.xml", { "User-Agent": CRAWLER }], ["/api/posts", { "User-Agent": "" }], ["/api/session", { "User-Agent": BROWSER }],
    ["/posts/1", { "User-Agent": BROWSER, Accept: "text/markdown" }], ["/", { "User-Agent": BROWSER }],
  ] as const) {
    const response = await fetchVia(env, req(path, { ...headers, Cookie: session.cookie }));
    assert.notEqual(response.status, 503, path);
  }
  assert.equal(crawlerBudgetSnapshot().pending.requests, before, "no member request was counted");
  // A guest browser on a page is not a bot either (Anubis decides, as before).
  assert.equal((await fetchVia(env, req("/", { "User-Agent": BROWSER }))).status, 200);
  // Sign-in stays open for members whose session ran out.
  assert.notEqual((await fetchVia(env, req("/api/session", { "User-Agent": BROWSER }))).status, 503);
});

test("Anubis is never skipped: under budget a bot still meets the check, and no header gets past it", async () => {
  resetCrawlerBudget();
  const seen: Request[] = [];
  const anubis = { getByName: () => ({ fetch: async (request: Request) => {
    seen.push(request);
    return new URL(request.url).pathname === ANUBIS_CHECK_PATH ? new Response("", { status: 401 }) : new Response("hi");
  } }) };
  const env = budgetEnv({ CAPTCHA: "anubis", ANUBIS: anubis });
  const tricks: Record<string, string>[] = [
    { "User-Agent": CRAWLER },
    { "User-Agent": BROWSER, Cookie: "__Host-wempo_session=" + "y".repeat(44) },
    { "User-Agent": CRAWLER, Authorization: "Bearer not-a-real-token" },
    { "User-Agent": BROWSER, "X-Crawler-Budget": "member", "X-Forwarded-For": "127.0.0.1" },
  ];
  for (const headers of tricks) {
    const page = await fetchVia(env, req("/c/general", { Accept: "text/html", ...headers }));
    assert.equal(page.status, 307, JSON.stringify(headers));
    const api = await fetchVia(env, req("/api/posts", headers));
    assert.equal(api.status, 401, JSON.stringify(headers));
  }
  assert.ok(seen.length >= tricks.length * 2, "every one was asked");
});

test("budget math and wiring", () => {
  assert.deepEqual(dailyLimits(20), { requests: 20_000, rowsRead: 1_000_000 });
  assert.deepEqual(dailyLimits(0), { requests: 0, rowsRead: 0 });
  assert.deepEqual(dailyLimits(250), { requests: 100_000, rowsRead: 5_000_000 });
  assert.equal(secondsUntilUtcMidnight(Date.UTC(2026, 11, 26, 23, 59, 30)), 30);
  assert.equal(secondsUntilUtcMidnight(Date.UTC(2026, 11, 26, 0, 0, 0)), 86_400);
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.equal(toml.match(/name = "BOT_RATE_LIMITER"/g)?.length, 4, "every environment has the per-IP limiter");
  const worker = readFileSync(new URL("../worker.ts", import.meta.url), "utf8");
  assert.match(worker, /withCrawlerBudget\(request, requestEnv, ctx/);
});

test("the per-IP limiter turns a hammering bot away with 429, never a member", async () => {
  resetCrawlerBudget();
  const limiter = { limit: async () => ({ success: false }) };
  const env = budgetEnv({ BOT_RATE_LIMITER: limiter });
  const id = await seedUser(env.__sqlite, { username: "member1" });
  const session = forgeSession(env.__sqlite, id);
  assert.equal((await fetchVia(env, req("/robots.txt", { "User-Agent": CRAWLER }))).status, 429);
  assert.equal((await fetchVia(env, req("/robots.txt", { "User-Agent": CRAWLER, Cookie: session.cookie }))).status, 200);
});

test("a hide takes a post out of feeds, the sitemap and crawler reads at once, cache or not", async () => {
  const store = new Map<string, string>();
  const globals = globalThis as unknown as { caches?: unknown };
  globals.caches = { default: {
    async match(request: Request) {
      const hit = store.get(request.url);
      return hit === undefined ? undefined : new Response(hit);
    },
    async put(request: Request, response: Response) { store.set(request.url, await response.text()); },
  } };
  try {
    const env = budgetEnv();
    const author = await seedUser(env.__sqlite, { username: "hider" });
    const id = seedPost(env.__sqlite, { authorId: author, body: "zebra soup recipe" });
    const reads: [string, Record<string, string>, string][] = [
      ["/feed.xml", { "User-Agent": BROWSER }, "zebra soup"],
      ["/feed.xml", { "User-Agent": CRAWLER }, "zebra soup"],
      ["/sitemap.xml", { "User-Agent": BROWSER }, "/posts/" + id],
      ["/", { "User-Agent": BROWSER, Accept: "text/markdown" }, "zebra soup"],
      ["/api/posts", { "User-Agent": CRAWLER }, "zebra soup"],
    ];
    const seen = async () => Promise.all(reads.map(async ([path, headers, needle]) =>
      (await (await fetchVia(env, req(path, headers))).text()).includes(needle)));
    assert.deepEqual(await seen(), reads.map(() => true), "readable, and now cached");
    assert.ok(store.size > 0, "the reads above filled the cache");
    env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(id);
    assert.deepEqual(await seen(), reads.map(() => false), "gone from every one of them");
  } finally {
    delete globals.caches;
  }
});

test("Cloudflare's AI Search crawler counts as a robot, browser-looking name or not", () => {
  for (const ua of ["Cloudflare-AI-Search-External/1.0", "Mozilla/5.0 (compatible; Cloudflare-AI-Search-External)"]) {
    assert.equal(robotUserAgent(req("/", { "User-Agent": ua })), true, ua);
  }
});
