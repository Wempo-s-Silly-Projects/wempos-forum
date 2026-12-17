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

// Wave 5.53 security review of v5.49-v5.52 (docs/security-reviews/
// 2026-11-22-v5.49-v5.52.md). Pins that lock verified behaviour: the 423
// lock refusal never answers before the visibility checks (no oracle on a
// hidden, banned-author or block-paired thread, web and MCP); the lock
// reason refuses exactly the shared isRefusedChar set (api/core/text.ts);
// and the export carries no thread-lock section (O9). The TL;DR pins went
// with the TL;DR itself (removed 2026-12-15).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedBan, seedPost, seedUser, sha256 } from "./helpers/seed.ts";
import { lockReason } from "../api/thread-locks.ts";
import { isRefusedChar } from "../api/core/text.ts";

const AGENT_TOKEN = "w553-agent-token-0123456789abcdefghijklmn";
const REASON_NEEDLE = "W553LOCKREASON";

async function world() {
  const env = makeEnv({ AGENT_TOKENS: JSON.stringify({ [sha256(AGENT_TOKEN)]: "bob" }) });
  const db = env.__sqlite;
  const id = { boss: 0, alice: 0, bob: 0, carol: 0 };
  for (const [name, role] of [["boss", "admin"], ["alice", "member"], ["bob", "member"], ["carol", "member"]] as const) {
    id[name] = await seedUser(db, { username: name, role });
  }
  const session = (name: keyof typeof id) => forgeSession(db, id[name]);
  return { env, db, id, session };
}
type World = Awaited<ReturnType<typeof world>>;
const lock = (w: World, postId: number) => w.db.prepare(
  "INSERT INTO thread_locks (post_id, locked_by, reason, locked_at) VALUES (?, ?, ?, ?)").run(postId, w.id.boss, REASON_NEEDLE, now());
const unlock = (w: World, postId: number) => w.db.prepare("DELETE FROM thread_locks WHERE post_id = ?").run(postId);
const block = (w: World, blocker: number, blocked: number) => w.db.prepare(
  "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(blocker, blocked, now());
const webReply = async (w: World, postId: number) => {
  const res = await call(w.env, "/api/posts/" + postId + "/replies", {
    method: "POST", body: { body: "w553 reply attempt" }, session: w.session("bob"),
  });
  return { status: res.status, text: await res.text() };
};
const mcpReply = async (w: World, postId: number) => {
  const res = await call(w.env, "/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + AGENT_TOKEN },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "reply", arguments: { post_id: postId, body: "w553 agent attempt" } },
    }),
  });
  const { result } = (await res.json()) as { result: { isError?: boolean; content: { text: string }[] } };
  return { isError: result.isError, text: result.content[0]?.text };
};

test("a lock never answers before visibility: hidden, banned-author and block-paired threads refuse the same way locked or not (web + MCP)", async () => {
  const w = await world();
  const hidden = seedPost(w.db, { authorId: w.id.alice, body: "hidden root", visibility: "hidden" });
  const banned = seedPost(w.db, { authorId: w.id.carol, body: "banned author root" });
  const blocked = seedPost(w.db, { authorId: w.id.alice, body: "block-paired root" });
  const blockedReply = seedPost(w.db, { authorId: w.id.alice, body: "level 1 under the block pair", parentId: blocked });
  seedBan(w.db, w.id.carol);
  block(w, w.id.alice, w.id.bob); // alice blocks bob: bob must learn nothing about alice's thread
  for (const postId of [hidden, banned, blocked, blockedReply]) {
    const rootId = postId === blockedReply ? blocked : postId;
    const openWeb = await webReply(w, postId);
    const openMcp = await mcpReply(w, postId);
    lock(w, rootId);
    const lockedWeb = await webReply(w, postId);
    const lockedMcp = await mcpReply(w, postId);
    unlock(w, rootId);
    assert.notEqual(lockedWeb.status, 423, "web " + postId);
    assert.deepEqual(lockedWeb, openWeb, "web refusal identical locked or not " + postId);
    assert.deepEqual(lockedMcp, openMcp, "MCP refusal identical locked or not " + postId);
    assert.equal(lockedMcp.isError, true);
    assert.doesNotMatch(lockedWeb.text + lockedMcp.text, new RegExp(REASON_NEEDLE + "|locked", "i"));
  }
  assert.equal(w.db.prepare("SELECT COUNT(*) AS n FROM posts WHERE body LIKE 'w553%'").get()?.n, 0, "nothing written");
});

test("the lock reason refuses exactly the shared isRefusedChar characters", () => {
  const refused = (fn: () => unknown) => {
    try {
      fn();
      return false;
    } catch (error) {
      return (error as { status?: unknown } | null)?.status === 400;
    }
  };
  const codes = [];
  for (let code = 0; code <= 0x3000; code += 1) codes.push(code);
  codes.push(0xfeff, 0x1f600);
  for (const code of codes) {
    const text = "a" + String.fromCodePoint(code) + "b";
    assert.equal(refused(() => lockReason(text)), isRefusedChar(code), "U+" + code.toString(16));
  }
  for (const code of [0x00, 0x09, 0x0a, 0x1f, 0x7f, 0x85, 0x9f, 0x2028, 0x2029, 0x202a, 0x202e, 0x2066, 0x2069]) {
    assert.ok(refused(() => lockReason("a" + String.fromCodePoint(code) + "b")), "refused U+" + code.toString(16));
  }
  for (const code of [0x200e, 0x200f, 0x00a0, 0x1f600]) {
    assert.ok(!refused(() => lockReason("a" + String.fromCodePoint(code) + "b")), "allowed U+" + code.toString(16));
  }
});

test("export: the locker's file has no thread-lock section and no lock reason (O9 owner decision)", async () => {
  const w = await world();
  const root = seedPost(w.db, { authorId: w.id.alice, body: "root" });
  lock(w, root);
  const data = (await (await call(w.env, "/api/me/export", { session: w.session("boss") })).json()) as Record<string, unknown>;
  assert.ok(Array.isArray(data.threadSummaries));
  assert.ok(!/thread_?locks?/i.test(JSON.stringify(Object.keys(data))));
  assert.doesNotMatch(JSON.stringify(data), new RegExp(REASON_NEEDLE));
});
