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

// SignInRelay /totp-verify: Accounts asks the forum whether a 2FA code is right,
// because sealed seeds open only under the forum's PASSWORD_PEPPER.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, TEST_RELAY_KEY, type TestEnv } from "./helpers/d1.ts";
import { seedUser } from "./helpers/seed.ts";
import { relayCall } from "./helpers/service-door.ts";
import { generateTotpSecret, totpAt } from "../api/core/totp.ts";
import { sealTotpSecret } from "../api/core/totp-secret-box.ts";

const PATH = "/totp-verify";
const ask = (env: TestEnv, body: unknown, key: string | null = TEST_RELAY_KEY) => relayCall(env, PATH, body, { key });
const nowSeconds = () => Math.floor(Date.now() / 1000);

async function memberWith2fa(env: TestEnv, sealed: boolean) {
  const id = await seedUser(env.__sqlite, { username: "alice", password: "correct horse battery" });
  const secret = generateTotpSecret();
  const stored = sealed ? await sealTotpSecret(env, id, secret) : secret;
  env.__sqlite.prepare("UPDATE users SET totp_enabled = 1, totp_secret = ? WHERE id = ?").run(stored, id);
  return { id, secret };
}

test("totp-verify: no key answers 403, a wrong key the same", async () => {
  const env = makeEnv();
  for (const key of [null, TEST_RELAY_KEY + "x"]) {
    const response = await ask(env, { userId: 1, code: "123456" }, key);
    assert.equal(response.status, 403);
  }
});

test("totp-verify: a sealed seed opens and the right code is valid", async () => {
  const env = makeEnv();
  const { id, secret } = await memberWith2fa(env, true);
  const response = await ask(env, { userId: id, code: await totpAt(secret, nowSeconds()) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { valid: true });
});

test("totp-verify: a legacy plain seed still verifies", async () => {
  const env = makeEnv();
  const { id, secret } = await memberWith2fa(env, false);
  const response = await ask(env, { userId: id, code: await totpAt(secret, nowSeconds()) });
  assert.deepEqual(await response.json(), { valid: true });
});

test("totp-verify: wrong code, replayed code and unopenable box are all { valid: false }", async () => {
  const env = makeEnv();
  const { id, secret } = await memberWith2fa(env, true);
  assert.deepEqual(await (await ask(env, { userId: id, code: "000000" })).json(), { valid: false });
  const code = await totpAt(secret, nowSeconds());
  assert.deepEqual(await (await ask(env, { userId: id, code })).json(), { valid: true });
  assert.deepEqual(await (await ask(env, { userId: id, code })).json(), { valid: false }, "same step twice");
  env.__sqlite.prepare("UPDATE users SET totp_secret = 'tsb1.AAAAAAAAAAAAAAAAAAAAAAAA' WHERE id = ?").run(id);
  assert.deepEqual(await (await ask(env, { userId: id, code })).json(), { valid: false });
});

test("totp-verify: a member without 2FA and an unknown id answer { valid: false }; bad ids answer 400", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "bob", password: "correct horse battery" });
  assert.deepEqual(await (await ask(env, { userId: id, code: "123456" })).json(), { valid: false });
  assert.deepEqual(await (await ask(env, { userId: 99999, code: "123456" })).json(), { valid: false });
  for (const userId of ["1", 0, 1.5, null]) {
    assert.equal((await ask(env, { userId, code: "123456" })).status, 400);
  }
});
