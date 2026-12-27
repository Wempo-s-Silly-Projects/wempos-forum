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

// Staff DM scope: the desk's DM log (GET /api/admin/dms) shows DM content
// only from conversations one of the two members reported (dm_reports). A
// private DM nobody reported never reaches an admin or the owner.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedUser } from "./helpers/seed.ts";

type DmLog = { messages: { body: string; threadId: number }[]; nextBefore: number | null };

let env: TestEnv, db: DatabaseSync, alice: number, bob: number, cara: number, admin: number, owner: number;

function seedThread(a: number, b: number): number {
  const [ua, ub] = a < b ? [a, b] : [b, a];
  return Number(db.prepare("INSERT INTO dm_threads (user_a, user_b, created_at) VALUES (?, ?, ?)")
    .run(ua, ub, now()).lastInsertRowid);
}
function seedDm(threadId: number, userId: number, body: string): number {
  return Number(db.prepare("INSERT INTO dm_messages (thread_id, user_id, body, created_at) VALUES (?, ?, ?, ?)")
    .run(threadId, userId, body, now()).lastInsertRowid);
}
function report(threadId: number, reporterId: number, status = "open"): void {
  db.prepare("INSERT INTO dm_reports (thread_id, reporter_id, reason, status, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(threadId, reporterId, "r", status, now());
}
async function dmLog(userId: number, query = ""): Promise<DmLog> {
  const res = await call(env, "/api/admin/dms" + query, { session: forgeSession(db, userId) });
  assert.equal(res.status, 200);
  return await res.json<DmLog>();
}
const bodies = (log: DmLog) => log.messages.map((m) => m.body);

beforeEach(async () => {
  env = makeEnv();
  db = env.__sqlite;
  alice = await seedUser(db, { username: "alice_dm" });
  bob = await seedUser(db, { username: "bob_dm" });
  cara = await seedUser(db, { username: "cara_dm" });
  admin = await seedUser(db, { username: "admin_dm", role: "moderator" });
  owner = await seedUser(db, { username: "owner_dm", role: "admin" });
});

for (const who of ["admin", "owner"] as const) {
  test(`${who}: an unreported DM body never reaches the desk DM log`, async () => {
    const quiet = seedThread(alice, bob);
    seedDm(quiet, alice, "UNREPORTED-SECRET-1");
    seedDm(quiet, bob, "UNREPORTED-SECRET-2");
    const log = await dmLog(who === "admin" ? admin : owner);
    assert.deepEqual(bodies(log), []);
    assert.equal(log.nextBefore, null);
  });

  test(`${who}: a reported DM still shows, the unreported one beside it doesn't`, async () => {
    const quiet = seedThread(alice, bob);
    seedDm(quiet, alice, "UNREPORTED-SECRET");
    const loud = seedThread(alice, cara);
    seedDm(loud, cara, "REPORTED-LINE");
    report(loud, alice);
    const log = await dmLog(who === "admin" ? admin : owner);
    assert.deepEqual(bodies(log), ["REPORTED-LINE"]);
    assert.ok(!JSON.stringify(log).includes("UNREPORTED-SECRET"));
  });
}

test("a resolved report keeps its conversation readable; paging never crosses into unreported DMs", async () => {
  const loud = seedThread(alice, cara);
  report(loud, cara, "resolved");
  const quiet = seedThread(alice, bob);
  for (let i = 0; i < 60; i += 1) {
    seedDm(loud, alice, "REPORTED-" + i);
    seedDm(quiet, bob, "UNREPORTED-" + i);
  }
  let page = await dmLog(admin);
  const seen = [...bodies(page)];
  while (page.nextBefore !== null) {
    page = await dmLog(admin, "?before=" + page.nextBefore);
    seen.push(...bodies(page));
  }
  assert.equal(seen.length, 60);
  assert.ok(seen.every((b) => b.startsWith("REPORTED-")));
});

test("members still can't open the desk DM log", async () => {
  const res = await call(env, "/api/admin/dms", { session: forgeSession(db, alice) });
  assert.equal(res.status, 403);
});

// Staff DM deletes follow the same door: only messages in a reported
// conversation. An unreported message answers exactly like a missing id.
async function del(userId: number, messageId: number): Promise<{ status: number; body: string }> {
  const res = await call(env, "/api/dm-messages/" + messageId, { method: "DELETE", session: forgeSession(db, userId) });
  return { status: res.status, body: await res.text() };
}
const stillThere = (id: number) => db.prepare("SELECT 1 FROM dm_messages WHERE id = ?").get(id) !== undefined;

for (const who of ["admin", "owner"] as const) {
  test(`${who}: deleting an unreported DM answers like a missing id and deletes nothing`, async () => {
    const staff = who === "admin" ? admin : owner;
    const quiet = seedThread(alice, bob);
    const id = seedDm(quiet, alice, "UNREPORTED");
    const unreported = await del(staff, id);
    const missing = await del(staff, 999999);
    assert.equal(unreported.status, 404);
    assert.deepEqual(unreported, missing);
    assert.ok(stillThere(id));
  });

  test(`${who}: deleting a DM in a reported conversation still works`, async () => {
    const loud = seedThread(alice, cara);
    const id = seedDm(loud, cara, "REPORTED");
    report(loud, alice, "resolved");
    assert.equal((await del(who === "admin" ? admin : owner, id)).status, 200);
    assert.ok(!stillThere(id));
  });
}

test("authors still delete their own unreported DMs; other members get the missing-id answer", async () => {
  const quiet = seedThread(alice, bob);
  const mine = seedDm(quiet, alice, "MINE");
  const theirs = seedDm(quiet, bob, "THEIRS");
  const other = await del(cara, theirs);
  assert.deepEqual(other, await del(cara, 999999));
  assert.deepEqual(await del(alice, theirs), other);
  assert.ok(stillThere(theirs));
  assert.equal((await del(alice, mine)).status, 200);
  assert.ok(!stillThere(mine));
});
