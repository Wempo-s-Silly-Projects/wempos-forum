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
import { hashPassword, normalizePasswordVersion, upgradeStalePasswordHash, verifyPassword } from "../api/core/passwords.js";
import { assertPasswordPolicy } from "../api/core/password-policy.js";
import { base32Decode, base32Encode, hotpAt, otpauthUri, totpMatchStep } from "../api/core/totp.js";
import { openTotpSecret, sealLegacyTotpSecrets, sealTotpSecret } from "../api/core/totp-secret-box.js";
import { isRefusedChar, normalizeBodyText } from "../api/core/text.js";
import { HttpError } from "../api/core/errors.js";
import { testEnv } from "./helpers/d1.js";
import { forgetOwnerConfig } from "../api/core/owner-config.js";

const PEPPER = "p".repeat(40);
const NOW = Math.floor(Date.now() / 1000);

test("passwords verify, refuse junk rows and unknown versions", async () => {
  const { salt, hash, version } = await hashPassword("correct horse battery", PEPPER);
  assert.equal(version, 1);
  assert.equal(await verifyPassword("correct horse battery", salt, hash, PEPPER), true);
  assert.equal(await verifyPassword("wrong horse battery!", salt, hash, PEPPER), false);
  assert.equal(await verifyPassword("correct horse battery", salt, hash, "q".repeat(40)), false);
  assert.equal(await verifyPassword("correct horse battery", null, hash, PEPPER), false);
  assert.equal(await verifyPassword("correct horse battery", salt, "zz", PEPPER), false);
  assert.equal(await verifyPassword("correct horse battery", salt, hash, PEPPER, 2), false);
  assert.equal(normalizePasswordVersion(null), 1);
  assert.equal(normalizePasswordVersion("junk"), 1);
  await assert.rejects(hashPassword("correct horse battery", "short"), (e) => e instanceof HttpError && e.status === 503);
});

test("a current-version row is not re-hashed", async () => {
  assert.equal(await upgradeStalePasswordHash(null, { password_version: 1, password_hash: "stored" }, "x", PEPPER), "stored");
});

test("password policy reads the stricter settings", async () => {
  const env = testEnv();
  env.FORUM_DB.migrate();
  await assertPasswordPolicy(env, null, "twelve chars");
  env.FORUM_DB.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.password_unique_characters', '5', ?)").bind(NOW).runSync();
  forgetOwnerConfig();
  await assert.rejects(assertPasswordPolicy(env, null, "aaaaaaaaaaaaab"), HttpError);
  await assertPasswordPolicy(env, null, "abcdefghijkl");
});

test("TOTP matches the RFC 6238 SHA-1 and SHA-256 vectors", async () => {
  const sha1 = new TextEncoder().encode("12345678901234567890");
  const sha256 = new TextEncoder().encode("12345678901234567890123456789012");
  assert.equal(await hotpAt(sha1, Math.floor(59 / 30), 8), "94287082");
  assert.equal(await hotpAt(sha256, Math.floor(59 / 30), 8, "SHA256"), "46119246");
  assert.equal(await hotpAt(sha1, Math.floor(1111111109 / 30), 8), "07081804");
});

test("base32 round-trips and refuses dangling lengths", async () => {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
  assert.throws(() => base32Decode("A"));
  assert.throws(() => base32Decode("AB!D"));
  const secret = base32Encode(bytes);
  const now = 1_700_000_000;
  const code = await hotpAt(bytes, Math.floor(now / 30) + 1);
  assert.equal(await totpMatchStep(secret, code, now), Math.floor(now / 30) + 1);
  assert.equal(await totpMatchStep(secret, "12345", now), null);
  assert.match(otpauthUri(secret, "Wempo's Forum", "ann"), /^otpauth:\/\/totp\/Wempo's%20Forum:ann\?secret=/);
});

test("sealed 2FA secrets open only for their member and pepper", async () => {
  const env = { PASSWORD_PEPPER: PEPPER };
  const box = await sealTotpSecret(env, 5, "JBSWY3DPEHPK3PXP");
  assert.ok(box.startsWith("tsb1."));
  assert.equal(await openTotpSecret(env, 5, box), "JBSWY3DPEHPK3PXP");
  assert.equal(await openTotpSecret(env, 6, box), null);
  assert.equal(await openTotpSecret({ PASSWORD_PEPPER: "q".repeat(40) }, 5, box), null);
  assert.equal(await openTotpSecret(env, 5, "tsb1.!!!"), null);
  assert.equal(await openTotpSecret(env, 5, "PLAINSEED"), "PLAINSEED");
});

test("the sweep seals legacy plain secrets in place", async () => {
  const env = testEnv({ PASSWORD_PEPPER: PEPPER });
  env.FORUM_DB.migrate();
  env.FORUM_DB.prepare("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, totp_secret) VALUES (1, 'ann', 'ann', 's', 'h', ?, 'JBSWY3DPEHPK3PXP')").bind(NOW).runSync();
  assert.deepEqual(await sealLegacyTotpSecrets(env), { sealed: 1 });
  const row = await env.FORUM_DB.prepare("SELECT totp_secret FROM users WHERE id = 1").first();
  assert.equal(await openTotpSecret(env, 1, row.totp_secret), "JBSWY3DPEHPK3PXP");
});

test("text helpers drop a BOM, fold line breaks and refuse controls", () => {
  assert.equal(normalizeBodyText("\uFEFFa\r\nb\rc"), "a\nb\nc");
  assert.equal(normalizeBodyText(5), 5);
  assert.equal(isRefusedChar(0x202e), true);
  assert.equal(isRefusedChar(0x200e), false);
});
