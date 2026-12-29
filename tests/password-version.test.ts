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

// Password-hash version marker (migration 0130): new hashes are tagged with
// PASSWORD_HASH_VERSION, rows from before 0130 read as version 1, verify picks
// the scheme by version, and sign-in re-hashes rows older than the current one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, TEST_PEPPER, TEST_RELAY_TOKEN } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { forumDb } from "../api/core/forum-db.ts";
import {
  hashPassword, normalizePasswordVersion, PASSWORD_HASH_VERSION, passwordNeedsRehash,
  rehashPasswordRow, upgradeStalePasswordHash, verifyPassword,
} from "../api/core/passwords.ts";

const PASSWORD = "a long enough test password";
type UserRow = { id: number; password_salt: string; password_hash: string; password_version: number };

function readUser(env: ReturnType<typeof makeEnv>, id: number): UserRow {
  return env.__sqlite.prepare(
    "SELECT id, password_salt, password_hash, password_version FROM users WHERE id = ?",
  ).get(id) as unknown as UserRow;
}

test("hashPassword tags new hashes with the current version", async () => {
  const hashed = await hashPassword(PASSWORD, TEST_PEPPER);
  assert.equal(hashed.version, PASSWORD_HASH_VERSION);
  assert.equal(PASSWORD_HASH_VERSION, 1, "no algorithm change yet: scheme 1 is still current");
  assert.ok(await verifyPassword(PASSWORD, hashed.salt, hashed.hash, TEST_PEPPER, hashed.version));
});

test("rows written before 0130 (no version given) read as version 1", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "oldtimer", password: PASSWORD });
  const row = readUser(env, id);
  assert.equal(row.password_version, 1);
  assert.ok(await verifyPassword(PASSWORD, row.password_salt, row.password_hash, TEST_PEPPER));
  assert.ok(await verifyPassword(PASSWORD, row.password_salt, row.password_hash, TEST_PEPPER, null));
});

test("version values: junk folds to 1, an unknown version fails closed", async () => {
  for (const junk of [null, undefined, "", "abc", 0, -3, 1.5]) assert.equal(normalizePasswordVersion(junk), 1);
  assert.equal(normalizePasswordVersion("1"), 1);
  assert.equal(passwordNeedsRehash(1), false);
  assert.equal(passwordNeedsRehash(null), false);
  const hashed = await hashPassword(PASSWORD, TEST_PEPPER);
  assert.equal(await verifyPassword(PASSWORD, hashed.salt, hashed.hash, TEST_PEPPER, 99), false);
});

test("the database refuses a version below 1", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "checky", password: PASSWORD });
  assert.throws(() => env.__sqlite.prepare("UPDATE users SET password_version = 0 WHERE id = ?").run(id));
});

test("rehashPasswordRow rewrites salt, hash and version, guarded on the old values", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "upgrader", password: PASSWORD });
  const before = readUser(env, id);
  assert.equal(await rehashPasswordRow(forumDb(env), before, PASSWORD, TEST_PEPPER), true);
  const after = readUser(env, id);
  assert.notEqual(after.password_salt, before.password_salt);
  assert.equal(after.password_version, PASSWORD_HASH_VERSION);
  assert.ok(await verifyPassword(PASSWORD, after.password_salt, after.password_hash, TEST_PEPPER, after.password_version));
  // A stale row (the password changed since it was read) is left alone.
  assert.equal(await rehashPasswordRow(forumDb(env), before, PASSWORD, TEST_PEPPER), false);
  assert.deepEqual(readUser(env, id), after);
});

test("upgradeStalePasswordHash leaves a current-version row untouched", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "current", password: PASSWORD });
  const before = readUser(env, id);
  assert.equal(await upgradeStalePasswordHash(forumDb(env), before, PASSWORD, TEST_PEPPER), false);
  assert.deepEqual(readUser(env, id), before);
});

test("upgradeStalePasswordHash never throws: a failing database just answers false", async () => {
  const broken = { prepare: () => { throw new Error("db down"); } } as unknown as ReturnType<typeof forumDb>;
  const originalError = console.error;
  console.error = () => {};
  try {
    const stale = { id: 1, password_salt: "0".repeat(32), password_hash: "0".repeat(64), password_version: 2 };
    // Version 2 isn't current, so this takes the rewrite path and hits the broken db.
    assert.equal(await upgradeStalePasswordHash(broken, stale, PASSWORD, TEST_PEPPER), false);
  } finally {
    console.error = originalError;
  }
});

test("sign-in and relay password-verify still work on a version-1 row and keep it at version 1", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "signer", password: PASSWORD });
  const before = readUser(env, id);
  const login = await call(env, "/api/auth/login", {
    method: "POST", session: forgeSession(env.__sqlite, null), body: { username: "signer", password: PASSWORD },
  });
  assert.equal(login.status, 200);
  const relay = await call(env, "/api/relay/password-verify", {
    method: "POST", body: { username: "signer", password: PASSWORD }, headers: { "X-Relay-Token": TEST_RELAY_TOKEN },
  });
  assert.equal((await relay.json<{ valid: boolean }>()).valid, true);
  assert.deepEqual(readUser(env, id), before, "nothing to upgrade while scheme 1 is current");
});

test("a relay password reset tags the new hash with the current version", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "resetme", password: PASSWORD });
  env.__sqlite.prepare("UPDATE users SET password_version = 7 WHERE id = ?").run(id);
  const reset = await call(env, "/api/relay/password-set", {
    method: "POST", body: { username: "resetme", password: "a brand new long password" },
    headers: { "X-Relay-Token": TEST_RELAY_TOKEN },
  });
  assert.equal(reset.status, 200);
  assert.equal(readUser(env, id).password_version, PASSWORD_HASH_VERSION);
});
