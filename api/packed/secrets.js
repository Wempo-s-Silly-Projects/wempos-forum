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

// The old forum's password hashes, sealed. Old hashes are weak (many are plain
// MD5), so whoever got hold of the database alone must not get these too: each
// row is AES-256-GCM with a key derived from PASSWORD_PEPPER, and the row's ids
// ride as additional data, so a row moved onto other members never opens.
import { isValidPasswordPepper } from "../core/passwords.js";

const KEY_INFO = "wempos-forum packed-secrets v1";
const IV_BYTES = 12;
const encoder = new TextEncoder();

async function rowKey(env) {
  if (!isValidPasswordPepper(env.PASSWORD_PEPPER)) throw new Error("PASSWORD_PEPPER is missing, so old passwords cannot be sealed or opened");
  const material = await crypto.subtle.importKey("raw", encoder.encode(env.PASSWORD_PEPPER), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_INFO) },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

const cipher = (iv, first, last) => ({ name: "AES-GCM", iv, additionalData: encoder.encode(`packed-secrets:${first}:${last}`) });

export async function sealSecrets(env, { first, last, bytes }) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = new Uint8Array(await crypto.subtle.encrypt(cipher(iv, first, last), await rowKey(env), bytes));
  const box = new Uint8Array(IV_BYTES + sealed.length);
  box.set(iv);
  box.set(sealed, IV_BYTES);
  return box;
}

export async function openSecrets(env, { first, last, bytes }) {
  const plain = await crypto.subtle.decrypt(cipher(bytes.subarray(0, IV_BYTES), first, last), await rowKey(env), bytes.subarray(IV_BYTES));
  return new Uint8Array(plain);
}
