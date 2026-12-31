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

// The short wait at the door of the plain pages, for browsers with scripts
// off. Anubis asks every browser for a small sum, which takes a script, so
// without one nobody could sign in. Wempo's pick (2026-12-31): here, and only
// here, waiting a moment is enough.
//
// - Anubis still looks first. Who it lets in goes in, who it refuses stays
//   out. Only when it asks for the sum may the wait stand in for it.
// - The pass from the wait means nothing to Anubis or to the rest of the
//   forum: only this file reads it. The app and /api keep the full check.
// - Guests with only this pass share a small part of the day between them
//   (withWaiterBudget), so a swarm can't use up the forum's free allowance.
//
// Nothing is stored. The two cookies say when they were made, with an HMAC
// over that and the browser's name.
import { base64Url, equalConstantTime } from "../core/crypto.js";
import { cookieValue, sessionCookie } from "../core/cookies.js";
import { nowSeconds } from "../core/db.js";
import { isValidPasswordPepper } from "../core/passwords.js";

const WAIT_SECONDS = 3;
// A clock that ticks over a little early doesn't send anyone round again.
const SHORTEST_WAIT = WAIT_SECONDS - 1;
const PASS_SECONDS = 86_400;
const WAIT = Object.freeze({ name: "__Host-wempo_plain_wait", lifetime: 600 });
const PASS = Object.freeze({ name: "__Host-wempo_plain_pass", lifetime: PASS_SECONDS });
const TOKEN = /^([0-9a-z]{7})\.([A-Za-z0-9_-]{43})$/;
const RETURNED = "waited";
const encoder = new TextEncoder();

async function seal(env, request, { name }, made) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(env.PASSWORD_PEPPER), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const said = ["wempo-forum-plain-wait", name, made, request.headers.get("User-Agent") ?? ""].join("\n");
  return base64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(said))));
}

async function newCookie(env, request, kind) {
  const made = nowSeconds().toString(36).padStart(7, "0");
  return sessionCookie(kind.name, `${made}.${await seal(env, request, kind, made)}`, kind.lifetime);
}

/** How many seconds ago this browser got the cookie, or null when it has no good one. */
async function ageOf(env, request, kind) {
  const [, made, mac] = TOKEN.exec(cookieValue(request, kind.name) ?? "") ?? [];
  if (!made) return null;
  const age = nowSeconds() - parseInt(made, 36);
  if (age < 0 || age >= kind.lifetime) return null;
  return equalConstantTime(mac, await seal(env, request, kind, made)) ? age : null;
}

/** Without the secret nobody's wait can be checked, so there is none. */
export const canWait = (env) => isValidPasswordPepper(env?.PASSWORD_PEPPER);

export const hasWaited = async (request, env) => canWait(env) && (await ageOf(env, request, PASS)) !== null;

/**
 * What a browser without a pass gets for a page:
 * { to, cookies } once it has waited long enough, or
 * { again, seconds, cookies, needsCookies }: come back to `again` after `seconds`.
 */
export async function wait(request, env, url) {
  const age = await ageOf(env, request, WAIT);
  const clean = new URL(url);
  clean.searchParams.delete(RETURNED);
  if (age !== null && age >= SHORTEST_WAIT) {
    return { to: clean.pathname + clean.search, cookies: [await newCookie(env, request, PASS), sessionCookie(WAIT.name, "", 0)] };
  }
  const back = new URL(clean);
  back.searchParams.set(RETURNED, "1");
  return {
    again: back.pathname + back.search, seconds: WAIT_SECONDS, cookies: age === null ? [await newCookie(env, request, WAIT)] : [],
    // It came back without the cookie it was given: asking again would go on for ever.
    needsCookies: age === null && url.searchParams.has(RETURNED),
  };
}
