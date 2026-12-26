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

// D1 takes at most 100 bound parameters per query. Plain SQLite takes far
// more, so queries that bound one parameter per id passed every test and
// failed on the real database once a thread got long. The D1 fake enforces
// the cap now; these are the pages that went over it (2026-12-26).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, SERVER_MODE, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedPost, seedUser } from "./helpers/seed.ts";

const REPLIES_PER_PAGE = 100;

async function member(env: TestEnv, username: string, role = "member") {
  const id = await seedUser(env.__sqlite, { username, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}

function follow(env: TestEnv, userId: number, postId: number): void {
  env.__sqlite.prepare("INSERT INTO thread_subscriptions (user_id, post_id, created_at) VALUES (?, ?, ?)").run(userId, postId, now());
}

const notified = (env: TestEnv, replyId: number): number =>
  Number(env.__sqlite.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM notifications WHERE reply_id = ?").get(replyId)?.n);

test("the database refuses more than 100 bound parameters on D1, and takes them on a plain server", async () => {
  const env = makeEnv();
  const select = async (n: number) => (await env.FORUM_DB.prepare("SELECT 1 WHERE 1 IN (" + Array(n).fill("?").join(", ") + ")")
    .bind(...Array.from({ length: n }, (_, i) => i)).all()).results.length;
  assert.equal(await select(100), 1);
  // A self-hosted copy runs on SQLite itself, which has no 100-parameter cap.
  if (SERVER_MODE) assert.equal(await select(101), 1);
  else await assert.rejects(select(101), /too many SQL variables/);
});

test("a thread with 100 or more direct replies opens for guests, members and staff", async () => {
  const env = makeEnv();
  const author = await member(env, "longthread");
  const owner = await member(env, "longowner", "admin");
  const root = seedPost(env.__sqlite, { authorId: author.id, body: "say hi" });
  for (let i = 0; i < REPLIES_PER_PAGE + 5; i += 1) seedPost(env.__sqlite, { authorId: author.id, body: "hi " + i, parentId: root });
  for (const session of [undefined, author.session, owner.session]) {
    const res = await call(env, "/api/posts/" + root, session ? { session } : {});
    assert.equal(res.status, 200);
    const page = JSON.stringify(await res.json());
    assert.ok(page.includes("hi 104"), "newest reply is on the page");
    const more = await call(env, "/api/posts/" + root + "/replies", session ? { session } : {});
    assert.equal(more.status, 200);
  }
});

test("a reply on a thread with 100 followers still notifies them", async () => {
  const env = makeEnv();
  const author = await member(env, "popular");
  const replier = await member(env, "replier");
  const root = seedPost(env.__sqlite, { authorId: author.id, body: "big thread" });
  for (let i = 0; i < 100; i += 1) follow(env, (await member(env, "fan" + i)).id, root);
  const res = await call(env, "/api/posts/" + root + "/replies", { method: "POST", session: replier.session, body: { body: "hello all" } });
  assert.equal(res.status, 201);
  const { id } = await res.json<{ id: number }>();
  assert.equal(notified(env, id), 101, "100 followers and the author");
});

test("a take-it-down removal covers 100 images across 20 posts", async () => {
  const env = makeEnv();
  const owner = await member(env, "tidowner", "admin");
  const poster = await member(env, "tidposter");
  const guest = forgeSession(env.__sqlite, null);
  const filed = await call(env, "/api/take-it-down", {
    method: "POST", session: guest,
    body: { locations: "https://wempos-forum.com/posts/1", actingFor: "self", goodFaith: true, details: "", signature: "Sam Example", contact: "sam@example.com" },
  });
  const { id } = await filed.json<{ id: number }>();
  const insert = env.__sqlite.prepare("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, 0, 'image/png', 'v1', 'approved', ?)");
  const postIds = Array.from({ length: 20 }, (_, i) => seedPost(env.__sqlite, { authorId: poster.id, body: "bad " + i }));
  const copy = seedPost(env.__sqlite, { authorId: poster.id, body: "repost" });
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  for (let i = 0; i < 100; i += 1) insert.run(uuid(i), postIds[i % 20] ?? 0, poster.id, "hash-" + i);
  insert.run(uuid(100), copy, poster.id, "hash-7");
  const res = await call(env, `/api/admin/take-it-down/${id}/remove`, { method: "POST", session: owner.session, body: { postIds } });
  assert.equal(res.status, 200);
  assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM attachments").get()?.n, 0);
  assert.equal(env.__sqlite.prepare("SELECT removed_copies AS n FROM ncii_requests WHERE id = ?").get(id)?.n, 1);
});
