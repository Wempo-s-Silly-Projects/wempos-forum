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

// Parents' addresses are never in the database as plain text, so a database
// export can't hand anyone a list of them. The columns hold an AES-256-GCM box:
//
//   "peb1." + base64url(iv[12] || ciphertext+tag)
//
// The key comes from PASSWORD_PEPPER with its own HKDF label, so it's never the
// key of the 2FA boxes (core/totp-secret-box.js). The row a box was made for is
// part of the seal: copied onto another row it won't open. A box that won't
// open reads as null. The address is never logged.
import { base64Url, fromBase64Url } from "../core/crypto.js";
import { isValidPasswordPepper } from "../core/passwords.js";

const PREFIX = "peb1.";
const KEY_LABEL = "wempos-forum parent-email v1";
const IV_BYTES = 12;
const encoder = new TextEncoder();

async function boxKey({ PASSWORD_PEPPER: pepper }) {
  if (!isValidPasswordPepper(pepper)) throw new Error("PASSWORD_PEPPER is missing, so parent emails cannot be sealed or opened");
  const secret = await crypto.subtle.importKey("raw", encoder.encode(pepper), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_LABEL) },
    secret, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

const sealedFor = (row, iv) => ({ name: "AES-GCM", iv, additionalData: encoder.encode(row) });

/** The two kinds of row a box belongs to. */
export const requestRow = (code) => "kid-request:" + code;
export const userRow = (userId) => "user:" + Number(userId);

export async function sealEmail(env, row, email) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(sealedFor(row, iv), await boxKey(env), encoder.encode(email));
  return PREFIX + base64Url(new Uint8Array([...iv, ...new Uint8Array(sealed)]));
}

/** The address in a box, or null when it isn't a box or won't open. */
export async function openEmail(env, row, stored) {
  if (typeof stored !== "string" || !stored.startsWith(PREFIX)) return null;
  const key = await boxKey(env);
  try {
    const bytes = fromBase64Url(stored.slice(PREFIX.length));
    const opened = await crypto.subtle.decrypt(sealedFor(row, bytes.slice(0, IV_BYTES)), key, bytes.slice(IV_BYTES));
    return new TextDecoder().decode(opened);
  } catch {
    return null;
  }
}
