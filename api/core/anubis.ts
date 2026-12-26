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

// Anubis, the real one (owner order, Dec 16): "remove all the custom pizazz
// and make it stock Anubis ... a go porter, wine but go to workers". The
// forum no longer reimplements any of it. Upstream's own Go program
// (TecharoHQ/anubis, MIT, (c) 2025 Xe Iaso; version pinned in
// scripts/build-anubis.ts) is compiled to WebAssembly from upstream's
// release source and runs inside a Durable Object of this Worker, on the
// free plan. It runs in the subrequest-authentication mode its docs describe
// (TARGET=" "), and this Worker plays the part nginx plays in upstream's
// recipe
// (https://anubis.techaro.lol/docs/admin/configuration/subrequest-auth):
//
//   location /.within.website/ { proxy_pass anubis; }        -> anubisProxy
//   location / { auth_request .../api/check;                 -> anubisCheck
//                error_page 401 = 307 /.within.website/?redir=...; }
//
// Every decision (who passes, who is denied, who gets a challenge, what the
// challenge page looks like, the pass cookie) is Anubis's. Nothing here reads
// a policy, a User-Agent or a cookie. The policy is upstream's default
// (anubis/botPolicies.yaml).
//
// The one forum choice: if Anubis cannot be reached, the request is served
// (fail open) and a warning is logged, so a broken build never takes the
// forum down.
import { agentFromRequest } from "./agent-auth.ts";
import { readSession } from "./auth.ts";
import { captchaConfigured } from "./captcha.ts";

export const ANUBIS_RESERVED_PREFIX = "/.within.website/";
export const ANUBIS_CHECK_PATH = "/.within.website/x/cmd/anubis/api/check";
// What an /api caller gets instead of a redirect to an HTML challenge.
// public/js/api.js reloads the page on it, and the page gate takes over.
export const ANUBIS_API_CHALLENGE_ERROR = "captcha required";
// Token-authenticated machine endpoints: `auth_request off`, in nginx terms.
// The same goes for any /api caller with a session or an agent token (see
// signedIn): they have already proved who they are. The agent and discovery
// surfaces (/mcp, feeds, robots.txt, llms.txt, /.well-known/) are answered
// before worker.ts reaches the check, so they are never asked either.
// /api/key/ (member API keys, G7) is exempt by PATH, like the relays: a script
// holding a key has no browser to solve a challenge, and the routes answer 401
// without a valid key, are rate limited per IP before any database read, and
// only exist while the user-api-keys module is on. No header skips the check.
// /api/admin/import/upload/ is the same: `pnpm import:run` has a one-time key
// (api/import/upload-key.ts), everyone else needs the owner's session.
const UNCHECKED_PREFIXES = Object.freeze(["/api/automod/", "/api/relay/", "/api/chat-link/", "/api/key/", "/api/admin/import/upload/"]);

const RUNTIME_NAME = "anubis";
const POLICY_PATH = "/etc/anubis/botPolicies.yaml";
const BOOT_ATTEMPTS = 200;
const BOOT_RETRY_MS = 10;
const ASK_TIMEOUT_MS = 12_000;
// The first request, sent until the program answers. It is a well-formed
// check (Anubis logs an error for one without an address).
const BOOT_PROBE_HEADERS: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ["X-Real-IP", "127.0.0.1"], ["User-Agent", "wempos-forum-boot-probe"],
]);
// Set here from what Cloudflare tells the Worker; a visitor's own copies are
// dropped first, so nobody can hand Anubis a made-up address.
const FORWARDED_HEADERS = Object.freeze([
  "X-Real-IP", "X-Forwarded-For", "X-Forwarded-Proto", "X-Forwarded-Host", "X-Forwarded-Uri", "X-Original-Uri",
]);
// The visitor's address rides to the Durable Object at the end of the request
// URL, because headers did not get it there: on beta (Dec 16) Anubis said
// "X-Real-IP header is not set" with the address sent as X-Real-IP and again
// under a header of our own. The object cuts it off the URL before Anubis
// sees the request. Always added, even when empty, so a visitor's own copy
// in the query is never the last one.
const CLIENT_ADDRESS_PARAM = "anubis-client-address";
// What Anubis is told when Cloudflare gives the Worker no address: the zone's
// "Remove visitor IP headers" Managed Transform takes CF-Connecting-IP away
// before the Worker runs (on for wempos-forum.com, Dec 16). Without any
// address Anubis refuses to work at all. This one is reserved for
// documentation (RFC 5737), so no policy rule matches it: Anubis still
// challenges and denies by User-Agent, but its rules that go by address
// (the verified search crawlers) cannot match, and a pass is not tied to
// the visitor's address.
const UNKNOWN_ADDRESS = "192.0.2.1";
const KEY_INFO = "wempos-forum anubis ed25519 seed v1";
const SEED_BITS = 256;

type HeaderPair = [name: string, value: string];
// What one request to the program resolves to (anubis/shim/bridge_js.go).
export interface AnubisAnswer {
  status: number;
  headers: Iterable<HeaderPair>;
  body: Uint8Array;
}
export type AnubisSend = (
  method: string, url: string, headers: ReadonlyArray<readonly [string, string]>, body: Uint8Array | null,
) => Promise<AnubisAnswer>;
type FsDone = (error: Error | null, result?: unknown) => void;
interface GoRuntime {
  argv: string[];
  env: Record<string, string>;
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}
// The globals Go's glue (wasm_exec.js) installs, and the fetch hook the
// program's bridge adds once it listens.
interface AnubisGlobals {
  Go: new () => GoRuntime;
  fs: Record<string, unknown>;
  __anubisFetch?: AnubisSend;
}
const goGlobals = globalThis as typeof globalThis & AnubisGlobals;
interface SeedEnv { readonly ANUBIS_SECRET?: unknown; readonly PASSWORD_PEPPER?: unknown }
interface HostEnv { readonly SITE_ORIGIN?: unknown; readonly ADMIN_ORIGIN?: unknown }

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// A stable signing seed for Anubis (its ED25519_PRIVATE_KEY_HEX), derived
// from the forum's own secret, so passes survive a restart. With no
// secret, Anubis makes a random key on each start, as upstream does.
async function signingSeedHex(env: SeedEnv | null | undefined): Promise<string> {
  const secret = String((env && (env.ANUBIS_SECRET || env.PASSWORD_PEPPER)) || "");
  if (!secret) return "";
  const encoder = new TextEncoder();
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_INFO) }, material, SEED_BITS,
  );
  return [...new Uint8Array(bits)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function adminHost(env: HostEnv): string {
  try {
    return env.ADMIN_ORIGIN ? new URL(String(env.ADMIN_ORIGIN)).host : "";
  } catch {
    return "";
  }
}

function siteHost(env: HostEnv): string {
  try {
    return new URL(String(env.SITE_ORIGIN)).host;
  } catch {
    return "";
  }
}

// Go reads its policy with ordinary file calls. Its JavaScript glue
// (wasm_exec.js) answers every one with "not implemented", so the few calls a
// read needs are answered here from memory. Read-only, and only these files.
function mountFiles(files: ReadonlyMap<string, Uint8Array>): void {
  const fs = goGlobals.fs;
  const open = new Map<number, { bytes: Uint8Array; at: number }>();
  let nextFd = 100;
  const missing = () => Object.assign(new Error("no such file"), { code: "ENOENT" });
  const stat = (bytes: Uint8Array) => ({
    dev: 0, ino: 0, mode: 0o100444, nlink: 1, uid: 0, gid: 0, rdev: 0, size: bytes.length, blksize: 4096,
    blocks: Math.ceil(bytes.length / 512), atimeMs: 0, mtimeMs: 0, ctimeMs: 0, isDirectory: () => false,
  });
  const statPath = (path: string, done: FsDone): void => {
    const bytes = files.get(path);
    return bytes ? done(null, stat(bytes)) : done(missing());
  };
  fs.stat = statPath;
  fs.lstat = statPath;
  fs.open = (path: string, _flags: unknown, _mode: unknown, done: FsDone): void => {
    const bytes = files.get(path);
    if (!bytes) return done(missing());
    open.set(nextFd, { bytes, at: 0 });
    return done(null, nextFd++);
  };
  fs.fstat = (fd: number, done: FsDone): void => {
    const file = open.get(fd);
    return file ? done(null, stat(file.bytes)) : done(missing());
  };
  fs.read = (
    fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null, done: FsDone,
  ): void => {
    const file = open.get(fd);
    if (!file) return done(missing());
    const from = position === null ? file.at : Number(position);
    const chunk = file.bytes.subarray(from, from + length);
    buffer.set(chunk, offset);
    if (position === null) file.at += chunk.length;
    return done(null, chunk.length);
  };
  fs.close = (fd: number, done: FsDone): void => done(open.delete(fd) ? null : missing());
}

// anubisEnv(env) -> the environment Anubis starts with (upstream reads its
// flags from environment variables). JWT_RESTRICTION_HEADER: stock Anubis
// ties a pass to X-Real-IP, so a visitor whose address changes mid-visit
// (phone networks, wifi to mobile data) had every later script sent back to
// the challenge. The owner chose (2026-12-16) to tie it to the browser's
// User-Agent instead: the pass survives an address change, and a copied
// cookie still only works with the same User-Agent.
export async function anubisEnv(env: SeedEnv & HostEnv): Promise<Record<string, string>> {
  const out: Record<string, string> = { JWT_RESTRICTION_HEADER: "User-Agent" };
  const seed = await signingSeedHex(env);
  if (seed) out.ED25519_PRIVATE_KEY_HEX = seed;
  // The admin panel's host (api/admin-host.ts) is this forum too, so a
  // challenge solved there may send the browser back there.
  const hosts = [siteHost(env), adminHost(env)].filter(Boolean);
  if (hosts.length) out.REDIRECT_DOMAINS = hosts.join(",");
  return out;
}

// startAnubis({ module, policy, env }) -> send(method, url, headerPairs, body)
// Starts upstream's program (a compiled WebAssembly.Module of ./cmd/anubis)
// under Go's own glue, which must already be loaded (globalThis.Go), and
// waits until it listens. `send` makes one HTTP request to it through the
// bridge in anubis/shim/bridge_js.go and resolves to { status, headers, body }.
// `env` is the program's environment, exactly the variables upstream's docs
// list. One program per isolate.
export async function startAnubis({ module, policy, env }: {
  module: WebAssembly.Module; policy: string; env: Readonly<Record<string, string>>;
}): Promise<AnubisSend> {
  const go = new goGlobals.Go();
  mountFiles(new Map([[POLICY_PATH, new TextEncoder().encode(policy)]]));
  go.argv = ["anubis"];
  go.env = { TARGET: " ", POLICY_FNAME: POLICY_PATH, ...env };
  const instance = await WebAssembly.instantiate(module, go.importObject);
  let exited = false;
  void go.run(instance).finally(() => {
    exited = true;
  });
  let failure: unknown = new Error("Anubis did not start");
  for (let attempt = 0; attempt < BOOT_ATTEMPTS && !exited; attempt += 1) {
    await sleep(BOOT_RETRY_MS);
    const bridge = goGlobals.__anubisFetch;
    if (typeof bridge !== "function") continue;
    try {
      await bridge("GET", "http://anubis" + ANUBIS_CHECK_PATH, BOOT_PROBE_HEADERS, null);
      return (...request) => {
        if (exited) throw new Error("Anubis has exited");
        return bridge(...request);
      };
    } catch (error) {
      // Not listening yet.
      failure = error;
    }
  }
  throw failure;
}

// withAddress(url, address) -> the URL with the address on the end;
// takeAddress(url) -> [the URL as it was, the address].
function withAddress(url: string, address: string): string {
  return url + (url.includes("?") ? "&" : "?") + CLIENT_ADDRESS_PARAM + "=" + encodeURIComponent(address);
}

function takeAddress(url: string): [url: string, address: string] {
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

// anubisRequestParts(request) -> [url, header pairs] for Anubis, from a
// request ask() sent: the URL without the address, and the request's own
// headers with the address as X-Real-IP and X-Forwarded-For.
export function anubisRequestParts(request: Request): [url: string, pairs: HeaderPair[]] {
  const [url, address] = takeAddress(request.url);
  const dropped = new Set(["x-real-ip", "x-forwarded-for"]);
  const pairs: HeaderPair[] = [...request.headers].filter(([name]) => !dropped.has(name.toLowerCase()));
  if (address) pairs.push(["X-Real-IP", address], ["X-Forwarded-For", address]);
  return [url, pairs];
}

// Anubis's answer as a Response, unpacked when Anubis compressed it.
export function anubisResponse(answer: Awaited<ReturnType<AnubisSend>>): Response {
  const headers = new Headers();
  for (const [name, value] of answer.headers) headers.append(name, value);
  const packed = headers.get("Content-Encoding") === "gzip";
  if (packed) for (const name of ["Content-Encoding", "Content-Length"]) headers.delete(name);
  const bytes = answer.body.byteLength ? answer.body : null;
  const body = packed && bytes ? new Response(bytes).body?.pipeThrough(new DecompressionStream("gzip")) : bytes;
  return new Response(body ?? null, { status: answer.status, headers });
}

let running: Promise<AnubisSend> | undefined;

// The Durable Object that runs the one Anubis for the whole forum, so its
// in-memory challenge store is shared by every visitor, exactly as on a
// single server. The program starts on the first request after the object
// wakes (about a third of a second) and stays up while there are visitors.
// Durable Objects get 30 s of CPU per request on the free plan too; a plain
// free Worker gets 10 ms, which is not enough to start a Go program.
export class AnubisRuntime {
  readonly env: SeedEnv & HostEnv;

  constructor(_ctx: DurableObjectState, env: SeedEnv & HostEnv) {
    this.env = env;
  }

  async boot(): Promise<AnubisSend> {
    // Built by scripts/build-anubis.ts (git-ignored): upstream compiled to
    // WebAssembly, and Go's JavaScript glue, which defines globalThis.Go.
    await import("../../anubis/build/wasm_exec.js");
    const [{ default: module }, { default: policy }] = await Promise.all([
      import("../../anubis/build/anubis.wasm"), import("../../anubis/botPolicies.yaml"),
    ]);
    return startAnubis({ module, policy, env: await anubisEnv(this.env) });
  }

  async fetch(request: Request): Promise<Response> {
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
      // The program died; the next request starts a fresh one.
      running = undefined;
      throw error;
    }
    return anubisResponse(answer);
  }
}

// ask(request, env, path[, withBody]) -> Anubis's own Response for `path`,
// or null when it could not be reached. The request's headers go along as
// they are, plus the forwarding headers nginx would set.
async function ask(request: Request, env: Env, path: string, withBody = false): Promise<Response | null> {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  for (const name of FORWARDED_HEADERS) headers.delete(name);
  const clientIp = (request.headers.get("CF-Connecting-IP") || "").trim() || UNKNOWN_ADDRESS;
  headers.set("X-Forwarded-Proto", url.protocol.replace(":", ""));
  headers.set("X-Forwarded-Host", url.host);
  headers.set("X-Forwarded-Uri", url.pathname + url.search);
  headers.set("X-Original-Uri", url.pathname + url.search);
  // Anubis turns away one in 64 challenges from anyone who can't take gzip
  // (lib/http.go), so it always hears gzip; AnubisRuntime unpacks the answer
  // and Cloudflare compresses it again for the visitor.
  headers.set("Accept-Encoding", "gzip");
  const init: RequestInit = {
    method: request.method, headers, redirect: "manual", signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
  };
  if (withBody && request.body) {
    init.body = await request.arrayBuffer();
  } else if (!withBody) {
    // proxy_pass_request_body off: the check never needs the body.
    init.method = "GET";
    headers.delete("Content-Length");
    headers.delete("Content-Type");
  }
  try {
    // A missing binding lands in the catch below, like any other failure.
    const runtime = env.ANUBIS?.getByName(RUNTIME_NAME);
    if (!runtime) throw new Error("no ANUBIS binding");
    return await runtime.fetch(new Request(withAddress("http://" + url.host + path, clientIp), init));
  } catch (error) {
    console.warn("Anubis could not be reached; serving without the check:", error instanceof Error ? error.name : "error");
    return null;
  }
}

function jsonReply(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

// Anubis only sends visitors back to the hosts it was started with. A forum
// with no SITE_ORIGIN (a fresh community copy on workers.dev) has none to give
// it, and Anubis would then redirect anywhere. So such a forum may only send a
// visitor to the host they are already on, or to its admin host.
function leavesForum(answer: Response, url: URL, env: HostEnv): boolean {
  const location = answer.headers.get("Location");
  if (!location || siteHost(env)) return false;
  try {
    const { host } = new URL(location, url);
    return !host || ![url.host, adminHost(env)].includes(host);
  } catch {
    return true;
  }
}

// anubisProxy(request, env) -> Anubis's answer for a /.within.website/**
// request (its challenge page, assets and pass endpoint), untouched; null for
// any other path or when Anubis is not configured.
export async function anubisProxy(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(ANUBIS_RESERVED_PREFIX) || !captchaConfigured(env)) return null;
  const answer = await ask(request, env, url.pathname + url.search, true);
  if (answer && leavesForum(answer, url, env)) return jsonReply(400, "That link leads to another site.");
  return answer || new Response("Anubis is not reachable right now. Please try again in a moment.", {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "5" },
  });
}

// A signed-in member (a session row with a user) or a configured agent
// token. Both lookups are read-only SELECTs; a lookup failure counts as no.
async function signedIn(request: Request, env: Env): Promise<boolean> {
  try {
    const session = await readSession(request, env);
    if (session && session.user) return true;
    return Boolean(await agentFromRequest(request, env));
  } catch {
    return false;
  }
}

// anubisCheck(request, env) -> null to serve the request, or the Response
// that replaces it. 200 from Anubis's check passes. 401 means "this visitor
// needs a challenge": a page is sent to Anubis's challenge with a 307, as in
// upstream's recipe, and an /api caller gets a JSON 401. A 403 is Anubis's
// deny, passed on as it is. Anything else means Anubis itself is in trouble,
// and the request is served (fail open).
export async function anubisCheck(request: Request, env: Env): Promise<Response | null> {
  if (!captchaConfigured(env)) return null;
  const url = new URL(request.url);
  if (UNCHECKED_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) return null;
  const api = url.pathname.startsWith("/api/");
  if (api && await signedIn(request, env)) return null;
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
