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

// Owner ask (2026-12-18): "remove the length limit for staff". Admins and the
// owner skip the member caps on posts, replies, edits and chat; only the
// STAFF_BODY_MAX_CHARS safety cap is left. Members keep 4,750 (posts), 500
// (lobby) and 1,000 (DMs). The DB CHECKs became "not empty" (0125, 0126).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ROLE_ADMIN_DB, ROLE_MEMBER_DB, ROLE_OWNER_DB, STAFF_BODY_MAX_CHARS, bodyCapFor } from "../api/core/roles.ts";
import { MAX_COMPOSER_BODY_CHARS } from "../api/posts-write.ts";
import { COMPOSER_MAX_CHARS, STAFF_COMPOSER_MAX_CHARS, composerMaxFor } from "../src/client/composer-limits.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";

const LONG = 10_000; // well past every member cap
const text = (n: number) => "a".repeat(n);

async function actor(env: TestEnv, role: string, name: string): Promise<{ id: number; session: ForgedSession }> {
  const id = await seedUser(env.__sqlite, { username: name, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const ROLES: [string, string, boolean][] = [
  [ROLE_MEMBER_DB, "member", false],
  [ROLE_ADMIN_DB, "admin", true],
  [ROLE_OWNER_DB, "owner", true],
];

test("bodyCapFor: staff get the safety cap, members keep theirs", () => {
  assert.equal(bodyCapFor("owner", 4750), STAFF_BODY_MAX_CHARS);
  assert.equal(bodyCapFor("admin", 500), STAFF_BODY_MAX_CHARS);
  assert.equal(bodyCapFor("member", 4750), 4750);
  assert.equal(bodyCapFor("moderator", 1000), 1000, "raw stored values never pass");
  assert.equal(composerMaxFor("owner"), STAFF_COMPOSER_MAX_CHARS);
  assert.equal(composerMaxFor("member"), COMPOSER_MAX_CHARS);
  assert.equal(STAFF_COMPOSER_MAX_CHARS, STAFF_BODY_MAX_CHARS, "client and server agree");
});

test("the DB takes long bodies but still refuses blank ones", async () => {
  const env = makeEnv();
  const db = env.__sqlite;
  const id = await seedUser(db, { username: "dbcheck" });
  assert.ok(seedPost(db, { authorId: id, body: text(STAFF_BODY_MAX_CHARS) }) > 0);
  assert.throws(() => seedPost(db, { authorId: id, body: "   " }), /CHECK/);
  db.prepare("INSERT INTO chat_messages (user_id, body, created_at) VALUES (?, ?, 1)").run(id, text(LONG));
  assert.throws(() => db.prepare("INSERT INTO chat_messages (user_id, body, created_at) VALUES (?, ' ', 1)").run(id), /CHECK/);
});

for (const [stored, label, staff] of ROLES) {
  test(label + ": a " + LONG + "-char post, edit and reply " + (staff ? "go through" : "are refused"), async () => {
    const env = makeEnv({ CAPTCHA: "off" });
    const who = await actor(env, stored, label + "_p");
    const create = await call(env, "/api/posts", { method: "POST", session: who.session, body: { body: text(LONG) } });
    if (!staff) {
      assert.equal(create.status, 400, await create.clone().text());
      const short = await call(env, "/api/posts", { method: "POST", session: who.session, body: { body: text(MAX_COMPOSER_BODY_CHARS) } });
      assert.equal(short.status, 201, await short.clone().text());
      return;
    }
    assert.equal(create.status, 201, await create.clone().text());
    const postId = Number((await create.json<{ id: unknown }>()).id);
    const stored1 = env.__sqlite.prepare("SELECT length(body) n FROM posts WHERE id = ?").get(postId) as { n: number };
    assert.equal(stored1.n, LONG);
    const edit = await call(env, "/api/posts/" + postId, { method: "PATCH", session: who.session, body: { body: text(LONG + 1) } });
    assert.equal(edit.status, 200, await edit.clone().text());
    const reply = await call(env, "/api/posts/" + postId + "/replies", { method: "POST", session: who.session, body: { body: text(LONG) } });
    assert.ok(reply.status === 201 || reply.status === 200, await reply.clone().text());
    const over = await call(env, "/api/posts", { method: "POST", session: who.session, body: { body: text(STAFF_BODY_MAX_CHARS + 1) } });
    assert.equal(over.status, 400, "the safety cap still holds");
  });

  test(label + ": lobby and DM messages " + (staff ? "keep their full length" : "are clipped to the member cap"), async () => {
    const env = makeEnv({ CAPTCHA: "off" });
    const who = await actor(env, stored, label + "_c");
    const other = await actor(env, ROLE_MEMBER_DB, label + "_o");
    const lobby = await call(env, "/api/chat", { method: "POST", session: who.session, body: { body: text(LONG) } });
    assert.equal(lobby.status, 201, await lobby.clone().text());
    const lobbyLen = (env.__sqlite.prepare("SELECT length(body) n FROM chat_messages ORDER BY id DESC LIMIT 1").get() as { n: number }).n;
    assert.equal(lobbyLen, staff ? LONG : 500);
    const thread = Number(env.__sqlite.prepare("INSERT INTO dm_threads (user_a, user_b, created_at) VALUES (?, ?, 1)").run(Math.min(who.id, other.id), Math.max(who.id, other.id)).lastInsertRowid);
    const dm = await call(env, "/api/dm/threads/" + thread, { method: "POST", session: who.session, body: { body: text(LONG) } });
    assert.ok(dm.status === 201 || dm.status === 200, await dm.clone().text());
    const dmLen = (env.__sqlite.prepare("SELECT length(body) n FROM dm_messages ORDER BY id DESC LIMIT 1").get() as { n: number }).n;
    assert.equal(dmLen, staff ? LONG : 1000);
  });
}
