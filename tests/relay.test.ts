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

// SignInRelay (api/internal-entrypoints.ts + api/relay.ts): the questions
// Wempo Accounts asks over its service binding.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import type { SQLInputValue } from "node:sqlite";
import { makeEnv, TEST_RELAY_KEY, type TestEnv } from "./helpers/d1.ts";
import { forgeSession, seedUser } from "./helpers/seed.ts";
import { relayCall } from "./helpers/service-door.ts";

const PASSWORD = "correct horse battery";
const ROUTES = ["/password-verify", "/sessions-end"] as const;
let env: TestEnv;
let aliceId: number;
let bobId: number;

before(async () => {
  env = makeEnv();
  aliceId = await seedUser(env.__sqlite, { username: "Alice", password: PASSWORD });
  bobId = await seedUser(env.__sqlite, { username: "Bob", password: "another long password" });
});

const count = (sql: string, ...args: SQLInputValue[]) => (env.__sqlite.prepare(sql).get(...args) as { n: number }).n;
const epoch = (id: number) => (env.__sqlite.prepare("SELECT auth_epoch AS e FROM users WHERE id = ?").get(id) as { e: number }).e;

for (const path of ROUTES) {
  test(path + ": no key answers 403", async () => {
    const response = await relayCall(env, path, { username: "Alice", password: PASSWORD, userId: 1 }, { key: null });
    assert.equal(response.status, 403);
  });

  test(path + ": a wrong key answers the same 403", async () => {
    const response = await relayCall(env, path, { username: "Alice", password: PASSWORD, userId: 1 }, { key: TEST_RELAY_KEY + "x" });
    assert.equal(response.status, 403);
  });

  test(path + ": RELAY_KEYS_ACCOUNTS unset answers 503", async () => {
    const unset = { ...env, RELAY_KEYS_ACCOUNTS: undefined };
    const response = await relayCall(unset, path, { username: "Alice", password: PASSWORD, userId: 1 });
    assert.equal(response.status, 503);
  });
}

test("password-verify: correct credentials answer valid=true with a public user and no hash material", async () => {
  const response = await relayCall(env, ROUTES[0], { username: "alice", password: PASSWORD });
  assert.equal(response.status, 200);
  const text = await response.text();
  const body = JSON.parse(text);
  assert.equal(body.valid, true);
  assert.equal(body.user.username, "Alice");
  assert.equal(Number(body.user.id), aliceId);
  const row = env.__sqlite.prepare("SELECT password_salt, password_hash FROM users WHERE id = ?").get(aliceId) as { password_salt: string; password_hash: string };
  assert.ok(!text.includes(row.password_salt), "salt leaked");
  assert.ok(!text.includes(row.password_hash), "hash leaked");
  assert.ok(!/salt|hash/i.test(text), "salt/hash key leaked");
});

test("password-verify: wrong password and unknown user both answer exactly { valid: false }", async () => {
  for (const body of [{ username: "Alice", password: "wrong password here" }, { username: "Nobody", password: PASSWORD }]) {
    const response = await relayCall(env, ROUTES[0], body);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { valid: false });
  }
});

test("there is no password-set path on the relay", async () => {
  const response = await relayCall(env, "/password-set", { username: "Bob", password: "a brand new password" });
  assert.equal(response.status, 404);
  const verify = await (await relayCall(env, ROUTES[0], { username: "Bob", password: "a brand new password" })).json<{ valid: boolean }>();
  assert.equal(verify.valid, false);
});

test("sessions-end: deletes only that user's sessions and bumps their epoch", async () => {
  forgeSession(env.__sqlite, aliceId);
  forgeSession(env.__sqlite, aliceId);
  forgeSession(env.__sqlite, bobId);
  env.__sqlite.prepare("INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES ('guest', NULL, 'c', 1, 9999999999)").run();
  const aliceEpoch = epoch(aliceId);
  const bobEpoch = epoch(bobId);
  const response = await relayCall(env, ROUTES[1], { userId: aliceId });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { revoked: 2 });
  assert.equal(count("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", aliceId), 0);
  assert.equal(count("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", bobId), 1);
  assert.equal(count("SELECT COUNT(*) AS n FROM sessions WHERE user_id IS NULL"), 1);
  assert.equal(epoch(aliceId), aliceEpoch + 1);
  assert.equal(epoch(bobId), bobEpoch);
});

test("sessions-end: a string userId is rejected with 400 and deletes nothing", async () => {
  forgeSession(env.__sqlite, bobId);
  const before = count("SELECT COUNT(*) AS n FROM sessions");
  for (const userId of [String(bobId), 0, 1.5, null]) {
    const response = await relayCall(env, ROUTES[1], { userId });
    assert.equal(response.status, 400, "userId=" + JSON.stringify(userId));
  }
  assert.equal(count("SELECT COUNT(*) AS n FROM sessions"), before);
});

test("sessions-end also drops that member's passkeys, and only theirs", async () => {
  const addPasskey = (id: number, cred: string) => env.__sqlite.prepare(
    "INSERT INTO passkeys (user_id, credential_id, public_key, name, created_at) VALUES (?, ?, 'pk', 'n', 1)",
  ).run(id, cred);
  const passkeys = (id: number) => count("SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?", id);
  addPasskey(bobId, "bob-1");
  addPasskey(aliceId, "alice-1");
  assert.equal((await relayCall(env, ROUTES[1], { userId: bobId })).status, 200);
  assert.equal(passkeys(bobId), 0);
  assert.equal(passkeys(aliceId), 1);
});
