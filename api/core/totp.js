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

// TOTP (RFC 6238): the primitives every 2FA path bottoms out on. SHA-1 is
// what every authenticator app expects and stays the default; a member can
// opt in to SHA-256 (RFC 6238's HMAC-SHA-256 mode). There are no recovery
// codes or email fallback, which is why turning 2FA on needs a real code.
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32 without padding (TOTP secrets are always shared bare). */
export function base32Encode(bytes) {
  let output = "";
  let bits = 0;
  let buffer = 0;
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += BASE32_ALPHABET[(buffer >>> bits) & 31];
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
  return output;
}

// Unpadded lengths only: a length mod 8 of 1, 3 or 6 leaves bits that can't
// exist in unpadded input.
const DANGLING_LENGTHS = new Set([1, 3, 6]);

export function base32Decode(text) {
  if (typeof text !== "string" || text.length === 0 || /[^A-Z2-7]/i.test(text) || DANGLING_LENGTHS.has(text.length % 8)) {
    throw new Error("invalid base32");
  }
  let bits = 0;
  let buffer = 0;
  const bytes = [];
  for (const char of text.toUpperCase()) {
    buffer = ((buffer << 5) | BASE32_ALPHABET.indexOf(char)) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >>> bits) & 255);
    }
  }
  // Non-zero leftover bits mean a truncated secret: refuse it.
  if (bits > 0 && (buffer << (8 - bits)) & 255) throw new Error("invalid base32");
  return new Uint8Array(bytes);
}

export const TOTP_STEP = 30;
export const TOTP_DIGITS = 6;
export const TOTP_DEFAULT_ALGORITHM = "SHA1";
const TOTP_HASHES = Object.freeze({ SHA1: "SHA-1", SHA256: "SHA-256" });

/**
 * Exactly "SHA256" opts in; anything else (null, a missing row, junk) is
 * SHA1, so an unknown value never moves a member off the algorithm their
 * authenticator already uses.
 */
export const normalizeTotpAlgorithm = (value) => (value === "SHA256" ? "SHA256" : TOTP_DEFAULT_ALGORITHM);

/** 160 bits, RFC 4226's default secret size. */
export const generateTotpSecret = () => base32Encode(crypto.getRandomValues(new Uint8Array(20)));

/** HOTP at a counter (RFC 4226 dynamic truncation). digits 8 fits the RFC test vectors. */
export async function hotpAt(keyBytes, counter, digits = TOTP_DIGITS, algorithm = TOTP_DEFAULT_ALGORITHM) {
  const hash = TOTP_HASHES[normalizeTotpAlgorithm(algorithm)];
  const key = await crypto.subtle.importKey("raw", new Uint8Array(keyBytes), { name: "HMAC", hash }, false, ["sign"]);
  const claim = new Uint8Array(8);
  let rest = counter;
  for (let i = 7; i >= 0; i--) {
    claim[i] = rest & 255;
    rest = Math.floor(rest / 256);
  }
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, claim));
  const offset = digest[digest.length - 1] & 15;
  const value = ((digest[offset] & 127) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return (value % 10 ** digits).toString().padStart(digits, "0");
}

/** The code a secret shows at `time` (seconds since epoch). */
export const totpAt = (base32Secret, time, digits = TOTP_DIGITS, algorithm = TOTP_DEFAULT_ALGORITHM) =>
  hotpAt(base32Decode(base32Secret), Math.floor(time / TOTP_STEP), digits, algorithm);

/**
 * Checks a code over a ±1 step window (clock drift on either side never
 * locks anyone out) and returns the matched step counter or null, so the
 * caller can spend each step exactly once. Each candidate compares in
 * constant time.
 */
export async function totpMatchStep(base32Secret, code, time, algorithm = TOTP_DEFAULT_ALGORITHM) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const keyBytes = base32Decode(base32Secret);
  const counter = Math.floor(time / TOTP_STEP);
  for (const drift of [-1, 0, 1]) {
    const candidate = await hotpAt(keyBytes, counter + drift, TOTP_DIGITS, algorithm);
    let difference = 0;
    for (let i = 0; i < TOTP_DIGITS; i++) difference |= candidate.charCodeAt(i) ^ code.charCodeAt(i);
    if (difference === 0) return counter + drift;
  }
  return null;
}

export const verifyTotpCode = async (base32Secret, code, time, algorithm = TOTP_DEFAULT_ALGORITHM) =>
  (await totpMatchStep(base32Secret, code, time, algorithm)) !== null;

/** The provisioning URI apps scan. Encoding keeps colons from splitting the label. */
export function otpauthUri(base32Secret, issuer, accountName, algorithm = TOTP_DEFAULT_ALGORITHM) {
  const encode = (value) => encodeURIComponent(value ?? "");
  return `otpauth://totp/${encode(issuer)}:${encode(accountName)}?secret=${base32Secret}&issuer=${encode(issuer)}` +
    `&algorithm=${normalizeTotpAlgorithm(algorithm)}&digits=${TOTP_DIGITS}&period=${TOTP_STEP}`;
}
