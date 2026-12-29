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

import assert from "node:assert/strict";
import { test } from "node:test";
import { handlePasskeyRoutes, PASSKEY_MAX_PER_USER } from "../api/passkeys.js";
import { createSession } from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { hashPassword } from "../api/core/passwords.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";
const PEPPER = "p".repeat(40);
const PASSWORD = "correct horse battery";

async function forum() {
  const env = testEnv({ PASSWORD_PEPPER: PEPPER });
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  const one = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).first();
  const { salt, hash } = await hashPassword(PASSWORD, PEPPER);
  for (const id of [1, 2]) run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, ?, ?, ?, 'member')", id, "m" + id, "m" + id, salt, hash, NOW);
  return { env, run, one };
}

// who: null = a guest session, a number = that member.
async function caller(env, who) {
  const minted = await createSession(new Request(ORIGIN), env, who);
  const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", Cookie: minted.setCookie.split(";")[0], "X-CSRF-Token": minted.csrfToken };
  return async (method, path, body) => {
    const request = new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return (await handlePasskeyRoutes(request, env, new URL(request.url), path, method)).json();
  };
}

const rejects = (promise, status, message) => assert.rejects(promise, (e) => e instanceof HttpError && e.status === status && (!message || e.message === message));
const fakeClientData = (challenge) => Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: ORIGIN })).toString("base64url");

test("adding a passkey: password first, options bind the host, the limit holds", async () => {
  const { env, run, one } = await forum();
  const call = await caller(env, 1);
  await rejects(call("POST", "/api/me/passkeys/options", {}), 400);
  await rejects(call("POST", "/api/me/passkeys/options", { currentPassword: "wrong wrong wrong" }), 401);
  const options = await call("POST", "/api/me/passkeys/options", { currentPassword: PASSWORD });
  assert.equal(options.rp.id, "forum.test");
  assert.equal(options.rp.name, "Wempo's Forum");
  assert.equal(options.authenticatorSelection.userVerification, "required");
  assert.equal((await one("SELECT COUNT(*) AS n FROM webauthn_challenges WHERE purpose = 'register' AND user_id = 1")).n, 1);
  // 2FA on: a code is needed too.
  run("UPDATE users SET totp_enabled = 1, totp_secret = 'x' WHERE id = 1");
  await rejects(call("POST", "/api/me/passkeys/options", { currentPassword: PASSWORD }), 400);
  run("UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = 1");
  for (let n = 0; n < PASSKEY_MAX_PER_USER; n++) run("INSERT INTO passkeys (user_id, credential_id, public_key, name, created_at) VALUES (1, ?, 'k', 'p', ?)", "c" + n, NOW);
  await rejects(call("POST", "/api/me/passkeys/options", { currentPassword: PASSWORD }), 409);
});

test("a registration answer only counts against a challenge this session asked for", async () => {
  const { env } = await forum();
  const call = await caller(env, 1);
  await rejects(call("POST", "/api/me/passkeys", {}), 400);
  const options = await call("POST", "/api/me/passkeys/options", { currentPassword: PASSWORD });
  const other = await caller(env, 1);
  const forged = { response: { id: "cred", rawId: "cred", type: "public-key", response: { clientDataJSON: fakeClientData(options.challenge), attestationObject: "AA" } } };
  await rejects(other("POST", "/api/me/passkeys", forged), 400, "This passkey request has expired. Start again.");
  // Right session, bogus attestation: the challenge is spent and nothing is stored.
  await rejects(call("POST", "/api/me/passkeys", forged), 400, "couldn't verify that passkey, so nothing was changed.");
  await rejects(call("POST", "/api/me/passkeys", forged), 400, "This passkey request has expired. Start again.");
});

test("passkey sign-in: unknown credentials and wrong user handles are refused", async () => {
  const { env, run } = await forum();
  const guest = await caller(env, null);
  const options = await guest("POST", "/api/auth/passkey/options");
  assert.equal(options.rpId, "forum.test");
  await rejects(guest("POST", "/api/auth/passkey", {}), 401);
  const answer = (challenge, id, userHandle) => ({ response: { id, rawId: id, type: "public-key", response: { clientDataJSON: fakeClientData(challenge), authenticatorData: "AA", signature: "AA", userHandle } } });
  await rejects(guest("POST", "/api/auth/passkey", answer(options.challenge, "nope")), 401, "That passkey was not recognised.");
  await rejects(guest("POST", "/api/auth/passkey", answer(options.challenge, "nope")), 401, "This passkey sign-in has expired. Try again.");
  run("INSERT INTO passkeys (user_id, credential_id, public_key, name, created_at) VALUES (1, 'mine', 'AAAA', 'phone', ?)", NOW);
  const again = await guest("POST", "/api/auth/passkey/options");
  await rejects(guest("POST", "/api/auth/passkey", answer(again.challenge, "mine", Buffer.from("2").toString("base64url"))), 401, "That passkey was not recognised.");
  const third = await guest("POST", "/api/auth/passkey/options");
  await rejects(guest("POST", "/api/auth/passkey", answer(third.challenge, "mine", Buffer.from("1").toString("base64url"))), 401, "That passkey was not recognised.");
});

test("listing and removing passkeys only ever touches your own", async () => {
  const { env, run } = await forum();
  run("INSERT INTO passkeys (id, user_id, credential_id, public_key, name, created_at) VALUES (7, 1, 'a', 'k', 'laptop', ?), (8, 2, 'b', 'k', 'theirs', ?)", NOW, NOW);
  const call = await caller(env, 1);
  assert.deepEqual((await call("GET", "/api/me/passkeys")).passkeys, [{ id: 7, name: "laptop", createdAt: NOW, lastUsedAt: null }]);
  await rejects(call("DELETE", "/api/me/passkeys/8"), 404);
  assert.deepEqual(await call("DELETE", "/api/me/passkeys/7"), { removed: true });
  assert.deepEqual((await call("GET", "/api/me/passkeys")).passkeys, []);
  assert.equal(handlePasskeyRoutes(new Request(ORIGIN), env, null, "/api/me/passkeys/x", "DELETE"), null);
});
