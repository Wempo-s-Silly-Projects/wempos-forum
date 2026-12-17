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

// MCP 2026-07-28 (stateless) lane of POST /mcp: the SDK's createMcpHandler.
// Same laws as the 2025-era lane (tests/mcp.test.ts): visibility, read tier
// per call, -32001 for token-less writes, token never echoed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, makeLimiters, type TestEnv } from "./helpers/d1.ts";
import { call, now, seedPost, seedUser, sha256 } from "./helpers/seed.ts";

const VERSION = "2026-07-28";
const TOKEN = "agent-token-for-modern-tests-ABCDEFGHIJ0123456789";
const READ_TOOLS = ["search_posts", "recent_posts", "list_board", "get_post", "lobby_read"];
const WRITE_TOOLS = ["create_post", "reply", "create_suggestion", "list_mentions", "lobby_post", "delete_own_post"];
type Rpc = {
  error?: { code: number };
  result: {
    isError?: boolean; supportedVersions: string[]; capabilities: { tools: unknown }; instructions: string;
    _meta: Record<string, { name: string }>; resultType: string; cacheScope: string; ttlMs: number;
    tools: { name: string }[]; content: { text: string }[]; protocolVersion: string;
  };
};
type Opts = { token?: string | null; targetEnv?: TestEnv; headers?: Record<string, string>; meta?: Record<string, unknown>; omitHeaders?: boolean };
type Shape = [unknown, Record<string, string>];
const need = <T>(value: T | null | undefined, what: string): T => value ?? assert.fail(what);
const bodies: string[] = [];
let env: TestEnv;
let aliceId: number;
let publicRoot: number;
let hiddenRoot: number;

before(async () => {
  env = makeEnv({ AGENT_TOKENS: JSON.stringify({ [sha256(TOKEN)]: "WemposClaude" }) });
  const db = env.__sqlite;
  await seedUser(db, { username: "WemposClaude" });
  aliceId = await seedUser(db, { username: "Alice" });
  publicRoot = seedPost(db, { authorId: aliceId, body: "A public modern topic" });
  hiddenRoot = seedPost(db, { authorId: aliceId, body: "A hidden modern topic", visibility: "hidden" });
  db.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('filtered_words', 'frobnicate', ?)").run(now());
});

after(() => {
  for (const text of bodies) assert.ok(!text.includes(TOKEN), "bearer token echoed in a response body");
});

const META = Object.freeze({
  "io.modelcontextprotocol/protocolVersion": VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "modern-test", version: "1.0.0" },
});

// A well-formed 2026-07-28 request: envelope in params._meta plus the
// required Mcp-Method / Mcp-Name / MCP-Protocol-Version headers.
async function modern(method: string, params: { name?: string } & Record<string, unknown> = {}, { token = null, targetEnv = env, headers: extra = {}, meta = META, omitHeaders = false }: Opts = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (!omitHeaders) {
    headers["Mcp-Method"] = method;
    headers["MCP-Protocol-Version"] = String(meta["io.modelcontextprotocol/protocolVersion"]);
    if (params.name) headers["Mcp-Name"] = params.name;
  }
  if (token) headers.Authorization = "Bearer " + token;
  Object.assign(headers, extra);
  const body = { jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: meta } };
  const response = await call(targetEnv, "/mcp", { method: "POST", body: JSON.stringify(body), headers });
  const text = await response.text();
  bodies.push(text);
  return { status: response.status, type: response.headers.get("content-type"), text, json: (text ? JSON.parse(text) : null) as Rpc };
}

type Reply = Awaited<ReturnType<typeof modern>>;
const tool = (name: string, args: unknown, opts?: Opts) => modern("tools/call", { name, arguments: args }, opts);
const toolData = <T = unknown>(reply: Reply) => JSON.parse(need(reply.json.result.content[0], "content").text) as T;
const postCount = () => (env.__sqlite.prepare("SELECT COUNT(*) AS n FROM posts").get() as { n: number }).n;

test("server/discover advertises 2026-07-28 with serverInfo and instructions, as JSON", async () => {
  const { status, type, json } = await modern("server/discover");
  assert.equal(status, 200);
  assert.match(type ?? "", /^application\/json/);
  assert.ok(json.result.supportedVersions.includes(VERSION));
  assert.deepEqual(json.result.capabilities.tools, { listChanged: false });
  assert.match(json.result.instructions, /bearer token/);
  assert.equal(need(json.result._meta["io.modelcontextprotocol/serverInfo"], "serverInfo").name, "wempos-forum");
  assert.equal(json.result.resultType, "complete");
});

test("tools/list: 5 anonymous, 11 with a valid bearer, private one-minute cache hint", async () => {
  const anon = (await modern("tools/list")).json.result;
  assert.deepEqual(anon.tools.map((t) => t.name), READ_TOOLS);
  assert.equal(anon.cacheScope, "private");
  assert.equal(anon.ttlMs, 60000);
  const agent = (await modern("tools/list", {}, { token: TOKEN })).json.result;
  assert.deepEqual(agent.tools.map((t) => t.name), [...READ_TOOLS, ...WRITE_TOOLS]);
  const wrong = (await modern("tools/list", {}, { token: TOKEN.replace("A", "B") })).json.result;
  assert.deepEqual(wrong.tools.map((t) => t.name), READ_TOOLS);
});

test("read tools never surface hidden content on the modern lane", async () => {
  const recent = toolData<{ id: number }[]>(await tool("recent_posts", {}));
  assert.ok(recent.some((p) => p.id === publicRoot));
  assert.ok(!recent.some((p) => p.id === hiddenRoot));
  const hidden = await tool("get_post", { id: hiddenRoot });
  assert.equal(hidden.json.result.isError, true);
  const search = toolData<unknown[]>(await tool("search_posts", { query: "hidden modern" }));
  assert.equal(search.length, 0);
});

test("every write tool without a token answers -32001 and inserts nothing", async () => {
  const before = postCount();
  const args: Record<string, unknown> = { create_post: { board: "general", body: "x" }, reply: { post_id: publicRoot, body: "x" }, create_suggestion: { body: "x" }, list_mentions: {}, lobby_post: { body: "x" }, delete_own_post: { post_id: publicRoot } };
  for (const name of WRITE_TOOLS) {
    const { json } = await tool(name, args[name]);
    assert.equal(json.error?.code, -32001, name);
  }
  assert.equal(postCount(), before);
});

test("an agent bearer writes as its user through the modern lane, word filter applies", async () => {
  const reply = await tool("create_post", { board: "general", body: "Modern frobnicate hello" }, { token: TOKEN });
  assert.equal(reply.json.result.isError, false, reply.text);
  const row = env.__sqlite.prepare("SELECT p.body, u.username FROM posts p JOIN users u ON u.id = p.author_id ORDER BY p.id DESC LIMIT 1").get() as { body: string; username: string };
  assert.equal(row.username, "WemposClaude");
  assert.ok(!row.body.includes("frobnicate"));
});

test("unknown tool answers -32602", async () => {
  const { json } = await tool("no_such_tool", {});
  assert.equal(json.error?.code, -32602);
});

test("one read-tool call charges the read tier once: per IP anonymous, per agent with a token", async () => {
  const anon = makeLimiters();
  await tool("recent_posts", {}, { targetEnv: { ...env, ...anon.bindings } });
  assert.equal(anon.limiter.calls.length, 1);
  const agent = makeLimiters();
  await tool("recent_posts", {}, { token: TOKEN, targetEnv: { ...env, ...agent.bindings } });
  assert.equal(agent.limiter.calls.length, 1);
  assert.notEqual(agent.limiter.calls[0], anon.limiter.calls[0]);
});

test("an exhausted read tier answers a tool error", async () => {
  const { bindings } = makeLimiters(false);
  const reply = await tool("get_post", { id: publicRoot }, { targetEnv: { ...env, ...bindings } });
  assert.equal(reply.json.result.isError, true);
  assert.match(need(reply.json.result.content[0], "content").text, /slow down a little/);
});

test("missing standard headers are refused with 400 before any tool runs", async () => {
  const { limiter, bindings } = makeLimiters();
  const reply = await tool("recent_posts", {}, { omitHeaders: true, targetEnv: { ...env, ...bindings } });
  assert.equal(reply.status, 400);
  assert.ok(reply.json.error);
  assert.equal(limiter.calls.length, 0);
});

test("an Mcp-Name header that disagrees with the body is refused before any tool runs", async () => {
  const { limiter, bindings } = makeLimiters();
  const reply = await tool("recent_posts", {}, { headers: { "Mcp-Name": "get_post" }, targetEnv: { ...env, ...bindings } });
  assert.equal(reply.status, 400);
  assert.equal(limiter.calls.length, 0);
});

test("an unsupported envelope version gets the modern error (not the legacy fallback)", async () => {
  const meta = { ...META, "io.modelcontextprotocol/protocolVersion": "2099-01-01" };
  const reply = await modern("tools/list", {}, { meta });
  assert.equal(reply.status, 400);
  assert.ok(reply.json.error);
  assert.ok(!reply.json.result);
});

test("legacy initialize still works next to the modern lane, now also for 2025-11-25", async () => {
  const response = await call(env, "/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } }),
  });
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as Rpc).result.protocolVersion, "2025-11-25");
});

test("the server card lists 2026-07-28 first, then the 2025-era versions", async () => {
  const card = (await (await call(env, "/.well-known/mcp/server-card.json")).json()) as { supportedProtocolVersions: string[] };
  assert.equal(card.supportedProtocolVersions[0], VERSION);
  assert.ok(card.supportedProtocolVersions.includes("2025-06-18"));
});

test("the no-SDK fast path only skips requests the SDK itself classifies as legacy", async () => {
  const { isLegacyRequest } = await import("@modelcontextprotocol/server");
  const { mayBeModern } = await import("../api/mcp.ts");
  const req = (headers: Record<string, string> = {}) => new Request("https://forum.test/mcp", { method: "POST", headers: { "Content-Type": "application/json", ...headers } });
  const legacyShapes: Shape[] = [
    [{ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, {}],
    [{ jsonrpc: "2.0", id: 2, method: "tools/list" }, { "MCP-Protocol-Version": "2025-06-18" }],
    [{ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "recent_posts", arguments: {} } }, { "MCP-Protocol-Version": "2025-11-25" }],
    [{ jsonrpc: "2.0", method: "notifications/initialized" }, {}],
    [[{ jsonrpc: "2.0", id: 4, method: "tools/list" }, { jsonrpc: "2.0", id: 5, method: "ping" }], {}],
    [{ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "x", _meta: { progressToken: 1 } } }, {}],
  ];
  for (const [body, headers] of legacyShapes) {
    assert.equal(mayBeModern(req(headers), body), false, JSON.stringify(body));
    assert.equal(await isLegacyRequest(req(headers), body), true, JSON.stringify(body));
  }
  const modernShapes: Shape[] = [
    [{ jsonrpc: "2.0", id: 7, method: "tools/list", params: { _meta: META } }, {}],
    [{ jsonrpc: "2.0", id: 8, method: "tools/list" }, { "MCP-Protocol-Version": VERSION }],
    [[{ jsonrpc: "2.0", id: 9, method: "ping" }, { jsonrpc: "2.0", id: 10, method: "tools/list", params: { _meta: META } }], {}],
  ];
  for (const [body, headers] of modernShapes) assert.equal(mayBeModern(req(headers), body), true, JSON.stringify(body));
});

// Both lanes share callTool, but their adapters could drift: pin parity.
async function legacy(message: unknown, token: string | null = null) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  const response = await call(env, "/mcp", { method: "POST", body: JSON.stringify(message), headers });
  const text = await response.text();
  bodies.push(text);
  return JSON.parse(text) as Rpc;
}

test("both lanes return identical tool definitions, anonymous and with a bearer", async () => {
  for (const token of [null, TOKEN]) {
    const old = (await legacy({ jsonrpc: "2.0", id: 1, method: "tools/list" }, token)).result.tools;
    const now = (await modern("tools/list", {}, { token })).json.result.tools;
    assert.deepEqual(now, old, token ? "bearer" : "anonymous");
  }
});

test("both lanes answer the same error codes and tool results", async () => {
  const cases: [string, unknown, string | null][] = [
    ["create_post", { board: "general", body: "x" }, null],
    ["no_such_tool", {}, null],
    ["get_post", { id: hiddenRoot }, null],
    ["get_post", { id: publicRoot }, null],
    ["list_board", { board: "not-a-board" }, null],
  ];
  for (const [name, args, token] of cases) {
    const old = await legacy({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, token);
    const now = (await tool(name, args, { token })).json;
    assert.equal(now.error?.code, old.error?.code, name + " error code");
    if (!old.error) {
      assert.equal(now.result.isError, old.result.isError, name + " isError");
      assert.deepEqual(now.result.content, old.result.content, name + " content");
    }
  }
});
