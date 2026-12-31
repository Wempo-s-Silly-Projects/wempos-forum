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

// The secret behind a webhook's signature. It isn't stored: it is made from the
// webhook's random salt and PASSWORD_PEPPER, so a copy of the database signs
// nothing. Another pepper means new secrets for everybody.
import { isValidPasswordPepper } from "./passwords.js";

const KEY_INFO = "wempos-forum webhook v1";
const KEY_BYTES = 32;
const encoder = new TextEncoder();

const base64 = (bytes) => btoa(String.fromCharCode(...bytes));

export const canSignWebhooks = (env) => isValidPasswordPepper(env?.PASSWORD_PEPPER);

export async function webhookKey(env, salt) {
  if (!canSignWebhooks(env)) throw new Error("PASSWORD_PEPPER is missing, so webhooks can't be signed");
  const pepper = await crypto.subtle.importKey("raw", encoder.encode(env.PASSWORD_PEPPER), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode(salt), info: encoder.encode(KEY_INFO) }, pepper, KEY_BYTES * 8,
  );
  return new Uint8Array(bits);
}

/** What the member copies into their program. */
export const webhookSecret = async (env, salt) => "whsec_" + base64(await webhookKey(env, salt));

export async function hmacBase64(keyBytes, text) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(text))));
}
