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
// allowance is shared by the whole account, and twice in December 2026 one
// crawler used it up and took the forum down for members. Every request is
// one of:
//
// - member: a valid session or agent token. Never counted, never refused.
// - guest: a browser on an ordinary page. Not counted; Anubis decides.
// - bot: no valid session, and a robot user agent (or none) or an agent
//   surface (/mcp, feeds, sitemap, /.well-known/*, markdown).
//
// Bot requests and the rows they read are tallied in memory and added to one
// row per UTC day, one upsert per FLUSH_EVERY_REQUESTS or FLUSH_EVERY_MS.
// Past crawler_share_percent of either free limit, bots get a 503 until
// 00:00 UTC, before any database read. Isolates learn the total when they
// flush, so the cut-off is close, not exact.
//
// This only ever adds a refusal: it never skips Anubis or any other check.
import { isSignedIn } from "./agent-auth.js";
import { SESSION_COOKIE } from "./auth.js";
import { cookieValue } from "./cookies.js";
import { sha256Hex } from "./crypto.js";
import { boundDb, db } from "./db.js";
import { json } from "./http.js";
import { getSetting } from "./settings.js";
import { secondsUntilUtcMidnight, utcDay } from "./utc-day.js";

export { secondsUntilUtcMidnight, utcDay };

const FREE_REQUESTS_PER_DAY = 100_000;
const FREE_ROWS_READ_PER_DAY = 5_000_000;
const DEFAULT_SHARE_PERCENT = 20;
export const FLUSH_EVERY_REQUESTS = 25;
export const FLUSH_EVERY_MS = 30_000;
const SHARE_TTL_MS = 5 * 60_000;
const KEEP_DAYS = 35;
const DAY_MS = 86_400_000;
const SLOW_DOWN_SECONDS = 60;

// Server-to-server paths with their own secrets (Anubis skips them too).
const UNCOUNTED_PREFIXES = ["/api/automod/", "/api/relay/", "/api/key/", "/api/admin/import/upload/"];
const AGENT_PATHS = new Set(["/mcp", "/a2a", "/feed.xml", "/llms.txt", "/sitemap.xml", "/robots.txt", "/openapi.json", "/auth.md"]);
const BOARD_FEED = /^\/c\/[a-z0-9-]+\/feed\.xml$/;
// Browsers all say Mozilla (old Opera says Opera). Many crawlers do as well,
// so the robot words are checked too.
const BROWSER = /Mozilla|Opera/;
const ROBOT = new RegExp([
  "bot", "crawl", "spider", "slurp", "scrap", "archiver", "externalhit", "fetcher", "headless", "phantom",
  "python", "curl", "wget", "httpclient", "okhttp", "go-http", "java/", "libwww", "axios", "node-fetch",
  "undici", "aiohttp", "perplexity", "anthropic", "openai", "bytespider", "ccbot", "autorag", "ai-search",
].join("|"), "i");

// ---- who is asking ---------------------------------------------------------

export function robotUserAgent(request) {
  const agent = request.headers.get("User-Agent") || "";
  return !BROWSER.test(agent) || ROBOT.test(agent);
}

function looksLikeRobot(request, path) {
  if (robotUserAgent(request)) return true;
  if (AGENT_PATHS.has(path) || BOARD_FEED.test(path) || path.startsWith("/.well-known/")) return true;
  // Browsers never ask for markdown; agents do.
  return (request.headers.get("Accept") || "").toLowerCase().includes("text/markdown");
}

/** "member", "guest" or "bot". Reads the database only for a robot-looking request that carries credentials. */
export async function classifyRequest(request, env, path = new URL(request.url).pathname) {
  if (!looksLikeRobot(request, path)) return "guest";
  const hasCredentials = cookieValue(request, SESSION_COOKIE) || request.headers.get("Authorization");
  return hasCredentials && (await isSignedIn(request, env)) ? "member" : "bot";
}

// ---- this isolate's tallies -------------------------------------------------

const emptyTally = () => ({ requests: 0, rowsRead: 0, blocked: 0 });
// known: the whole day's total at the last flush; pending: not yet flushed.
const freshState = (day) => ({ day, pending: emptyTally(), known: null, lastFlush: 0, flushing: null, share: null, shareReadAt: 0, pruned: false });

export function dailyLimits(sharePercent) {
  const share = Math.min(100, Math.max(0, sharePercent));
  return {
    requests: Math.floor((FREE_REQUESTS_PER_DAY * share) / 100),
    rowsRead: Math.floor((FREE_ROWS_READ_PER_DAY * share) / 100),
  };
}

const ADD_SQL =
  "INSERT INTO crawler_budget (day, requests, rows_read, blocked) VALUES (?, ?, ?, ?) " +
  "ON CONFLICT(day) DO UPDATE SET requests = requests + excluded.requests, " +
  "rows_read = rows_read + excluded.rows_read, blocked = blocked + excluded.blocked " +
  "RETURNING requests, rows_read, blocked";

/** One share of the day. row: what its row in crawler_budget is called on a day. part: how much of crawler_share_percent it gets. */
class Tally {
  #state = freshState(utcDay(Date.now()));
  #row;
  #part;
  // One wrapper per binding per isolate, so code that caches by database
  // identity keeps working.
  #wrappers = new WeakMap();

  constructor({ row, part }) {
    this.#row = row;
    this.#part = part;
  }

  reset(now) { this.#state = freshState(utcDay(now)); }

  snapshot() {
    const { day, pending, known, share } = this.#state;
    return { day, pending, known, share };
  }

  /** Waits for a flush in flight (tests). */
  async settle() { await this.#state.flushing; }

  #set(changes) { this.#state = { ...this.#state, ...changes }; }

  count(field, amount) {
    const { pending } = this.#state;
    this.#set({ pending: { ...pending, [field]: pending[field] + amount } });
  }

  // A new UTC day starts clean. The old day's last few counts are dropped.
  rollDay(now) {
    const day = utcDay(now);
    const { share, shareReadAt } = this.#state;
    if (day !== this.#state.day) this.#state = { ...freshState(day), share, shareReadAt };
  }

  isSpent() {
    const { known, pending, share } = this.#state;
    if (!known || share === null) return false;
    const limits = dailyLimits(share * this.#part);
    return known.requests + pending.requests >= limits.requests || known.rowsRead + pending.rowsRead >= limits.rowsRead;
  }

  /** The database, counting the rows that are read. */
  #counted(database) {
    if (!this.#wrappers.has(database)) this.#wrappers.set(database, new CountedDb(database, (result) => this.#countRows(result)));
    return this.#wrappers.get(database);
  }

  #countRows(result) {
    const read = Number(result?.meta?.rows_read ?? 0);
    if (Number.isFinite(read) && read > 0) this.count("rowsRead", read);
    return result;
  }

  countingEnv(env) {
    return { ...env, FORUM_DB: this.#counted(db(env)), ...(env.SEARCH_DB ? { SEARCH_DB: this.#counted(env.SEARCH_DB) } : {}) };
  }

  async #refreshShare(env, now) {
    if (this.#state.share !== null && now - this.#state.shareReadAt < SHARE_TTL_MS) return;
    const value = await getSetting(env, "crawler_share_percent");
    this.#set({ share: typeof value === "number" ? value : DEFAULT_SHARE_PERCENT, shareReadAt: now });
  }

  async #flush(env, now) {
    const { day, pending: sent, pruned } = this.#state;
    this.#set({ pending: emptyTally(), lastFlush: now });
    try {
      await this.#refreshShare(env, now);
      const add = db(env).prepare(ADD_SQL).bind(this.#row(day), sent.requests, sent.rowsRead, sent.blocked);
      const prune = db(env).prepare("DELETE FROM crawler_budget WHERE day < ?").bind(utcDay(now - KEEP_DAYS * DAY_MS));
      const [added] = await db(env).batch(pruned ? [add] : [add, prune]);
      const total = added?.results?.[0];
      if (this.#state.day !== day || !total) return;
      this.#set({
        pruned: true,
        known: { requests: Number(total.requests) || 0, rowsRead: Number(total.rows_read) || 0, blocked: Number(total.blocked) || 0 },
      });
    } catch (error) {
      // Counting must never take the forum down; keep the counts for next time.
      if (this.#state.day === day) for (const [field, amount] of Object.entries(sent)) this.count(field, amount);
      console.error("crawler budget flush failed:", error instanceof Error ? error.name : "unknown");
    }
  }

  flushWhenDue(env, ctx, now) {
    const { flushing: busy, known, lastFlush, pending: { requests, rowsRead, blocked } } = this.#state;
    if (busy) return;
    const waited = now - lastFlush >= FLUSH_EVERY_MS && requests + rowsRead + blocked > 0;
    if (known !== null && requests < FLUSH_EVERY_REQUESTS && !waited) return;
    const flushing = this.#flush(env, now).finally(() => this.#set({ flushing: null }));
    this.#set({ flushing });
    ctx?.waitUntil?.(flushing);
  }
}

// ---- counting the rows that are read ----------------------------------------

class CountedStatement {
  constructor(statement, countRows) {
    this.statement = statement;
    this.countRows = countRows;
  }

  bind(...values) {
    return new CountedStatement(this.statement.bind(...values), this.countRows);
  }

  async all() {
    return this.countRows(await this.statement.all());
  }

  async run() {
    return this.countRows(await this.statement.run());
  }

  // first() hides the meta, so read the same rows with all().
  async first(column) {
    const row = (await this.all()).results?.[0] ?? null;
    if (row === null || column === undefined) return row;
    return row[column] ?? null;
  }

  raw(options) {
    return this.statement.raw(options);
  }
}

class CountedDb {
  constructor(database, countRows) {
    this.database = database;
    this.countRows = countRows;
  }

  prepare(sql) {
    return new CountedStatement(this.database.prepare(sql), this.countRows);
  }

  async batch(statements) {
    const results = await this.database.batch(statements.map((one) => (one instanceof CountedStatement ? one.statement : one)));
    results.forEach(this.countRows);
    return results;
  }

  exec(sql) {
    return this.database.exec(sql);
  }
}

const crawlers = new Tally({ row: (day) => day, part: 1 });
// Guests on the plain pages who only passed the short wait (api/plain/wait.js):
// a quarter of the crawlers' share, on top of it and never out of it.
const waiters = new Tally({ row: (day) => `${day} plain`, part: 0.25 });

export function resetCrawlerBudget(now = Date.now()) {
  for (const tally of [crawlers, waiters]) tally.reset(now);
}

export const crawlerBudgetSnapshot = () => crawlers.snapshot();

/** Waits for a flush in flight (tests). */
export async function settleCrawlerBudget() {
  await Promise.all([crawlers.settle(), waiters.settle()]);
}

// ---- the gate --------------------------------------------------------------

function refusal(path, now, status) {
  const spent = status === 503;
  const message = spent
    ? "crawlers and bots have used up their share of today's free allowance here. members are fine; please come back after 00:00 UTC."
    : "too many requests from this address. please slow down.";
  const headers = {
    "Retry-After": String(spent ? secondsUntilUtcMidnight(now) : SLOW_DOWN_SECONDS),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (path === "/mcp" || path === "/a2a") return json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, status, headers);
  if (path.startsWith("/api/")) return json({ error: message, code: "crawler_budget" }, status, headers);
  return new Response(message + "\n", { status, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
}

async function hammering(request, env, who) {
  if (!env.BOT_RATE_LIMITER) return false;
  try {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    return !(await env.BOT_RATE_LIMITER.limit({ key: await sha256Hex(`${who}:${ip}`) })).success;
  } catch {
    return false;
  }
}

/** Counts this request in the tally and runs answer(env) with an env that counts its reads, or answers refuse(status, now). */
async function spend(tally, who, { request, env, ctx, answer, refuse }) {
  const now = Date.now();
  tally.rollDay(now);
  const turnAway = (status) => {
    tally.count("blocked", 1);
    tally.flushWhenDue(env, ctx, now);
    return refuse(status, now);
  };
  if (tally.isSpent()) return turnAway(503);
  if (await hammering(request, env, who)) return turnAway(429);
  // Others may have come in during that wait. From this check to the count
  // nothing waits, so bots that arrive together can't all slip through.
  if (tally.isSpent()) return turnAway(503);
  tally.count("requests", 1);
  try {
    return await answer(tally.countingEnv(env));
  } finally {
    tally.flushWhenDue(env, ctx, Date.now());
  }
}

/**
 * Runs answer(env). Members and guests get env untouched; a bot gets an env
 * that counts its reads, or a refusal once the bots' share is spent.
 */
export async function withCrawlerBudget(request, env, ctx, answer) {
  if (env?.CRAWLER_BUDGET === "off" || !boundDb(env)) return answer(env);
  const path = new URL(request.url).pathname;
  if (UNCOUNTED_PREFIXES.some((prefix) => path.startsWith(prefix))) return answer(env);
  if ((await classifyRequest(request, env, path)) !== "bot") return answer(env);
  return spend(crawlers, "bot", { request, env, ctx, answer, refuse: (status, now) => refusal(path, now, status) });
}

/** The same for guests who only passed the plain pages' wait. CRAWLER_BUDGET=off doesn't lift it: it comes with the easier check. */
export const withWaiterBudget = (parts) => spend(waiters, "plain", parts);
