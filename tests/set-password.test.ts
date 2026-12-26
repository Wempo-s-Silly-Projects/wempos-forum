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

// The one password writer (api/core/set-password.ts) and the sign-in epoch
// (users.auth_epoch, migration 0170, api/core/auth-epoch.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedUser, sha256 } from "./helpers/seed.ts";
import { generateTotpSecret, totpAt } from "../api/core/totp.ts";
import { sealTotpSecret } from "../api/core/totp-secret-box.ts";
import { setPassword, STAFF_PASSWORD_CODE, STAFF_PASSWORD_NEEDS_2FA } from "../api/core/set-password.ts";
import { applyUserBan } from "../api/bans.ts";
import { forumDb } from "../api/core/forum-db.ts";
import { ERROR_CODES } from "../api/core/error-codes.ts";

const PASSWORD = "correct horse battery";
const NEW_PASSWORD = "a brand new long password";

const epoch = (env: TestEnv, id: number) => Number(env.__sqlite.prepare("SELECT auth_epoch AS e FROM users WHERE id = ?").get(id)?.e);
const sessions = (env: TestEnv, id: number) => Number(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").get(id)?.n);
const passkeys = (env: TestEnv, id: number) => Number(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?").get(id)?.n);
const addPasskey = (env: TestEnv, id: number, cred: string) => env.__sqlite.prepare(
  "INSERT INTO passkeys (user_id, credential_id, public_key, name, created_at) VALUES (?, ?, 'pk', 'n', 1)",
).run(id, cred);

async function with2fa(env: TestEnv, id: number): Promise<string> {
  const secret = generateTotpSecret();
  env.__sqlite.prepare("UPDATE users SET totp_enabled = 1, totp_secret = ? WHERE id = ?").run(await sealTotpSecret(env, id, secret), id);
  return secret;
}

const changePassword = (env: TestEnv, session: ReturnType<typeof forgeSession>, extra: Record<string, unknown> = {}) =>
  call(env, "/api/me/password", { method: "PATCH", session, body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, ...extra } });

async function signIn(env: TestEnv, username: string, password: string) {
  return call(env, "/api/auth/login", { method: "POST", session: forgeSession(env.__sqlite, null), body: { username, password } });
}

test("migration 0170 adds users.auth_epoch, default 0", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "fresh" });
  assert.equal(epoch(env, id), 0);
});

test("settings change: ends every other forum session, keeps this one, bumps the epoch", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "changer", password: PASSWORD });
  const other = await seedUser(env.__sqlite, { username: "bystander", password: PASSWORD });
  const mine = forgeSession(env.__sqlite, id);
  forgeSession(env.__sqlite, id);
  forgeSession(env.__sqlite, id);
  forgeSession(env.__sqlite, other);
  addPasskey(env, id, "changer-1");
  const response = await changePassword(env, mine);
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(sessions(env, id), 1);
  const kept = env.__sqlite.prepare("SELECT token_hash FROM sessions WHERE user_id = ?").get(id)?.token_hash;
  assert.equal(kept, sha256(mine.cookie.split("=")[1] ?? ""));
  assert.equal(sessions(env, other), 1);
  assert.equal(epoch(env, id), 1);
  assert.equal(epoch(env, other), 0);
  assert.equal(passkeys(env, id), 0, "the settings change asks for passkeys to go");
  assert.equal((await signIn(env, "changer", NEW_PASSWORD)).status, 200);
});

test("email reset: ends every forum session, bumps the epoch, keeps passkeys", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "resetter", password: PASSWORD });
  forgeSession(env.__sqlite, id);
  forgeSession(env.__sqlite, id);
  addPasskey(env, id, "resetter-1");
  const token = "reset-token-for-tests-000000000000000000";
  env.__sqlite.prepare("INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES (?, ?, 'reset', ?, ?)")
    .run(sha256(token), id, now(), now() + 3600);
  const response = await call(env, "/api/auth/password/reset", {
    method: "POST", session: forgeSession(env.__sqlite, null), body: { token, password: NEW_PASSWORD },
  });
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(sessions(env, id), 0);
  assert.equal(epoch(env, id), 1);
  assert.equal(passkeys(env, id), 1);
});

test("setPassword: a refused write (ban guard) changes nothing, not even sessions or the epoch", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "guarded", password: PASSWORD });
  forgeSession(env.__sqlite, id);
  env.__sqlite.prepare("INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'x', ?)").run(id, now());
  const before = env.__sqlite.prepare("SELECT password_hash FROM users WHERE id = ?").get(id)?.password_hash;
  const { written } = await setPassword(env, { userId: id, password: NEW_PASSWORD, requireNotBanned: true });
  assert.equal(written, false);
  assert.equal(env.__sqlite.prepare("SELECT password_hash FROM users WHERE id = ?").get(id)?.password_hash, before);
  assert.equal(sessions(env, id), 1);
  assert.equal(epoch(env, id), 0);
});

for (const [stored, label] of [["admin", "owner"], ["moderator", "admin"]] as const) {
  test(`staff (${label}) without 2FA can't set a password and are told to turn 2FA on`, async () => {
    const env = makeEnv();
    const id = await seedUser(env.__sqlite, { username: "staff" + label, role: stored, password: PASSWORD });
    const response = await changePassword(env, forgeSession(env.__sqlite, id));
    assert.equal(response.status, 403);
    assert.equal((await response.json<{ error: string }>()).error, STAFF_PASSWORD_NEEDS_2FA);
    assert.equal((await signIn(env, "staff" + label, PASSWORD)).status, 200, "old password still works");
    assert.equal(epoch(env, id), 0);
  });

  test(`staff (${label}) with 2FA need a fresh code from the app`, async () => {
    const env = makeEnv();
    const id = await seedUser(env.__sqlite, { username: "staff" + label, role: stored, password: PASSWORD });
    const secret = await with2fa(env, id);
    const session = forgeSession(env.__sqlite, id);
    for (const totpCode of [undefined, "000000", "ABCDE-FGHIJ"]) {
      const refused = await changePassword(env, session, totpCode === undefined ? {} : { totpCode });
      assert.equal(refused.status, 403, String(totpCode));
      assert.equal((await refused.json<{ error: string }>()).error, STAFF_PASSWORD_CODE);
    }
    const code = await totpAt(secret, now());
    const ok = await changePassword(env, session, { totpCode: code });
    assert.equal(ok.status, 200, await ok.clone().text());
    assert.equal(epoch(env, id), 1);
  });
}

test("staff second proof also guards the email reset and the direct writer", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "ownerreset", role: "admin", password: PASSWORD });
  await assert.rejects(setPassword(env, { userId: id, password: NEW_PASSWORD }), { status: 403, message: STAFF_PASSWORD_NEEDS_2FA });
  const token = "reset-token-for-tests-111111111111111111";
  env.__sqlite.prepare("INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES (?, ?, 'reset', ?, ?)")
    .run(sha256(token), id, now(), now() + 3600);
  const response = await call(env, "/api/auth/password/reset", {
    method: "POST", session: forgeSession(env.__sqlite, null), body: { token, password: NEW_PASSWORD },
  });
  assert.equal(response.status, 403);
  assert.equal((await signIn(env, "ownerreset", PASSWORD)).status, 200);
});

test("a staff reset with a missing or wrong code keeps the link; the right code spends it once", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "modreset", role: "moderator", password: PASSWORD });
  const secret = await with2fa(env, id);
  const token = "reset-token-for-tests-222222222222222222";
  env.__sqlite.prepare("INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES (?, ?, 'reset', ?, ?)")
    .run(sha256(token), id, now(), now() + 3600);
  const links = () => env.__sqlite.prepare("SELECT COUNT(*) AS n FROM email_tokens WHERE user_id = ?").get(id)?.n;
  const reset = (extra: Record<string, unknown>) => call(env, "/api/auth/password/reset", {
    method: "POST", session: forgeSession(env.__sqlite, null), body: { token, password: NEW_PASSWORD, ...extra },
  });
  for (const extra of [{}, { totpCode: "000000" }]) {
    const refused = await reset(extra);
    assert.equal(refused.status, 403);
    assert.equal((await refused.json<{ code: string }>()).code, "staff_password_code");
    assert.equal(links(), 1, "the link is still good");
    assert.equal(epoch(env, id), 0);
  }
  const ok = await reset({ totpCode: await totpAt(secret, now()) });
  assert.equal(ok.status, 200, await ok.clone().text());
  assert.equal(links(), 0);
  assert.equal(epoch(env, id), 1);
  assert.equal((await reset({ totpCode: await totpAt(secret, now() + 30) })).status, 400, "the link is spent");
  assert.equal(epoch(env, id), 1);
});

test("staff reset codes ride the per-member code limit, whatever the address", async () => {
  const keys: string[] = [];
  const env = makeEnv({ TOTP_RATE_LIMITER: { limit: async ({ key }: { key: string }) => { keys.push(key); return { success: false }; } } });
  const id = await seedUser(env.__sqlite, { username: "limited", role: "moderator", password: PASSWORD });
  await with2fa(env, id);
  const token = "reset-token-for-tests-333333333333333333";
  env.__sqlite.prepare("INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES (?, ?, 'reset', ?, ?)")
    .run(sha256(token), id, now(), now() + 3600);
  for (const address of ["198.51.100.1", "203.0.113.9"]) {
    const response = await call(env, "/api/auth/password/reset", {
      method: "POST", session: forgeSession(env.__sqlite, null), headers: { "CF-Connecting-IP": address },
      body: { token, password: NEW_PASSWORD, totpCode: "123456" },
    });
    assert.equal(response.status, 429);
  }
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1], "one bucket per member, not per address");
});

test("members need no second proof; first-time setup creates the owner without one", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "plainmember", password: PASSWORD });
  assert.equal((await changePassword(env, forgeSession(env.__sqlite, id))).status, 200);
});

test("the staff refusals have stable error codes", () => {
  const values = Object.values(ERROR_CODES);
  assert.ok(values.includes(STAFF_PASSWORD_NEEDS_2FA));
  assert.ok(values.includes(STAFF_PASSWORD_CODE));
});

test("sign out everywhere bumps the epoch", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "leaver", password: PASSWORD });
  const session = forgeSession(env.__sqlite, id);
  forgeSession(env.__sqlite, id);
  const response = await call(env, "/api/me/sessions/sign-out-others", { method: "POST", session });
  assert.equal(response.status, 200);
  assert.equal(epoch(env, id), 1);
  assert.equal(sessions(env, id), 1);
});

test("a role change bumps the epoch", async () => {
  const env = makeEnv();
  const owner = await seedUser(env.__sqlite, { username: "theowner", role: "admin" });
  const id = await seedUser(env.__sqlite, { username: "promoted" });
  const session = forgeSession(env.__sqlite, owner);
  assert.equal((await call(env, `/api/admin/users/${id}/promote`, { method: "POST", session, body: {} })).status, 200);
  assert.equal(epoch(env, id), 1);
  assert.equal((await call(env, `/api/admin/users/${id}/demote`, { method: "POST", session, body: {} })).status, 200);
  assert.equal(epoch(env, id), 2);
  assert.equal(epoch(env, owner), 0);
});

test("a ban bumps the epoch", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "bannedone" });
  await applyUserBan(forumDb(env), { targetId: id, modId: null, reason: "test", expiresAt: null });
  assert.equal(epoch(env, id), 1);
});
