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

// Agent tokens, member API keys and the daily crawler budget.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import worker from "../worker.js";
import { agentFromRequest } from "../api/core/agent-auth.js";
import { createSession } from "../api/core/auth.js";
import {
  classifyRequest, crawlerBudgetSnapshot, dailyLimits, FLUSH_EVERY_REQUESTS, resetCrawlerBudget, secondsUntilUtcMidnight,
  settleCrawlerBudget, utcDay, withCrawlerBudget,
} from "../api/core/crawler-budget.js";
import { sha256Hex } from "../api/core/crypto.js";
import { EDGE_TEXT_TTL_SECONDS, dropGuestCopies, edgeCachedGuestText, edgeCachedJson } from "../api/core/edge-cache.js";
import { parseKeyName, parseKeyScopes } from "../api/api-keys.js";
import { testEnv } from "./helpers/d1.js";
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import { ADMIN, ANN, BOB, forum as smallForum } from "./helpers/forum.js";

const ORIGIN = "https://forum.test";
const NOW = Math.floor(Date.now() / 1000);
const BROWSER = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const CRAWLER = "Mozilla/5.0 (compatible; ExampleBot/1.0; +https://example.com/bot)";
const AGENT_TOKEN = "agent-token-for-tests-1234";

afterEach(() => resetCrawlerBudget());

function forum(extra = {}) {
  const env = testEnv(extra);
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  const addUser = (id, name, role = "member") => run(
    "INSERT INTO users (id, username, username_key, password_salt, password_hash, role, created_at) VALUES (?, ?, ?, 's', 'h', ?, ?)",
    id, name, name.toLowerCase(), role, NOW);
  addUser(1, "Wempo", "admin");
  addUser(2, "robin");
  addUser(3, "sam");
  const ban = (id) => run("INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'x', ?)", id, NOW);
  const signIn = async (id) => {
    const session = await createSession(new Request(ORIGIN), env, id);
    const headers = { Cookie: session.setCookie.split(";")[0], "X-CSRF-Token": session.csrfToken, Origin: ORIGIN, "Content-Type": "application/json" };
    return headers;
  };
  return { env, run, ban, signIn };
}

const context = () => {
  const pending = [];
  return { pending, waitUntil: (promise) => pending.push(promise) };
};

async function visit(env, path, headers = {}, init = {}) {
  const ctx = context();
  const response = await worker.fetch(new Request(ORIGIN + path, { ...init, headers: { "CF-Connecting-IP": "198.51.100.9", ...headers } }), env, ctx);
  await Promise.allSettled(ctx.pending);
  await settleCrawlerBudget();
  return response;
}

test("agent tokens: by id or username; doubt of any kind is nobody", async () => {
  const digest = await sha256Hex(AGENT_TOKEN);
  const { env, ban } = forum({ AGENT_TOKENS: JSON.stringify({ ["0".repeat(64)]: 1, [digest]: 2 }) });
  const ask = (token, secret = env.AGENT_TOKENS) =>
    agentFromRequest(new Request(ORIGIN, token ? { headers: { Authorization: "Bearer " + token } } : {}), { ...env, AGENT_TOKENS: secret });
  const agent = await ask(AGENT_TOKEN);
  assert.deepEqual([agent.id, agent.username, agent.role, agent.totpEnabled], [2, "robin", "member", false]);
  assert.equal((await ask(AGENT_TOKEN, JSON.stringify({ [digest]: "SAM" }))).id, 3);
  assert.equal((await ask(AGENT_TOKEN, JSON.stringify({ [digest]: "1" }))).role, "owner");
  assert.equal(await ask(null), null);
  assert.equal(await ask("another-token-entirely"), null);
  assert.equal(await ask("short"), null);
  for (const secret of [undefined, "", "not json", "[]", "null", JSON.stringify({ [digest]: 0 }), JSON.stringify({ [digest]: 2, bad: 1 }), JSON.stringify({ [digest]: 99 })]) {
    assert.equal(await agentFromRequest(new Request(ORIGIN, { headers: { Authorization: "Bearer " + AGENT_TOKEN } }), { ...env, AGENT_TOKENS: secret }), null, String(secret));
  }
  ban(2);
  assert.equal(await ask(AGENT_TOKEN), null, "a banned member's agent is nobody");
});

test("api key names and scopes are checked", () => {
  assert.equal(parseKeyName("  my key "), "my key");
  assert.equal(parseKeyName("x".repeat(41)), null);
  assert.equal(parseKeyName(" "), null);
  assert.equal(parseKeyName(5), null);
  assert.deepEqual(parseKeyScopes(["unread", "whoami", "unread"]), ["whoami", "unread"]);
  for (const bad of [[], ["write"], "whoami", null, Array(5).fill("whoami")]) assert.equal(parseKeyScopes(bad), null);
});

test("api keys: make, use, list, cap and revoke", async () => {
  const { env, run, ban, signIn } = forum();
  run("INSERT INTO instance_modules (id, enabled, updated_at) VALUES ('user-api-keys', 1, ?)", NOW);
  const robin = await signIn(2);
  const sam = await signIn(3);
  const make = (headers, body) => visit(env, "/api/api-keys", headers, { method: "POST", body: JSON.stringify(body) });
  const use = (scope, token) => visit(env, "/api/key/" + scope, token ? { Authorization: "Bearer " + token } : {});

  assert.equal((await make(robin, { name: "", scopes: ["whoami"] })).status, 400);
  assert.equal((await make(robin, { name: "k", scopes: ["write"] })).status, 400);
  const made = await make(robin, { name: "script", scopes: ["whoami"] });
  assert.equal(made.status, 201);
  const key = await made.json();
  assert.match(key.token, /^wk_[A-Za-z0-9_-]{43}$/);
  const stored = run("SELECT token_hash FROM api_keys").results[0].token_hash;
  assert.equal(stored, await sha256Hex(key.token), "only the digest is stored");

  assert.deepEqual(await (await use("whoami", key.token)).json(), { id: 2, username: "robin", role: "member", scopes: ["whoami"] });
  assert.equal((await use("unread", key.token)).status, 403);
  assert.equal((await use("whoami", "wk_" + "x".repeat(43))).status, 401);
  assert.equal((await use("whoami")).status, 401);
  assert.equal((await use("posts", key.token)).status, 404);

  const list = await (await visit(env, "/api/api-keys", robin)).json();
  assert.deepEqual([list.keys.length, list.keys[0].name, list.max], [1, "script", 5]);
  assert.ok(list.keys[0].lastUsedAt);
  assert.ok(!JSON.stringify(list).includes(key.token));

  const revoke = (headers, id) => visit(env, "/api/api-keys/" + id, headers, { method: "DELETE" });
  assert.equal((await revoke(sam, key.id)).status, 404, "nobody can revoke someone else's key");
  assert.equal((await revoke(robin, key.id)).status, 200);
  assert.equal((await revoke(robin, key.id)).status, 404);
  assert.equal((await use("whoami", key.token)).status, 401);

  for (let i = 0; i < 5; i += 1) assert.equal((await make(sam, { name: "k" + i, scopes: ["unread"] })).status, 201);
  assert.equal((await make(sam, { name: "one more", scopes: ["unread"] })).status, 409);
  ban(2);
  assert.equal((await make(robin, { name: "k", scopes: ["whoami"] })).status, 403);
});

test("crawler budget: who counts as a member, a guest or a bot", async () => {
  const digest = await sha256Hex(AGENT_TOKEN);
  const { env, signIn } = forum({ AGENT_TOKENS: JSON.stringify({ [digest]: 2 }) });
  const { Cookie } = await signIn(2);
  const cases = [
    ["/", { "User-Agent": BROWSER }, "guest"],
    ["/api/posts", { "User-Agent": BROWSER }, "guest"],
    ["/feed.xml", { "User-Agent": BROWSER }, "bot"],
    ["/c/general/feed.xml", { "User-Agent": BROWSER }, "bot"],
    ["/.well-known/agent-card.json", { "User-Agent": BROWSER }, "bot"],
    ["/posts/1", { "User-Agent": BROWSER, Accept: "text/markdown" }, "bot"],
    ["/", { "User-Agent": CRAWLER }, "bot"],
    ["/", { "User-Agent": "curl/8.5.0" }, "bot"],
    ["/", {}, "bot"],
    ["/feed.xml", { "User-Agent": CRAWLER, Cookie }, "member"],
    ["/mcp", { "User-Agent": "agent/1", Authorization: "Bearer " + AGENT_TOKEN }, "member"],
    ["/mcp", { "User-Agent": "agent/1", Authorization: "Bearer made-up-token-0000" }, "bot"],
    ["/feed.xml", { "User-Agent": CRAWLER, Cookie: "__Host-wempo_session=" + "x".repeat(44) }, "bot"],
  ];
  for (const [path, headers, expected] of cases) {
    assert.equal(await classifyRequest(new Request(ORIGIN + path, { headers }), env), expected, path + JSON.stringify(headers));
  }
});

const spend = (run, share, requests, rowsRead) => {
  run("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('setting.crawler_share_percent', ?, 0)", String(share));
  forgetOwnerConfig();
  run("INSERT OR REPLACE INTO crawler_budget (day, requests, rows_read, blocked) VALUES (?, ?, ?, 0)", utcDay(Date.now()), requests, rowsRead);
};
const today = (run) => run("SELECT requests, rows_read, blocked FROM crawler_budget WHERE day = ?", utcDay(Date.now())).results[0];

test("crawler budget: bots are counted in batches, people never", async () => {
  const { env, run, signIn } = forum({ CRAWLER_BUDGET: "on" });
  const { Cookie } = await signIn(2);
  await visit(env, "/api/session", { "User-Agent": BROWSER });
  await visit(env, "/api/session", { "User-Agent": "", Cookie });
  assert.equal(today(run), undefined);
  assert.deepEqual(crawlerBudgetSnapshot().pending, { requests: 0, rowsRead: 0, blocked: 0 });
  // The first bot request flushes at once, to learn the day's total.
  await visit(env, "/api/branding", { "User-Agent": CRAWLER });
  assert.equal(today(run).requests, 1);
  for (let i = 1; i < FLUSH_EVERY_REQUESTS; i += 1) await visit(env, "/api/session", { "User-Agent": CRAWLER });
  assert.equal(today(run).requests, 1, "no write until the batch is full");
  await visit(env, "/api/session", { "User-Agent": CRAWLER });
  assert.equal(today(run).requests, 1 + FLUSH_EVERY_REQUESTS);
});

test("crawler budget: a spent share is a 503 for bots with no database read, and members still get in", async () => {
  for (const [requests, rowsRead] of [[dailyLimits(1).requests, 0], [0, dailyLimits(1).rowsRead]]) {
    resetCrawlerBudget();
    const { env, run, signIn } = forum({ CRAWLER_BUDGET: "on" });
    const { Cookie } = await signIn(2);
    spend(run, 1, requests, rowsRead);
    await visit(env, "/api/version", { "User-Agent": CRAWLER });
    let reads = 0;
    const prepare = env.FORUM_DB.prepare.bind(env.FORUM_DB);
    env.FORUM_DB.prepare = (sql) => { reads += 1; return prepare(sql); };
    const refused = await visit(env, "/api/version", { "User-Agent": CRAWLER });
    assert.equal(refused.status, 503);
    assert.equal((await refused.json()).code, "crawler_budget");
    const retry = Number(refused.headers.get("Retry-After"));
    assert.ok(Math.abs(retry - secondsUntilUtcMidnight(Date.now())) <= 1);
    assert.equal((await visit(env, "/feed.xml", { "User-Agent": BROWSER })).headers.get("Content-Type"), "text/plain; charset=utf-8");
    assert.equal((await (await visit(env, "/mcp", { "User-Agent": "agent/1" }, { method: "POST", body: "{}" })).json()).jsonrpc, "2.0");
    assert.equal(reads, 0);
    assert.equal((await visit(env, "/api/version", { "User-Agent": CRAWLER, Cookie })).status, 200);
    assert.equal((await visit(env, "/api/version", { "User-Agent": BROWSER })).status, 200);
  }
});

test("crawler budget: bots that arrive together are counted before they are answered", async () => {
  const [left, burst] = [3, 20];
  const { env, run } = forum({ CRAWLER_BUDGET: "on", BOT_RATE_LIMITER: { limit: async () => ({ success: true }) } });
  spend(run, 1, dailyLimits(1).requests - left - 1, 0);
  await visit(env, "/api/version", { "User-Agent": CRAWLER }); // reads the day's total
  let answered = 0;
  const ctx = context();
  const bot = () => withCrawlerBudget(new Request(ORIGIN + "/feed.xml", { headers: { "User-Agent": CRAWLER } }), env, ctx, async () => {
    answered += 1;
    await new Promise((done) => { setTimeout(done, 5); });
    return new Response("ok");
  });
  const replies = await Promise.all(Array.from({ length: burst }, bot));
  await Promise.allSettled(ctx.pending);
  assert.deepEqual([answered, replies.filter(({ status }) => status === 503).length], [left, burst - left]);
});

test("crawler budget: a hammering bot gets 429, and Anubis still checks bots under budget", async () => {
  const { env, signIn } = forum({ CRAWLER_BUDGET: "on", BOT_RATE_LIMITER: { limit: async () => ({ success: false }) } });
  const { Cookie } = await signIn(2);
  assert.equal((await visit(env, "/api/version", { "User-Agent": CRAWLER })).status, 429);
  assert.equal((await visit(env, "/api/version", { "User-Agent": CRAWLER, Cookie })).status, 200);

  let asked = 0;
  const ANUBIS = { getByName: () => ({ fetch: async () => { asked += 1; return new Response("", { status: 401 }); } }) };
  const guarded = { ...env, BOT_RATE_LIMITER: undefined, CAPTCHA: "anubis", ANUBIS };
  assert.equal((await visit(guarded, "/api/version", { "User-Agent": CRAWLER })).status, 401);
  assert.equal((await visit(guarded, "/c/general", { "User-Agent": CRAWLER })).status, 307);
  assert.equal(asked, 2);
  assert.equal((await visit(guarded, "/api/version", { "User-Agent": BROWSER, Cookie })).status, 200, "a session skips the check");
  assert.equal(asked, 2);
});

test("crawler budget: the math", () => {
  assert.deepEqual(dailyLimits(20), { requests: 20_000, rowsRead: 1_000_000 });
  assert.deepEqual(dailyLimits(0), { requests: 0, rowsRead: 0 });
  assert.deepEqual(dailyLimits(250), { requests: 100_000, rowsRead: 5_000_000 });
  assert.equal(secondsUntilUtcMidnight(Date.UTC(2026, 11, 26, 23, 59, 30)), 30);
  assert.equal(secondsUntilUtcMidnight(Date.UTC(2026, 11, 26)), 86_400);
});

test("guest copies in the edge cache are shared until something changes for guests", async () => {
  const store = new Map();
  globalThis.caches = { default: {
    match: async (request) => (store.has(request.url) ? new Response(store.get(request.url).body) : undefined),
    put: async (request, response) => { store.set(request.url, { body: await response.text(), cache: response.headers.get("Cache-Control") }); },
  } };
  try {
    const { env } = forum();
    let builds = 0;
    const sitemap = () => edgeCachedGuestText(new Request(ORIGIN + "/sitemap.xml"), env, "/sitemap.xml", async () => { builds += 1; return "doc"; });
    await sitemap();
    await sitemap();
    assert.equal(builds, 1);
    assert.deepEqual([...store.values()].map((copy) => copy.cache), ["public, max-age=" + EDGE_TEXT_TTL_SECONDS]);
    await dropGuestCopies(env.FORUM_DB);
    await sitemap();
    assert.equal(builds, 2);
    assert.deepEqual(await edgeCachedJson(new Request(ORIGIN), env, "/api/posts", async () => ({ a: 1 })), { a: 1 });
  } finally {
    delete globalThis.caches;
  }
});

test("a key counts the bells its owner sees: an admin's hidden replies too, a member's not", async () => {
  const { post, run, switchOn, admin, bob, guest } = await smallForum();
  switchOn("user-api-keys");
  post(1, BOB);
  post(2, ANN, { parent: 1, visibility: "hidden" });
  for (const id of [ADMIN, BOB]) run("INSERT INTO notifications (user_id, target_post_id, reply_id, created_at) VALUES (?, 1, 2, ?)", id, NOW);
  const unread = async (member) => {
    const made = await member("api-keys", "POST", { name: "bells", scopes: ["unread"] });
    const { token } = made.body;
    return (await guest("key/unread", "GET", undefined, { Authorization: "Bearer " + token })).body.unread;
  };
  assert.deepEqual([await unread(admin), await unread(bob)], [1, 0]);
});
