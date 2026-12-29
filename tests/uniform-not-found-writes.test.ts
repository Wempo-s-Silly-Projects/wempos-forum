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

// Write routes that take a post id answer a non-staff actor exactly like a
// missing id when the actor can't view the target (hidden, banned author,
// banned/hidden ancestor, block pair either way): same status, same body.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, type ForgedSession, forgeSession, now, seedBan, seedPost, seedUser, sha256 } from "./helpers/seed.ts";

const AGENT_TOKEN = "uniform-nf-agent-token-0123456789abcdef";
const MISSING = 987654;

async function world() {
  const env = makeEnv({ AGENT_TOKENS: JSON.stringify({ [sha256(AGENT_TOKEN)]: "botty" }) });
  const db = env.__sqlite;
  const names = ["viewer", "alice", "banned", "blocker", "blockee", "botty"] as const;
  const seeded: Partial<Record<(typeof names)[number] | "boss", number>> = {};
  for (const name of names) seeded[name] = await seedUser(db, { username: name });
  seeded.boss = await seedUser(db, { username: "boss", role: "admin" });
  const ids = seeded as Record<(typeof names)[number] | "boss", number>;
  seedBan(db, ids.banned);
  block(db, ids.blocker, ids.viewer);
  block(db, ids.blocker, ids.botty);
  block(db, ids.viewer, ids.blockee);
  block(db, ids.botty, ids.blockee);
  const bannedRoot = seedPost(db, { authorId: ids.banned, body: "banned root" });
  const targets = {
    hidden: seedPost(db, { authorId: ids.alice, body: "hidden root", visibility: "hidden" }),
    bannedRoot,
    underBanned: seedPost(db, { authorId: ids.alice, body: "reply under banned root", parentId: bannedRoot }),
    blockedBy: seedPost(db, { authorId: ids.blocker, body: "blocker's root" }),
    blocking: seedPost(db, { authorId: ids.blockee, body: "blockee's root" }),
  };
  const visible = seedPost(db, { authorId: ids.alice, body: "fine root" });
  return { env, db, ids, targets, visible };
}

function block(db: DatabaseSync, blocker: number, blocked: number) {
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(blocker, blocked, now());
}

async function answer(env: TestEnv, path: string, method: string, session: ForgedSession, body: unknown) {
  const res = await call(env, path, { method, session, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
  return { status: res.status, body: await res.text() };
}

async function mcpText(env: TestEnv, name: string, args: Record<string, unknown>) {
  const res = await call(env, "/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + AGENT_TOKEN },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const reply = await res.json<{ result: { content: { text?: string }[] } }>();
  return reply.result.content[0]?.text ?? "";
}

async function assertUniform(env: TestEnv, targets: Record<string, number>, probe: (id: number) => Promise<unknown>) {
  const missing = await probe(MISSING);
  for (const [label, id] of Object.entries(targets)) {
    assert.deepEqual(await probe(id), missing, label + " must answer like a missing id");
  }
  return missing;
}

test("POST /api/posts/:id/replies: unviewable targets answer exactly like a missing post (404)", async () => {
  const { env, db, ids, targets, visible } = await world();
  const viewer = forgeSession(db, ids.viewer);
  const missing = await assertUniform(env, targets, (id) => answer(env, `/api/posts/${id}/replies`, "POST", viewer, { body: "probe reply text here" }));
  assert.equal((missing as { status: number }).status, 404);
  assert.ok(!(missing as { body: string }).body.includes("banned"), "no ban wording");
  const ok = await answer(env, `/api/posts/${visible}/replies`, "POST", viewer, { body: "a real reply here" });
  assert.ok(ok.status === 200 || ok.status === 201, "visible target still takes replies: " + ok.status + " " + ok.body);
  // Staff can see the hidden post, so they keep the descriptive refusal.
  const boss = forgeSession(db, ids.boss);
  const staff = await answer(env, `/api/posts/${targets.hidden}/replies`, "POST", boss, { body: "staff reply probe" });
  assert.equal(staff.status, 400);
});

test("MCP reply: unviewable targets answer exactly like a missing post", async () => {
  const { env, targets } = await world();
  const missing = await assertUniform(env, targets, (id) => mcpText(env, "reply", { post_id: id, body: "probe reply text here" }));
  assert.ok(!String(missing).includes("banned"), "no ban wording: " + String(missing));
});

test("PATCH /api/posts/:id by a non-author: unviewable targets answer like a missing post; visible ones still say 403", async () => {
  const { env, db, ids, targets, visible } = await world();
  const viewer = forgeSession(db, ids.viewer);
  const missing = await assertUniform(env, targets, (id) => answer(env, `/api/posts/${id}`, "PATCH", viewer, { body: "edited text here" }));
  assert.equal((missing as { status: number }).status, 404);
  assert.equal((await answer(env, `/api/posts/${visible}`, "PATCH", viewer, { body: "edited text here" })).status, 403);
});

test("DELETE /api/posts/:id by a non-author: unviewable targets answer like a missing post; visible ones still say 403", async () => {
  const { env, db, ids, targets, visible } = await world();
  const viewer = forgeSession(db, ids.viewer);
  const missing = await assertUniform(env, targets, (id) => answer(env, `/api/posts/${id}`, "DELETE", viewer, {}));
  assert.equal((missing as { status: number }).status, 404);
  assert.equal((await answer(env, `/api/posts/${visible}`, "DELETE", viewer, {})).status, 403);
});

// Timing-independent constant work: a missing id and an unviewable one must
// cost the same database statements on every read-by-id route, so response
// time can't tell them apart either (canViewPost runs before the row-exists
// short-circuit and always issues exactly one query).
function countStatements(env: TestEnv): { readonly count: () => number; readonly reset: () => void } {
  let seen = 0;
  const db = env.FORUM_DB;
  const prepare = db.prepare.bind(db);
  db.prepare = (sql: string) => {
    seen += 1;
    return prepare(sql);
  };
  return { count: () => seen, reset: () => { seen = 0; } };
}

async function sameWork(env: TestEnv, targets: Record<string, number>, label: string, probe: (id: number) => Promise<unknown>) {
  const spy = countStatements(env);
  await probe(MISSING); // warms per-isolate state (settings, modules)
  const counts: Record<string, number> = {};
  for (const [name, id] of [["missing", MISSING] as const, ...Object.entries(targets)]) {
    spy.reset();
    await probe(id);
    counts[name] = spy.count();
  }
  assert.equal(new Set(Object.values(counts)).size, 1, `${label}: ${JSON.stringify(counts)}`);
}

test("missing and unviewable ids cost identical database work (replies GET/POST, MCP get_post/reply)", async (t) => {
  const { env, db, ids, targets } = await world();
  // The maintenance switches are re-read every few seconds whatever id is asked
  // for: stop the clock so no timed cache lapses in the middle of a count.
  const at = Date.now();
  t.mock.method(Date, "now", () => at);
  const viewer = forgeSession(db, ids.viewer);
  await sameWork(env, targets, "GET replies (member)", (id) => answer(env, `/api/posts/${id}/replies`, "GET", viewer, undefined));
  const guestTargets = { hidden: targets.hidden, bannedRoot: targets.bannedRoot, underBanned: targets.underBanned };
  await sameWork(env, guestTargets, "GET replies (guest)", async (id) => (await call(env, `/api/posts/${id}/replies`)).status);
  await sameWork(env, targets, "POST replies", (id) => answer(env, `/api/posts/${id}/replies`, "POST", viewer, { body: "probe reply text here" }));
  await sameWork(env, targets, "MCP get_post", (id) => mcpText(env, "get_post", { id }));
  await sameWork(env, targets, "MCP reply", (id) => mcpText(env, "reply", { post_id: id, body: "probe reply text here" }));
});
