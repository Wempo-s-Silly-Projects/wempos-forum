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

// Ban gate on DM writes: an actively banned member can't open a DM thread
// (the open route refuses exactly like the send route does), so a banned
// account never lands in another member's thread list. An expired ban
// doesn't count: that member opens threads as normal.
import test from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedUser } from "./helpers/seed.ts";

const HOUR = 3600;

async function world() {
  const env = makeEnv();
  const db = env.__sqlite;
  const member = await seedUser(db, { username: "milo" });
  const sender = await seedUser(db, { username: "sam" });
  const banned = await seedUser(db, { username: "barry" });
  const expired = await seedUser(db, { username: "erin" });
  seedBan(db, banned);
  seedBan(db, expired, -HOUR);
  return { env, db, id: { member, sender, banned, expired } };
}

const threadRows = (db: ReturnType<typeof makeEnv>["__sqlite"]) =>
  Number((db.prepare("SELECT COUNT(*) AS n FROM dm_threads").get() as { n: number }).n);

test("a banned member opening a DM thread gets the send route's refusal and no row", async () => {
  const { env, db, id } = await world();
  // The send route's refusal for a banned participant, as the baseline.
  const a = Math.min(id.banned, id.member);
  const b = Math.max(id.banned, id.member);
  const threadId = Number(db.prepare("INSERT INTO dm_threads (user_a, user_b, created_at) VALUES (?, ?, ?)")
    .run(a, b, 1).lastInsertRowid);
  const sendRes = await call(env, "/api/dm/threads/" + threadId, {
    method: "POST", session: forgeSession(db, id.banned), body: { body: "hi" },
  });
  assert.equal(sendRes.status, 403);
  const sendError = (await sendRes.json<{ error: string }>()).error;
  db.prepare("DELETE FROM dm_threads").run();

  for (const body of [{ username: "milo" }, { userId: id.member }]) {
    const res = await call(env, "/api/dm/threads", { method: "POST", session: forgeSession(db, id.banned), body });
    assert.equal(res.status, 403);
    assert.equal((await res.json<{ error: string }>()).error, sendError);
  }
  assert.equal(threadRows(db), 0);
  const list = await call(env, "/api/dm/threads", { session: forgeSession(db, id.member) });
  assert.equal(list.status, 200);
  assert.deepEqual((await list.json<{ threads: unknown[] }>()).threads, []);
});

test("a member whose ban has expired can still open a DM thread", async () => {
  const { env, db, id } = await world();
  const res = await call(env, "/api/dm/threads", { method: "POST", session: forgeSession(db, id.expired), body: { username: "milo" } });
  assert.equal(res.status, 200);
  const json = await res.json<{ id: number; other: { id: number } }>();
  assert.equal(json.other.id, id.member);
  assert.equal(threadRows(db), 1);
});

test("an ordinary member still opens a DM thread", async () => {
  const { env, db, id } = await world();
  const res = await call(env, "/api/dm/threads", { method: "POST", session: forgeSession(db, id.sender), body: { userId: id.member } });
  assert.equal(res.status, 200);
  assert.equal(threadRows(db), 1);
});
