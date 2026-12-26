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

// 2FA secrets at rest (2026-12-17). A database export must never hand anyone
// a member's authenticator seed, so users.totp_secret and
// users.totp_pending_secret hold an AES-256-GCM box, not the base32 seed:
//
//   "tsb1." + base64url(iv[12] || ciphertext+tag)
//
// The key is HKDF-derived from PASSWORD_PEPPER (owner-held, never in the DB),
// so no new secret is needed. The member id rides as additional data: a box
// copied onto another row never opens. Opening fails closed: a tampered box,
// another pepper or a wrong id all read as "no secret", so the code check
// fails exactly like a wrong code.
//
// Rows written before this change hold the plain seed. They still verify,
// get sealed on first use (revealTotpSecret), and the daily cron seals any
// dormant ones (sealLegacyTotpSecrets). The Wempo Accounts worker reads the
// same column and must learn openTotpSecret before this reaches prod.
import { wroteRow } from "./write-result.ts";
import { forumDb } from "./forum-db.ts";
import { isValidPasswordPepper } from "./passwords.ts";

export const TOTP_BOX_PREFIX = "tsb1.";
const KEY_INFO = "wempos-forum totp-secret v1";
const IV_BYTES = 12;
const SWEEP_LIMIT = 100;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

type PepperEnv = Pick<Env, "PASSWORD_PEPPER">;
type DbEnv = Pick<Env, "PASSWORD_PEPPER" | "FORUM_DB">;
export type TotpColumn = "totp_secret" | "totp_pending_secret";

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const value of bytes) binary += String.fromCharCode(value);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

async function boxKey(env: PepperEnv): Promise<CryptoKey> {
  const pepper = env && env.PASSWORD_PEPPER;
  if (!isValidPasswordPepper(pepper)) {
    throw new Error("PASSWORD_PEPPER is missing, so 2FA secrets cannot be sealed or opened");
  }
  const material = await crypto.subtle.importKey("raw", encoder.encode(pepper), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_INFO) },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

const boundTo = (userId: unknown) => encoder.encode("user:" + Number(userId));

export function isSealedTotpSecret(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(TOTP_BOX_PREFIX);
}

export async function sealTotpSecret(env: PepperEnv, userId: unknown, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: boundTo(userId) }, await boxKey(env), encoder.encode(secret),
  ));
  const out = new Uint8Array(IV_BYTES + sealed.length);
  out.set(iv);
  out.set(sealed, IV_BYTES);
  return TOTP_BOX_PREFIX + toBase64Url(out);
}

// Returns the base32 seed, or null for no/unopenable secret. A legacy plain
// value is returned as is.
export async function openTotpSecret(env: PepperEnv, userId: unknown, stored: unknown): Promise<string | null> {
  if (typeof stored !== "string" || stored === "") return null;
  if (!isSealedTotpSecret(stored)) return stored;
  const bytes = fromBase64Url(stored.slice(TOTP_BOX_PREFIX.length));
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

// Opens a column value for a verify step and seals a legacy plain value in
// place (compare-and-set, so a concurrent change is never overwritten).
// `stored` is what the row holds afterwards; guarded UPDATEs that match on
// the stored value must use it.
export async function revealTotpSecret(
  env: DbEnv, userId: unknown, column: TotpColumn, stored: unknown,
): Promise<{ secret: string | null; stored: unknown }> {
  const secret = await openTotpSecret(env, userId, stored);
  if (secret === null || isSealedTotpSecret(stored)) return { secret, stored };
  const box = await sealTotpSecret(env, userId, secret);
  try {
    const result = await forumDb(env).prepare(
      `UPDATE users SET ${column} = ? WHERE id = ? AND ${column} = ?`,
    ).bind(box, userId, stored).run();
    return { secret, stored: wroteRow(result) ? box : stored };
  } catch (error) {
    // The verify still runs on the plain seed; the daily sweep retries the seal.
    console.error("could not seal a legacy 2FA secret:", error instanceof Error ? error.name : "unknown");
    return { secret, stored };
  }
}

// Daily sweep: seals legacy plain secrets nobody has used since this change.
export async function sealLegacyTotpSecrets(env: DbEnv): Promise<{ sealed: number }> {
  const { results } = await forumDb(env).prepare(
    "SELECT id, totp_secret, totp_pending_secret FROM users " +
      "WHERE (totp_secret IS NOT NULL AND totp_secret NOT LIKE 'tsb1.%') " +
      "OR (totp_pending_secret IS NOT NULL AND totp_pending_secret NOT LIKE 'tsb1.%') LIMIT ?",
  ).bind(SWEEP_LIMIT).all<{ id: number; totp_secret: string | null; totp_pending_secret: string | null }>();
  let sealed = 0;
  for (const user of results || []) {
    for (const column of ["totp_secret", "totp_pending_secret"] as const) {
      const value = user[column];
      if (value === null || value === "" || isSealedTotpSecret(value)) continue;
      const { stored } = await revealTotpSecret(env, user.id, column, value);
      if (stored !== value) sealed++;
    }
  }
  return { sealed };
}
