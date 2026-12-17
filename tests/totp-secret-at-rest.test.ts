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

// 2FA secrets at rest (2026-12-17): totp_secret / totp_pending_secret are
// AES-GCM sealed under a PASSWORD_PEPPER-derived key, bound to the member id.
// Legacy plain rows keep working, upgrade on first use, and the daily sweep
// seals dormant ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedUser, sha256, type ForgedSession } from "./helpers/seed.ts";
import { generateTotpSecret, totpAt } from "../api/core/totp.ts";
import {
  TOTP_BOX_PREFIX, openTotpSecret, sealLegacyTotpSecrets, sealTotpSecret,
} from "../api/core/totp-secret-box.ts";
import { issueTotpChallenge } from "../api/twofa.ts";
import worker from "../worker.ts";

const PASSWORD = "correct horse battery";
type TotpRow = { totp_enabled: number; totp_secret: string; totp_pending_secret: string | null };
const post = (env: TestEnv, path: string, session: ForgedSession, body: unknown) =>
  call(env, path, { method: "POST", session, body });
const row = (env: TestEnv, id: number) =>
  env.__sqlite.prepare("SELECT totp_enabled, totp_secret, totp_pending_secret FROM users WHERE id = ?")
    .get(id) as TotpRow;

async function member(env: TestEnv, name = "alice") {
  const id = await seedUser(env.__sqlite, { username: name, password: PASSWORD });
  return { id, session: forgeSession(env.__sqlite, id) };
}

async function loginStep(env: TestEnv, userId: number, code: string) {
  const guestToken = "g".repeat(44);
  env.__sqlite.prepare(
    "INSERT OR IGNORE INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, NULL, ?, ?, ?)",
  ).run(sha256(guestToken), "guestcsrf", now(), now() + 3600);
  const challenge = await issueTotpChallenge(env.FORUM_DB, userId);
  return post(env, "/api/auth/totp", { cookie: "__Host-wempo_session=" + guestToken, csrf: "guestcsrf" },
    { challenge, code });
}

test("seal/open round-trips, is randomised, and is bound to the member id", async () => {
  const env = makeEnv();
  const secret = generateTotpSecret();
  const a = await sealTotpSecret(env, 7, secret);
  const b = await sealTotpSecret(env, 7, secret);
  assert.ok(a.startsWith(TOTP_BOX_PREFIX));
  assert.notEqual(a, b, "fresh IV every seal");
  assert.ok(!a.includes(secret));
  assert.equal(await openTotpSecret(env, 7, a), secret);
  assert.equal(await openTotpSecret(env, 8, a), null, "another member's box never opens");
});

test("a tampered box or a different pepper opens to null; a legacy plain value passes through", async () => {
  const env = makeEnv();
  const secret = generateTotpSecret();
  const box = await sealTotpSecret(env, 1, secret);
  const flipped = box.slice(0, -2) + (box.endsWith("A") ? "BB" : "AA");
  assert.equal(await openTotpSecret(env, 1, flipped), null);
  assert.equal(await openTotpSecret(env, 1, TOTP_BOX_PREFIX + "!!"), null);
  const other = makeEnv({ PASSWORD_PEPPER: "another-pepper-0123456789abcdef0123456789ab" });
  assert.equal(await openTotpSecret(other, 1, box), null);
  assert.equal(await openTotpSecret(env, 1, secret), secret);
  assert.equal(await openTotpSecret(env, 1, null), null);
});

test("sealing fails closed without a valid pepper", async () => {
  const env = makeEnv({ PASSWORD_PEPPER: "" });
  await assert.rejects(() => sealTotpSecret(env, 1, generateTotpSecret()));
});

test("enrollment stores only sealed secrets, and the sealed secret signs in", async () => {
  const env = makeEnv();
  const alice = await member(env);
  const setup = await (await post(env, "/api/me/totp/setup", alice.session, { currentPassword: PASSWORD })).json() as
    { secret: string };
  const pending = String(row(env, alice.id).totp_pending_secret);
  assert.ok(pending.startsWith(TOTP_BOX_PREFIX));
  assert.ok(!pending.includes(setup.secret));
  const at = now();
  const confirm = await post(env, "/api/me/totp/confirm", alice.session, { code: await totpAt(setup.secret, at - 30, 6) });
  assert.equal(confirm.status, 200);
  const live = row(env, alice.id);
  assert.equal(live.totp_enabled, 1);
  assert.ok(live.totp_secret.startsWith(TOTP_BOX_PREFIX));
  assert.equal(live.totp_pending_secret, null);
  assert.equal((await loginStep(env, alice.id, await totpAt(setup.secret, at, 6))).status, 200);
});

test("a legacy plain secret still signs in and is sealed on that first use", async () => {
  const env = makeEnv();
  const alice = await member(env);
  const secret = generateTotpSecret();
  env.__sqlite.prepare("UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE id = ?").run(secret, alice.id);
  assert.equal((await loginStep(env, alice.id, await totpAt(secret, now(), 6))).status, 200);
  const stored = row(env, alice.id).totp_secret;
  assert.ok(stored.startsWith(TOTP_BOX_PREFIX));
  assert.equal(await openTotpSecret(env, alice.id, stored), secret);
});

test("a legacy plain pending secret still confirms, and the live secret ends up sealed", async () => {
  const env = makeEnv();
  const alice = await member(env);
  const secret = generateTotpSecret();
  env.__sqlite.prepare("UPDATE users SET totp_pending_secret = ? WHERE id = ?").run(secret, alice.id);
  const res = await post(env, "/api/me/totp/confirm", alice.session, { code: await totpAt(secret, now(), 6) });
  assert.equal(res.status, 200);
  const live = row(env, alice.id);
  assert.equal(live.totp_enabled, 1);
  assert.ok(live.totp_secret.startsWith(TOTP_BOX_PREFIX));
  assert.equal(await openTotpSecret(env, alice.id, live.totp_secret), secret);
});

test("a box copied onto another member does not verify their codes", async () => {
  const env = makeEnv();
  const alice = await member(env, "alice");
  const bob = await member(env, "bob");
  const secret = generateTotpSecret();
  const aliceBox = await sealTotpSecret(env, alice.id, secret);
  env.__sqlite.prepare("UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE id = ?").run(aliceBox, bob.id);
  assert.equal((await loginStep(env, bob.id, await totpAt(secret, now(), 6))).status, 401);
});

test("the sweep seals every legacy plain secret, leaves boxes alone, and is idempotent", async () => {
  const env = makeEnv();
  const alice = await member(env, "alice");
  const bob = await member(env, "bob");
  const carol = await member(env, "carol");
  const s1 = generateTotpSecret();
  const s2 = generateTotpSecret();
  const carolBox = await sealTotpSecret(env, carol.id, generateTotpSecret());
  env.__sqlite.prepare("UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE id = ?").run(s1, alice.id);
  env.__sqlite.prepare("UPDATE users SET totp_pending_secret = ? WHERE id = ?").run(s2, bob.id);
  env.__sqlite.prepare("UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE id = ?").run(carolBox, carol.id);
  assert.deepEqual(await sealLegacyTotpSecrets(env), { sealed: 2 });
  assert.equal(await openTotpSecret(env, alice.id, row(env, alice.id).totp_secret), s1);
  assert.equal(await openTotpSecret(env, bob.id, row(env, bob.id).totp_pending_secret), s2);
  assert.equal(row(env, carol.id).totp_secret, carolBox);
  assert.deepEqual(await sealLegacyTotpSecrets(env), { sealed: 0 });
});

test("the daily cron runs the sweep; the minute tick does not", async () => {
  const env = makeEnv();
  const alice = await member(env);
  const secret = generateTotpSecret();
  env.__sqlite.prepare("UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE id = ?").run(secret, alice.id);
  await worker.scheduled({ cron: "* * * * *" } as ScheduledController, env);
  assert.equal(row(env, alice.id).totp_secret, secret);
  await worker.scheduled({ cron: "17 3 * * *" } as ScheduledController, env);
  assert.ok(row(env, alice.id).totp_secret.startsWith(TOTP_BOX_PREFIX));
  assert.equal(await openTotpSecret(env, alice.id, row(env, alice.id).totp_secret), secret);
});
