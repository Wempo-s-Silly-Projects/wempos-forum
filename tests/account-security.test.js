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
import { createHmac, pbkdf2Sync } from "node:crypto";
import { test } from "node:test";
import { handleAccountsV2Routes } from "../api/accounts-v2.js";
import { handleAccountSecurityRoutes } from "../api/account-security.js";
import { createSession } from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { hashPassword, verifyPassword } from "../api/core/passwords.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";
const PEPPER = "p".repeat(40);
const OLD = "correct horse battery";
const NEW = "a brand new passphrase";

async function forum() {
  const env = testEnv({ PASSWORD_PEPPER: PEPPER });
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  const one = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).first();
  const { salt, hash } = await hashPassword(OLD, PEPPER);
  run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role, account_version) VALUES (1, 'ann', 'ann', ?, ?, ?, 'member', 1)", salt, hash, NOW);
  return { env, run, one };
}

// Mints a session for member 1 and returns a caller bound to it.
async function signedIn(env) {
  const minted = await createSession(new Request(ORIGIN), env, 1);
  const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", Cookie: minted.setCookie.split(";")[0], "X-CSRF-Token": minted.csrfToken };
  return async (handler, method, path, body) => {
    const request = new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const response = await handler(request, env, new URL(request.url), path, method);
    return { body: await response.json(), headers: response.headers };
  };
}

const rejects = (promise, status) => assert.rejects(promise, (e) => e instanceof HttpError && e.status === status);

/** An API key and a webhook that somebody else may have made. */
function leaveWaysIn(run) {
  run("INSERT INTO api_keys (user_id, name, token_hash, token_prefix, scopes, created_at) VALUES (1, 'k', 'h', 'p', 'post', ?)", NOW);
  run("INSERT INTO webhooks (user_id, url, events, salt, created_at) VALUES (1, 'https://x.example/', 'post.created', 's', ?)", NOW);
}

test("a stored password took 100,000 rounds, with the pepper in it", async () => {
  const { salt, hash } = await hashPassword(OLD, PEPPER);
  const peppered = createHmac("sha256", PEPPER).update(OLD).digest();
  assert.equal(hash, pbkdf2Sync(peppered, Buffer.from(salt, "hex"), 100_000, 32, "sha256").toString("hex"));
});

test("accounts v2 upgrade: checks both passwords, signs other sessions out, is one-way", async () => {
  const { env, run, one } = await forum();
  const other = await signedIn(env);
  const call = await signedIn(env);
  run("INSERT INTO passkeys (user_id, credential_id, public_key, name, created_at) VALUES (1, 'c1', 'k', 'phone', ?)", NOW);
  leaveWaysIn(run);
  assert.equal((await call(handleAccountsV2Routes, "GET", "/api/me/accounts-v2")).body.version, 1);
  await rejects(call(handleAccountsV2Routes, "POST", "/api/me/accounts-v2/upgrade", { currentPassword: OLD, newPassword: "short" }), 400);
  await rejects(call(handleAccountsV2Routes, "POST", "/api/me/accounts-v2/upgrade", { currentPassword: "wrong wrong wrong", newPassword: NEW }), 401);
  await rejects(call(handleAccountsV2Routes, "POST", "/api/me/accounts-v2/upgrade", { currentPassword: OLD, newPassword: OLD }), 400);
  const done = (await call(handleAccountsV2Routes, "POST", "/api/me/accounts-v2/upgrade", { currentPassword: OLD, newPassword: NEW })).body;
  assert.equal(done.version, 2);
  const row = await one("SELECT account_version, password_salt, password_hash FROM users WHERE id = 1");
  assert.equal(row.account_version, 2);
  assert.ok(await verifyPassword(NEW, row.password_salt, row.password_hash, PEPPER));
  assert.equal((await one("SELECT COUNT(*) AS n FROM passkeys WHERE user_id = 1")).n, 0);
  assert.deepEqual(await one("SELECT (SELECT COUNT(*) FROM api_keys) + (SELECT COUNT(*) FROM webhooks) AS n"), { n: 0 });
  await rejects(other(handleAccountsV2Routes, "GET", "/api/me/accounts-v2"), 401);
  // A second upgrade is a quiet success, not a password change.
  assert.equal((await call(handleAccountsV2Routes, "POST", "/api/me/accounts-v2/upgrade", { currentPassword: "anything at all", newPassword: "yet another passphrase" })).body.version, 2);
});

test("accounts v2 upgrade: a banned member is refused and nothing changes", async () => {
  const { env, run, one } = await forum();
  const call = await signedIn(env);
  run("INSERT INTO bans (user_id, reason, created_at) VALUES (1, 'x', ?)", NOW);
  await rejects(call(handleAccountsV2Routes, "POST", "/api/me/accounts-v2/upgrade", { currentPassword: OLD, newPassword: NEW }), 403);
  assert.equal((await one("SELECT account_version FROM users WHERE id = 1")).account_version, 1);
});

test("security card counts, and sign out everywhere else keeps this session", async () => {
  const { env, run, one } = await forum();
  await signedIn(env);
  await signedIn(env);
  const call = await signedIn(env);
  run("UPDATE users SET totp_enabled = 1 WHERE id = 1");
  leaveWaysIn(run);
  run("INSERT INTO totp_backup_codes (user_id, code_hash, created_at) VALUES (1, 'a', ?), (1, 'b', ?)", NOW, NOW);
  const card = await call(handleAccountSecurityRoutes, "GET", "/api/me/security");
  assert.deepEqual(card.body, { totpEnabled: true, backupCodesLeft: 2, otherSessions: 2 });
  assert.equal(card.headers.get("Cache-Control"), "no-store");
  assert.deepEqual((await call(handleAccountSecurityRoutes, "POST", "/api/me/sessions/sign-out-others")).body, { signedOut: 2 });
  assert.equal((await call(handleAccountSecurityRoutes, "GET", "/api/me/security")).body.otherSessions, 0);
  assert.deepEqual(await one("SELECT (SELECT COUNT(*) FROM api_keys) + (SELECT COUNT(*) FROM webhooks) AS n"), { n: 0 });
  assert.equal(handleAccountSecurityRoutes(new Request(ORIGIN), env, null, "/api/me/security", "POST"), null);
});

test("required staff 2FA: an admin without 2FA can't change their password through the upgrade", async () => {
  const { env, run, one } = await forum();
  run("UPDATE users SET role = 'moderator' WHERE id = 1");
  const call = await signedIn(env);
  await assert.rejects(call(handleAccountsV2Routes, "POST", "/api/me/accounts-v2/upgrade", { currentPassword: OLD, newPassword: NEW }),
    (e) => e instanceof HttpError && e.code === "staff_2fa_required");
  assert.equal((await one("SELECT account_version FROM users WHERE id = 1")).account_version, 1);
  run("UPDATE users SET totp_enabled = 1 WHERE id = 1");
  const after = await signedIn(env);
  assert.equal((await after(handleAccountsV2Routes, "POST", "/api/me/accounts-v2/upgrade", { currentPassword: OLD, newPassword: NEW })).body.version, 2);
});
