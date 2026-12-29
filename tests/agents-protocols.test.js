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

// The forum for AI agents: tools over MCP (/mcp) and messages over A2A (/a2a).
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import worker from "../worker.js";
import { sha256Hex } from "../api/core/crypto.js";
import { AGENT_TOOLS, READ_TOOLS } from "../api/mcp/tools.js";
import { ANN, BANNED, BLOCKED, BOB, forum } from "./helpers/forum.js";

const TOKEN = "agent-token-for-tests-1234";
const AS_ANN = { Authorization: `Bearer ${TOKEN}` };

let f;
beforeEach(async () => {
  f = await forum();
  f.env.AGENT_TOKENS = JSON.stringify({ [await sha256Hex(TOKEN)]: ANN });
  f.post(100, BOB, { body: "pancakes ||with syrup||" });
  f.post(101, ANN, { parent: 100, body: "a reply" });
  f.post(102, BOB, { visibility: "hidden", body: "hidden pancakes" });
  f.post(103, BANNED, { body: "banned pancakes" });
  f.post(104, BLOCKED, { body: "blocked pancakes" });
});

async function send(path, message, headers = {}) {
  const tasks = [];
  const reply = await worker.fetch(new Request(`https://forum.test${path}`, {
    method: "POST", headers: { "Content-Type": "application/json", "User-Agent": "agent/1", ...headers },
    body: typeof message === "string" ? message : JSON.stringify(message),
  }), f.env, { waitUntil: (task) => tasks.push(task) });
  const text = await reply.text();
  await Promise.all(tasks);
  return { status: reply.status, headers: reply.headers, body: text && JSON.parse(text) };
}

const rpc = (method, params) => ({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) });
const call = async (name, args, headers) => (await send("/mcp", rpc("tools/call", { name, arguments: args }), headers)).body;
const said = ({ result }) => result.content[0].text;
const failed = (body) => Boolean(body.error || body.result?.isError);

test("mcp: hello, the tools, and only the reading ones without a token", async () => {
  const { body } = await send("/mcp", rpc("initialize", { protocolVersion: "2025-06-18" }));
  assert.equal(body.result.protocolVersion, "2025-06-18");
  const names = async (headers) => (await send("/mcp", rpc("tools/list"), headers)).body.result.tools.map(({ name }) => name);
  assert.deepEqual(await names(), READ_TOOLS.map(({ name }) => name));
  assert.deepEqual(await names(AS_ANN), AGENT_TOOLS.map(({ name }) => name));
  assert.equal((await send("/mcp", { jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
});

test("mcp: messages that make no sense get an error, not a crash", async () => {
  const code = async (message) => (await send("/mcp", message)).body.error?.code;
  assert.equal(await code("{"), -32700);
  assert.equal(await code(rpc("constructor")), -32601);
  assert.equal(await code({ id: 1, method: "ping" }), -32600);
  assert.ok(failed(await call("constructor", {})));
  assert.ok(failed(await call("get_post", { id: "100" })));
});

test("mcp: reading gives what the asker may see, spoilers masked", async () => {
  const guest = said(await call("search_posts", { query: "pancakes" }));
  assert.ok(guest.includes("blocked pancakes") && !guest.includes("syrup"));
  for (const word of ["hidden pancakes", "banned pancakes"]) assert.ok(!guest.includes(word), word);
  assert.ok(!said(await call("search_posts", { query: "pancakes" }, AS_ANN)).includes("blocked pancakes"), "Ann has a block with them");
  for (const id of [102, 103, 9999]) assert.ok(failed(await call("get_post", { id })), String(id));
  assert.ok(said(await call("get_post", { id: 100 })).includes("a reply"));
});

test("mcp: writing needs a token, and does what the member could do", async () => {
  assert.ok(failed(await call("create_post", { board: "general", body: "hi" })));
  assert.ok(failed(await call("create_post", { board: "general", body: "hi" }, { Authorization: "Bearer made-up-token-0000" })));
  assert.ok(!failed(await call("create_post", { board: "general", body: "from my agent" }, AS_ANN)));
  assert.equal(f.run("SELECT author_id FROM posts WHERE body = 'from my agent'")[0].author_id, ANN);
  assert.ok(!failed(await call("reply", { post_id: 100, body: "nice" }, AS_ANN)));
  for (const id of [102, 103, 104]) assert.ok(failed(await call("reply", { post_id: id, body: "no" }, AS_ANN)), String(id));
  assert.ok(failed(await call("delete_own_post", { post_id: 100 }, AS_ANN)), "somebody else's post");
  assert.ok(!failed(await call("delete_own_post", { post_id: 101 }, AS_ANN)));
  f.run("INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'x', 1)", ANN);
  assert.ok(failed(await call("create_post", { board: "general", body: "banned now" }, AS_ANN)));
});

test("mcp: the version without a handshake answers a single request", async () => {
  const _meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "t", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };
  const { status, body } = await send("/mcp", rpc("tools/list", { _meta }),
    { Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/list" });
  assert.equal(status, 200);
  assert.equal(body.result.tools.length, READ_TOOLS.length);
});

test("a2a: a message is answered with public posts, and nothing it can't show", async () => {
  const ask = async (text) => (await send("/a2a", rpc("SendMessage", { message: { messageId: "m", role: "ROLE_USER", parts: [{ text }] } }))).body;
  assert.ok(JSON.stringify(await ask("pancakes")).includes("/posts/100"));
  for (const text of ["pancakes", "recent", "post 102", "post 103"]) {
    const answer = JSON.stringify(await ask(text));
    for (const secret of ["hidden pancakes", "banned pancakes", "syrup"]) assert.ok(!answer.includes(secret), `${text}: ${secret}`);
  }
  assert.ok((await send("/a2a", rpc("SendMessage", { message: "x" }))).body.error);
  assert.ok((await send("/a2a", rpc("constructor"))).body.error);
});
