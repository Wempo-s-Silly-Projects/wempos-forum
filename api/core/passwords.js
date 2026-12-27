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

// Password hashing: HMAC-SHA-256 with PASSWORD_PEPPER, then PBKDF2-SHA-256 at
// the Workers Web Crypto ceiling. Plaintext passwords are never stored and the
// pepper never leaves this derivation.
import { equalConstantTime, fromHex, hex } from "./crypto.js";
import { wroteRow } from "./db.js";
import { HttpError } from "./errors.js";

/** Workers' Web Crypto refuses PBKDF2 above 100,000 iterations. */
export const PBKDF2_ITERATIONS = 100000;
const encoder = new TextEncoder();

// A malformed stored row (corrupt salt or hash, a legacy NULL) verifies as
// false and never throws: one bad row is a failed sign-in, not a 500.
const SALT_BYTES = 16;
const HASH_BITS = 256;
const SALT_PATTERN = new RegExp(`^[0-9a-fA-F]{${SALT_BYTES * 2}}$`);
const HASH_PATTERN = new RegExp(`^[0-9a-fA-F]{${HASH_BITS / 4}}$`);

export const isValidPassword = (value) => typeof value === "string" && value.length >= 12 && value.length <= 128;
export const isValidPasswordPepper = (value) => typeof value === "string" && value.length >= 32 && value.length <= 256;

// Whoever types the setup secret first owns the forum, so one that anybody
// would try isn't enough: a few characters, a word over and over (with a
// counter in it or not), or walking along the alphabet, the numbers or a
// keyboard ("12345...", "abcde...", "qwerty...", "1qaz2wsx...").
const MIN_SECRET_VARIETY = 8;
const MIN_REPEATING_LETTERS = 16;
// A random secret stays under 0.65, an easy one gets 0.86 or more.
const MAX_WALKED_SHARE = 0.7;
const KEYBOARD_WALKS = "qwertyuiopasdfghjklzxcvbnm 1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik9ol0p";

// The shift where text first lines up with itself is its repeating part.
const repeats = (text) =>
  Array.from({ length: Math.floor(text.length / 2) }, (_, index) => index + 1).some((shift) => text.startsWith(text.slice(shift)));

const isOneStep = (a, b) =>
  Math.abs(a.codePointAt(0) - b.codePointAt(0)) <= 1 || KEYBOARD_WALKS.includes(a + b) || KEYBOARD_WALKS.includes(b + a);

/** How many characters are one step from the one `apart` places before (2 finds two walks woven together). */
function stepsWalked(text, apart) {
  const characters = [...text];
  return characters.slice(apart).filter((character, index) => isOneStep(characters[index], character)).length;
}

function isEasyToGuess(value) {
  const secret = value.toLowerCase();
  if (new Set(secret).size < MIN_SECRET_VARIETY || repeats(secret)) return true;
  const letters = secret.replace(/\d+/g, "");
  if (letters.length >= MIN_REPEATING_LETTERS && repeats(letters)) return true;
  return Math.max(stepsWalked(secret, 1), stepsWalked(secret, 2)) > secret.length * MAX_WALKED_SHARE;
}

export const isValidSetupSecret = (value) =>
  typeof value === "string" && value.length >= 32 && value.length <= 4096 && !isEasyToGuess(value);

async function derivePassword(password, saltHex, pepper) {
  if (!isValidPasswordPepper(pepper)) {
    throw new HttpError(503, "password security is not configured. set PASSWORD_PEPPER in the server's settings (Cloudflare: wrangler secret put; your own server: it's made at install).");
  }
  const pepperKey = await crypto.subtle.importKey("raw", encoder.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const peppered = await crypto.subtle.sign("HMAC", pepperKey, encoder.encode(password));
  const key = await crypto.subtle.importKey("raw", peppered, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: fromHex(saltHex), iterations: PBKDF2_ITERATIONS, hash: "SHA-256" }, key, HASH_BITS,
  );
  return hex(new Uint8Array(bits));
}

// Hash versions (migration 0130): users.password_version names the scheme
// that made a row's hash, so the algorithm can change without a flag day.
// Older rows are re-hashed on their next good sign-in. Rows from before 0130
// and Wempo Accounts' placeholder rows read as 1.
//   1 = HMAC-SHA-256 pepper, then PBKDF2-SHA-256 at PBKDF2_ITERATIONS
// To add a version: add its deriver here, then bump PASSWORD_HASH_VERSION.
const PASSWORD_DERIVERS = Object.freeze({ 1: derivePassword });
export const PASSWORD_HASH_VERSION = 1;

/** NULL, missing or junk versions fold to 1, the only scheme before the column. */
export function normalizePasswordVersion(version) {
  const value = Number(version ?? 1);
  return Number.isInteger(value) && value >= 1 ? value : 1;
}

export const passwordNeedsRehash = (version) => normalizePasswordVersion(version) !== PASSWORD_HASH_VERSION;

/** { salt, hash, version } for a new password. */
export async function hashPassword(password, pepper) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(SALT_BYTES)));
  return { salt, hash: await PASSWORD_DERIVERS[PASSWORD_HASH_VERSION](password, salt, pepper), version: PASSWORD_HASH_VERSION };
}

const isHex = (pattern, value) => typeof value === "string" && pattern.test(value);

export async function verifyPassword(password, salt, expectedHash, pepper, version = 1) {
  if (!isHex(SALT_PATTERN, salt) || !isHex(HASH_PATTERN, expectedHash)) {
    // As much work as a real check. A fast "no" would tell a stranger which
    // names are imported members who haven't claimed their account.
    await derivePassword(password, "0".repeat(SALT_BYTES * 2), pepper);
    return false;
  }
  // A version this build doesn't know (written by a newer deploy that was
  // rolled back) fails closed instead of guessing.
  const derive = PASSWORD_DERIVERS[normalizePasswordVersion(version)];
  if (!derive) return false;
  return equalConstantTime(await derive(password, salt, pepper), expectedHash);
}

/**
 * Re-hashes a verified password at the current version. Guarded on the old
 * salt and hash, so a password change racing this write always wins. Returns
 * the hash that is stored now, or null when the change won.
 */
export async function rehashPasswordRow(db, row, password, pepper) {
  const next = await hashPassword(password, pepper);
  const result = await db.prepare(
    "UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE id = ? AND password_salt = ? AND password_hash = ?",
  ).bind(next.salt, next.hash, next.version, Number(row.id), row.password_salt, row.password_hash).run();
  return wroteRow(result) ? next.hash : null;
}

/**
 * Call ONLY after verifyPassword said yes for this exact row. Never throws:
 * a failed upgrade must not block the sign-in; the next one retries. Returns
 * the stored hash this password goes with.
 */
export async function upgradeStalePasswordHash(db, row, password, pepper) {
  if (!passwordNeedsRehash(row.password_version)) return row.password_hash;
  try {
    return (await rehashPasswordRow(db, row, password, pepper)) ?? row.password_hash;
  } catch (error) {
    console.error("password hash upgrade failed", error instanceof Error ? error.message : String(error));
    return row.password_hash;
  }
}
