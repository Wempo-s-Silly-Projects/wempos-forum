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

// v4.0 core leaf: password hashing and credential-length validation — the
// HMAC-peppered PBKDF2 pipeline, one iteration count per hash version
// (PBKDF2_ITERATIONS / PBKDF2_ITERATIONS_V2 in constants.ts). Plaintext passwords are
// never persisted; the pepper never leaves this derivation path.
import { wroteRow } from "./write-result.ts";
import { PBKDF2_ITERATIONS, PBKDF2_ITERATIONS_V2 } from "../../constants.ts";
import { equalConstantTime, fromHex, hex } from "./crypto.ts";
import type { ForumDb } from "./forum-db.ts";
import { HttpError } from "./http.ts";

const encoder = new TextEncoder();

// Stored credential shapes (restored after the conciseness pass): a malformed
// row (corrupted salt/hash, a legacy NULL, binary bytes) must verify as
// FALSE — never throw, so one bad row is a failed login, not a server error.
const SALT_BYTES = 16;
const SALT_HEX_LENGTH = SALT_BYTES * 2;
const HASH_BYTES = 32;
const HASH_HEX_LENGTH = HASH_BYTES * 2;

function isValidSaltHex(saltHex: unknown): saltHex is string {
  return (
    typeof saltHex === "string" &&
    saltHex.length === SALT_HEX_LENGTH &&
    /^[0-9a-fA-F]+$/.test(saltHex)
  );
}

function isValidHashHex(hashHex: unknown): hashHex is string {
  return (
    typeof hashHex === "string" &&
    hashHex.length === HASH_HEX_LENGTH &&
    /^[0-9a-fA-F]+$/.test(hashHex)
  );
}

export function isValidPassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= 12 && value.length <= 128;
}

export function isValidPasswordPepper(value: unknown): value is string {
  return typeof value === "string" && value.length >= 32 && value.length <= 256;
}

// Whoever types it first owns the forum, so a code anybody would try won't do:
// a few characters or a word over and over (numbered or not), counting
// ("1234…", "1a2b…") or sliding along the keyboard.
const MIN_SETUP_SECRET_VARIETY = 8;
const MIN_REPEATED_LETTERS = 16;
// Easy codes score 0.86 or more; none of 9 million random ones passed 0.65.
const MAX_NEIGHBOUR_SHARE = 0.7;
// Rows, then columns.
const KEYBOARD = "qwertyuiopasdfghjklzxcvbnm 1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik9ol0p";

function repeatsItself(value: string): boolean {
  for (let period = 1; period <= value.length / 2; period += 1) {
    if (value.startsWith(value.slice(period))) return true;
  }
  return false;
}

const areNeighbours = (a: string, b: string): boolean =>
  Math.abs((a.codePointAt(0) ?? 0) - (b.codePointAt(0) ?? 0)) <= 1 || KEYBOARD.includes(a + b) || KEYBOARD.includes(b + a);

// How many characters are next to the one `gap` places earlier.
function followOns(value: string, gap: number): number {
  const chars = [...value];
  return chars.slice(gap).filter((char, at) => areNeighbours(chars[at] ?? "", char)).length;
}

function isEasyToGuess(value: string): boolean {
  const lower = value.toLowerCase();
  if (new Set(lower).size < MIN_SETUP_SECRET_VARIETY) return true;
  const letters = lower.replace(/\d+/g, "");
  if (repeatsItself(lower) || (letters.length >= MIN_REPEATED_LETTERS && repeatsItself(letters))) return true;
  return Math.max(followOns(lower, 1), followOns(lower, 2)) > lower.length * MAX_NEIGHBOUR_SHARE;
}

export function isValidSetupSecret(value: unknown): value is string {
  return typeof value === "string" && value.length >= 32 && value.length <= 4096 && !isEasyToGuess(value);
}

// HMAC-SHA-256 with the pepper, then PBKDF2-SHA-256 over the result. Every
// version so far is this pipeline at a different iteration count.
async function derivePepperedPbkdf2(
  password: string, saltHex: string, pepper: unknown, iterations: number,
): Promise<string> {
  if (!isValidPasswordPepper(pepper)) {
    throw new HttpError(503, "password security is not configured. set PASSWORD_PEPPER in the server's settings (Cloudflare: wrangler secret put; your own server: it's made at install).");
  }

  const pepperKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const pepperedPassword = await crypto.subtle.sign(
    "HMAC",
    pepperKey,
    encoder.encode(password),
  );
  const key = await crypto.subtle.importKey(
    "raw",
    pepperedPassword,
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: fromHex(saltHex), iterations, hash: "SHA-256" },
    key,
    256,
  );
  return hex(new Uint8Array(bits));
}

// Password-hash versions (2026-12-20, migration 0130). users.password_version
// says which derivation made a row's hash, so the algorithm can change later
// without a flag day: new hashes carry PASSWORD_HASH_VERSION, a sign-in with
// an older version re-hashes the (just verified) password at the current one.
// Rows from before 0130, and Wempo Accounts' placeholder rows, read as 1.
//   1 = HMAC-SHA-256 pepper, then PBKDF2-SHA-256 at PBKDF2_ITERATIONS (100,000)
//   2 = the same pipeline at PBKDF2_ITERATIONS_V2 (30,000), sized for the
//       Workers Free 10 ms CPU limit. The pepper lives only in the Worker's
//       secrets, so a leaked users table alone can't be guessed against; the
//       iteration count is the second wall, for when the pepper leaks too.
// To add a version: add its deriver below, then bump PASSWORD_HASH_VERSION.
type PasswordDeriver = (password: string, saltHex: string, pepper: unknown) => Promise<string>;
const PASSWORD_DERIVERS: Readonly<Record<number, PasswordDeriver>> = {
  1: (password, saltHex, pepper) => derivePepperedPbkdf2(password, saltHex, pepper, PBKDF2_ITERATIONS),
  2: (password, saltHex, pepper) => derivePepperedPbkdf2(password, saltHex, pepper, PBKDF2_ITERATIONS_V2),
};
export const PASSWORD_HASH_VERSION = 2;

// NULL, missing or junk version values fold to 1, the only scheme that ever
// existed before the column did.
export function normalizePasswordVersion(version: unknown): number {
  const value = Number(version ?? 1);
  return Number.isInteger(value) && value >= 1 ? value : 1;
}

export function passwordNeedsRehash(version: unknown): boolean {
  return normalizePasswordVersion(version) !== PASSWORD_HASH_VERSION;
}

export async function hashPassword(
  password: string, pepper: unknown,
): Promise<{ salt: string; hash: string; version: number }> {
  const saltHex = hex(crypto.getRandomValues(new Uint8Array(16)));
  const derive = PASSWORD_DERIVERS[PASSWORD_HASH_VERSION] as PasswordDeriver;
  return { salt: saltHex, hash: await derive(password, saltHex, pepper), version: PASSWORD_HASH_VERSION };
}

export async function verifyPassword(
  password: string, salt: unknown, expectedHash: unknown, pepper: unknown, version: unknown = 1,
): Promise<boolean> {
  // Malformed stored values (and non-hex junk) answer invalid instead of
  // throwing — the login route's 401 copy is the correct UX for a bad row.
  if (!isValidSaltHex(salt) || !isValidHashHex(expectedHash)) return false;
  // A version this build doesn't know (a row written by a newer deploy that
  // was rolled back) fails closed instead of guessing a scheme.
  const derive = PASSWORD_DERIVERS[normalizePasswordVersion(version)];
  if (!derive) return false;
  return equalConstantTime(await derive(password, salt, pepper), expectedHash);
}

// Re-hashes a verified password at PASSWORD_HASH_VERSION. The UPDATE is
// guarded on the row's old salt and hash, so a password change racing this
// write always wins. Returns whether the row was rewritten.
export async function rehashPasswordRow(
  db: ForumDb, row: Readonly<Record<string, unknown>>, password: string, pepper: unknown,
): Promise<boolean> {
  const next = await hashPassword(password, pepper);
  const result = await db.prepare(
    "UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? " +
      "WHERE id = ? AND password_salt = ? AND password_hash = ?",
  ).bind(next.salt, next.hash, next.version, Number(row.id), row.password_salt, row.password_hash).run();
  return wroteRow(result);
}

// Call ONLY after verifyPassword said yes for this exact row. Upgrades the
// hash when the row's version is older than PASSWORD_HASH_VERSION. Never
// throws: a failed upgrade must not block the sign-in; the next one retries.
export async function upgradeStalePasswordHash(
  db: ForumDb, row: Readonly<Record<string, unknown>>, password: string, pepper: unknown,
): Promise<boolean> {
  if (!passwordNeedsRehash(row.password_version)) return false;
  try {
    return await rehashPasswordRow(db, row, password, pepper);
  } catch (error) {
    console.error("password hash upgrade failed", error instanceof Error ? error.message : String(error));
    return false;
  }
}
