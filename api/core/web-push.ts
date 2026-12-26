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

// Standard Web Push, done with WebCrypto only (no Node APIs, no package):
// - VAPID (RFC 8292): an ES256 JWT that proves the forum sent the push.
// - Message encryption (RFC 8291, aes128gcm from RFC 8188): the push service
//   only ever sees ciphertext; the member's browser decrypts it.
// Written here rather than pulled in as a package so the RFC 8291 Appendix A
// vector can run as a unit test (that needs the ephemeral key and salt
// injected, which the small Workers-friendly packages don't expose) and so
// no new third-party code lands on the Worker. tests/push.test.ts pins both.

const encoder = new TextEncoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Strict decode: base64url alphabet only (whitespace stripped), else throws.
export function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const clean = String(value).replace(/\s+/g, "");
  if (!/^[A-Za-z0-9_-]*$/.test(clean) || clean.length % 4 === 1) throw new Error("not base64url");
  const binary = atob(clean.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((clean.length + 3) % 4));
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index);
  return out;
}

function concat(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

// A P-256 key as JWK from its uncompressed public point (65 bytes, 0x04 || x || y)
// and, for a private key, its 32-byte scalar.
function p256Jwk(publicPoint: Uint8Array, privateScalar?: Uint8Array): JsonWebKey {
  if (publicPoint.length !== 65 || publicPoint[0] !== 4) throw new Error("bad P-256 public key");
  const jwk: JsonWebKey = {
    kty: "EC", crv: "P-256", ext: true,
    x: base64UrlEncode(publicPoint.slice(1, 33)), y: base64UrlEncode(publicPoint.slice(33, 65)),
  };
  if (privateScalar) {
    if (privateScalar.length !== 32) throw new Error("bad P-256 private key");
    jwk.d = base64UrlEncode(privateScalar);
  }
  return jwk;
}

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

export interface VapidKeys {
  readonly publicKey: string; // base64url, 65-byte uncompressed point
  readonly privateKey: string; // base64url, 32-byte scalar
  readonly subject: string; // mailto: or https: contact (RFC 8292 section 2.1)
}

// The three values the owner sets as Worker secrets; null when any is
// missing or malformed (the whole feature is then inert).
export function vapidKeysFrom(env: Partial<Record<"VAPID_PUBLIC_KEY" | "VAPID_PRIVATE_KEY" | "VAPID_SUBJECT", string | undefined>>): VapidKeys | null {
  const publicKey = String(env.VAPID_PUBLIC_KEY ?? "").trim();
  const privateKey = String(env.VAPID_PRIVATE_KEY ?? "").trim();
  const subject = String(env.VAPID_SUBJECT ?? "").trim();
  if (!publicKey || !privateKey || !/^(mailto:|https:\/\/)\S+$/.test(subject)) return null;
  try {
    const point = base64UrlDecode(publicKey);
    const scalar = base64UrlDecode(privateKey);
    if (point.length !== 65 || point[0] !== 4 || scalar.length !== 32) return null;
  } catch {
    return null;
  }
  return { publicKey, privateKey, subject };
}

// RFC 8292: "vapid t=<JWT>, k=<public key>". The audience is the push
// service's origin; the JWT lives 12 hours (the RFC caps it at 24).
export const VAPID_TTL_SECONDS = 12 * 60 * 60;
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, nowSecondsValue: number): Promise<string> {
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = base64UrlEncode(encoder.encode(JSON.stringify({
    aud: new URL(endpoint).origin, exp: nowSecondsValue + VAPID_TTL_SECONDS, sub: keys.subject,
  })));
  const signingKey = await crypto.subtle.importKey(
    "jwk", p256Jwk(base64UrlDecode(keys.publicKey), base64UrlDecode(keys.privateKey)),
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"],
  );
  // WebCrypto ECDSA already returns r || s (64 bytes), the JWS ES256 form.
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, signingKey, encoder.encode(header + "." + claims),
  ));
  return "vapid t=" + header + "." + claims + "." + base64UrlEncode(signature) + ", k=" + keys.publicKey;
}

// WebCrypto names the peer key `public`; workers-types spells it `$public`
// (a TypeScript keyword dodge). The runtime reads `public`.
const ecdhParams = (peer: CryptoKey): SubtleCryptoDeriveKeyAlgorithm =>
  ({ name: "ECDH", public: peer }) as unknown as SubtleCryptoDeriveKeyAlgorithm;

export interface EncryptOptions {
  // Test hooks only (RFC 8291 Appendix A): fixed salt and sender key pair.
  readonly salt?: Uint8Array<ArrayBuffer>;
  readonly senderPublic?: Uint8Array<ArrayBuffer>;
  readonly senderPrivate?: Uint8Array<ArrayBuffer>;
}

export const RECORD_SIZE = 4096;

// RFC 8291 section 3.4 + RFC 8188: one aes128gcm record. `uaPublic` and
// `authSecret` are the subscription's p256dh and auth (base64url).
export async function encryptPayload(
  plaintext: Uint8Array, uaPublicB64: string, authSecretB64: string, options: EncryptOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = base64UrlDecode(uaPublicB64);
  const authSecret = base64UrlDecode(authSecretB64);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("bad p256dh");
  if (authSecret.length !== 16) throw new Error("bad auth secret");
  if (plaintext.length > RECORD_SIZE - 16 - 1 - 86) throw new Error("push payload too big");
  let senderPrivate: CryptoKey;
  let senderPublic: Uint8Array<ArrayBuffer>;
  if (options.senderPrivate && options.senderPublic) {
    senderPublic = options.senderPublic;
    senderPrivate = await crypto.subtle.importKey("jwk", p256Jwk(senderPublic, options.senderPrivate),
      { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  } else {
    const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
    senderPrivate = pair.privateKey;
    senderPublic = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer);
  }
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits(ecdhParams(uaKey), senderPrivate, 256));
  const keyInfo = concat(encoder.encode("WebPush: info\0"), uaPublic, senderPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // 0x02 = the last (and only) record's padding delimiter.
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce }, aesKey, concat(plaintext, new Uint8Array([2])),
  ));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = senderPublic.length;
  return concat(header, senderPublic, ciphertext);
}

// Push services the Worker may call (SSRF guard: a subscription endpoint is
// member-supplied). Chrome/Edge/Samsung/Opera use FCM, Firefox Mozilla's
// autopush, Safari/iPhone Apple's, Windows WNS. Add a host here if a
// browser shows up with another one.
const PUSH_HOST_SUFFIXES = Object.freeze([
  "fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com",
]);

export function isAllowedPushEndpoint(endpoint: unknown): boolean {
  if (typeof endpoint !== "string" || endpoint.length > 1024) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith("." + suffix));
}

export interface PushTarget {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

export interface PushSendOptions {
  readonly ttl?: number;
  readonly urgency?: "very-low" | "low" | "normal" | "high";
  readonly topic?: string;
  readonly fetchFn?: typeof fetch;
  readonly now?: number;
}

// One push. Resolves to the push service's HTTP status (0 = network error
// or refused locally). Never throws.
export async function sendWebPush(target: PushTarget, payload: unknown, keys: VapidKeys, options: PushSendOptions = {}): Promise<number> {
  if (!isAllowedPushEndpoint(target.endpoint)) return 0;
  try {
    const now = options.now ?? Math.floor(Date.now() / 1000);
    const body = await encryptPayload(encoder.encode(JSON.stringify(payload)), target.p256dh, target.auth);
    const headers: Record<string, string> = {
      Authorization: await vapidAuthorization(target.endpoint, keys, now),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(options.ttl ?? 86400),
      Urgency: options.urgency ?? "normal",
    };
    if (options.topic && /^[A-Za-z0-9_-]{1,32}$/.test(options.topic)) headers.Topic = options.topic;
    const response = await (options.fetchFn ?? fetch)(target.endpoint, { method: "POST", headers, body, redirect: "manual" });
    return response.status;
  } catch {
    return 0;
  }
}
