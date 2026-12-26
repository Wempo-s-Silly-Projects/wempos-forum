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
import { createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { makeEnv, TEST_PEPPER, TEST_RELAY_TOKEN } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { forumDb } from "../api/core/forum-db.ts";
import {
  hashPassword, normalizePasswordVersion, PASSWORD_HASH_VERSION, passwordNeedsRehash,
  rehashPasswordRow, upgradeStalePasswordHash, verifyPassword,
} from "../api/core/passwords.ts";
import { PBKDF2_ITERATIONS, PBKDF2_ITERATIONS_V2 } from "../constants.ts";

const PASSWORD = "a long enough test password";
type UserRow = { id: number; password_salt: string; password_hash: string; password_version: number };

// Reference derivation built on node:crypto, not the code under test: HMAC-
// SHA-256 with the pepper, then PBKDF2-SHA-256 to 32 bytes. Pins each stored
// format, so a version can never change shape under rows already written.
function referenceHash(password: string, saltHex: string, iterations: number): string {
  const peppered = createHmac("sha256", TEST_PEPPER).update(password).digest();
  return pbkdf2Sync(peppered, Buffer.from(saltHex, "hex"), iterations, 32, "sha256").toString("hex");
}

// A row exactly as version 1 wrote it (before v2 existed).
function writeV1Row(env: ReturnType<typeof makeEnv>, id: number, password: string): void {
  const salt = randomBytes(16).toString("hex");
  env.__sqlite.prepare("UPDATE users SET password_salt = ?, password_hash = ?, password_version = 1 WHERE id = ?")
    .run(salt, referenceHash(password, salt, 100000), id);
}

function readUser(env: ReturnType<typeof makeEnv>, id: number): UserRow {
  return env.__sqlite.prepare(
    "SELECT id, password_salt, password_hash, password_version FROM users WHERE id = ?",
  ).get(id) as unknown as UserRow;
}

test("hashPassword tags new hashes with the current version", async () => {
  const hashed = await hashPassword(PASSWORD, TEST_PEPPER);
  assert.equal(hashed.version, PASSWORD_HASH_VERSION);
  assert.equal(PASSWORD_HASH_VERSION, 2);
  assert.ok(await verifyPassword(PASSWORD, hashed.salt, hashed.hash, TEST_PEPPER, hashed.version));
});

test("cost parameters: v1 stays at 100,000 iterations, v2 is 30,000 (fits the free CPU limit)", () => {
  // Not a stopwatch test: the cost is fixed by these constants, measured once
  // in workerd. Changing either one changes stored hashes; it needs a new version.
  assert.equal(PBKDF2_ITERATIONS, 100000);
  assert.equal(PBKDF2_ITERATIONS_V2, 30000);
});

test("v2 round-trip matches the reference derivation at 30,000 iterations", async () => {
  const hashed = await hashPassword(PASSWORD, TEST_PEPPER);
  assert.equal(hashed.version, 2);
  assert.match(hashed.salt, /^[0-9a-f]{32}$/);
  assert.equal(hashed.hash, referenceHash(PASSWORD, hashed.salt, 30000));
  assert.ok(await verifyPassword(PASSWORD, hashed.salt, hashed.hash, TEST_PEPPER, 2));
  assert.equal(await verifyPassword(PASSWORD + "!", hashed.salt, hashed.hash, TEST_PEPPER, 2), false);
  // A v2 hash read as v1 (or the other way round) never verifies.
  assert.equal(await verifyPassword(PASSWORD, hashed.salt, hashed.hash, TEST_PEPPER, 1), false);
  const salt = randomBytes(16).toString("hex");
  const v1 = referenceHash(PASSWORD, salt, 100000);
  assert.ok(await verifyPassword(PASSWORD, salt, v1, TEST_PEPPER, 1));
  assert.equal(await verifyPassword(PASSWORD, salt, v1, TEST_PEPPER, 2), false);
});

test("rows written before 0130 (no version given) read as version 1", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "oldtimer", password: PASSWORD });
  writeV1Row(env, id, PASSWORD);
  const row = readUser(env, id);
  assert.equal(row.password_version, 1);
  assert.ok(await verifyPassword(PASSWORD, row.password_salt, row.password_hash, TEST_PEPPER));
  assert.ok(await verifyPassword(PASSWORD, row.password_salt, row.password_hash, TEST_PEPPER, null));
});

test("version values: junk folds to 1, an unknown version fails closed", async () => {
  for (const junk of [null, undefined, "", "abc", 0, -3, 1.5]) assert.equal(normalizePasswordVersion(junk), 1);
  assert.equal(normalizePasswordVersion("1"), 1);
  assert.equal(passwordNeedsRehash(1), true);
  assert.equal(passwordNeedsRehash(null), true);
  assert.equal(passwordNeedsRehash(2), false);
  const hashed = await hashPassword(PASSWORD, TEST_PEPPER);
  for (const unknown of [3, 99, "7"]) {
    assert.equal(await verifyPassword(PASSWORD, hashed.salt, hashed.hash, TEST_PEPPER, unknown), false);
  }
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
    const stale = { id: 1, password_salt: "0".repeat(32), password_hash: "0".repeat(64), password_version: 1 };
    // Version 1 isn't current, so this takes the rewrite path and hits the broken db.
    assert.equal(await upgradeStalePasswordHash(broken, stale, PASSWORD, TEST_PEPPER), false);
  } finally {
    console.error = originalError;
  }
});

test("sign-in upgrades a version-1 row to version 2, and the new hash still signs in", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "signer", password: PASSWORD });
  writeV1Row(env, id, PASSWORD);
  const before = readUser(env, id);
  const login = () => call(env, "/api/auth/login", {
    method: "POST", session: forgeSession(env.__sqlite, null), body: { username: "signer", password: PASSWORD },
  });
  assert.equal((await login()).status, 200);
  const after = readUser(env, id);
  assert.equal(after.password_version, 2);
  assert.notEqual(after.password_salt, before.password_salt);
  assert.equal(after.password_hash, referenceHash(PASSWORD, after.password_salt, 30000));
  assert.equal((await login()).status, 200);
  assert.deepEqual(readUser(env, id), after, "a current-version row is not rewritten again");
});

test("a wrong password on a version-1 row is refused and leaves the row alone", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "wrongpw", password: PASSWORD });
  writeV1Row(env, id, PASSWORD);
  const before = readUser(env, id);
  const login = await call(env, "/api/auth/login", {
    method: "POST", session: forgeSession(env.__sqlite, null), body: { username: "wrongpw", password: PASSWORD + "x" },
  });
  assert.equal(login.status, 401);
  assert.deepEqual(readUser(env, id), before);
});

test("relay password-verify upgrades a version-1 row to version 2", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "relayer", password: PASSWORD });
  writeV1Row(env, id, PASSWORD);
  const relay = await call(env, "/api/relay/password-verify", {
    method: "POST", body: { username: "relayer", password: PASSWORD }, headers: { "X-Relay-Token": TEST_RELAY_TOKEN },
  });
  assert.equal((await relay.json<{ valid: boolean }>()).valid, true);
  const after = readUser(env, id);
  assert.equal(after.password_version, 2);
  assert.ok(await verifyPassword(PASSWORD, after.password_salt, after.password_hash, TEST_PEPPER, after.password_version));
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
