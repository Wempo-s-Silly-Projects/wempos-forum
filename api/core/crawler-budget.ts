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

// The daily crawler budget (docs/crawler-budget.md). The free plan's daily
// allowance is shared by the whole account: 100,000 Worker requests and
// 5,000,000 D1 rows read. On 2026-12-16 one AI crawler made 170k requests
// and on 2026-12-17 ~800 page requests read 5M rows; both days the forum
// went down for members too. Here every request is put in one of three
// classes, with no D1 read unless the request already looks like a robot:
//
// - member: a valid session cookie or agent token. Never counted, never
//   blocked, never slowed down.
// - guest: no session, a browser user agent, an ordinary page or API path.
//   Not counted here; Anubis (api/core/anubis.ts) still decides as before.
// - bot: no valid session, and a robot user agent (or none) or an agent
//   surface (/mcp, /a2a, feeds, sitemap, llms.txt, /.well-known/*, markdown).
//
// Bot requests and the D1 rows they read are tallied per isolate and added to
// one D1 row per UTC day (table crawler_budget) with one upsert every
// FLUSH_EVERY_REQUESTS bot requests or FLUSH_EVERY_MS. Once the day's bot
// total passes crawler_share_percent of either free limit, bots get a 503
// with Retry-After until 00:00 UTC, before any D1 read. The total is shared
// through D1, so each isolate learns it at its next flush: the cut-off is
// close, not exact (at most FLUSH_EVERY_REQUESTS late per live isolate).
//
// Nothing here ever skips Anubis or any other check: it only adds a refusal.
// A blocked request still costs one Worker request; only Cloudflare's own
// dashboard rules (WAF, Bot Fight Mode, AI crawl control) stop a request
// before the Worker runs.

import { agentFromRequest } from "./agent-auth.ts";
import { readSession } from "./auth.ts";
import { cookieValue } from "./cookies.ts";
import { sha256Hex } from "./crypto.ts";
import { boundForumDb, forumDb, type ForumDb } from "./forum-db.ts";
import { readSettingRows, resolveSettings } from "./site-settings.ts";

export const FREE_DAILY_WORKER_REQUESTS = 100_000;
export const FREE_DAILY_D1_ROWS_READ = 5_000_000;
export const CRAWLER_SHARE_SETTING = "crawler_share_percent";
export const DEFAULT_CRAWLER_SHARE_PERCENT = 20;
export const FLUSH_EVERY_REQUESTS = 25;
export const FLUSH_EVERY_MS = 30_000;
const SHARE_TTL_MS = 5 * 60_000;
const KEEP_DAYS = 35;
const DAY_MS = 86_400_000;
export const CRAWLER_BUDGET_CODE = "crawler_budget";

// Server-to-server paths with their own secrets (the same list Anubis skips).
const UNCOUNTED_PREFIXES = Object.freeze(["/api/automod/", "/api/relay/", "/api/chat-link/", "/api/key/"]);
const AGENT_PATHS = new Set(["/mcp", "/a2a", "/feed.xml", "/llms.txt", "/sitemap.xml", "/robots.txt", "/openapi.json", "/auth.md"]);
const BOARD_FEED = /^\/c\/[a-z0-9-]+\/feed\.xml$/;
// Every browser sends "Mozilla/5.0 ..." (Opera's old one says Opera). Many
// crawlers do too, so the robot words are checked as well.
const BROWSER_UA = /Mozilla|Opera/;
const ROBOT_UA = new RegExp([
  "bot", "crawl", "spider", "slurp", "scrap", "archiver", "externalhit", "fetcher", "headless", "phantom",
  "python", "curl", "wget", "httpclient", "okhttp", "go-http", "java/", "libwww", "axios", "node-fetch",
  "undici", "aiohttp", "perplexity", "anthropic", "openai", "bytespider", "ccbot", "autorag", "ai-search",
].join("|"), "i");

export type TrafficClass = "member" | "guest" | "bot";
type BudgetEnv = Env & { readonly CRAWLER_BUDGET?: string | undefined; readonly BOT_RATE_LIMITER?: RateLimit | undefined };

export function robotUserAgent(request: Request): boolean {
  const ua = request.headers.get("User-Agent") || "";
  return !BROWSER_UA.test(ua) || ROBOT_UA.test(ua);
}

export function agentSurface(request: Request, path: string): boolean {
  if (AGENT_PATHS.has(path) || BOARD_FEED.test(path) || path.startsWith("/.well-known/")) return true;
  // Browsers never ask for markdown; agents do (api/discovery.ts wantsMarkdown).
  return (request.headers.get("Accept") || "").toLowerCase().includes("text/markdown");
}

async function signedIn(request: Request, env: Env): Promise<boolean> {
  try {
    if (cookieValue(request, "__Host-wempo_session")) {
      const session = await readSession(request, env);
      if (session?.user) return true;
    }
    if (request.headers.get("Authorization")) return Boolean(await agentFromRequest(request, env));
  } catch {
    // A failed check is not a member.
  }
  return false;
}

// One D1 read at most, and only for a robot-looking request that carries a
// session cookie or a token.
export async function classifyRequest(request: Request, env: Env, path = new URL(request.url).pathname): Promise<TrafficClass> {
  if (!agentSurface(request, path) && !robotUserAgent(request)) return "guest";
  return (await signedIn(request, env)) ? "member" : "bot";
}

// ---- the isolate's tally ---------------------------------------------------

interface Tally { requests: number; rowsRead: number; blocked: number }
interface BudgetState {
  day: string;
  pending: Tally;
  known: Tally | null;
  lastFlush: number;
  flushing: Promise<void> | null;
  share: number | null;
  shareReadAt: number;
  pruned: boolean;
}

const emptyTally = (): Tally => ({ requests: 0, rowsRead: 0, blocked: 0 });
export const utcDay = (now: number): string => new Date(now).toISOString().slice(0, 10);
const freshState = (day: string): BudgetState => ({
  day, pending: emptyTally(), known: null, lastFlush: 0, flushing: null, share: null, shareReadAt: 0, pruned: false,
});
let state = freshState(utcDay(Date.now()));

export function resetCrawlerBudget(now = Date.now()): void {
  state = freshState(utcDay(now));
}

export function crawlerBudgetSnapshot(): Readonly<{ day: string; pending: Tally; known: Tally | null; share: number | null }> {
  return { day: state.day, pending: { ...state.pending }, known: state.known && { ...state.known }, share: state.share };
}

function rollDay(now: number): void {
  const day = utcDay(now);
  if (day === state.day) return;
  // The old day's last few counts are dropped; the new day starts clean.
  const share = state.share;
  const shareReadAt = state.shareReadAt;
  state = { ...freshState(day), share, shareReadAt };
}

export function dailyLimits(sharePercent: number): { requests: number; rowsRead: number } {
  const share = Math.min(100, Math.max(0, sharePercent));
  return {
    requests: Math.floor(FREE_DAILY_WORKER_REQUESTS * share / 100),
    rowsRead: Math.floor(FREE_DAILY_D1_ROWS_READ * share / 100),
  };
}

function overBudget(): boolean {
  if (!state.known || state.share === null) return false;
  const limits = dailyLimits(state.share);
  return state.known.requests + state.pending.requests >= limits.requests ||
    state.known.rowsRead + state.pending.rowsRead >= limits.rowsRead;
}

export function secondsUntilUtcMidnight(now: number): number {
  return Math.max(1, Math.ceil((DAY_MS - (now % DAY_MS)) / 1000));
}

// ---- counting the bot class's D1 reads ------------------------------------

// One wrapper per database binding per isolate (not per request), so code
// that caches by binding identity (api/core/maintenance.ts) keeps working.
// Every read adds to the isolate's pending tally; members never get it.
const counted = new WeakMap<object, ForumDb>();

function addRows(meta: { readonly rows_read?: unknown } | null | undefined): void {
  const rows = Number(meta?.rows_read ?? 0);
  if (Number.isFinite(rows) && rows > 0) state.pending.rowsRead += rows;
}

type AnyStatement = Record<string | symbol, unknown> & {
  bind(...values: unknown[]): AnyStatement;
  all(): Promise<{ results: unknown[]; meta?: { rows_read?: unknown } }>;
};

function countStatement(statement: AnyStatement, real: WeakMap<object, AnyStatement>): AnyStatement {
  const proxy: AnyStatement = new Proxy(statement, {
    get(target, prop) {
      if (prop === "bind") return (...values: unknown[]) => countStatement(target.bind(...values), real);
      if (prop === "all" || prop === "run") {
        return async () => {
          const result = await (target[prop] as () => Promise<{ meta?: { rows_read?: unknown } }>).call(target);
          addRows(result?.meta);
          return result;
        };
      }
      if (prop === "first") {
        // first() hides meta; all() reads the same rows and row 0 is the same.
        return async (column?: string) => {
          const result = await target.all();
          addRows(result?.meta);
          const row = (result.results[0] ?? null) as Record<string, unknown> | null;
          if (row === null) return null;
          return column === undefined ? row : (row[column] ?? null);
        };
      }
      const value: unknown = Reflect.get(target, prop);
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
  real.set(proxy, statement);
  return proxy;
}

function countingDb(db: ForumDb): ForumDb {
  const cached = counted.get(db);
  if (cached) return cached;
  const real = new WeakMap<object, AnyStatement>();
  const wrapped: ForumDb = {
    prepare: (sql: string) => countStatement(db.prepare(sql) as unknown as AnyStatement, real) as unknown as ReturnType<ForumDb["prepare"]>,
    batch: async (statements) => {
      // batch() needs the real statements back.
      const results = await db.batch(statements.map((s) => (real.get(s) ?? s) as typeof s));
      for (const result of results) addRows(result?.meta);
      return results;
    },
    exec: (sql: string) => db.exec(sql),
  } as ForumDb;
  counted.set(db, wrapped);
  return wrapped;
}

// The binding type Env declares, without naming it (tests/forum-db-port.test.ts).
type D1 = Env["FORUM_DB"];

function countingEnv(env: BudgetEnv): BudgetEnv {
  const search = (env as { SEARCH_DB?: unknown }).SEARCH_DB;
  return {
    ...env,
    FORUM_DB: countingDb(forumDb(env)) as unknown as D1,
    ...(search ? { SEARCH_DB: countingDb(search as ForumDb) as unknown as D1 } : {}),
  };
}

// ---- sharing the tally through D1 -----------------------------------------

const UPSERT_SQL =
  "INSERT INTO crawler_budget (day, requests, rows_read, blocked) VALUES (?, ?, ?, ?) " +
  "ON CONFLICT(day) DO UPDATE SET requests = requests + excluded.requests, " +
  "rows_read = rows_read + excluded.rows_read, blocked = blocked + excluded.blocked " +
  "RETURNING requests, rows_read, blocked";

async function readShare(env: Env, now: number): Promise<number> {
  if (state.share !== null && now - state.shareReadAt < SHARE_TTL_MS) return state.share;
  const value = resolveSettings(await readSettingRows(env)).get(CRAWLER_SHARE_SETTING)?.value;
  state.share = typeof value === "number" ? value : DEFAULT_CRAWLER_SHARE_PERCENT;
  state.shareReadAt = now;
  return state.share;
}

async function flush(env: Env, now: number): Promise<void> {
  const day = state.day;
  const sent = state.pending;
  state.pending = emptyTally();
  state.lastFlush = now;
  try {
    await readShare(env, now);
    const db = forumDb(env);
    const statements = [db.prepare(UPSERT_SQL).bind(day, sent.requests, sent.rowsRead, sent.blocked)];
    if (!state.pruned) statements.push(db.prepare("DELETE FROM crawler_budget WHERE day < ?").bind(utcDay(now - KEEP_DAYS * DAY_MS)));
    const [result] = await db.batch<{ requests: unknown; rows_read: unknown; blocked: unknown }>(statements);
    const row = result?.results?.[0];
    if (state.day !== day || !row) return;
    state.pruned = true;
    state.known = { requests: Number(row.requests) || 0, rowsRead: Number(row.rows_read) || 0, blocked: Number(row.blocked) || 0 };
  } catch (error) {
    // Counting must never take the forum down: keep the counts for next time.
    if (state.day === day) {
      state.pending.requests += sent.requests;
      state.pending.rowsRead += sent.rowsRead;
      state.pending.blocked += sent.blocked;
    }
    console.error("crawler budget flush failed:", error instanceof Error ? error.name : "unknown");
  }
}

function maybeFlush(env: Env, ctx: ExecutionContext | null | undefined, now: number): void {
  if (state.flushing) return;
  const { requests, rowsRead, blocked } = state.pending;
  const due = state.known === null || requests >= FLUSH_EVERY_REQUESTS ||
    (now - state.lastFlush >= FLUSH_EVERY_MS && (requests > 0 || rowsRead > 0 || blocked > 0));
  if (!due) return;
  const running = flush(env, now).finally(() => {
    state.flushing = null;
  });
  state.flushing = running;
  ctx?.waitUntil?.(running);
}

// Settles a flush in flight (tests and the cost harness).
export async function settleCrawlerBudget(): Promise<void> {
  await state.flushing;
}

// ---- the gate --------------------------------------------------------------

function refusal(path: string, now: number, status: 503 | 429): Response {
  const retryAfter = status === 503 ? secondsUntilUtcMidnight(now) : 60;
  const message = status === 503
    ? "crawlers and bots have used up their share of today's free allowance here. members are fine; please come back after 00:00 UTC."
    : "too many requests from this address. please slow down.";
  const headers = {
    "Retry-After": String(retryAfter), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
  };
  if (path === "/mcp" || path === "/a2a") {
    return Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status, headers });
  }
  if (path.startsWith("/api/")) return Response.json({ error: message, code: CRAWLER_BUDGET_CODE }, { status, headers });
  return new Response(message + "\n", { status, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
}

async function rateLimited(request: Request, env: BudgetEnv): Promise<boolean> {
  const limiter = env.BOT_RATE_LIMITER;
  if (!limiter) return false;
  try {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const { success } = await limiter.limit({ key: await sha256Hex("bot:" + ip) });
    return !success;
  } catch {
    return false;
  }
}

// Runs `answer` with the env it should see. Members and guests get `env`
// untouched; bots get a counting env, or a refusal once the share is used.
export async function withCrawlerBudget(
  request: Request, env: Env, ctx: ExecutionContext | null | undefined, answer: (env: Env) => Promise<Response>,
): Promise<Response> {
  const budgetEnv = env as BudgetEnv;
  if (budgetEnv.CRAWLER_BUDGET === "off" || !boundForumDb(env)) return answer(env);
  const path = new URL(request.url).pathname;
  if (UNCOUNTED_PREFIXES.some((prefix) => path.startsWith(prefix))) return answer(env);
  if ((await classifyRequest(request, env, path)) !== "bot") return answer(env);
  const now = Date.now();
  rollDay(now);
  const refuse = (status: 503 | 429): Response => {
    state.pending.blocked += 1;
    maybeFlush(env, ctx, now);
    return refusal(path, now, status);
  };
  if (overBudget()) return refuse(503);
  if (await rateLimited(request, budgetEnv)) return refuse(429);
  // Others may have been let in during that wait. Check again and count with
  // no await in between, so bots that arrive together can't all slip through.
  if (overBudget()) return refuse(503);
  state.pending.requests += 1;
  try {
    return await answer(countingEnv(budgetEnv));
  } finally {
    maybeFlush(env, ctx, Date.now());
  }
}
