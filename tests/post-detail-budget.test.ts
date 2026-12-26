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

// The thread view's cost ceiling (free-plan cost work, 2026-12-26). It used to
// ask D1 one question per direct reply, about 110 on a long thread. The number
// must stay flat however long the thread gets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";

const MAX_STATEMENTS = 9;

// Every statement one request prepares, the view counter's write included.
async function statementsFor(env: TestEnv, path: string, session?: ForgedSession): Promise<number> {
  const db = env.FORUM_DB as unknown as { prepare: (sql: string) => unknown };
  const real = db.prepare;
  let count = 0;
  db.prepare = (sql: string) => {
    count += 1;
    return real.call(db, sql);
  };
  try {
    const res = await call(env, path, session ? { session } : {});
    assert.equal(res.status, 200);
  } finally {
    db.prepare = real;
  }
  return count;
}

async function longThread(env: TestEnv, replies: number): Promise<{ root: number; sessions: Record<string, ForgedSession | undefined> }> {
  const author = await seedUser(env.__sqlite, { username: "longauthor" });
  const member = await seedUser(env.__sqlite, { username: "longmember" });
  const owner = await seedUser(env.__sqlite, { username: "longboss", role: "admin" });
  const root = seedPost(env.__sqlite, { authorId: author, body: "root" });
  for (let i = 0; i < replies; i += 1) {
    const reply = seedPost(env.__sqlite, { authorId: member, body: "reply " + i, parentId: root });
    if (i % 3 === 0) seedPost(env.__sqlite, { authorId: author, body: "sub " + i, parentId: reply });
  }
  const poll = Number(env.__sqlite.prepare("INSERT INTO polls (post_id, question, created_at) VALUES (?, 'which?', ?)").run(root, now()).lastInsertRowid);
  for (const [position, label] of ["a", "b"].entries()) {
    env.__sqlite.prepare("INSERT INTO poll_options (poll_id, label, position) VALUES (?, ?, ?)").run(poll, label, position);
  }
  return { root, sessions: { guest: undefined, member: forgeSession(env.__sqlite, member), owner: forgeSession(env.__sqlite, owner) } };
}

// A warm isolate, so every count starts equal: the settings copy and the
// word filter are read already.
async function warmUp(env: TestEnv): Promise<void> {
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('filtered_words', 'zzbadword', ?)").run(now());
  await call(env, "/api/posts");
}

for (const viewer of ["guest", "member", "owner"]) {
  test("a long thread with a poll takes at most " + MAX_STATEMENTS + " statements for a " + viewer, async () => {
    const env = makeEnv();
    const { root, sessions } = await longThread(env, 130);
    await warmUp(env);
    const count = await statementsFor(env, "/api/posts/" + root, sessions[viewer]);
    assert.ok(count <= MAX_STATEMENTS, viewer + " took " + count + " statements");
  });
}

test("a longer thread costs no more statements than a short one", async () => {
  const cost = async (replies: number) => {
    const env = makeEnv();
    const { root, sessions } = await longThread(env, replies);
    await warmUp(env);
    return statementsFor(env, "/api/posts/" + root, sessions.member);
  };
  assert.equal(await cost(90), await cost(3));
});

test("a page of replies costs the same few statements however many there are", async () => {
  const cost = async (replies: number) => {
    const env = makeEnv();
    const { root, sessions } = await longThread(env, replies);
    await warmUp(env);
    return statementsFor(env, "/api/posts/" + root + "/replies", sessions.member);
  };
  const long = await cost(130);
  assert.equal(long, await cost(3));
  assert.ok(long <= MAX_STATEMENTS, "took " + long + " statements");
});

interface RepliesBody { replies: { id: number; subReplyCount?: number }[]; nextBefore: number | null }

test("the replies page counts sub-replies on direct replies only, and pages back with before", async () => {
  const env = makeEnv();
  const { root } = await longThread(env, 130);
  const first = await (await call(env, "/api/posts/" + root + "/replies")).json<RepliesBody>();
  assert.equal(first.replies.length, 100);
  const older = await (await call(env, "/api/posts/" + root + "/replies?before=" + first.nextBefore)).json<RepliesBody>();
  assert.equal(older.replies.length, 30);
  assert.equal(older.nextBefore, null);
  const direct = older.replies[0];
  assert.equal(direct?.subReplyCount, 1);
  const subs = await (await call(env, "/api/posts/" + direct?.id + "/replies")).json<RepliesBody>();
  assert.equal(subs.replies.length, 1);
  assert.equal("subReplyCount" in (subs.replies[0] ?? {}), false);
});
