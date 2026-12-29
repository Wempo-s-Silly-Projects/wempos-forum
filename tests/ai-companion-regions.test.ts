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

// AI bot replies off for New York visitors (api/core/ai-companion-regions.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { forgeSession, makeRequest, now, seedUser, type RequestOptions } from "./helpers/seed.ts";
import { WEMPOGPT_USERNAME, WEMPOSCLAUDE_USERNAME } from "../constants.ts";
import { AI_REGION_OFF_STATUS, aiRepliesOffFor } from "../api/core/ai-companion-regions.ts";
import { runAiMentionReplies } from "../api/ai/mention-replies.ts";

function withCf(request: Request, cf: Record<string, unknown> | undefined): Request {
  if (cf !== undefined) Object.defineProperty(request, "cf", { value: cf });
  return request;
}
const at = (cf?: Record<string, unknown>) => withCf(new Request("https://wempos-forum.com/internal-ai-test"), cf);

function fakeAi() {
  const calls: unknown[] = [];
  return { calls, run: async (model: unknown, input: unknown) => { calls.push({ model, input }); return { response: "hi!" }; } };
}

async function setup() {
  const ai = fakeAi();
  const env = makeEnv({ AI: ai });
  const db = env.__sqlite;
  const alice = await seedUser(db, { username: "ny_alice" });
  const bob = await seedUser(db, { username: "ny_bob" });
  await seedUser(db, { username: WEMPOGPT_USERNAME });
  const claude = await seedUser(db, { username: WEMPOSCLAUDE_USERNAME });
  for (const id of ["wempogpt", "wemposclaude"]) {
    db.prepare("INSERT INTO instance_modules (id, enabled, updated_at, updated_by) VALUES (?, 1, ?, NULL)").run(id, now());
  }
  return { env, db, ai, alice, bob, claude };
}

async function postAs(env: TestEnv, cf: Record<string, unknown> | undefined, options: RequestOptions) {
  const pending: Promise<unknown>[] = [];
  const request = withCf(makeRequest("/api/posts", options), cf);
  const response = await worker.fetch(request, env, { waitUntil: (task: Promise<unknown>) => pending.push(task) } as unknown as ExecutionContext);
  await Promise.all(pending);
  return response;
}

test("only US + NY switches the bots off", () => {
  assert.equal(aiRepliesOffFor(at({ country: "US", regionCode: "NY" })), true);
  assert.equal(aiRepliesOffFor(at({ country: "US", regionCode: "ny " })), true, "case and spaces don't matter");
  assert.equal(aiRepliesOffFor(at({ country: "US", regionCode: "CA" })), false);
  assert.equal(aiRepliesOffFor(at({ country: "US" })), false, "no region code: no change");
  assert.equal(aiRepliesOffFor(at({ country: "GB", regionCode: "NY" })), false, "NY outside the US is something else");
  assert.equal(aiRepliesOffFor(at({ regionCode: "NY" })), false, "no country: no change");
  assert.equal(aiRepliesOffFor(at()), false, "no cf object (local dev, tests): no change");
});

test("a mention from New York gets region-off and never reaches the AI", async () => {
  const { env, db, ai, alice, bob } = await setup();
  const thread = Number(db.prepare("INSERT INTO dm_threads (user_a, user_b, created_at) VALUES (?, ?, ?)")
    .run(Math.min(alice, bob), Math.max(alice, bob), now()).lastInsertRowid);
  const body = "hey @WempoGPT and @WemposClaude";
  const source = Number(db.prepare("INSERT INTO dm_messages (thread_id, user_id, body, created_at) VALUES (?, ?, ?, ?)")
    .run(thread, alice, body, now()).lastInsertRowid);
  const results = await runAiMentionReplies(env, at({ country: "US", regionCode: "NY" }), { kind: "dm", id: source, body });
  assert.deepEqual(results, [
    { agent: "wempogpt", status: AI_REGION_OFF_STATUS },
    { agent: "wemposclaude", status: AI_REGION_OFF_STATUS },
  ]);
  assert.equal(ai.calls.length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM dm_messages WHERE thread_id = ?").get(thread)?.n, 1, "no bot message");
});

test("tagging WemposClaude in a post from New York: the post saves, the bot stays quiet", async () => {
  const { env, db, ai, alice, claude } = await setup();
  const session = forgeSession(db, alice);
  const response = await postAs(env, { country: "US", regionCode: "NY" }, {
    method: "POST", session, body: { body: "@" + WEMPOSCLAUDE_USERNAME + " what is a forum?" },
  });
  assert.equal(response.status, 201);
  assert.equal(ai.calls.length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM posts WHERE author_id = ?").get(claude)?.n, 0);
});

test("the same post from California still gets its reply", async () => {
  const { env, db, ai, alice, claude } = await setup();
  const session = forgeSession(db, alice);
  const response = await postAs(env, { country: "US", regionCode: "CA" }, {
    method: "POST", session, body: { body: "@" + WEMPOSCLAUDE_USERNAME + " what is a forum?" },
  });
  assert.equal(response.status, 201);
  assert.ok(ai.calls.length >= 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM posts WHERE author_id = ?").get(claude)?.n, 1);
});
