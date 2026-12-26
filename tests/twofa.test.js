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
import { handleBrandingRoutes, readBranding, BRANDING_DEFAULTS } from "../api/branding.js";
import { handleTotpRoutes, issueTotpChallenge, normalizeBackupCode, codeAnswer } from "../api/twofa.js";
import { createSession } from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { hashPassword } from "../api/core/passwords.js";
import { totpAt } from "../api/core/totp.js";
import { isSealedTotpSecret } from "../api/core/totp-secret-box.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";
const PEPPER = "p".repeat(40);
const PASSWORD = "correct horse battery";

async function forum() {
  const env = testEnv({ PASSWORD_PEPPER: PEPPER });
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  const { salt, hash } = await hashPassword(PASSWORD, PEPPER);
  for (const [id, name, role] of [[1, "ann", "member"], [2, "boss", "moderator"]]) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, ?, ?, ?, ?)", id, name, name, salt, hash, NOW, role);
  }
  run("UPDATE users SET totp_enabled = 1 WHERE role IN ('moderator', 'admin')");
  return { env, run };
}

// userId null = a guest session (the password step hands one to the code step).
async function headersFor(env, userId) {
  const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.5" };
  const minted = await createSession(new Request(ORIGIN), env, userId);
  return { ...headers, Cookie: minted.setCookie.split(";")[0], "X-CSRF-Token": minted.csrfToken };
}

async function call(handler, env, userId, path, method, body) {
  const headers = userId === undefined ? { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" } : await headersFor(env, userId);
  const request = new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const response = await handler(request, env, new URL(request.url), path, method);
  return { body: await response.json(), headers: response.headers };
}

const rejects = (promise, status) => assert.rejects(promise, (e) => e instanceof HttpError && e.status === status);

test("branding: defaults, admin-only saves, limits, an empty field resets", async () => {
  const { env } = await forum();
  const first = (await call(handleBrandingRoutes, env, undefined, "/api/branding", "GET")).body;
  assert.equal(first.name, BRANDING_DEFAULTS.name);
  assert.deepEqual(first.saved, { name: "", tagline: "", footer: "" });
  await rejects(call(handleBrandingRoutes, env, 1, "/api/admin/branding", "POST", { name: "x", tagline: "", footer: "" }), 403);
  await rejects(call(handleBrandingRoutes, env, 2, "/api/admin/branding", "POST", ["x"]), 400);
  await rejects(call(handleBrandingRoutes, env, 2, "/api/admin/branding", "POST", { name: "a\nb", tagline: "", footer: "" }), 400);
  await rejects(call(handleBrandingRoutes, env, 2, "/api/admin/branding", "POST", { name: "x".repeat(61), tagline: "", footer: "" }), 400);
  await rejects(call(handleBrandingRoutes, env, 2, "/api/admin/branding", "POST", { name: 5, tagline: "", footer: "" }), 400);
  const saved = (await call(handleBrandingRoutes, env, 2, "/api/admin/branding", "POST", { name: "  Cozy Corner ", tagline: "", footer: "hi" })).body;
  assert.deepEqual([saved.saved, saved.name, saved.tagline, saved.footer], [true, "Cozy Corner", BRANDING_DEFAULTS.tagline, "hi"]);
  await call(handleBrandingRoutes, env, 2, "/api/admin/branding", "POST", { name: "", tagline: "", footer: "" });
  assert.deepEqual(await readBranding(env), BRANDING_DEFAULTS);
  assert.deepEqual(await readBranding({}), BRANDING_DEFAULTS);
});

test("backup codes normalize; code answers are trimmed and capped", () => {
  assert.equal(normalizeBackupCode("abcde-fgh23"), "ABCDEFGH23");
  assert.equal(normalizeBackupCode("abcde-fgh18"), null);
  assert.equal(normalizeBackupCode(7), null);
  assert.equal(codeAnswer(" 123456 "), "123456");
  assert.equal(codeAnswer("x".repeat(129)), "");
});

test("2FA: setup needs the password, confirm needs a real code, codes can't be replayed", async () => {
  const { env, run } = await forum();
  const setup = "/api/me/totp/setup";
  await rejects(call(handleTotpRoutes, env, 1, setup, "POST", {}), 400);
  await rejects(call(handleTotpRoutes, env, 1, setup, "POST", { currentPassword: "nope nope nope" }), 401);
  const { secret, otpauth } = (await call(handleTotpRoutes, env, 1, setup, "POST", { currentPassword: PASSWORD })).body;
  assert.match(otpauth, /^otpauth:\/\/totp\//);
  assert.match(otpauth, /Wempo/);
  const stored = env.FORUM_DB.prepare("SELECT totp_pending_secret FROM users WHERE id = 1").bind().firstSync?.() ?? (await env.FORUM_DB.prepare("SELECT totp_pending_secret FROM users WHERE id = 1").first());
  assert.ok(isSealedTotpSecret(stored.totp_pending_secret));
  await rejects(call(handleTotpRoutes, env, 1, "/api/me/totp/confirm", "POST", { code: "abc" }), 400);
  const wrong = String((Number(await totpAt(secret, NOW)) + 1) % 1000000).padStart(6, "0");
  await rejects(call(handleTotpRoutes, env, 1, "/api/me/totp/confirm", "POST", { code: wrong }), 401);
  assert.deepEqual((await call(handleTotpRoutes, env, 1, "/api/me/totp/confirm", "POST", { code: await totpAt(secret, NOW) })).body, { totpEnabled: true });
  await rejects(call(handleTotpRoutes, env, 1, setup, "POST", { currentPassword: PASSWORD }), 409);

  // Backup codes need password + code once 2FA is on.
  await rejects(call(handleTotpRoutes, env, 1, "/api/me/totp/backups/generate", "POST", { currentPassword: PASSWORD }), 400);
  const code = await totpAt(secret, NOW);
  const { codes } = (await call(handleTotpRoutes, env, 1, "/api/me/totp/backups/generate", "POST", { currentPassword: PASSWORD, code })).body;
  assert.equal(codes.length, 10);
  assert.match(codes[0], /^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
  // The same step again is refused (replay).
  await rejects(call(handleTotpRoutes, env, 1, "/api/me/totp/disable", "POST", { code }), 401);

  // Sign-in with a challenge: a backup code works once, the challenge is spent.
  const { password_hash: storedHash } = run("SELECT password_hash FROM users WHERE id = 1").results[0];
  const challenge = await issueTotpChallenge(env.FORUM_DB, 1, storedHash);
  await rejects(call(handleTotpRoutes, env, null, "/api/auth/totp", "POST", { challenge, code: "" }), 400);
  await rejects(call(handleTotpRoutes, env, null, "/api/auth/totp", "POST", { challenge: "nope", code: codes[0] }), 401);
  const signedIn = await call(handleTotpRoutes, env, null, "/api/auth/totp", "POST", { challenge, code: codes[0].toLowerCase() });
  assert.equal(signedIn.body.user.username, "ann");
  assert.ok(signedIn.headers.get("Set-Cookie"));
  await rejects(call(handleTotpRoutes, env, null, "/api/auth/totp", "POST", { challenge, code: codes[1] }), 401);
  const again = await issueTotpChallenge(env.FORUM_DB, 1, storedHash);
  await rejects(call(handleTotpRoutes, env, null, "/api/auth/totp", "POST", { challenge: again, code: codes[0] }), 401);

  // The code step belongs to the password it came after.
  assert.equal(await issueTotpChallenge(env.FORUM_DB, 1, "an older password's hash"), null);

  // A banned member can't finish signing in, and the challenge stays unspent-safe.
  run("INSERT INTO bans (user_id, reason, created_at) VALUES (1, 'x', ?)", NOW);
  const banned = await issueTotpChallenge(env.FORUM_DB, 1, storedHash);
  await rejects(call(handleTotpRoutes, env, null, "/api/auth/totp", "POST", { challenge: banned, code: codes[2] }), 403);
  run("DELETE FROM bans WHERE user_id = 1");

  // Turning it off wipes the secret, backup codes and algorithm.
  assert.deepEqual((await call(handleTotpRoutes, env, 1, "/api/me/totp/disable", "POST", { code: codes[3] })).body, { totpEnabled: false });
  const after = await env.FORUM_DB.prepare("SELECT totp_enabled, totp_secret, (SELECT COUNT(*) FROM totp_backup_codes WHERE user_id = 1) AS left FROM users WHERE id = 1").first();
  assert.deepEqual([after.totp_enabled, after.totp_secret, after.left], [0, null, 0]);
  await rejects(call(handleTotpRoutes, env, 1, "/api/me/totp/disable", "POST", { code: codes[4] }), 409);
  assert.equal(handleTotpRoutes(new Request(ORIGIN), env, null, "/api/me/totp/setup", "GET"), null);
  assert.equal(handleTotpRoutes(new Request(ORIGIN), env, null, "/api/nope", "POST"), null);
});
