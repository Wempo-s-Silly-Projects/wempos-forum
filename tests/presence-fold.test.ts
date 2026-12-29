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

// One request a minute instead of two: a signed-in tab's heartbeat
// (POST /api/presence) can ask for the roster back with { roster: true }.
// The roster it returns must be exactly what GET /api/presence would have
// answered just before the heartbeat (the old client sent the GET first,
// then the POST), and the heartbeat itself must write exactly what a plain
// POST writes. docs/request-budget.md has the numbers.
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedBan, seedUser, type ForgedSession } from "./helpers/seed.ts";

type Roster = { now: number; online: { id: number; username: string; role: string }[] };
type Beat = Roster & { ok: boolean; invisible: number };

let env: TestEnv;
let db: DatabaseSync;
const ids: Record<string, number> = {};
const sessions: Record<string, ForgedSession> = {};
const idOf = (name: string): number => ids[name] ?? assert.fail("no user " + name);
const sessionOf = (name: string): ForgedSession => sessions[name] ?? assert.fail("no session " + name);

before(async () => {
  env = makeEnv();
  db = env.__sqlite;
  for (const [name, role] of [["alice", "member"], ["bob", "member"], ["carol", "member"], ["dave", "member"],
    ["erin", "member"], ["fresh", "member"], ["boss", "admin"]] as const) {
    ids[name] = await seedUser(db, { username: name[0]?.toUpperCase() + name.slice(1), role });
    sessions[name] = forgeSession(db, idOf(name));
  }
  seedBan(db, idOf("dave"));
});

beforeEach(() => {
  db.prepare("DELETE FROM presence").run();
  db.prepare("DELETE FROM blocks").run();
  const insert = db.prepare("INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, ?, ?)");
  insert.run(idOf("alice"), now() - 30, 0);
  insert.run(idOf("bob"), now() - 30, 0);
  insert.run(idOf("carol"), now() - 30, 1);
  insert.run(idOf("dave"), now() - 30, 0);
  insert.run(idOf("erin"), now() - 3600, 0);
  insert.run(idOf("boss"), now() - 30, 0);
});

const presenceRow = (name: string) =>
  db.prepare("SELECT last_seen, invisible FROM presence WHERE user_id = ?").get(idOf(name)) as { last_seen: number; invisible: number } | undefined;

async function rosterFor(name: string): Promise<Roster> {
  return await (await call(env, "/api/presence", { session: sessionOf(name) })).json<Roster>();
}

async function beat(name: string, body: Record<string, unknown>): Promise<{ status: number; body: Beat }> {
  const response = await call(env, "/api/presence", { method: "POST", body, session: sessionOf(name) });
  return { status: response.status, body: await response.json<Beat>() };
}

for (const name of ["alice", "bob", "boss", "fresh", "erin"]) {
  test(`${name}: POST { roster: true } returns the GET roster from just before the heartbeat`, async () => {
    db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(idOf("alice"), idOf("bob"), now());
    const expected = await rosterFor(name);
    const { status, body } = await beat(name, { roster: true });
    assert.equal(status, 200);
    assert.deepEqual(body.online, expected.online);
    assert.equal(typeof body.now, "number");
    assert.equal(body.ok, true);
  });
}

test("the folded heartbeat writes what a plain heartbeat writes", async () => {
  const plain = await beat("erin", {});
  const plainRow = presenceRow("erin");
  db.prepare("UPDATE presence SET last_seen = ? WHERE user_id = ?").run(now() - 3600, idOf("erin"));
  const folded = await beat("erin", { roster: true });
  assert.equal(presenceRow("erin")?.invisible, plainRow?.invisible);
  assert.ok(Math.abs(Number(presenceRow("erin")?.last_seen) - now()) <= 1);
  assert.equal(folded.body.invisible, plain.body.invisible);
  // an invisible member stays invisible and off the roster
  const hidden = await beat("carol", { roster: true });
  assert.equal(hidden.body.invisible, 1);
  assert.equal(presenceRow("carol")?.invisible, 1);
  assert.ok(!hidden.body.online.some((m) => m.id === idOf("carol")));
});

test("a fresh member is not in the roster their own first heartbeat returns (old GET-then-POST order)", async () => {
  assert.equal(presenceRow("fresh"), undefined);
  const { body } = await beat("fresh", { roster: true });
  assert.ok(!body.online.some((m) => m.id === idOf("fresh")));
  assert.ok(presenceRow("fresh"));
  assert.ok((await rosterFor("fresh")).online.some((m) => m.id === idOf("fresh")));
});

test("a banned member's folded heartbeat writes nothing and still gets the GET roster", async () => {
  const before = presenceRow("dave");
  const expected = await rosterFor("dave");
  const { status, body } = await beat("dave", { roster: true });
  assert.equal(status, 200);
  assert.deepEqual(body.online, expected.online);
  assert.deepEqual(presenceRow("dave"), before);
});

test("a plain heartbeat's answer is unchanged: { ok, invisible } only", async () => {
  const { body } = await beat("alice", {});
  assert.deepEqual(Object.keys(body).sort(), ["invisible", "ok"]);
  const flagged = await beat("alice", { invisible: false });
  assert.deepEqual(Object.keys(flagged.body).sort(), ["invisible", "ok"]);
});

test("a roster flag that is not true is ignored, never an error", async () => {
  const { status, body } = await beat("alice", { roster: "yes" });
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), ["invisible", "ok"]);
});

test("the folded heartbeat still needs a signed-in, same-origin request", async () => {
  const response = await call(env, "/api/presence", { method: "POST", body: { roster: true }, headers: { Origin: "https://wempos-forum.com" } });
  assert.equal(response.status, 401);
});
