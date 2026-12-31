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
// PASSWORD_PEPPER, like 2FA seeds (core/totp-secret-box.js), so a database export can't sign as us.
import { boundDb, db, nowSeconds } from "../core/db.js";
import { LOGIN_REQUIRED_SETTING } from "../core/login-required.js";
import { isModuleOn } from "../core/modules.js";
import { isValidPasswordPepper } from "../core/passwords.js";
import { readSettingRows, resolveSettings } from "../core/settings.js";
import { configuredOrigin } from "../core/site.js";
import { isPublicHost } from "../link-preview.js";

export const AP_CONTENT_TYPE = "application/activity+json";
export const AP_CONTEXT = "https://www.w3.org/ns/activitystreams";
export const SECURITY_CONTEXT = "https://w3id.org/security/v1";
export const PUBLIC_AUDIENCE = "https://www.w3.org/ns/activitystreams#Public";
export const FEDIVERSE_MODULE = "fediverse";
// Outside text is flattened to plain text and capped: the free database is
// 500 MB and outside posts must never be the thing that fills it.
export const MAX_REMOTE_TEXT = 5000;
export const MAX_REMOTE_TITLE = 200;
export const MAX_REMOTE_POSTS_TOTAL = 20000;
export const MAX_REMOTE_POSTS_PER_DOMAIN_DAY = 300;
export const MAX_REMOTE_ACTORS = 10000;
// What may come in per day, from one site and from everybody. One activity
// writes up to about 17 rows, and the free plan has 100,000 a day for the
// whole forum. Taking something back may go on to twice that.
export const MAX_ACTIVITIES_SITE_DAY = 500;
export const MAX_ACTIVITIES_DAY = 2500;
// Each inbox costs a signed call per post, so the number has an end too. It
// counts the ones that stopped following as well: they still get our Deletes.
export const MAX_FOLLOWERS = 5000;
export const MAX_INBOXES_PER_SITE = 20;
export const MAX_INBOUND_BYTES = 256 * 1024;
export const MAX_FETCH_BYTES = 512 * 1024;
export const FETCH_TIMEOUT_MS = 8000;
export const ACTOR_CACHE_SECONDS = 2 * 24 * 3600;
// A signature that doesn't fit has us look for a new key, at most this often.
export const ACTOR_REFRESH_SECONDS = 300;
// A request may make 50 outside calls on the free plan; RSA signing costs
// about a millisecond, so one step delivers to at most this many inboxes.
export const INBOXES_PER_CHUNK = 6;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Federation answers only while the owner's module is on, guests can read the
// forum (a sign-in-only forum never federates; a failed read counts as closed)
// and SITE_ORIGIN is set: every id sent out has to keep the same address.
export async function federationLive(env) {
  if (!boundDb(env) || !originOf(env) || !(await isModuleOn(env, FEDIVERSE_MODULE))) return false;
  try {
    // A fresh read, not the isolate's copy: going private stops federation at once.
    return resolveSettings(await readSettingRows(env)).get(LOGIN_REQUIRED_SETTING)?.value === false;
  } catch {
    return false;
  }
}

// Is the owner taking every post back? True from POST /api/admin/fediverse/recall
// until the module is switched on again after it. Bind-free.
export const RECALL_KEY = "fediverse.recall";
export const RECALLING_SQL = `EXISTS (SELECT 1 FROM site_settings frs LEFT JOIN instance_modules frm ON frm.id = '${FEDIVERSE_MODULE}' ` +
  `WHERE frs.key = '${RECALL_KEY}' AND CAST(frs.value AS INTEGER) >= COALESCE(frm.updated_at, 0))`;
export const isRecalling = async (env) => Boolean((await db(env).prepare(`SELECT ${RECALLING_SQL} AS yes`).first()).yes);

export const originOf = (env) => configuredOrigin(env?.SITE_ORIGIN);

// --- keys -----------------------------------------------------------------

const KEY_ID = "site";
const BOX_PREFIX = "fkb1.";
const BOX_INFO = "wempos-forum fediverse key box v1";

async function boxKey(env) {
  const pepper = env?.PASSWORD_PEPPER;
  if (!isValidPasswordPepper(pepper)) throw new Error("PASSWORD_PEPPER is missing, so the fediverse key can't be sealed");
  const material = await crypto.subtle.importKey("raw", encoder.encode(pepper), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(BOX_INFO) },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}

const b64 = (bytes) => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
const unb64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

const pem = (label, der) =>
  "-----BEGIN " + label + "-----\n" + (b64(new Uint8Array(der)).match(/.{1,64}/g) || []).join("\n") + "\n-----END " + label + "-----\n";

function pemToDer(text) {
  const body = text.replace(/-----(BEGIN|END) [A-Z ]+-----/g, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/=]+$/.test(body)) return null;
  try { return unb64(body); } catch { return null; }
}

const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };

const keyCache = new WeakMap();

// The site key, made on first need (about 30 ms of CPU, once ever).
export function siteKey(env, create = true) {
  const cacheKey = boundDb(env);
  const cached = cacheKey ? keyCache.get(cacheKey) : undefined;
  if (cached) return cached;
  const pending = loadOrCreateKey(env, create).then((key) => {
    if (!key && cacheKey) keyCache.delete(cacheKey);
    return key;
  }, (error) => {
    if (cacheKey) keyCache.delete(cacheKey);
    throw error;
  });
  if (cacheKey) keyCache.set(cacheKey, pending);
  return pending;
}

async function openPrivate(env, sealed) {
  const bytes = unb64(sealed.slice(BOX_PREFIX.length));
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: encoder.encode(KEY_ID) }, await boxKey(env), bytes.slice(12),
  );
  return crypto.subtle.importKey("pkcs8", plain, RSA, false, ["sign"]);
}

async function loadOrCreateKey(env, create) {
  const database = db(env);
  const row = await database.prepare("SELECT public_pem, private_sealed FROM fedi_keys WHERE id = ?").bind(KEY_ID).first();
  if (row) return { publicPem: row.public_pem, privateKey: await openPrivate(env, row.private_sealed) };
  if (!create) return null;
  const pair = await crypto.subtle.generateKey(
    { ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["sign", "verify"],
  );
  const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(KEY_ID) }, await boxKey(env), pkcs8));
  const box = new Uint8Array(12 + sealed.length);
  box.set(iv);
  box.set(sealed, 12);
  // Two racing first requests: the first insert wins and both read it back.
  await database.prepare("INSERT OR IGNORE INTO fedi_keys (id, public_pem, private_sealed, created_at) VALUES (?, ?, ?, ?)")
    .bind(KEY_ID, pem("PUBLIC KEY", spki), BOX_PREFIX + b64(box), nowSeconds()).run();
  const stored = await database.prepare("SELECT public_pem, private_sealed FROM fedi_keys WHERE id = ?").bind(KEY_ID).first();
  if (!stored) throw new Error("the fediverse key could not be stored");
  return { publicPem: stored.public_pem, privateKey: await openPrivate(env, stored.private_sealed) };
}

// --- HTTP signatures --------------------------------------------------------

export async function sha256Base64(body) {
  const bytes = typeof body === "string" ? encoder.encode(body) : body;
  return b64(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

// Signs a request as `keyId` (an actor URL + "#main-key").
export async function signedHeaders(
  env, keyId, method, url, body,
) {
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

export function parseSignatureHeader(raw) {
  if (!raw || raw.length > 4096) return null;
  const fields = new Map();
  for (const match of raw.matchAll(/([a-zA-Z]{1,20})="([^"]*)"/g)) fields.set(String(match[1]).toLowerCase(), String(match[2]));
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
// has already checked Digest against the body. The host in the signature has to
// be ours, so a request signed for another server can't be sent on to us.
export async function verifySignature(env, request, parsed, publicPem) {
  if (parsed.algorithm !== "rsa-sha256" && parsed.algorithm !== "hs2019") return false;
  const required = request.method === "POST" ? ["(request-target)", "host", "date", "digest"] : ["(request-target)", "host", "date"];
  if (!required.every((name) => parsed.headers.includes(name))) return false;
  const url = new URL(request.url);
  const lines = [];
  for (const name of parsed.headers) {
    if (name === "(request-target)") {
      lines.push("(request-target): " + request.method.toLowerCase() + " " + url.pathname + url.search);
      continue;
    }
    const value = name === "host" ? new URL(originOf(env)).host : request.headers.get(name);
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

export function dateFresh(raw, now = Date.now()) {
  if (!raw) return false;
  const at = Date.parse(raw);
  return Number.isFinite(at) && Math.abs(now - at) <= 12 * 3600 * 1000;
}

// --- outbound fetch -----------------------------------------------------------

export function safeRemoteUrl(raw) {
  if (typeof raw !== "string" || raw.length > 600) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname;
  // No IP literals or local names: a remote server is a DNS name. A dot at the
  // end is the same server under another name, which would get past a block.
  if (/^[0-9.]+$/.test(host) || host.includes(":") || host.endsWith(".") || host === "localhost" || host.endsWith(".localhost") || !host.includes(".")) return null;
  return url;
}

export const domainOf = (raw) => {
  try { return new URL(raw).hostname.toLowerCase(); } catch { return ""; }
};

// The site a server belongs to, so that a.example.org and b.example.org count
// as one sender. Not the full public suffix list: under a short second level
// (co.uk, com.au) three parts count.
export function siteOf(domain) {
  const parts = domain.split(".");
  const short = parts.length > 2 && parts.at(-1).length === 2 && parts.at(-2).length <= 3;
  return parts.slice(short ? -3 : -2).join(".");
}

// The one way out. Workers can't reach a private network; a self-hosted forum
// can, so there every name is looked up first (like link previews do).
// Redirects aren't followed: one could point somewhere safeRemoteUrl refuses.
export async function outsideFetch(env, url, init) {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  if (env.SELF_HOSTED === "true" && !(await isPublicHost(new URL(url).hostname, { fetcher: fetch, signal }))) {
    throw new Error("that server isn't on the public internet");
  }
  return fetch(url, { ...init, redirect: "manual", signal });
}

// Reads a response body up to a cap (a remote server can't hand us a huge body).
export async function readCapped(message, cap) {
  const reader = message.body?.getReader();
  if (!reader) return "";
  const chunks = [];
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

const PUBLIC_NAMES = new Set([PUBLIC_AUDIENCE, "as:Public", "Public"]);
export const isPublicObject = (object) => [...idsOf(object.to), ...idsOf(object.cc)].some((id) => PUBLIC_NAMES.has(id));

export const isOwnAddress = (env, url) => domainOf(url) === domainOf(originOf(env));

// Only what a server says is ActivityPub: a file somebody uploaded there isn't
// an account of that server.
const AP_TYPE = /^application\/(?:activity|ld)\+json\s*(?:;|$)/i;

// The object at exactly this id on another server, or null.
export async function fetchJson(env, url, signAs) {
  const safe = safeRemoteUrl(url);
  if (!safe || isOwnAddress(env, safe.href)) return null;
  const headers = signAs
    ? await signedHeaders(env, signAs, "GET", safe.href, null)
    : new Headers({ Accept: AP_CONTENT_TYPE, "User-Agent": "WemposForum/1.0" });
  try {
    const response = await outsideFetch(env, safe.href, { headers });
    if (!response.ok || !AP_TYPE.test(response.headers.get("Content-Type") ?? "")) { await response.body?.cancel(); return null; }
    const text = await readCapped(response, MAX_FETCH_BYTES);
    if (text === null) return null;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function apJson(data, status = 200, extra = {}) {
  const headers = new Headers(extra);
  headers.set("Content-Type", AP_CONTENT_TYPE + "; charset=utf-8");
  headers.set("Vary", "Accept");
  headers.set("X-Content-Type-Options", "nosniff");
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "public, max-age=60");
  headers.set("Access-Control-Allow-Origin", "*");
  return new Response(JSON.stringify(data), { status, headers });
}

export function wantsActivityJson(request) {
  const accept = (request.headers.get("Accept") || "").toLowerCase();
  return accept.includes("application/activity+json") || accept.includes("application/ld+json");
}

// A field that may be a string, an object with an id, or a list of either.
export function idOf(value) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && !Array.isArray(value) && typeof value.id === "string") return value.id;
  return null;
}

export function idsOf(value) {
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return list.map(idOf).filter((id) => typeof id === "string");
}
