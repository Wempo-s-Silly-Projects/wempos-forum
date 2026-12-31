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

// Altcha, the proof-of-work gate for native clients (docs/native-clients.md,
// owner decisions 2 and 3). The server issues a signed challenge — a salt
// with an embedded expiry, the target hex(sha256(salt + n)), an upper bound
// for n and an HMAC signature over salt and target — and verifies the answer
// statelessly: recompute the HMAC, recompute the hash, check the expiry. No
// challenge table in D1, no cleanup job; issuance rides the request's own
// rate limiting. Browsers never see any of it — they keep Anubis
// (api/core/anubis.js) — and the client header only picks this challenge
// format, it is never trusted: a liar still solves a proof-of-work.

import { altchaConfigured, captchaMode, CAPTCHA_MODES } from "./captcha.js";
import { base64Url, equalConstantTime, fromBase64Url, hex, sha256Hex } from "./crypto.js";
import { HttpError } from "./errors.js";

/** The header a solved payload rides on, on every gated request. */
export const ALTCHA_SOLUTION_HEADER = "X-Altcha-Solution";
/**
 * altchaGate's "not mine" answer: the caller is handled, serve the request
 * without reaching the Anubis check behind it.
 */
export const ALTCHA_PASS = Symbol("altcha pass");

const ALGORITHM = "SHA-256";
// The default number of hashes a client may have to try. ~200k SHA-256s are
// milliseconds on real hardware and seconds on the weakest phone the desktop
// client supports; ALTCHA_DIFFICULTY overrides it for tests and self-hosting.
export const DEFAULT_ALTCHA_DIFFICULTY = 200_000;
const MIN_ALTCHA_DIFFICULTY = 1_000;
const MAX_ALTCHA_DIFFICULTY = 5_000_000;
// How long a solved answer keeps proving work. The expiry sits inside the
// salt, so the client sees it and the server re-reads it from the answer.
export const ALTCHA_TTL_SECONDS = 60 * 60;
const encoder = new TextEncoder();

/** The challenge's hardest possible try; ALTCHA_DIFFICULTY tunes it. */
export function altchaDifficulty(env) {
  const raw = Number(env?.ALTCHA_DIFFICULTY);
  if (!Number.isInteger(raw)) return DEFAULT_ALTCHA_DIFFICULTY;
  return Math.min(MAX_ALTCHA_DIFFICULTY, Math.max(MIN_ALTCHA_DIFFICULTY, raw));
}

/** A native client that declared itself. The value is free text ("desktop-rust/0.1.0"). */
export function declaredClient(request) {
  return Boolean(request.headers.get("X-Wempo-Client")?.trim());
}

/** HMAC-SHA256(secret, value) as bytes. */
async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

/**
 * issueChallenge(env, now) -> the fields of one fresh challenge:
 * { algorithm, challenge, salt, signature, maxnumber }. The salt carries the
 * expiry so the answer can be checked without any stored state.
 */
export async function issueChallenge(env, now = nowSeconds()) {
  const secret = env.ALTCHA_SECRET;
  const difficulty = altchaDifficulty(env);
  const salt = hex(crypto.getRandomValues(new Uint8Array(12))) + "-" + (now + ALTCHA_TTL_SECONDS);
  const answer = 1 + Math.floor(Math.random() * difficulty);
  const challenge = await sha256Hex(salt + String(answer));
  const signature = base64Url(await hmac(secret, salt + challenge));
  return { algorithm: ALGORITHM, challenge, salt, signature, maxnumber: difficulty };
}

/**
 * verifySolution(env, payload, now) -> whether `payload` (the base64 JSON
 * the client echoes back) is a valid answer to a challenge this server
 * issued, still inside its salt's expiry. Wrong HMAC, wrong hash, expired
 * salt or a number past the bound all read as no.
 */
export async function verifySolution(env, payload, now = nowSeconds()) {
  if (typeof payload !== "string" || !payload) return false;
  const secret = env.ALTCHA_SECRET;
  if (!secret) return false;
  let answer;
  try {
    answer = JSON.parse(new TextDecoder().decode(fromBase64(payload)));
  } catch {
    return false;
  }
  const fields = answer ?? {};
  const { algorithm, challenge, salt, signature } = fields;
  const number = Number(fields.number);
  const maxnumber = Number(fields.maxnumber);
  if (algorithm !== ALGORITHM || typeof salt !== "string" || !salt) return false;
  if (typeof challenge !== "string" || !/^[0-9a-f]{64}$/i.test(challenge)) return false;
  if (typeof signature !== "string" || !signature) return false;
  if (!Number.isSafeInteger(number) || number < 0) return false;
  // The payload may carry maxnumber (client guidance); when it does, the
  // number may not claim to have searched past it. Upstream's payload omits
  // the field, so its absence is fine — a matching HMAC and hash already pin
  // this exact preimage.
  if (Number.isSafeInteger(maxnumber) && number > maxnumber) return false;
  const at = salt.lastIndexOf("-");
  const expiry = at < 1 ? NaN : Number(salt.slice(at + 1));
  if (!Number.isSafeInteger(expiry) || now > expiry) return false;
  const expectedSignature = base64Url(await hmac(secret, salt + challenge));
  if (!equalConstantTime(signature, expectedSignature)) return false;
  const expectedHash = await sha256Hex(salt + String(number));
  return equalConstantTime(challenge.toLowerCase(), expectedHash);
}

/** The whole 403: the forum's own error copy plus the flat challenge fields. */
export async function challengeError(env) {
  const fields = await issueChallenge(env);
  return new HttpError(403, "captcha required", {
    code: "captcha_required",
    payload: { error: "captcha required", code: "captcha_required", ...fields },
  });
}

/**
 * altchaGate(request, env, signedIn) -> what replaces the Anubis check for
 * this request: ALTCHA_PASS when a declared client proved work or identity,
 * a Response (403 with a fresh challenge) when it hasn't yet, or null when
 * altcha is none of this request's business (the wrong mode, no secret, not
 * an /api path, an unchecked prefix, or no client header at all — browsers
 * and undeclared callers stay with Anubis exactly as they were).
 */
export async function altchaGate(request, env, signedIn) {
  if (captchaMode(env) !== CAPTCHA_MODES.ALTCHA || !altchaConfigured(env)) return null;
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith("/api/")) return null;
  // The same unchecked prefixes api/core/anubis.js exempts, spelled out
  // here so altcha stays readable without importing the Anubis module (and
  // its runtime class) with it.
  if (["/api/automod/", "/api/chat-link/", "/api/key/", "/api/app-signin"].some((prefix) => pathname.startsWith(prefix))) return null;
  if (!declaredClient(request)) return null;
  if (await signedIn(request, env).catch(() => false)) return ALTCHA_PASS;
  if (await verifySolution(env, request.headers.get(ALTCHA_SOLUTION_HEADER))) return ALTCHA_PASS;
  const error = await challengeError(env);
  return new Response(JSON.stringify(error.payload ?? { error: error.message }), {
    status: error.status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

/**
 * assertAltchaSolution(request, env, body) — the sign-in/sign-up hook. A
 * declared client's sign-up or sign-in carries the solved payload in the
 * body's `altcha` field (and in the solution header for the gate); a missing
 * or wrong one is a 403 with a fresh challenge. Browsers keep their Anubis
 * flow and send no field, so they read as no-op.
 */
export async function assertAltchaSolution(request, env, body) {
  if (captchaMode(env) !== CAPTCHA_MODES.ALTCHA || !altchaConfigured(env)) return;
  if (!declaredClient(request)) return;
  if (await verifySolution(env, body?.altcha)) return;
  throw await challengeError(env);
}

// nowSeconds lives in db.js; importing it here would pull the database into
// every test of this file, so this is the same three lines, local.
function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

// A base64 decoder for the answer payload: the protocol's standard alphabet
// (what a Rust or browser client sends) or this server's URL-safe one, with
// or without padding.
function fromBase64(value) {
  return fromBase64Url(value.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
}
