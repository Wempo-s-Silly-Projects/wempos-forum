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

// Stock Anubis as the forum's CAPTCHA. Upstream's own Go program
// (TecharoHQ/anubis, MIT, (c) 2025 Xe Iaso; version pinned in
// scripts/build-anubis.js) is compiled to WebAssembly and runs inside a
// Durable Object of this Worker, on the free plan. It runs in its
// subrequest-authentication mode (TARGET=" "), and this Worker plays nginx's
// part in upstream's recipe
// (https://anubis.techaro.lol/docs/admin/configuration/subrequest-auth):
//
//   location /.within.website/ { proxy_pass anubis; }        -> anubisProxy
//   location / { auth_request .../api/check;                 -> anubisCheck
//                error_page 401 = 307 /.within.website/?redir=...; }
//
// Every decision (who passes, who is denied, who gets a challenge, the
// challenge page, the pass cookie) is Anubis's. Nothing here reads a policy,
// a User-Agent or a cookie. The policy is upstream's default
// (anubis/botPolicies.yaml).
//
// The one forum choice: if Anubis can't be reached, the request is served
// (fail open) and a warning is logged, so a broken build never takes the
// forum down.
import { captchaConfigured } from "./captcha.js";
import { ALTCHA_PASS, altchaGate } from "./altcha.js";

export const ANUBIS_RESERVED_PREFIX = "/.within.website/";
export const ANUBIS_CHECK_PATH = "/.within.website/x/cmd/anubis/api/check";
// What an /api caller gets instead of a redirect to an HTML challenge. The
// browser app reloads the page on it, and the page gate takes over.
export const ANUBIS_API_CHALLENGE_ERROR = "captcha required";
// Machine endpoints with their own tokens: `auth_request off`, in nginx
// terms. A script holding a member API key has no browser to solve a
// challenge; those routes answer 401 without a valid key and are rate
// limited per IP first. No header skips the check, only the path. An app
// trading its code (/api/app-signin) has no browser either, and no session yet.
const UNCHECKED_PREFIXES = Object.freeze(["/api/automod/", "/api/relay/", "/api/key/", "/api/admin/import/upload/", "/api/admin/import/packed/", "/api/app-signin"]);

const RUNTIME_NAME = "anubis";
const POLICY_PATH = "/etc/anubis/botPolicies.yaml";
const BOOT_ATTEMPTS = 200;
const BOOT_RETRY_MS = 10;
const ASK_TIMEOUT_MS = 12_000;
// Sent until the program answers. A well-formed check: Anubis logs an error
// for one without an address.
const BOOT_PROBE_HEADERS = Object.freeze([["X-Real-IP", "127.0.0.1"], ["User-Agent", "wempos-forum-boot-probe"]]);
// Set here from what Cloudflare tells the Worker; a visitor's own copies are
// dropped first, so nobody can hand Anubis a made-up address.
const FORWARDED_HEADERS = Object.freeze([
  "X-Real-IP", "X-Forwarded-For", "X-Forwarded-Proto", "X-Forwarded-Host", "X-Forwarded-Uri", "X-Original-Uri",
]);
// The visitor's address rides to the Durable Object at the end of the URL,
// because headers didn't get it there (beta, Dec 16). The object cuts it off
// before Anubis sees the request. Always added, even when empty, so a
// visitor's own copy in the query is never the last one.
const CLIENT_ADDRESS_PARAM = "anubis-client-address";
// Used when Cloudflare gives the Worker no address (the zone's "Remove
// visitor IP headers" transform). RFC 5737 documentation space, so no policy
// rule matches it: Anubis still challenges and denies by User-Agent, but its
// address rules can't match.
const UNKNOWN_ADDRESS = "192.0.2.1";
const KEY_INFO = "wempos-forum anubis ed25519 seed v1";
const SEED_BITS = 256;

const encoder = new TextEncoder();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const toHex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

// A stable signing seed (Anubis's ED25519_PRIVATE_KEY_HEX) derived from the
// forum's own secret, so passes survive a restart. With no secret, Anubis
// makes a random key on each start, as upstream does.
async function signingSeedHex(env) {
  const secret = String(env?.ANUBIS_SECRET || env?.PASSWORD_PEPPER || "");
  if (!secret) return "";
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_INFO) }, material, SEED_BITS,
  );
  return toHex(new Uint8Array(bits));
}

function hostOf(origin) {
  try {
    return origin ? new URL(String(origin)).host : "";
  } catch {
    return "";
  }
}

// Go reads its policy with ordinary file calls, and its JavaScript glue
// answers every one with "not implemented", so the few calls a read needs
// are answered here from memory. Read-only, and only these files.
function mountFiles(fs, files) {
  const open = new Map();
  let nextFd = 100;
  const missing = () => Object.assign(new Error("no such file"), { code: "ENOENT" });
  const stat = (bytes) => ({
    dev: 0, ino: 0, mode: 0o100444, nlink: 1, uid: 0, gid: 0, rdev: 0, size: bytes.length, blksize: 4096,
    blocks: Math.ceil(bytes.length / 512), atimeMs: 0, mtimeMs: 0, ctimeMs: 0, isDirectory: () => false,
  });
  const statPath = (path, done) => {
    const bytes = files.get(path);
    return bytes ? done(null, stat(bytes)) : done(missing());
  };
  fs.stat = statPath;
  fs.lstat = statPath;
  fs.open = (path, _flags, _mode, done) => {
    const bytes = files.get(path);
    if (!bytes) return done(missing());
    open.set(nextFd, { bytes, at: 0 });
    return done(null, nextFd++);
  };
  fs.fstat = (fd, done) => {
    const file = open.get(fd);
    return file ? done(null, stat(file.bytes)) : done(missing());
  };
  fs.read = (fd, buffer, offset, length, position, done) => {
    const file = open.get(fd);
    if (!file) return done(missing());
    const from = position === null ? file.at : Number(position);
    const chunk = file.bytes.subarray(from, from + length);
    buffer.set(chunk, offset);
    if (position === null) file.at += chunk.length;
    return done(null, chunk.length);
  };
  fs.close = (fd, done) => done(open.delete(fd) ? null : missing());
}

/**
 * anubisEnv(env) -> the environment Anubis starts with (upstream reads its
 * flags from environment variables). A pass is tied to the browser's
 * User-Agent instead of stock X-Real-IP (owner, 2026-12-16), so it survives
 * an address change mid-visit while a copied cookie still needs the same
 * User-Agent.
 * @returns {Promise<Record<string, string>>}
 */
export async function anubisEnv(env) {
  const out = { JWT_RESTRICTION_HEADER: "User-Agent" };
  const seed = await signingSeedHex(env);
  if (seed) out.ED25519_PRIVATE_KEY_HEX = seed;
  // The admin panel's host is this forum too, so a challenge solved there may
  // send the browser back there.
  const hosts = [hostOf(env?.SITE_ORIGIN), hostOf(env?.ADMIN_ORIGIN)].filter(Boolean);
  if (hosts.length) out.REDIRECT_DOMAINS = hosts.join(",");
  return out;
}

/**
 * startAnubis({ module, policy, env }) -> send(method, url, headerPairs, body)
 * Starts upstream's program under Go's glue (globalThis.Go must be loaded)
 * and waits until it listens. send() makes one HTTP request to it through
 * the bridge in anubis/shim/bridge_js.go and resolves to
 * { status, headers, body }. One program per isolate.
 */
export async function startAnubis({ module, policy, env }) {
  const go = new globalThis.Go();
  mountFiles(globalThis.fs, new Map([[POLICY_PATH, encoder.encode(policy)]]));
  go.argv = ["anubis"];
  go.env = { TARGET: " ", POLICY_FNAME: POLICY_PATH, ...env };
  const instance = await WebAssembly.instantiate(module, go.importObject);
  let exited = false;
  go.run(instance).finally(() => {
    exited = true;
  });
  let failure = new Error("Anubis did not start");
  for (let attempt = 0; attempt < BOOT_ATTEMPTS && !exited; attempt += 1) {
    await sleep(BOOT_RETRY_MS);
    const bridge = globalThis.__anubisFetch;
    if (typeof bridge !== "function") continue;
    try {
      await bridge("GET", "http://anubis" + ANUBIS_CHECK_PATH, BOOT_PROBE_HEADERS, null);
      return (...request) => {
        if (exited) throw new Error("Anubis has exited");
        return bridge(...request);
      };
    } catch (error) {
      failure = error; // not listening yet
    }
  }
  throw failure;
}

function withAddress(url, address) {
  return url + (url.includes("?") ? "&" : "?") + CLIENT_ADDRESS_PARAM + "=" + encodeURIComponent(address);
}

function takeAddress(url) {
  const at = url.lastIndexOf(CLIENT_ADDRESS_PARAM + "=");
  if (at < 1 || !"?&".includes(url.charAt(at - 1))) return [url, ""];
  let address = "";
  try {
    address = decodeURIComponent(url.slice(at + CLIENT_ADDRESS_PARAM.length + 1));
  } catch {
    // Not ours; no address.
  }
  return [url.slice(0, at - 1), address];
}

/**
 * anubisRequestParts(request) -> [url, headerPairs] for Anubis: the URL
 * without the address, and the request's own headers with the address as
 * X-Real-IP and X-Forwarded-For.
 */
export function anubisRequestParts(request) {
  const [url, address] = takeAddress(request.url);
  const dropped = new Set(["x-real-ip", "x-forwarded-for"]);
  const pairs = [...request.headers].filter(([name]) => !dropped.has(name.toLowerCase()));
  if (address) pairs.push(["X-Real-IP", address], ["X-Forwarded-For", address]);
  return [url, pairs];
}

/** What the program answered, as a Response, unpacked when it was compressed. */
export function anubisResponse({ status, headers: pairs, body }) {
  const headers = new Headers();
  for (const [name, value] of pairs) headers.append(name, value);
  const bytes = body.byteLength ? body : null;
  if (headers.get("Content-Encoding") !== "gzip") return new Response(bytes, { status, headers });
  headers.delete("Content-Encoding");
  headers.delete("Content-Length");
  return new Response(bytes && new Response(bytes).body.pipeThrough(new DecompressionStream("gzip")), { status, headers });
}

let running;

// The Durable Object that runs the one Anubis for the whole forum, so its
// in-memory challenge store is shared by every visitor, as on one server. A
// Durable Object gets 30 s of CPU per request on the free plan; a plain free
// Worker gets 10 ms, not enough to start a Go program. That's also why the
// owner's sealed pepper copy is made here, in an object of its own
// (api/pepper-copy.js), and old argon2 passwords are checked in another
// (api/import/argon2.js): a second class would make a release hard to undo.
export class AnubisRuntime {
  constructor(_ctx, env) {
    this.env = env;
  }

  async boot() {
    // Built by scripts/build-anubis.js (git-ignored): upstream compiled to
    // WebAssembly, and Go's glue, which defines globalThis.Go.
    await import("../../anubis/build/wasm_exec.js");
    const [{ default: module }, { default: policy }] = await Promise.all([
      import("../../anubis/build/anubis.wasm"), import("../../anubis/botPolicies.yaml"),
    ]);
    return startAnubis({ module, policy, env: await anubisEnv(this.env) });
  }

  async fetch(request) {
    if (new URL(request.url).pathname === "/internal/pepper-copy") {
      const { sealInObject } = await import("../pepper-copy.js");
      return sealInObject(request, this.env);
    }
    if (new URL(request.url).pathname === "/internal/argon2") {
      const { argon2InObject } = await import("../import/argon2.js");
      return argon2InObject(request);
    }
    running ??= this.boot().catch((error) => {
      running = undefined;
      throw error;
    });
    const send = await running;
    const body = request.body ? new Uint8Array(await request.arrayBuffer()) : null;
    const [url, pairs] = anubisRequestParts(request);
    let answer;
    try {
      answer = await send(request.method, url, pairs, body);
    } catch (error) {
      running = undefined; // the program died; the next request starts a fresh one
      throw error;
    }
    return anubisResponse(answer);
  }
}

function askInit(request, url, withBody) {
  const headers = new Headers(request.headers);
  for (const name of FORWARDED_HEADERS) headers.delete(name);
  headers.set("X-Forwarded-Proto", url.protocol.replace(":", ""));
  headers.set("X-Forwarded-Host", url.host);
  headers.set("X-Forwarded-Uri", url.pathname + url.search);
  headers.set("X-Original-Uri", url.pathname + url.search);
  // Anubis turns away one in 64 challenges from anyone who can't take gzip
  // (lib/http.go), so it always hears that we can; anubisResponse unpacks it.
  headers.set("Accept-Encoding", "gzip");
  const init = { method: request.method, headers, redirect: "manual", signal: AbortSignal.timeout(ASK_TIMEOUT_MS) };
  if (!withBody) {
    // proxy_pass_request_body off: the check never needs the body.
    init.method = "GET";
    headers.delete("Content-Length");
    headers.delete("Content-Type");
  }
  return init;
}

// ask(request, env, path[, withBody]) -> Anubis's own Response for path, or
// null when it couldn't be reached.
async function ask(request, env, path, withBody = false) {
  const url = new URL(request.url);
  const init = askInit(request, url, withBody);
  const clientIp = (request.headers.get("CF-Connecting-IP") || "").trim() || UNKNOWN_ADDRESS;
  try {
    if (withBody && request.body) init.body = await request.arrayBuffer();
    const runtime = env?.ANUBIS?.getByName(RUNTIME_NAME);
    if (!runtime) throw new Error("no ANUBIS binding");
    return await runtime.fetch(new Request(withAddress("http://" + url.host + path, clientIp), init));
  } catch (error) {
    console.warn("Anubis could not be reached; serving without the check:", error instanceof Error ? error.name : "error");
    return null;
  }
}

function jsonReply(status, error) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

/**
 * Anubis only sends visitors on to the hosts it was started with. A forum
 * without SITE_ORIGIN (a fresh copy on workers.dev) has none to give it, and
 * Anubis would redirect anywhere. There, only the host the visitor is on and
 * the admin host are fine.
 */
function leavesForum(answer, url, env) {
  const location = answer.headers.get("Location");
  if (!location || hostOf(env?.SITE_ORIGIN)) return false;
  if (!URL.canParse(location, url)) return true;
  const { host } = new URL(location, url);
  return !host || ![url.host, hostOf(env?.ADMIN_ORIGIN)].includes(host);
}

/**
 * anubisProxy(request, env) -> Anubis's answer for a /.within.website/**
 * request (challenge page, assets, pass endpoint), untouched; null for any
 * other path or when Anubis isn't configured.
 */
export async function anubisProxy(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(ANUBIS_RESERVED_PREFIX) || !captchaConfigured(env)) return null;
  const answer = await ask(request, env, url.pathname + url.search, true);
  if (answer && leavesForum(answer, url, env)) return jsonReply(400, "That link leads to another site.");
  return answer || new Response("Anubis is not reachable right now. Please try again in a moment.", {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "5" },
  });
}

const nobodySignedIn = async () => false;

/**
 * anubisCheck(request, env, signedIn) -> null to serve the request, or the
 * Response that replaces it. signedIn(request, env) says whether an /api
 * caller already proved who they are (a session or an agent token); those
 * skip the check, and a lookup failure counts as no. 200 from Anubis passes;
 * 401 means a challenge (a page gets a 307 to it, an /api caller a JSON 401);
 * 403 is Anubis's deny. Anything else means Anubis is in trouble, and the
 * request is served (fail open).
 */
export async function anubisCheck(request, env, signedIn = nobodySignedIn) {
  // Declared native clients under the altcha mode are Altcha's business,
  // not Anubis's (docs/native-clients.md). Before every early-out below, so
  // a forum running altcha without an ANUBIS binding still gates them.
  const altcha = await altchaGate(request, env, signedIn);
  if (altcha === ALTCHA_PASS) return null;
  if (altcha) return altcha;
  if (!captchaConfigured(env)) return null;
  const url = new URL(request.url);
  if (UNCHECKED_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) return null;
  const api = url.pathname.startsWith("/api/");
  if (api && await signedIn(request, env).catch(() => false)) return null;
  const verdict = await ask(request, env, ANUBIS_CHECK_PATH);
  if (!verdict || verdict.status === 200) return null;
  if (verdict.status === 401) {
    if (api) return jsonReply(401, ANUBIS_API_CHALLENGE_ERROR);
    const redir = encodeURIComponent(url.origin + url.pathname + url.search);
    return new Response(null, {
      status: 307,
      headers: { Location: ANUBIS_RESERVED_PREFIX + "?redir=" + redir, "Cache-Control": "no-store" },
    });
  }
  if (verdict.status === 403) return api ? jsonReply(403, "Access denied.") : verdict;
  console.warn("Anubis answered the check with an unexpected status; serving without the check:", verdict.status);
  return null;
}
