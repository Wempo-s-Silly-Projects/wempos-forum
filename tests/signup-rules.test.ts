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

// Sign-up rules (Discourse-parity E5/E6): min_password_length,
// password_unique_characters and max_new_accounts_per_registration_ip. All
// three start at "no change"; only staff can turn them up; the per-network cap
// never stores an address.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { SIGNUP_IP_PREFIX } from "../api/core/signup-ip-cap.ts";

let counter = 0;
interface Person { id: number; session: ForgedSession }
async function person(env: TestEnv, role = "member"): Promise<Person> {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "sr" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}

const setSetting = (env: TestEnv, who: Person, key: string, value: unknown) =>
  call(env, "/api/admin/settings", { method: "PUT", session: who.session, body: { key, value } });

async function setup(settings: Record<string, unknown> = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const member = await person(env);
  for (const [key, value] of Object.entries(settings)) {
    assert.equal((await setSetting(env, owner, key, value)).status, 200, key);
  }
  return { env, owner, member };
}

const IP = "203.0.113.7";
const register = (env: TestEnv, username: string, password: string, ip = IP) => call(env, "/api/auth/register", {
  method: "POST", session: forgeSession(env.__sqlite, null),
  headers: { "CF-Connecting-IP": ip }, body: { username, password, consent: { agree: true, country: "CA" }, age: { birthYear: 1990, birthMonth: 1 } },
});
const accountCount = (env: TestEnv, prefix: string) =>
  env.__sqlite.prepare("SELECT COUNT(*) AS n FROM users WHERE username_key LIKE ?").get(prefix + "%")?.n;
const capRows = (env: TestEnv) =>
  env.__sqlite.prepare("SELECT key, value FROM site_settings WHERE key LIKE ?").all(SIGNUP_IP_PREFIX + "%") as { key: string; value: string }[];

test("defaults change nothing: a 12-character password signs up, no cap rows", async () => {
  const { env } = await setup();
  assert.equal((await register(env, "plainjane", "aaaaaaaaaaaa")).status, 201);
  assert.equal(capRows(env).length, 0);
});

test("members can't change the sign-up settings; out-of-range values are refused", async () => {
  const { env, owner, member } = await setup();
  for (const key of ["min_password_length", "password_unique_characters", "max_new_accounts_per_registration_ip"]) {
    assert.equal((await setSetting(env, member, key, 50)).status, 403, key);
  }
  assert.equal((await setSetting(env, owner, "min_password_length", 8)).status, 400, "can't go under the floor");
  assert.equal((await setSetting(env, owner, "min_password_length", 129)).status, 400);
  assert.equal((await setSetting(env, owner, "password_unique_characters", -1)).status, 400);
  assert.equal((await setSetting(env, owner, "max_new_accounts_per_registration_ip", 101)).status, 400);
});

test("min_password_length counts characters on sign-up", async () => {
  const { env } = await setup({ min_password_length: 16 });
  const short = await register(env, "shorty", "abcdefghijklmno");
  assert.equal(short.status, 400);
  assert.match((await short.json<{ error: string }>()).error, /16 characters/);
  assert.equal(accountCount(env, "shorty"), 0);
  assert.equal((await register(env, "longy", "abcdefghijklmnop")).status, 201);
});

test("password_unique_characters refuses repeats; an emoji counts once", async () => {
  const { env } = await setup({ password_unique_characters: 5 });
  const repeats = await register(env, "repeaty", "abababababababab");
  assert.equal(repeats.status, 400);
  assert.match((await repeats.json<{ error: string }>()).error, /5 different characters/);
  // 🦊 is two UTF-16 units; counted as units this would pass with 5.
  assert.equal((await register(env, "foxy", "🦊🦊🦊🦊abcabcabcabc")).status, 400);
  assert.equal((await register(env, "foxfrog", "🦊🐸abcabcabcabc")).status, 201);
});

test("the same rules apply to change password and the Accounts v2 upgrade", async () => {
  const { env, member } = await setup({ min_password_length: 20, password_unique_characters: 4 });
  for (const [path, method] of [["/api/me/password", "PATCH"], ["/api/me/accounts-v2/upgrade", "POST"]] as const) {
    const tooShort = await call(env, path, { method, session: member.session,
      body: { currentPassword: "wrong-but-checked-later", newPassword: "abcdefghijklmnop" } });
    assert.equal(tooShort.status, 400, path);
    assert.match((await tooShort.json<{ error: string }>()).error, /20 characters/, path);
    const samey = await call(env, path, { method, session: member.session,
      body: { currentPassword: "wrong-but-checked-later", newPassword: "abcabcabcabcabcabcabc" } });
    assert.equal(samey.status, 400, path);
    // A password that meets the policy gets past it to the current-password check.
    const fine = await call(env, path, { method, session: member.session,
      body: { currentPassword: "wrong-but-checked-later", newPassword: "abcdabcdabcdabcdabcd" } });
    assert.equal(fine.status, 401, path);
  }
});

test("there is no relay password reset that could skip the policy", async () => {
  const { env, member } = await setup({ min_password_length: 20 });
  const username = env.__sqlite.prepare("SELECT username FROM users WHERE id = ?").get(member.id)?.username;
  const before = env.__sqlite.prepare("SELECT password_hash FROM users WHERE id = ?").get(member.id)?.password_hash;
  const reset = await call(env, "/api/relay/password-set", { method: "POST", body: { username, password: "abcdefghijklmnop" } });
  assert.equal(reset.status, 404);
  assert.equal(env.__sqlite.prepare("SELECT password_hash FROM users WHERE id = ?").get(member.id)?.password_hash, before);
});

test("max_new_accounts_per_registration_ip caps one network per day, others unaffected", async () => {
  const { env } = await setup({ max_new_accounts_per_registration_ip: 2 });
  assert.equal((await register(env, "capone", "correct-horse-battery")).status, 201);
  assert.equal((await register(env, "captwo", "correct-horse-battery")).status, 201);
  const third = await register(env, "capthree", "correct-horse-battery");
  assert.equal(third.status, 429);
  assert.match((await third.json<{ error: string }>()).error, /too many new accounts/);
  assert.equal(accountCount(env, "capthree"), 0);
  assert.equal((await register(env, "capother", "correct-horse-battery", "198.51.100.9")).status, 201);
  // IPv6 counts by /64: a neighbour in the same /64 shares the count.
  assert.equal((await register(env, "sixa", "correct-horse-battery", "2001:db8:1:2::1")).status, 201);
  assert.equal((await register(env, "sixb", "correct-horse-battery", "2001:db8:1:2::ffff")).status, 201);
  assert.equal((await register(env, "sixc", "correct-horse-battery", "2001:db8:1:2:abcd::9")).status, 429);
});

test("the cap never stores an address and gives the slot back on a failed sign-up", async () => {
  const { env } = await setup({ max_new_accounts_per_registration_ip: 1 });
  // Taken username: the slot is counted, then handed back.
  assert.equal((await register(env, "dupe", "correct-horse-battery", "192.0.2.50")).status, 201);
  const rowsAfterFirst = capRows(env);
  assert.equal(rowsAfterFirst.length, 1);
  assert.equal(rowsAfterFirst[0]?.value, "1");
  assert.ok(!JSON.stringify(rowsAfterFirst).includes("192.0.2.50"), "no raw address");
  const second = await register(env, "dupe", "correct-horse-battery", "192.0.2.77");
  assert.notEqual(second.status, 201);
  const other = capRows(env).find((row) => row !== undefined && row.key !== rowsAfterFirst[0]?.key);
  assert.equal(other?.value, "0", "the failed sign-up's slot came back");
  assert.equal((await register(env, "dupe2", "correct-horse-battery", "192.0.2.77")).status, 201);
});

test("earlier days' cap rows are pruned on the next counted sign-up", async () => {
  const { env } = await setup({ max_new_accounts_per_registration_ip: 3 });
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, '3', 0)")
    .run(SIGNUP_IP_PREFIX + "2020-01-01.oldhash");
  assert.equal((await register(env, "freshday", "correct-horse-battery")).status, 201);
  const keys = capRows(env).map((row) => row.key);
  assert.equal(keys.length, 1);
  assert.ok(keys[0]?.startsWith(SIGNUP_IP_PREFIX + new Date().toISOString().slice(0, 10) + "."));
});

test("the cap and its rows stay out of the public settings", async () => {
  const { env } = await setup({ max_new_accounts_per_registration_ip: 5 });
  await register(env, "quietone", "correct-horse-battery");
  const site = await (await call(env, "/api/site")).json();
  const text = JSON.stringify(site);
  assert.ok(!text.includes("max_new_accounts_per_registration_ip"));
  assert.ok(!text.includes(SIGNUP_IP_PREFIX));
});
