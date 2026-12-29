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

// The owner's Discord bot token, sealed at rest. It is kept only while its
// import runs, leaves this file only to talk to Discord, and is never logged.
//
//   "peb1." + base64url(iv[12] || ciphertext+tag)
//
// AES-256-GCM with a key derived from PASSWORD_PEPPER. The job's id rides as
// additional data, so a box copied onto another job never opens. The label and
// the prefix are the ones running imports were sealed with: don't change them.
import { base64Url, fromBase64Url } from "../core/crypto.js";
import { isValidPasswordPepper } from "../core/passwords.js";

const PREFIX = "peb1.";
const KEY_INFO = "wempos-forum parent-email v1";
const IV_BYTES = 12;
const encoder = new TextEncoder();

async function boxKey(env) {
  const pepper = env.PASSWORD_PEPPER;
  if (!isValidPasswordPepper(pepper)) throw new Error("PASSWORD_PEPPER is missing, so bot tokens cannot be sealed or opened");
  const material = await crypto.subtle.importKey("raw", encoder.encode(pepper), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_INFO) },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

const cipher = (iv, jobId) => ({ name: "AES-GCM", iv, additionalData: encoder.encode(`import-bot-token:${jobId}`) });

export async function sealBotToken(env, jobId, token) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(cipher(iv, jobId), await boxKey(env), encoder.encode(token));
  return PREFIX + base64Url(new Uint8Array([...iv, ...new Uint8Array(sealed)]));
}

/** The token, or null when the box is missing, broken or another job's. */
export async function openBotToken(env, jobId, sealed) {
  if (typeof sealed !== "string" || !sealed.startsWith(PREFIX)) return null;
  const key = await boxKey(env);
  try {
    const bytes = fromBase64Url(sealed.slice(PREFIX.length));
    const plain = await crypto.subtle.decrypt(cipher(bytes.slice(0, IV_BYTES), jobId), key, bytes.slice(IV_BYTES));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}
