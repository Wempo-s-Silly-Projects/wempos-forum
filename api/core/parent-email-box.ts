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

// Parent emails at rest (2026-12-21, kid accounts, migration 0132). A
// database export must never hand anyone a list of parents' addresses, so
// kid_requests.parent_email and kid_accounts.parent_email hold an AES-256-GCM
// box, same construction as the 2FA box (totp-secret-box.ts) but its own
// HKDF label, so the two keys never overlap:
//
//   "peb1." + base64url(iv[12] || ciphertext+tag)
//
// The row it belongs to rides as additional data ("kid-request:<code>" or
// "user:<id>"): a box copied onto another row never opens. Opening fails
// closed (null). The address is never logged.
import { isValidPasswordPepper } from "./passwords.ts";

export const PARENT_BOX_PREFIX = "peb1.";
const KEY_INFO = "wempos-forum parent-email v1";
const IV_BYTES = 12;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

type PepperEnv = Pick<Env, "PASSWORD_PEPPER">;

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
    throw new Error("PASSWORD_PEPPER is missing, so parent emails cannot be sealed or opened");
  }
  const material = await crypto.subtle.importKey("raw", encoder.encode(pepper), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_INFO) },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

export const boundToRequest = (code: string): string => "kid-request:" + code;
export const boundToUser = (userId: number | string): string => "user:" + Number(userId);

export async function sealParentEmail(env: PepperEnv, binding: string, email: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(binding) }, await boxKey(env), encoder.encode(email),
  ));
  const out = new Uint8Array(IV_BYTES + sealed.length);
  out.set(iv);
  out.set(sealed, IV_BYTES);
  return PARENT_BOX_PREFIX + toBase64Url(out);
}

export async function openParentEmail(env: PepperEnv, binding: string, stored: unknown): Promise<string | null> {
  if (typeof stored !== "string" || !stored.startsWith(PARENT_BOX_PREFIX)) return null;
  const bytes = fromBase64Url(stored.slice(PARENT_BOX_PREFIX.length));
  if (!bytes || bytes.length <= IV_BYTES) return null;
  const key = await boxKey(env);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, IV_BYTES), additionalData: encoder.encode(binding) }, key, bytes.slice(IV_BYTES),
    );
    return decoder.decode(plain);
  } catch {
    return null;
  }
}
