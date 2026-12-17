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

// A2A v1.0 JSON-RPC endpoint (api/a2a.ts): read-only, public, built on the
// MCP read tools so the visibility law and spoiler masking ride along.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, makeLimiters, type TestEnv } from "./helpers/d1.ts";
import { call, seedPost, seedUser } from "./helpers/seed.ts";

let env: TestEnv;
let publicRoot = 0;
let hiddenRoot = 0;

before(async () => {
  env = makeEnv();
  const db = env.__sqlite;
  const alice = await seedUser(db, { username: "Alice" });
  publicRoot = seedPost(db, { authorId: alice, body: "A public topic about pancakes", board: "showcase" });
  hiddenRoot = seedPost(db, { authorId: alice, body: "A hidden topic about pancakes", visibility: "hidden" });
});

async function a2a(message: unknown, targetEnv: TestEnv = env, headers: Record<string, string> = {}) {
  const response = await call(targetEnv, "/a2a", {
    method: "POST",
    body: typeof message === "string" ? message : JSON.stringify(message),
    headers: { "Content-Type": "application/json", ...headers },
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null, text };
}

const send = (text: string, extra: Record<string, unknown> = {}) => a2a({
  jsonrpc: "2.0", id: 1, method: "SendMessage",
  params: { message: { messageId: "m-1", role: "ROLE_USER", parts: [{ text }], ...extra } },
});
type DataJson = { result: { message: { parts: { data?: unknown }[] } } };
type DataPayload = { skill?: string; error?: string };
const dataPart = <T = DataPayload>(json: DataJson) =>
  (json.result.message.parts.find((part) => part.data) ?? assert.fail("no data part")).data as T;
type PostList = { result: { id: number }[] };
type OnePost = { result: { id: number } };

test("the agent card describes the real /a2a endpoint and its read-only skills", async () => {
  const response = await call(env, "/.well-known/agent-card.json");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type") ?? "", /application\/json/);
  const card = (await response.json()) as {
    supportedInterfaces: { url: string; protocolBinding: string; protocolVersion: string }[];
    version: string; capabilities: unknown; skills: { id: string; [key: string]: unknown }[]; securitySchemes?: unknown;
  };
  assert.equal(card.supportedInterfaces[0]?.url, "https://wempos-forum.com/a2a");
  assert.equal(card.supportedInterfaces[0]?.protocolBinding, "JSONRPC");
  assert.equal(card.supportedInterfaces[0]?.protocolVersion, "1.0");
  assert.equal(card.version, "9.9.9-test");
  assert.deepEqual(card.capabilities, { streaming: false, pushNotifications: false, extendedAgentCard: false });
  assert.deepEqual(card.skills.map((s) => s.id), ["search_posts", "read_post", "list_board", "recent_posts"]);
  for (const skill of card.skills) {
    assert.ok(skill.name && skill.description && Array.isArray(skill.tags) && skill.tags.length, skill.id);
  }
  assert.equal(card.securitySchemes, undefined, "no auth is claimed: everything here is public");
});

test("SendMessage routes a search and answers a direct agent message", async () => {
  const { status, json } = await send("pancakes");
  assert.equal(status, 200);
  assert.equal(json.id, 1);
  const message = json.result.message;
  assert.equal(message.role, "ROLE_AGENT");
  assert.match(message.messageId, /^[0-9a-f-]{36}$/);
  assert.equal(dataPart(json).skill, "search_posts");
  assert.deepEqual(dataPart<PostList>(json).result.map((p) => p.id), [publicRoot]);
  assert.match(message.parts[0].text, /pancakes/);
});

test("SendMessage reads one post by number or link, and never a hidden one", async () => {
  const byNumber = await send("post " + publicRoot);
  assert.equal(dataPart(byNumber.json).skill, "read_post");
  assert.equal(dataPart<OnePost>(byNumber.json).result.id, publicRoot);
  const byLink = await send("https://wempos-forum.com/posts/" + publicRoot);
  assert.equal(dataPart<OnePost>(byLink.json).result.id, publicRoot);
  const hidden = await send("post " + hiddenRoot);
  assert.equal(dataPart(hidden.json).error, "couldn't find that post.");
  assert.doesNotMatch(hidden.text, /hidden topic/);
});

test("SendMessage lists a board, recent posts, and honours an explicit skill", async () => {
  const board = await send("showcase");
  assert.equal(dataPart(board.json).skill, "list_board");
  assert.deepEqual(dataPart<PostList>(board.json).result.map((p) => p.id), [publicRoot]);
  const recent = await send("recent");
  assert.equal(dataPart(recent.json).skill, "recent_posts");
  assert.ok(!dataPart<PostList>(recent.json).result.some((p) => p.id === hiddenRoot));
  const forced = await send("showcase", { metadata: { skill: "search_posts" } });
  assert.equal(dataPart(forced.json).skill, "search_posts");
});

test("v0.3 clients get message/send with v0.3 shapes", async () => {
  const { json } = await a2a({
    jsonrpc: "2.0", id: "x", method: "message/send",
    params: { message: { kind: "message", messageId: "m", role: "user", parts: [{ kind: "text", text: "pancakes" }] } },
  });
  assert.equal(json.result.kind, "message");
  assert.equal(json.result.role, "agent");
  assert.equal(json.result.parts[0].kind, "text");
  assert.equal(json.result.parts[1].kind, "data");
});

test("unsupported methods answer the A2A error codes", async () => {
  const codeOf = async (method: string) => (await a2a({ jsonrpc: "2.0", id: 2, method, params: {} })).json.error.code;
  assert.equal(await codeOf("GetTask"), -32001);
  assert.equal(await codeOf("CancelTask"), -32001);
  assert.equal(await codeOf("SendStreamingMessage"), -32004);
  assert.equal(await codeOf("SubscribeToTask"), -32004);
  assert.equal(await codeOf("CreateTaskPushNotificationConfig"), -32003);
  assert.equal(await codeOf("GetExtendedAgentCard"), -32004);
  assert.equal(await codeOf("NoSuchMethod"), -32601);
});

test("bad requests: GET is 405, garbage is -32700, no text part is -32602, long search is refused", async () => {
  const get = await call(env, "/a2a");
  assert.equal(get.status, 405);
  assert.equal((await a2a("not json")).json.error.code, -32700);
  const empty = await a2a({ jsonrpc: "2.0", id: 3, method: "SendMessage", params: { message: { messageId: "m", role: "ROLE_USER", parts: [] } } });
  assert.equal(empty.json.error.code, -32602);
  const long = await send("x".repeat(101));
  assert.match(dataPart(long.json).error ?? "", /1-100 characters/);
});

test("each SendMessage charges the read tier once", async () => {
  const { limiter, bindings } = makeLimiters();
  await a2a({ jsonrpc: "2.0", id: 4, method: "SendMessage", params: { message: { messageId: "m", role: "ROLE_USER", parts: [{ text: "recent" }] } } }, { ...env, ...bindings });
  assert.equal(limiter.calls.length, 1);
  const { bindings: spent } = makeLimiters(false);
  const throttled = await a2a({ jsonrpc: "2.0", id: 5, method: "SendMessage", params: { message: { messageId: "m", role: "ROLE_USER", parts: [{ text: "recent" }] } } }, { ...env, ...spent });
  assert.match(dataPart(throttled.json).error ?? "", /slow down a little/);
});
