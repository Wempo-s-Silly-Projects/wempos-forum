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

// 2FA secrets at rest. A database export must never hand anyone a member's
// authenticator seed, so users.totp_secret and users.totp_pending_secret
// hold an AES-256-GCM box, not the base32 seed:
//
//   "tsb1." + base64url(iv[12] || ciphertext+tag)
//
// The key is HKDF-derived from PASSWORD_PEPPER (owner-held, never in the
// DB). The member id rides as additional data, so a box copied onto another
// row never opens. Opening fails closed: a tampered box, another pepper or a
// wrong id all read as "no secret", and the code check fails like a wrong code.
//
// Rows from before sealing hold the plain seed. They still verify, get sealed
// on first use (revealTotpSecret), and the daily cron seals dormant ones
// (sealLegacyTotpSecrets). Wempo Accounts reads the same column.
import { db } from "./db.js";
import { base64Url, fromBase64Url } from "./crypto.js";
import { isValidPasswordPepper } from "./passwords.js";

export const TOTP_BOX_PREFIX = "tsb1.";
export const TOTP_COLUMNS = Object.freeze(["totp_secret", "totp_pending_secret"]);
const KEY_INFO = "wempos-forum totp-secret v1";
const IV_BYTES = 12;
const SWEEP_LIMIT = 100;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function boxKey(env) {
  const pepper = env?.PASSWORD_PEPPER;
  if (!isValidPasswordPepper(pepper)) throw new Error("PASSWORD_PEPPER is missing, so 2FA secrets cannot be sealed or opened");
  const material = await crypto.subtle.importKey("raw", encoder.encode(pepper), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_INFO) },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

const boundTo = (userId) => encoder.encode("user:" + Number(userId));

function boxBytes(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    return fromBase64Url(text);
  } catch {
    return null;
  }
}

export const isSealedTotpSecret = (value) => typeof value === "string" && value.startsWith(TOTP_BOX_PREFIX);

export async function sealTotpSecret(env, userId, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: boundTo(userId) }, await boxKey(env), encoder.encode(secret),
  ));
  const out = new Uint8Array(IV_BYTES + sealed.length);
  out.set(iv);
  out.set(sealed, IV_BYTES);
  return TOTP_BOX_PREFIX + base64Url(out);
}

/** The base32 seed, or null when there's none or it won't open. A legacy plain value comes back as is. */
export async function openTotpSecret(env, userId, stored) {
  if (typeof stored !== "string" || stored === "") return null;
  if (!isSealedTotpSecret(stored)) return stored;
  const bytes = boxBytes(stored.slice(TOTP_BOX_PREFIX.length));
  if (!bytes || bytes.length <= IV_BYTES) return null;
  const key = await boxKey(env);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, IV_BYTES), additionalData: boundTo(userId) }, key, bytes.slice(IV_BYTES),
    );
    return decoder.decode(plain);
  } catch {
    return null;
  }
}

/**
 * Opens a column value for a verify step and seals a legacy plain value in
 * place (compare-and-set, so a concurrent change is never overwritten).
 * `stored` is what the row holds afterwards; guarded UPDATEs must match on it.
 */
export async function revealTotpSecret(env, userId, column, stored) {
  if (!TOTP_COLUMNS.includes(column)) throw new Error("not a 2FA secret column");
  const secret = await openTotpSecret(env, userId, stored);
  if (secret === null || isSealedTotpSecret(stored)) return { secret, stored };
  const box = await sealTotpSecret(env, userId, secret);
  try {
    const result = await db(env).prepare(`UPDATE users SET ${column} = ? WHERE id = ? AND ${column} = ?`).bind(box, userId, stored).run();
    return { secret, stored: Number(result.meta?.changes) === 1 ? box : stored };
  } catch (error) {
    // The verify still runs on the plain seed; the daily sweep retries the seal.
    console.error("could not seal a legacy 2FA secret:", error instanceof Error ? error.name : "unknown");
    return { secret, stored };
  }
}

/** Daily sweep: seals legacy plain secrets nobody has used since sealing began. */
export async function sealLegacyTotpSecrets(env) {
  const { results } = await db(env).prepare(
    "SELECT id, totp_secret, totp_pending_secret FROM users " +
      "WHERE (totp_secret IS NOT NULL AND totp_secret NOT LIKE 'tsb1.%') " +
      "OR (totp_pending_secret IS NOT NULL AND totp_pending_secret NOT LIKE 'tsb1.%') LIMIT ?",
  ).bind(SWEEP_LIMIT).all();
  let sealed = 0;
  for (const user of results || []) {
    for (const column of TOTP_COLUMNS) {
      const value = user[column];
      if (value === null || value === "" || isSealedTotpSecret(value)) continue;
      const { stored } = await revealTotpSecret(env, user.id, column, value);
      if (stored !== value) sealed++;
    }
  }
  return { sealed };
}
