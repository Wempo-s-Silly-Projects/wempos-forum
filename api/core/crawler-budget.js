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
const UNCOUNTED_PREFIXES = ["/api/automod/", "/api/relay/", "/api/chat-link/", "/api/key/", "/api/admin/import/upload/"];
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

// ---- this isolate's tally --------------------------------------------------

export const utcDay = (now) => new Date(now).toISOString().slice(0, 10);
const emptyTally = () => ({ requests: 0, rowsRead: 0, blocked: 0 });
// known: the whole day's total at the last flush; pending: not yet flushed.
const freshState = (day) => ({ day, pending: emptyTally(), known: null, lastFlush: 0, flushing: null, share: null, shareReadAt: 0, pruned: false });

let state = freshState(utcDay(Date.now()));

const count = (field, amount) => {
  state = { ...state, pending: { ...state.pending, [field]: state.pending[field] + amount } };
};

export function resetCrawlerBudget(now = Date.now()) {
  state = freshState(utcDay(now));
}

export const crawlerBudgetSnapshot = () => ({ day: state.day, pending: state.pending, known: state.known, share: state.share });

// A new UTC day starts clean. The old day's last few counts are dropped.
function rollDay(now) {
  const day = utcDay(now);
  if (day !== state.day) state = { ...freshState(day), share: state.share, shareReadAt: state.shareReadAt };
}

export function dailyLimits(sharePercent) {
  const share = Math.min(100, Math.max(0, sharePercent));
  return {
    requests: Math.floor((FREE_REQUESTS_PER_DAY * share) / 100),
    rowsRead: Math.floor((FREE_ROWS_READ_PER_DAY * share) / 100),
  };
}

function shareIsSpent() {
  const { known, pending, share } = state;
  if (!known || share === null) return false;
  const limits = dailyLimits(share);
  return known.requests + pending.requests >= limits.requests || known.rowsRead + pending.rowsRead >= limits.rowsRead;
}

export const secondsUntilUtcMidnight = (now) => Math.max(1, Math.ceil((DAY_MS - (now % DAY_MS)) / 1000));

// ---- counting the rows a bot reads -----------------------------------------

function countRows(result) {
  const read = Number(result?.meta?.rows_read ?? 0);
  if (Number.isFinite(read) && read > 0) count("rowsRead", read);
  return result;
}

class CountedStatement {
  constructor(statement) {
    this.statement = statement;
  }

  bind(...values) {
    return new CountedStatement(this.statement.bind(...values));
  }

  async all() {
    return countRows(await this.statement.all());
  }

  async run() {
    return countRows(await this.statement.run());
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
  constructor(database) {
    this.database = database;
  }

  prepare(sql) {
    return new CountedStatement(this.database.prepare(sql));
  }

  async batch(statements) {
    const results = await this.database.batch(statements.map((one) => (one instanceof CountedStatement ? one.statement : one)));
    results.forEach(countRows);
    return results;
  }

  exec(sql) {
    return this.database.exec(sql);
  }
}

// One wrapper per binding per isolate, so code that caches by database
// identity keeps working.
const wrappers = new WeakMap();

function counted(database) {
  if (!wrappers.has(database)) wrappers.set(database, new CountedDb(database));
  return wrappers.get(database);
}

const countingEnv = (env) => ({
  ...env,
  FORUM_DB: counted(db(env)),
  ...(env.SEARCH_DB ? { SEARCH_DB: counted(env.SEARCH_DB) } : {}),
});

// ---- sharing the tally -----------------------------------------------------

const ADD_SQL =
  "INSERT INTO crawler_budget (day, requests, rows_read, blocked) VALUES (?, ?, ?, ?) " +
  "ON CONFLICT(day) DO UPDATE SET requests = requests + excluded.requests, " +
  "rows_read = rows_read + excluded.rows_read, blocked = blocked + excluded.blocked " +
  "RETURNING requests, rows_read, blocked";

async function refreshShare(env, now) {
  if (state.share !== null && now - state.shareReadAt < SHARE_TTL_MS) return;
  const value = await getSetting(env, "crawler_share_percent");
  state = { ...state, share: typeof value === "number" ? value : DEFAULT_SHARE_PERCENT, shareReadAt: now };
}

async function flush(env, now) {
  const { day, pending: sent, pruned } = state;
  state = { ...state, pending: emptyTally(), lastFlush: now };
  try {
    await refreshShare(env, now);
    const add = db(env).prepare(ADD_SQL).bind(day, sent.requests, sent.rowsRead, sent.blocked);
    const prune = db(env).prepare("DELETE FROM crawler_budget WHERE day < ?").bind(utcDay(now - KEEP_DAYS * DAY_MS));
    const [added] = await db(env).batch(pruned ? [add] : [add, prune]);
    const total = added?.results?.[0];
    if (state.day !== day || !total) return;
    state = {
      ...state,
      pruned: true,
      known: { requests: Number(total.requests) || 0, rowsRead: Number(total.rows_read) || 0, blocked: Number(total.blocked) || 0 },
    };
  } catch (error) {
    // Counting must never take the forum down; keep the counts for next time.
    if (state.day === day) for (const [field, amount] of Object.entries(sent)) count(field, amount);
    console.error("crawler budget flush failed:", error instanceof Error ? error.name : "unknown");
  }
}

function flushWhenDue(env, ctx, now) {
  if (state.flushing) return;
  const { requests, rowsRead, blocked } = state.pending;
  const waited = now - state.lastFlush >= FLUSH_EVERY_MS && requests + rowsRead + blocked > 0;
  if (state.known !== null && requests < FLUSH_EVERY_REQUESTS && !waited) return;
  const flushing = flush(env, now).finally(() => {
    state = { ...state, flushing: null };
  });
  state = { ...state, flushing };
  ctx?.waitUntil?.(flushing);
}

/** Waits for a flush in flight (tests). */
export async function settleCrawlerBudget() {
  await state.flushing;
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

async function hammering(request, env) {
  if (!env.BOT_RATE_LIMITER) return false;
  try {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    return !(await env.BOT_RATE_LIMITER.limit({ key: await sha256Hex("bot:" + ip) })).success;
  } catch {
    return false;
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
  const now = Date.now();
  rollDay(now);
  const refuse = (status) => {
    count("blocked", 1);
    flushWhenDue(env, ctx, now);
    return refusal(path, now, status);
  };
  if (shareIsSpent()) return refuse(503);
  if (await hammering(request, env)) return refuse(429);
  // Others may have come in during that wait. From this check to the count
  // nothing waits, so bots that arrive together can't all slip through.
  if (shareIsSpent()) return refuse(503);
  count("requests", 1);
  try {
    return await answer(countingEnv(env));
  } finally {
    flushWhenDue(env, ctx, Date.now());
  }
}
