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

// Avatar approvals carry the reviewed pendingVersion: an approve without it,
// or with a version the member has since replaced, is refused and nothing is
// published.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedUser } from "./helpers/seed.ts";

function queueAvatar(db: DatabaseSync, userId: number, version: string) {
  db.prepare(
    "UPDATE users SET pending_avatar_mime = 'image/png', pending_avatar_data = ?, pending_avatar_updated_at = ?, " +
    "pending_avatar_version = ?, avatar_status = 'pending' WHERE id = ?",
  ).run(new Uint8Array([1, 2, 3]), now(), version, userId);
}

const status = (db: DatabaseSync, userId: number) =>
  db.prepare("SELECT avatar_status AS s, avatar_version AS v FROM users WHERE id = ?").get(userId) as { s: string | null; v: string | null };

async function setup() {
  const env = makeEnv();
  const db = env.__sqlite;
  const member = await seedUser(db, { username: "member" });
  const boss = await seedUser(db, { username: "boss", role: "admin" });
  queueAvatar(db, member, "v-reviewed");
  return { env, db, member, staff: forgeSession(db, boss) };
}

const approve = (env: ReturnType<typeof makeEnv>, member: number, session: ReturnType<typeof forgeSession>, body: unknown) =>
  call(env, `/api/admin/avatars/${member}/approve`, { method: "POST", session, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

test("avatar approve without the reviewed pendingVersion is refused and publishes nothing", async () => {
  const { env, db, member, staff } = await setup();
  const res = await approve(env, member, staff, {});
  assert.equal(res.status, 409);
  assert.equal(status(db, member).s, "pending");
});

test("avatar approve with a replaced pendingVersion is refused; the current version approves", async () => {
  const { env, db, member, staff } = await setup();
  queueAvatar(db, member, "v-swapped");
  assert.equal((await approve(env, member, staff, { pendingVersion: "v-reviewed" })).status, 409);
  assert.equal(status(db, member).s, "pending");
  assert.equal((await approve(env, member, staff, { pendingVersion: "v-swapped" })).status, 200);
  assert.deepEqual({ ...status(db, member) }, { s: "approved", v: "v-swapped" });
});

test("avatar reject still works without a version", async () => {
  const { env, db, member, staff } = await setup();
  const res = await call(env, `/api/admin/avatars/${member}/reject`, { method: "POST", session: staff, body: "{}", headers: { "Content-Type": "application/json" } });
  assert.equal(res.status, 200);
  assert.equal(status(db, member).s, null);
});
