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

// Anubis, ported into the Worker (owner order, Dec 15): the keys, the signed
// challenge and the pass cookie. Upstream Anubis (TecharoHQ/anubis, MIT) is a
// separate Go server; here the same proof of work runs inside the forum's own
// Worker, so there is no container, tunnel or Access token to look after.
//
// Credit: the design (the "fast" SHA-256 proof of work, the pass-challenge
// endpoint, the JWT claim set, the default bot policy) is Anubis's, Copyright
// (c) 2025 Xe Iaso, MIT licence, https://github.com/TecharoHQ/anubis. This is
// a fresh implementation for Workers, not a copy of upstream code; MIT is
// compatible with this file's AGPL-3.0-or-later.
//
// Keys: ANUBIS_SECRET when set, otherwise DERIVED (HKDF-SHA-256) from the
// PASSWORD_PEPPER the forum already has, so turning Anubis on needs no new
// secret. The stored secret is never used raw: two HMAC-SHA-256 keys come out
// of it under fixed labels, one for challenges, one for passes, so a token of
// one kind can never pass as the other. No secret at all = no CAPTCHA (the
// rate limits still apply), the same on/off contract ALTCHA had.
//
// A challenge is { c: random, d: difficulty, e: expiry, r: sha256(client IP) }
// signed with the challenge key. The browser finds a nonce such that
// sha256(c + nonce) starts with d zero hex digits (upstream's "fast"
// algorithm). A pass is a JWT (HS256) with upstream's claim set: exp, nbf,
// iat, challenge, nonce, response, policyRule, action, and restriction =
// sha256(client IP), so a cookie lifted to another address is worthless.
import {
  ANUBIS_COOKIE_MAX_CANDIDATES, ANUBIS_COOKIE_MAX_LENGTH, ANUBIS_COOKIE_NAME, ANUBIS_PASS_ACTION,
  ANUBIS_PASS_TTL_SECONDS, ANUBIS_POLICY_RULE, ANUBIS_TOKEN_MAX_LENGTH,
} from "../../constants.mjs";
import { hex, sha256Hex } from "./crypto.mjs";

const CHALLENGE_LABEL = "wempos-forum anubis challenge v1";
const PASS_LABEL = "wempos-forum anubis pass v1";
const B64URL_PART = /^[A-Za-z0-9_-]+$/;
const HMAC_BYTES = 32;
const CHALLENGE_RANDOM_BYTES = 32;
const JWT_HEADER = { alg: "HS256", typ: "JWT" };

const keyCache = new Map();

const nonEmpty = (value) => (typeof value === "string" && value.length > 0 ? value : "");

function anubisSecret(env) {
  return env ? nonEmpty(env.ANUBIS_SECRET) || nonEmpty(env.PASSWORD_PEPPER) : "";
}

// anubisConfigured(env) -> true when a secret exists to sign with.
export function anubisConfigured(env) {
  return Boolean(anubisSecret(env));
}

async function deriveKey(secret, label) {
  const cacheKey = label + "\u0000" + secret;
  const cached = keyCache.get(cacheKey);
  if (cached) return cached;
  const pending = (async () => {
    const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "HKDF", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: new TextEncoder().encode(label) },
      material,
      { name: "HMAC", hash: "SHA-256", length: 256 },
      false,
      ["sign", "verify"],
    );
  })();
  keyCache.set(cacheKey, pending);
  pending.catch(() => keyCache.delete(cacheKey));
  return pending;
}

// anubisKeys(env) -> { challenge, pass } CryptoKeys, or null without a secret.
export async function anubisKeys(env) {
  const secret = anubisSecret(env);
  if (!secret) return null;
  const [challenge, pass] = await Promise.all([deriveKey(secret, CHALLENGE_LABEL), deriveKey(secret, PASS_LABEL)]);
  return { challenge, pass };
}

function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const b64urlText = (text) => b64url(new TextEncoder().encode(text));

// Strict raw base64url: no padding, and the bytes must re-encode to the same
// text (no non-canonical trailing bits).
function strictB64url(part) {
  if (typeof part !== "string" || !B64URL_PART.test(part)) return null;
  let binary;
  try {
    binary = atob(part.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (part.length % 4)) % 4));
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return b64url(bytes) === part ? bytes : null;
}

function jsonObject(bytes) {
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

async function sign(key, input) {
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(input)));
}

// crypto.subtle.verify compares in constant time.
async function signatureValid(key, input, signature) {
  if (!signature || signature.length !== HMAC_BYTES) return false;
  try {
    return await crypto.subtle.verify("HMAC", key, signature, new TextEncoder().encode(input));
  } catch {
    return false;
  }
}

const isNumericDate = (value) => typeof value === "number" && Number.isFinite(value);

export const clientIpOf = (request) => request.headers.get("CF-Connecting-IP") || "";

// createChallenge(keys, clientIp, difficulty, ttlSeconds[, nowSec]) ->
// { token, challenge, difficulty }. The token carries everything the pass
// endpoint needs, so no challenge is stored anywhere.
export async function createChallenge(keys, clientIp, difficulty, ttlSeconds, nowSec = Math.floor(Date.now() / 1000)) {
  const random = hex(crypto.getRandomValues(new Uint8Array(CHALLENGE_RANDOM_BYTES)));
  const body = b64urlText(JSON.stringify({ c: random, d: difficulty, e: nowSec + ttlSeconds, r: await sha256Hex(clientIp) }));
  const token = body + "." + b64url(await sign(keys.challenge, body));
  return { token, challenge: random, difficulty };
}

// readChallenge(keys, token, clientIp[, nowSec]) -> { c, d } for a genuine,
// unexpired challenge issued to this client IP, else null.
export async function readChallenge(keys, token, clientIp, nowSec = Date.now() / 1000) {
  if (typeof token !== "string" || !token || token.length > ANUBIS_TOKEN_MAX_LENGTH) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const bodyBytes = strictB64url(parts[0]);
  if (!bodyBytes || !(await signatureValid(keys.challenge, parts[0], strictB64url(parts[1])))) return null;
  const claims = jsonObject(bodyBytes);
  if (!claims || typeof claims.c !== "string" || !/^[0-9a-f]{64}$/.test(claims.c)) return null;
  if (!Number.isInteger(claims.d) || claims.d < 0 || !isNumericDate(claims.e) || !(nowSec < claims.e)) return null;
  if (claims.r !== await sha256Hex(typeof clientIp === "string" ? clientIp : "")) return null;
  return { c: claims.c, d: claims.d };
}

// solutionHash(challenge, nonce) -> the hex SHA-256 the browser computed.
export const solutionHash = (challenge, nonce) => sha256Hex(challenge + String(nonce));

export const meetsDifficulty = (hash, difficulty) => typeof hash === "string" && hash.startsWith("0".repeat(difficulty));

// signPass(keys, claims, clientIp[, nowSec]) -> the pass JWT.
export async function signPass(keys, { challenge, nonce, response }, clientIp, nowSec = Math.floor(Date.now() / 1000)) {
  const claims = {
    challenge, nonce, response,
    iat: nowSec, nbf: nowSec - 60, exp: nowSec + ANUBIS_PASS_TTL_SECONDS,
    policyRule: ANUBIS_POLICY_RULE, action: ANUBIS_PASS_ACTION,
    restriction: await sha256Hex(clientIp),
  };
  const input = b64urlText(JSON.stringify(JWT_HEADER)) + "." + b64urlText(JSON.stringify(claims));
  return input + "." + b64url(await sign(keys.pass, input));
}

async function claimsAccepted(claims, clientIp, nowSec) {
  if (!isNumericDate(claims.exp) || !(nowSec < claims.exp)) return false;
  if (claims.nbf !== undefined && (!isNumericDate(claims.nbf) || nowSec < claims.nbf)) return false;
  if (typeof claims.policyRule !== "string" || !claims.policyRule) return false;
  if (claims.action !== ANUBIS_PASS_ACTION) return false;
  return claims.restriction === await sha256Hex(clientIp);
}

// verifyPass(keys, token, clientIp[, nowSec]) -> true only for a pass JWT this
// forum signed (alg HS256 only), unexpired, bound to this client IP.
export async function verifyPass(keys, token, clientIp, nowSec = Date.now() / 1000) {
  if (typeof token !== "string" || !token || token.length > ANUBIS_COOKIE_MAX_LENGTH) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [headerBytes, payloadBytes, signature] = parts.map(strictB64url);
  if (!headerBytes || !payloadBytes || !signature) return false;
  const header = jsonObject(headerBytes);
  const claims = jsonObject(payloadBytes);
  if (!header || header.alg !== "HS256" || !claims) return false;
  if (!(await signatureValid(keys.pass, parts[0] + "." + parts[1], signature))) return false;
  return claimsAccepted(claims, typeof clientIp === "string" ? clientIp : "", nowSec);
}

function passCookieValues(request) {
  const header = request.headers.get("Cookie") || "";
  const values = [];
  for (const pair of header.split(";")) {
    const at = pair.indexOf("=");
    if (at < 1) continue;
    const value = pair.slice(at + 1).trim();
    if (pair.slice(0, at).trim() === ANUBIS_COOKIE_NAME && value) values.push(value);
    if (values.length >= ANUBIS_COOKIE_MAX_CANDIDATES) break;
  }
  return values;
}

// hasAnubisPass(request, env) -> true when a secret is configured and the
// request carries a pass cookie bound to its CF-Connecting-IP.
export async function hasAnubisPass(request, env) {
  const keys = await anubisKeys(env);
  if (!keys) return false;
  const clientIp = clientIpOf(request);
  for (const value of passCookieValues(request)) {
    if (await verifyPass(keys, value, clientIp)) return true;
  }
  return false;
}

// The Set-Cookie line for a fresh pass: HttpOnly, Secure, SameSite=Lax, the
// whole site, as long as the pass itself lives.
export function passCookie(token) {
  return `${ANUBIS_COOKIE_NAME}=${token}; Path=/; Max-Age=${ANUBIS_PASS_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}
