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

// Web Push with nothing but Web Crypto: the signature that says it's this
// forum (VAPID, RFC 8292) and the encryption only the member's browser can
// undo (RFC 8291, aes128gcm). The push service in between can't read a word.
// Written here because the RFC's own example is the test, and that needs its
// salt and keys put in by hand. api/push.js decides who gets one.
import { base64Url, fromBase64Url } from "./crypto.js";

const CURVE = "P-256";
const POINT_BYTES = 65;
const SCALAR_BYTES = 32;
const AUTH_BYTES = 16;
const RECORD_SIZE = 4096;
// The record holds its header (86), the end mark (1) and the tag (16) too.
const MOST_TEXT_BYTES = RECORD_SIZE - 103;
const MOST_ENDPOINT_CHARS = 1024;
const SEND_WAIT_MS = 10_000;
const DAY_SECONDS = 86400;
export const SIGNATURE_SECONDS = 12 * 3600; // the RFC allows 24 hours
const REUSE_SECONDS = 3600;

const encoder = new TextEncoder();

function join(...parts) {
  const all = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const isPoint = (bytes) => bytes.length === POINT_BYTES && bytes[0] === 4;

/** A private key from its public point (0x04, x, y) and its number. */
const privateKeyFrom = (point, scalar, algorithm, uses) => crypto.subtle.importKey("jwk", {
  kty: "EC", crv: CURVE, x: base64Url(point.slice(1, 33)), y: base64Url(point.slice(33)), d: base64Url(scalar),
}, { name: algorithm, namedCurve: CURVE }, false, uses);

async function derive(salt, secret, info, size) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, size * 8));
}

/** { publicKey, privateKey, subject } from the owner's secrets, or null when one is missing or wrong. */
export function vapidKeysFrom(env) {
  const [publicKey, privateKey, subject] = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"].map((name) => String(env[name] ?? "").trim());
  if (!/^(mailto:|https:\/\/)\S+$/.test(subject)) return null;
  try {
    return isPoint(fromBase64Url(publicKey)) && fromBase64Url(privateKey).length === SCALAR_BYTES ? { publicKey, privateKey, subject } : null;
  } catch {
    return null;
  }
}

/** The Authorization header for one push service. */
export async function vapidAuthorization(origin, { publicKey, privateKey, subject }, now) {
  const words = [{ typ: "JWT", alg: "ES256" }, { aud: origin, exp: now + SIGNATURE_SECONDS, sub: subject }]
    .map((part) => base64Url(encoder.encode(JSON.stringify(part)))).join(".");
  const key = await privateKeyFrom(fromBase64Url(publicKey), fromBase64Url(privateKey), "ECDSA", ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(words));
  return `vapid t=${words}.${base64Url(new Uint8Array(signature))}, k=${publicKey}`;
}

async function freshSender() {
  const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: CURVE }, true, ["deriveBits"]);
  return { privateKey, point: new Uint8Array(await crypto.subtle.exportKey("raw", publicKey)) };
}

const givenSender = async ({ point, scalar }) => ({ privateKey: await privateKeyFrom(point, scalar, "ECDH", ["deriveBits"]), point });

/**
 * The bytes for one browser, whose keys are `p256dh` and `auth`. `fixed`
 * ({ salt, point, scalar }) is only there for the RFC's example.
 */
export async function encryptPush(text, { p256dh, auth }, fixed = null) {
  const [theirs, secret] = [fromBase64Url(p256dh), fromBase64Url(auth)];
  if (!isPoint(theirs) || secret.length !== AUTH_BYTES) throw new Error("these aren't a browser's push keys");
  if (text.length > MOST_TEXT_BYTES) throw new Error("too long for a push");
  const sender = await (fixed ? givenSender(fixed) : freshSender());
  const theirKey = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: CURVE }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey }, sender.privateKey, 256));
  const input = await derive(secret, shared, join(encoder.encode("WebPush: info\0"), theirs, sender.point), 32);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const [keyBytes, iv] = await Promise.all([
    derive(salt, input, encoder.encode("Content-Encoding: aes128gcm\0"), 16),
    derive(salt, input, encoder.encode("Content-Encoding: nonce\0"), 12),
  ]);
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  // 2 marks the end of the last record, and there's only one.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(text, Uint8Array.of(2))));
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, RECORD_SIZE);
  return join(salt, size, Uint8Array.of(sender.point.length), sender.point, sealed);
}

// Members hand us the address to call, so only real push services count:
// Chrome and most others, Firefox, Safari and Windows.
const PUSH_HOSTS = Object.freeze(["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"]);

export function isPushEndpoint(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > MOST_ENDPOINT_CHARS) return false;
  const url = URL.parse(endpoint);
  return url?.protocol === "https:" && !url.username && !url.password && !url.port &&
    PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

// Signing is the slow part and one signature is good for hours, so it's kept.
// Only finished ones: a promise must not cross from one request to another.
let signed = [];

/**
 * Makes a send(device, message) that answers the push service's status, or 0
 * when it couldn't be reached. It never throws.
 */
export function pushSender(keys, { fetcher = fetch, now, urgency = "normal" }) {
  const making = new Map();
  const isFresh = ({ at }) => now >= at && now - at < REUSE_SECONDS;
  const sign = async (origin) => {
    const name = `${keys.publicKey} ${keys.subject} ${origin}`;
    const kept = signed.find((one) => one.name === name && isFresh(one));
    if (kept) return kept.header;
    const header = await vapidAuthorization(origin, keys, now);
    signed = [...signed.filter((one) => one.name !== name && isFresh(one)), { name, header, at: now }];
    return header;
  };
  const authorizationFor = (origin) => {
    if (!making.has(origin)) making.set(origin, sign(origin));
    return making.get(origin);
  };
  return async (device, message) => {
    if (!isPushEndpoint(device.endpoint)) return 0;
    try {
      const [body, authorization] = await Promise.all([
        encryptPush(encoder.encode(JSON.stringify(message)), device), authorizationFor(new URL(device.endpoint).origin),
      ]);
      const { status } = await fetcher(device.endpoint, {
        method: "POST",
        headers: {
          Authorization: authorization, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
          TTL: String(DAY_SECONDS), Urgency: urgency,
        },
        body, redirect: "manual", signal: AbortSignal.timeout(SEND_WAIT_MS),
      });
      return status;
    } catch {
      return 0;
    }
  };
}
