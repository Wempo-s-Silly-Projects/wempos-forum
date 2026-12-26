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

// Fediverse core: switches, the site's one signing key, HTTP Signatures
// (draft-cavage, RSA-SHA256, what Mastodon, Lemmy, PieFed and NodeBB all
// speak) and the one outbound fetch every fediverse call goes through.
//
// One key pair signs for every local actor (the site, each board, each
// member): each actor publishes it under its own key id. Generating a key per
// member would cost tens of ms of CPU each on the free plan's 10 ms budget.
// The private half is sealed with an AES-GCM key derived from
// PASSWORD_PEPPER, like 2FA seeds, so a database export can't sign as us.
import { boundForumDb, forumDb } from "../core/forum-db.ts";
import { nowSeconds } from "../core/crypto.ts";
import { readSettingRows, resolveSettings } from "../core/site-settings.ts";
import { LOGIN_REQUIRED_SETTING } from "../core/login-required.ts";
import { isValidPasswordPepper } from "../core/passwords.ts";

export const AP_CONTENT_TYPE = "application/activity+json";
export const AP_CONTEXT = "https://www.w3.org/ns/activitystreams";
export const SECURITY_CONTEXT = "https://w3id.org/security/v1";
export const PUBLIC_AUDIENCE = "https://www.w3.org/ns/activitystreams#Public";
export const SETTING_PREFIX = "fediverse.";
// Outside text is flattened to plain text and capped: the free database is
// 500 MB and outside posts must never be the thing that fills it.
export const MAX_REMOTE_TEXT = 5000;
export const MAX_REMOTE_TITLE = 200;
export const MAX_REMOTE_POSTS_TOTAL = 20000;
export const MAX_REMOTE_POSTS_PER_DOMAIN_DAY = 300;
export const MAX_INBOUND_BYTES = 256 * 1024;
export const MAX_FETCH_BYTES = 512 * 1024;
export const FETCH_TIMEOUT_MS = 8000;
export const ACTOR_CACHE_SECONDS = 2 * 24 * 3600;
// A request may make 50 outside calls on the free plan; RSA signing costs
// about a millisecond, so one step delivers to at most this many inboxes.
export const INBOXES_PER_CHUNK = 6;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export type RemotePolicy = "open" | "review";
export interface FediSettings {
  readonly enabled: boolean;
  readonly remoteReplies: RemotePolicy;
  readonly remoteThreads: RemotePolicy;
}

export const DEFAULT_SETTINGS: FediSettings = Object.freeze({ enabled: false, remoteReplies: "open", remoteThreads: "review" });

export async function readFediSettings(env: Env): Promise<FediSettings> {
  const { results = [] } = await forumDb(env).prepare(
    "SELECT key, value FROM site_settings WHERE key IN ('fediverse.enabled', 'fediverse.remote_replies', 'fediverse.remote_threads')",
  ).all<{ key: string; value: string }>();
  const map = new Map(results.map((row) => [row.key, row.value]));
  const policy = (raw: unknown, fallback: RemotePolicy): RemotePolicy =>
    raw === "open" || raw === "review" ? raw : fallback;
  return {
    enabled: map.get("fediverse.enabled") === "true",
    remoteReplies: policy(map.get("fediverse.remote_replies"), DEFAULT_SETTINGS.remoteReplies),
    remoteThreads: policy(map.get("fediverse.remote_threads"), DEFAULT_SETTINGS.remoteThreads),
  };
}

export async function writeFediSetting(env: Env, key: "enabled" | "remote_replies" | "remote_threads", value: string): Promise<void> {
  await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(SETTING_PREFIX + key, value, Math.floor(Date.now() / 1000)).run();
}

// Federation answers only while the owner's switch is on AND guests can read
// the forum: a sign-in-only forum never federates (fail closed on a read error).
export async function federationLive(env: Env): Promise<boolean> {
  if (!boundForumDb(env)) return false;
  try {
    const settings = await readFediSettings(env);
    if (!settings.enabled) return false;
    // A fresh read, not the isolate's copy: going private stops federation at once.
    return resolveSettings(await readSettingRows(env)).get(LOGIN_REQUIRED_SETTING)?.value === false;
  } catch {
    return false;
  }
}

export function originOf(env: Env, request?: Request | null): string {
  const configured = typeof env?.SITE_ORIGIN === "string" ? env.SITE_ORIGIN.trim().replace(/\/+$/, "") : "";
  if (configured) return configured;
  return request ? new URL(request.url).origin : "https://localhost";
}

export const hostOf = (origin: string): string => new URL(origin).host;

// --- keys -----------------------------------------------------------------

const KEY_ID = "site";
const BOX_PREFIX = "fkb1.";
const BOX_INFO = "wempos-forum fediverse key box v1";

async function boxKey(env: Env): Promise<CryptoKey> {
  const pepper = env?.PASSWORD_PEPPER;
  if (!isValidPasswordPepper(pepper)) throw new Error("PASSWORD_PEPPER is missing, so the fediverse key can't be sealed");
  const material = await crypto.subtle.importKey("raw", encoder.encode(pepper), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(BOX_INFO) },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

export const b64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
const unb64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

const pem = (label: string, der: ArrayBuffer): string =>
  "-----BEGIN " + label + "-----\n" + (b64(new Uint8Array(der)).match(/.{1,64}/g) || []).join("\n") + "\n-----END " + label + "-----\n";

export function pemToDer(text: string): Uint8Array | null {
  const body = text.replace(/-----(BEGIN|END) [A-Z ]+-----/g, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/=]+$/.test(body)) return null;
  try { return unb64(body); } catch { return null; }
}

const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;

export interface SiteKey { readonly publicPem: string; readonly privateKey: CryptoKey }
const keyCache = new WeakMap<object, Promise<SiteKey | null>>();

// The site key, made on first need (about 30 ms of CPU, once ever).
export function siteKey(env: Env, create: boolean = true): Promise<SiteKey | null> {
  const cacheKey: object | null = boundForumDb(env);
  const cached = cacheKey ? keyCache.get(cacheKey) : undefined;
  if (cached) return cached;
  const pending = loadOrCreateKey(env, create).then((key) => {
    if (!key && cacheKey) keyCache.delete(cacheKey);
    return key;
  }, (error: unknown) => {
    if (cacheKey) keyCache.delete(cacheKey);
    throw error;
  });
  if (cacheKey) keyCache.set(cacheKey, pending);
  return pending;
}

async function openPrivate(env: Env, sealed: string): Promise<CryptoKey> {
  const bytes = unb64(sealed.slice(BOX_PREFIX.length));
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: encoder.encode(KEY_ID) }, await boxKey(env), bytes.slice(12),
  );
  return crypto.subtle.importKey("pkcs8", plain, RSA, false, ["sign"]);
}

interface KeyRow { readonly public_pem: string; readonly private_sealed: string }

async function loadOrCreateKey(env: Env, create: boolean): Promise<SiteKey | null> {
  const db = forumDb(env);
  const row = await db.prepare("SELECT public_pem, private_sealed FROM fedi_keys WHERE id = ?").bind(KEY_ID).first<KeyRow>();
  if (row) return { publicPem: row.public_pem, privateKey: await openPrivate(env, row.private_sealed) };
  if (!create) return null;
  const pair = await crypto.subtle.generateKey(
    { ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["sign", "verify"],
  ) as CryptoKeyPair;
  const spki = await crypto.subtle.exportKey("spki", pair.publicKey) as ArrayBuffer;
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey) as ArrayBuffer;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(KEY_ID) }, await boxKey(env), pkcs8));
  const box = new Uint8Array(12 + sealed.length);
  box.set(iv);
  box.set(sealed, 12);
  // Two racing first requests: the first insert wins and both read it back.
  await db.prepare("INSERT OR IGNORE INTO fedi_keys (id, public_pem, private_sealed, created_at) VALUES (?, ?, ?, ?)")
    .bind(KEY_ID, pem("PUBLIC KEY", spki), BOX_PREFIX + b64(box), nowSeconds()).run();
  const stored = await db.prepare("SELECT public_pem, private_sealed FROM fedi_keys WHERE id = ?").bind(KEY_ID).first<KeyRow>();
  if (!stored) throw new Error("the fediverse key could not be stored");
  return { publicPem: stored.public_pem, privateKey: await openPrivate(env, stored.private_sealed) };
}

// --- HTTP signatures --------------------------------------------------------

export async function sha256Base64(body: string | Uint8Array): Promise<string> {
  const bytes = typeof body === "string" ? encoder.encode(body) : body;
  return b64(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

// Signs a request as `keyId` (an actor URL + "#main-key").
export async function signedHeaders(
  env: Env, keyId: string, method: "GET" | "POST", url: string, body: string | null,
): Promise<Headers> {
  const key = await siteKey(env);
  if (!key) throw new Error("no fediverse key");
  const target = new URL(url);
  const date = new Date().toUTCString();
  const headers = new Headers({ Host: target.host, Date: date });
  const names = ["(request-target)", "host", "date"];
  const lines = [method.toLowerCase() + " " + target.pathname + target.search, "host: " + target.host, "date: " + date];
  if (body !== null) {
    const digest = "SHA-256=" + await sha256Base64(body);
    headers.set("Digest", digest);
    headers.set("Content-Type", AP_CONTENT_TYPE);
    names.push("digest", "content-type");
    lines.push("digest: " + digest, "content-type: " + AP_CONTENT_TYPE);
  }
  const signature = b64(new Uint8Array(await crypto.subtle.sign(RSA, key.privateKey, encoder.encode(lines.join("\n")))));
  headers.set("Signature", `keyId="${keyId}",algorithm="rsa-sha256",headers="${names.join(" ")}",signature="${signature}"`);
  headers.set("Accept", AP_CONTENT_TYPE + ", application/ld+json; profile=\"https://www.w3.org/ns/activitystreams\"");
  headers.set("User-Agent", "WemposForum/1.0 (+" + originOf(env) + ")");
  return headers;
}

export interface ParsedSignature { readonly keyId: string; readonly headers: readonly string[]; readonly signature: string; readonly algorithm: string }

export function parseSignatureHeader(raw: string | null): ParsedSignature | null {
  if (!raw || raw.length > 4096) return null;
  const fields = new Map<string, string>();
  for (const match of raw.matchAll(/([a-zA-Z]+)="([^"]*)"/g)) fields.set(String(match[1]).toLowerCase(), String(match[2]));
  const keyId = fields.get("keyid");
  const signature = fields.get("signature");
  if (!keyId || !signature) return null;
  return {
    keyId, signature,
    algorithm: (fields.get("algorithm") || "rsa-sha256").toLowerCase(),
    headers: (fields.get("headers") || "date").toLowerCase().split(/\s+/).filter(Boolean),
  };
}

// Verifies a request's signature with the given public key PEM. The caller
// has already checked Digest against the body.
export async function verifySignature(request: Request, parsed: ParsedSignature, publicPem: string): Promise<boolean> {
  if (parsed.algorithm !== "rsa-sha256" && parsed.algorithm !== "hs2019") return false;
  const required = request.method === "POST" ? ["(request-target)", "host", "date", "digest"] : ["(request-target)", "host", "date"];
  if (!required.every((name) => parsed.headers.includes(name))) return false;
  const url = new URL(request.url);
  const lines: string[] = [];
  for (const name of parsed.headers) {
    if (name === "(request-target)") {
      lines.push("(request-target): " + request.method.toLowerCase() + " " + url.pathname + url.search);
      continue;
    }
    const value = name === "host" ? (request.headers.get("host") || url.host) : request.headers.get(name);
    if (value === null) return false;
    lines.push(name + ": " + value);
  }
  const der = pemToDer(publicPem);
  if (!der) return false;
  try {
    const key = await crypto.subtle.importKey("spki", der, RSA, false, ["verify"]);
    return await crypto.subtle.verify(RSA, key, unb64(parsed.signature), encoder.encode(lines.join("\n")));
  } catch {
    return false;
  }
}

export function dateFresh(raw: string | null, now: number = Date.now()): boolean {
  if (!raw) return false;
  const at = Date.parse(raw);
  return Number.isFinite(at) && Math.abs(now - at) <= 12 * 3600 * 1000;
}

// --- outbound fetch -----------------------------------------------------------

export function safeRemoteUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > 600) return null;
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname;
  // No IP literals or local names: a remote server is a DNS name.
  if (/^[0-9.]+$/.test(host) || host.includes(":") || host === "localhost" || host.endsWith(".localhost") || !host.includes(".")) return null;
  return url;
}

export const domainOf = (raw: string): string => {
  try { return new URL(raw).hostname.toLowerCase(); } catch { return ""; }
};

export function fediFetch(env: Env): typeof fetch {
  return env.FEDI_FETCH ?? fetch;
}

// Reads a response body up to a cap (a remote server can't hand us a huge body).
export async function readCapped(response: { readonly body: ReadableStream<Uint8Array> | null }, cap: number): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.byteLength; }
  return decoder.decode(all);
}

export type Json = Record<string, unknown>;

export async function fetchJson(env: Env, url: string, signAs: string | null): Promise<Json | null> {
  const safe = safeRemoteUrl(url);
  if (!safe) return null;
  const headers = signAs
    ? await signedHeaders(env, signAs, "GET", safe.href, null)
    : new Headers({ Accept: AP_CONTENT_TYPE, "User-Agent": "WemposForum/1.0" });
  try {
    const response = await fediFetch(env)(safe.href, { headers, redirect: "follow", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) { await response.body?.cancel(); return null; }
    const text = await readCapped(response, MAX_FETCH_BYTES);
    if (text === null) return null;
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Json : null;
  } catch {
    return null;
  }
}

export function apJson(data: unknown, status: number = 200, extra: HeadersInit = {}): Response {
  const headers = new Headers(extra);
  headers.set("Content-Type", AP_CONTENT_TYPE + "; charset=utf-8");
  headers.set("Vary", "Accept");
  headers.set("X-Content-Type-Options", "nosniff");
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "public, max-age=60");
  headers.set("Access-Control-Allow-Origin", "*");
  return new Response(JSON.stringify(data), { status, headers });
}

export function wantsActivityJson(request: Request): boolean {
  const accept = (request.headers.get("Accept") || "").toLowerCase();
  return accept.includes("application/activity+json") || accept.includes("application/ld+json");
}

// A field that may be a string, an object with an id, or a list of either.
export function idOf(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && !Array.isArray(value) && typeof (value as Json).id === "string") return (value as Json).id as string;
  return null;
}

export function idsOf(value: unknown): string[] {
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return list.map(idOf).filter((id): id is string => typeof id === "string");
}
