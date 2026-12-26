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

// Guest sessions that aren't stored. Someone who only reads still needs a CSRF
// token in case they sign in, and a sessions row for each of them was the
// biggest use of the free plan's 100,000 written rows a day.
//
// So a guest's cookie says by itself when it was made, and its CSRF token is
// an HMAC of the cookie keyed with PASSWORD_PEPPER: nobody else can work it
// out, and the forum can check it without the database. Signing in uses the
// cookie up (see createSession in auth.js). Without a usable pepper guests
// keep stored rows.
import { hex, randomToken, sha256Hex } from "./crypto.js";
import { nowSeconds } from "./db.js";
import { isValidPasswordPepper } from "./passwords.js";

// "g", when it was made (base 36), then 30 random bytes. Stored tokens are 43
// characters long, so the two can't be mixed up.
const GUEST_TOKEN = /^g([0-9a-z]{7})[A-Za-z0-9_-]{40}$/;
const RANDOM_BYTES = 30;
const CSRF_LENGTH = 40;
const CLOCK_SLACK_SECONDS = 300;
const encoder = new TextEncoder();

export const isGuestToken = (token) => typeof token === "string" && GUEST_TOKEN.test(token);

async function csrfTokenFor(pepper, token) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode("wempo-forum-guest-csrf:" + token));
  return hex(new Uint8Array(mac)).slice(0, CSRF_LENGTH);
}

/** The session a guest token stands for, or null when it isn't valid (any more). */
export async function readGuestToken(env, token, lifetime, now = nowSeconds()) {
  const [, made] = GUEST_TOKEN.exec(token) ?? [];
  if (!made || !isValidPasswordPepper(env?.PASSWORD_PEPPER)) return null;
  const madeAt = parseInt(made, 36);
  const expiresAt = madeAt + lifetime;
  if (madeAt > now + CLOCK_SLACK_SECONDS || expiresAt <= now) return null;
  return { tokenHash: await sha256Hex(token), csrfToken: await csrfTokenFor(env.PASSWORD_PEPPER, token), expiresAt, user: null };
}

/** A new guest token, or null when there's no pepper to key it with. */
export const newGuestToken = (env, now = nowSeconds()) =>
  (isValidPasswordPepper(env?.PASSWORD_PEPPER) ? "g" + now.toString(36).padStart(7, "0") + randomToken(RANDOM_BYTES) : null);
