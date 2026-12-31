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

// What the forum does for Wempo Accounts (the relay).
import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword } from "../api/core/passwords.js";
import { generateTotpSecret, totpAt } from "../api/core/totp.js";
import { ANN, BOB, NOW, forum } from "./helpers/forum.js";

const PASSWORD = "correct horse battery";
const secret = () => crypto.randomUUID();

async function relayForum() {
  const site = await forum();
  const keys = { relay: secret() };
  Object.assign(site.env, { PASSWORD_PEPPER: secret() + secret(), RELAY_TOKEN: keys.relay });
  const { salt, hash, version } = await hashPassword(PASSWORD, site.env.PASSWORD_PEPPER);
  site.run("UPDATE users SET password_salt = ?, password_hash = ?, password_version = ?", salt, hash, version);
  const relay = (path, body, token = keys.relay) => site.guest("relay/" + path, "POST", body, { "X-Relay-Token": token });
  const count = (table, userId) => site.run(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`, userId)[0].n;
  return { ...site, keys, relay, count };
}

test("the relay answers nobody without its token", async () => {
  const { env, relay } = await relayForum();
  for (const path of ["password-verify", "password-set", "session-revoke-all", "totp-verify"]) {
    assert.equal((await relay(path, {}, "wrong")).status, 403, path);
    assert.equal((await relay(path, {}, "")).status, 403, path);
  }
  delete env.RELAY_TOKEN;
  assert.equal((await relay("password-verify", {}, "")).status, 503);
});

test("the relay checks a password and never shows how it's kept", async () => {
  const { relay } = await relayForum();
  const { body } = await relay("password-verify", { username: " ann ", password: PASSWORD });
  assert.deepEqual([body.valid, body.user.id, body.user.username], [true, ANN, "Ann"]);
  assert.doesNotMatch(JSON.stringify(body), /salt|hash/);
  for (const wrong of [{ username: "Ann", password: "nope" }, { username: "Nobody", password: PASSWORD }]) {
    assert.deepEqual((await relay("password-verify", wrong)).body, { valid: false });
  }
  assert.equal((await relay("password-verify", { username: 5 })).status, 400);
});

/** An API key and a webhook of Ann's, which somebody else may have made. */
function leaveWaysIn(run) {
  run("INSERT INTO api_keys (user_id, name, token_hash, token_prefix, scopes, created_at) VALUES (3, 'k', 'h', 'p', 'post', ?)", NOW);
  run("INSERT INTO webhooks (user_id, url, events, salt, created_at) VALUES (3, 'https://x.example/', 'post.created', 's', ?)", NOW);
}

test("a new password through the relay ends every sign-in of that member", async () => {
  const { ann, bob, relay, run, count } = await relayForum();
  const next = "a different staple 42";
  leaveWaysIn(run);
  run("INSERT INTO ownership_offers (from_id, to_id, created_at, expires_at) VALUES (?, ?, ?, ?)", ANN, BOB, NOW, NOW + 100);
  assert.equal((await relay("password-set", { username: "Ann", password: "short" })).status, 400);
  assert.equal((await relay("password-set", { username: "Nobody", password: next })).status, 404);
  const { status, body } = await relay("password-set", { username: "Ann", password: next });
  assert.deepEqual([status, body.changed, body.user.id], [200, true, ANN]);
  assert.equal((await ann("session")).body.user, null);
  assert.equal((await bob("session")).body.user.id, BOB);
  assert.deepEqual([count("sessions", ANN), count("api_keys", ANN), count("webhooks", ANN)], [0, 0, 0]);
  assert.equal(run("SELECT COUNT(*) AS n FROM ownership_offers")[0].n, 0);
  assert.equal((await relay("password-verify", { username: "Ann", password: next })).body.valid, true);
  assert.equal((await relay("password-verify", { username: "Ann", password: PASSWORD })).body.valid, false);
});

test("the relay signs a member out everywhere and says how often", async () => {
  const { relay, count, run } = await relayForum();
  leaveWaysIn(run);
  assert.deepEqual((await relay("session-revoke-all", { userId: ANN })).body, { revoked: 1 });
  assert.deepEqual([count("api_keys", ANN), count("webhooks", ANN)], [0, 0]);
  assert.deepEqual((await relay("session-revoke-all", { userId: ANN })).body, { revoked: 0 });
  assert.deepEqual((await relay("session-revoke-all", { userId: 999 })).body, { revoked: 0 });
  assert.equal(count("sessions", BOB), 1);
  for (const userId of ["3", 0, 1.5, null]) assert.equal((await relay("session-revoke-all", { userId })).status, 400);
});

test("the relay takes a 2FA code once", async () => {
  const { relay, run } = await relayForum();
  const key = generateTotpSecret();
  const code = await totpAt(key, Math.floor(Date.now() / 1000));
  const check = async (userId, sent) => (await relay("totp-verify", { userId, code: sent })).body;
  assert.deepEqual(await check(ANN, code), { valid: false }, "no 2FA set up");
  run("UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE id = ?", key, ANN);
  assert.deepEqual(await check(ANN, "nope"), { valid: false });
  assert.deepEqual(await check(ANN, code), { valid: true });
  assert.deepEqual(await check(ANN, code), { valid: false }, "a code works once");
});
