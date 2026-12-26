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
/* global process, console, Buffer, Headers, Response, URL, URLSearchParams, setTimeout */

// The sign-in lab: forum + accounts + blog + chat booted together in real
// workerd (Miniflare, from the forum's own wrangler), each bundled from its
// own entry file, wired with named-entrypoint service bindings that carry
// props.caller, one shared D1 for forum + accounts, and every Worker on its
// public host name. See README.md.

import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CALLEE_KEY_VARS, CALLER_KEY_VARS, D1, D1_HANDLES, DOORS, FORUM_ROOT, GENEROUS_LIMIT, HOSTS, LEGACY,
  RATE_LIMITS, REPOS, SERVICE_BINDINGS, SETUP_SECRET, VARS, WORKER_NAMES, labKey, migrationsFor, missingRepos,
  workersFor,
} from "./bindings.mjs";
import { applyMigrations } from "./sql.mjs";

// pnpm keeps miniflare and esbuild next to wrangler in its store, so resolve
// from wrangler's real path.
const wranglerRequire = createRequire(realpathSync(join(FORUM_ROOT, "node_modules", "wrangler", "package.json")));
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire("miniflare");
const esbuild = wranglerRequire("esbuild");

export { HOSTS, labKey };
export const PROBE_CALLERS = ["accounts", "forum", "forum-beta", "chat", "blog", "evil"];

// ---- bundling ---------------------------------------------------------------

// The forum's Anubis wasm is git-ignored build output and only loads when
// CAPTCHA is "anubis"; the lab runs CAPTCHA=off, so those imports become
// empty modules instead of needing scripts/build-anubis.ts.
const stubAnubisBuild = {
  name: "lab-stub-anubis-build",
  setup(build) {
    build.onResolve({ filter: /anubis\/build\// }, (args) => ({ path: args.path, namespace: "lab-stub" }));
    build.onLoad({ filter: /.*/, namespace: "lab-stub" }, () => ({ contents: "export default undefined;", loader: "js" }));
  },
};

// ---- sources ----------------------------------------------------------------

// LAB_SOURCE=worktree (default): bundle what is on disk in each checkout.
// LAB_SOURCE=head: bundle each repo's committed HEAD (git archive, cached by
// SHA), so a half-saved edit in a shared checkout cannot break a run.
export function resolveRoots(source = process.env.LAB_SOURCE || "worktree") {
  if (source === "worktree") return { ...REPOS, nodeModules: {} };
  if (source !== "head") throw new Error(`LAB_SOURCE must be worktree or head, not ${source}`);
  const roots = { nodeModules: {} };
  // Inside the checkout, not the shared temp dir, where others could plant files.
  const cache = join(FORUM_ROOT, "node_modules", ".cache", "signin-lab-src");
  for (const [name, repo] of Object.entries(REPOS)) {
    const sha = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const dir = join(cache, `${name}-${sha}`);
    if (!existsSync(join(dir, ".lab-complete"))) {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      const tar = execFileSync("git", ["-C", repo, "archive", "--format=tar", sha], { maxBuffer: 1 << 30 });
      execFileSync("tar", ["-x", "-C", dir], { input: tar, maxBuffer: 1 << 30 });
      writeFileSync(join(dir, ".lab-complete"), sha);
    }
    roots[name] = dir;
    roots.nodeModules[name] = join(repo, "node_modules");
  }
  return roots;
}

const bundleCache = new Map();

export async function bundleWorker(name, roots) {
  const { entry } = workersFor(roots)[name];
  if (bundleCache.has(entry)) return bundleCache.get(entry);
  const result = await esbuild.build({
    nodePaths: roots.nodeModules[name] ? [roots.nodeModules[name]] : [],
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["workerd", "worker", "browser"],
    target: "es2024",
    write: false,
    metafile: true,
    outfile: `${name}.js`,
    external: ["cloudflare:*", "node:*"],
    loader: { ".yaml": "text", ".sql": "text", ".txt": "text", ".html": "text" },
    plugins: [stubAnubisBuild],
    logLevel: "silent",
  });
  const output = Object.values(result.metafile.outputs).find((out) => out.entryPoint);
  const bundle = { code: result.outputFiles.find((f) => f.path.endsWith(".js")).text, exports: output?.exports ?? [] };
  bundleCache.set(entry, bundle);
  return bundle;
}

// ---- keys -------------------------------------------------------------------

// Default key set: generation 1 everywhere. Shape: { worker: { ENV_VAR: value } }.
export function defaultKeys(generation = 1) {
  const keys = {};
  for (const [worker, vars] of Object.entries(CALLEE_KEY_VARS)) {
    keys[worker] = {};
    for (const [envName, [door, caller]] of Object.entries(vars)) keys[worker][envName] = labKey(door, caller, generation);
  }
  for (const [worker, vars] of Object.entries(CALLER_KEY_VARS)) {
    keys[worker] ??= {};
    for (const [envName, [door, caller]] of Object.entries(vars)) keys[worker][envName] = labKey(door, caller, generation);
  }
  return keys;
}

// ---- Miniflare options ------------------------------------------------------

function rateLimits(name, strict) {
  return Object.fromEntries(Object.entries(RATE_LIMITS[name]).map(([binding, limit]) => [
    binding, { namespace_id: `lab-${name}-${binding}`, simple: { limit: strict ? limit : GENEROUS_LIMIT, period: 60 } },
  ]));
}

function serviceBindings(name, bundles) {
  const out = {};
  for (const { names, door, caller } of SERVICE_BINDINGS[name]) {
    const { worker, entrypoint } = DOORS[door];
    // A callee that has not grown the named entrypoint yet gets bound to its
    // default handler (the pre-entrypoint wiring), and lab.missing says so.
    const target = bundles[worker].exports.includes(entrypoint)
      ? { name: worker, entrypoint, props: { caller } }
      : { name: worker };
    for (const binding of names) out[binding] = target;
  }
  return out;
}

function probeBindings(bundles) {
  const out = {};
  for (const [door, { worker, entrypoint }] of Object.entries(DOORS)) {
    if (!bundles[worker].exports.includes(entrypoint)) continue;
    for (const caller of PROBE_CALLERS) out[`${door}__${caller}`] = { name: worker, entrypoint, props: { caller } };
  }
  return out;
}

// Nothing in the lab may reach the internet: the Workers know the real host
// names, so a plain fetch() would land on the live sites. Every outgoing
// request stops here and is written down (lab.outbound).
function refuseNetwork(state, worker, request) {
  const { origin, pathname } = new URL(request.url);
  state.outbound.push({ worker, method: request.method, url: origin + pathname });
  return new Response("the lab has no network", { status: 503 });
}

function workerOptions(name, state) {
  const { bundles, strict, keys, env, legacyTokens, assetsDirs } = state;
  const spec = workersFor(state.roots)[name];
  return {
    name,
    modules: true,
    script: bundles[name].code,
    compatibilityDate: spec.compatibilityDate,
    routes: spec.routes.map((host) => `${host}/*`),
    bindings: { ...VARS[name], ...(legacyTokens ? LEGACY : {}), ...keys[name], ...env[name] },
    d1Databases: D1[name],
    ratelimits: rateLimits(name, strict),
    serviceBindings: serviceBindings(name, bundles),
    outboundService: (request) => refuseNetwork(state, name, request),
    assets: {
      directory: assetsDirs[name],
      binding: "ASSETS",
      routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true },
      assetConfig: { not_found_handling: spec.spa ? "single-page-application" : "none" },
    },
  };
}

function miniflareOptions(state) {
  return convertV4MiniflareOptions({
    ...(state.listen ? { host: state.listen.host ?? "127.0.0.1", port: state.listen.port ?? 0, https: Boolean(state.listen.https) } : {}),
    d1Persist: state.persistDir,
    handleStructuredLogs: (entry) => {
      state.logs.push(entry);
      if (process.env.LAB_VERBOSE) console.log("[workerd]", entry.level, entry.message);
    },
    workers: [
      ...WORKER_NAMES.map((name) => workerOptions(name, state)),
      {
        name: "probe",
        modules: true,
        script: "export default { fetch() { return new Response('probe'); } };",
        compatibilityDate: "2026-12-01",
        serviceBindings: probeBindings(state.bundles),
      },
    ],
  });
}

// ---- cookie-jar client ------------------------------------------------------

export class Client {
  constructor(lab, host, { ip = "198.51.100.10" } = {}) {
    this.lab = lab;
    this.host = HOSTS[host] ?? host;
    this.origin = `https://${this.host}`;
    this.ip = ip;
    this.cookies = new Map();
    this.csrf = null;
  }

  cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  absorb(response) {
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";");
      const at = pair.indexOf("=");
      const key = pair.slice(0, at).trim();
      const value = pair.slice(at + 1).trim();
      const expired = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === "";
      if (expired) this.cookies.delete(key); else this.cookies.set(key, value);
    }
  }

  async request(method, path, { body, headers = {}, form } = {}) {
    const h = new Headers({ "CF-Connecting-IP": this.ip, ...headers });
    if (this.cookies.size) h.set("Cookie", this.cookieHeader());
    if (method !== "GET" && method !== "HEAD") {
      h.set("Origin", this.origin);
      if (this.csrf && !h.has("X-CSRF-Token")) h.set("X-CSRF-Token", this.csrf);
    }
    let payload;
    if (form) {
      payload = new URLSearchParams(form).toString();
      h.set("Content-Type", "application/x-www-form-urlencoded");
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      h.set("Content-Type", "application/json");
    }
    const response = await this.lab.mf.dispatchFetch(this.origin + path, { method, headers: h, body: payload, redirect: "manual" });
    this.absorb(response);
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    if (json && typeof json.csrfToken === "string") this.csrf = json.csrfToken;
    return { status: response.status, headers: response.headers, text, json };
  }

  get(path, opts) { return this.request("GET", path, opts); }
  post(path, body, opts = {}) { return this.request("POST", path, { ...opts, body }); }
}

// ---- the lab ----------------------------------------------------------------

let ipCounter = 1;
const freshIp = () => `198.51.${100 + Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;

export async function bootLab(options = {}) {
  const missing = missingRepos();
  if (missing.length) throw new Error(`sibling repos not found: ${missing.join(", ")}`);
  const roots = resolveRoots(options.source);
  const bundles = {};
  for (const name of WORKER_NAMES) bundles[name] = await bundleWorker(name, roots);

  const scratch = mkdtempSync(join(tmpdir(), "signin-lab-"));
  const assetsDirs = {};
  for (const [name, spec] of Object.entries(workersFor(roots))) {
    if (existsSync(spec.assets)) { assetsDirs[name] = spec.assets; continue; }
    // The blog's dist/ is build output; an empty stand-in is enough for the
    // Worker routes the lab drives ("/?wt=", /admin).
    const dir = join(scratch, `assets-${name}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>lab</title>");
    assetsDirs[name] = dir;
  }

  const state = {
    roots,
    bundles,
    assetsDirs,
    persistDir: join(scratch, "d1"),
    strict: Boolean(options.strict),
    // { port, https, host }: also serve on a real socket (for a browser).
    listen: options.listen ?? null,
    legacyTokens: Boolean(options.legacyTokens),
    keys: options.keys ?? defaultKeys(1),
    env: { forum: {}, accounts: {}, blog: {}, chat: {}, ...(options.env ?? {}) },
    logs: [],
    outbound: [],
  };
  const mf = new Miniflare(miniflareOptions(state));
  const url = await mf.ready;

  const lab = {
    mf,
    state,
    url,
    logs: state.logs,
    // Requests the Workers tried to send to the internet; all were refused.
    outbound: state.outbound,
    // Named entrypoints the checked-out code does not export yet.
    missing: Object.entries(DOORS)
      .filter(([, { worker, entrypoint }]) => !bundles[worker].exports.includes(entrypoint))
      .map(([door, { worker, entrypoint }]) => ({ door, worker, entrypoint })),
    exports: Object.fromEntries(Object.entries(bundles).map(([n, b]) => [n, b.exports])),

    hasDoor(door) { return !this.missing.some((m) => m.door === door); },
    // Fails the test when a named door is missing: a skip would read as a pass.
    needs(...doors) {
      const gone = this.missing.filter((m) => doors.includes(m.door));
      if (gone.length) throw new Error(`missing entrypoints: ${gone.map((m) => `${m.worker} ${m.entrypoint}`).join(", ")}`);
    },

    fetch(host, path, init = {}) {
      const headers = new Headers(init.headers ?? {});
      if (!headers.has("CF-Connecting-IP")) headers.set("CF-Connecting-IP", "198.51.100.1");
      return mf.dispatchFetch(`https://${HOSTS[host] ?? host}${path}`, { redirect: "manual", ...init, headers });
    },
    worker(name) { return mf.getWorker(name); },
    // Async: resolves to a real D1 handle (prepare/batch/exec).
    d1(name) {
      const [worker, binding] = D1_HANDLES[name];
      return mf.getD1Database(binding, worker);
    },
    // A fetcher on a named entrypoint with any props.caller, as if another
    // Worker were bound to it. Used to call doors directly (and to forge callers).
    async door(door, caller) {
      this.needs(door);
      const bindings = await mf.getBindings("probe");
      return bindings[`${door}__${caller}`];
    },
    async callDoor(door, caller, path, body, key) {
      const fetcher = await this.door(door, caller);
      const headers = { "Content-Type": "application/json" };
      if (key !== undefined) headers[DOORS[door].header] = key;
      const response = await fetcher.fetch(`https://${DOORS[door].worker}.internal${path}`, {
        method: "POST", headers, body: JSON.stringify(body),
      });
      const text = await response.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: response.status, json, text };
    },
    client(host, opts = {}) { return new Client(this, host, { ip: opts.ip ?? freshIp() }); },

    // Re-create every Worker's env (keys, vars) without losing D1 data, as a
    // deploy of new secrets would. patch: { worker: { ENV: value | undefined } }.
    async setEnv(patch) {
      for (const [worker, vars] of Object.entries(patch)) {
        state.env[worker] = { ...state.env[worker], ...vars };
        for (const [k, v] of Object.entries(vars)) {
          if (v === undefined) {
            delete state.env[worker][k];
            if (state.keys[worker]) delete state.keys[worker][k];
          }
        }
      }
      await mf.setOptions(miniflareOptions(state));
    },

    async dispose() {
      await mf.dispose();
      rmSync(scratch, { recursive: true, force: true });
    },
  };

  lab.migrations = {};
  for (const [db, dirs] of Object.entries(migrationsFor(roots))) lab.migrations[db] = await applyMigrations(await lab.d1(db), dirs);
  Object.assign(lab, seedHelpers(lab), flowHelpers(lab));
  return lab;
}

// ---- seeding (the forum's own setup + sign-up routes, so hashes are real) ---

export const STORED_ROLE = Object.freeze({ member: "member", admin: "moderator", owner: "admin" });

function seedHelpers(lab) {
  async function guest() {
    const client = lab.client("forum");
    const res = await client.get("/api/session");
    if (res.status !== 200 || !client.csrf) throw new Error(`forum guest session failed: ${res.status} ${res.text.slice(0, 200)}`);
    return client;
  }
  return {
    forumGuest: guest,
    async seedOwner({ username = "lab_owner", password = "owner-lab-password-1234" } = {}) {
      const client = await guest();
      const res = await client.post("/api/setup", { username, password, setupKey: SETUP_SECRET });
      if (res.status !== 201) throw new Error(`forum setup failed: ${res.status} ${res.text.slice(0, 300)}`);
      return { client, user: res.json.user, username, password };
    },
    async registerMember({ username, password = "member-lab-password-1234", body = {} } = {}) {
      const client = await guest();
      const res = await client.post("/api/auth/register", {
        username, password, consent: { agree: true, country: "CA" }, age: { birthYear: 1990, birthMonth: 1 }, ...body,
      });
      return { client, res, username, password };
    },
    async seedUser({ username, password = "staff-lab-password-1234", role = "member" } = {}) {
      const { client, res } = await this.registerMember({ username, password });
      if (res.status !== 201) throw new Error(`forum register failed: ${res.status} ${res.text.slice(0, 300)}`);
      if (role !== "member") await this.setRole(username, role);
      const row = await this.userRow(username);
      return { client, user: res.json.user, id: Number(row.id), username, password };
    },
    async userRow(username) {
      return (await lab.d1("shared")).prepare("SELECT * FROM users WHERE lower(username) = lower(?)").bind(username).first();
    },
    // Turns 2FA on through the forum's own setup + confirm routes. Returns a
    // Totp for later codes (one step already spent by the confirm).
    async enrolTotp(forumClient, password) {
      const setup = await forumClient.post("/api/me/totp/setup", { currentPassword: password });
      if (setup.status !== 200 || !setup.json?.secret) throw new Error(`totp setup failed: ${setup.status} ${setup.text.slice(0, 200)}`);
      const totp = new Totp(setup.json.secret);
      const confirm = await forumClient.post("/api/me/totp/confirm", { code: await totp.next() });
      if (confirm.status !== 200) throw new Error(`totp confirm failed: ${confirm.status} ${confirm.text.slice(0, 200)}`);
      return totp;
    },
    // Raw role write for seeding only; flows that test demotion use the
    // forum's own staff route where it exists.
    async setRole(username, role) {
      await (await lab.d1("shared")).prepare("UPDATE users SET role = ? WHERE lower(username) = lower(?)")
        .bind(STORED_ROLE[role], username).run();
    },
  };
}

// ---- 2FA (RFC 6238, SHA-1, 6 digits, 30 s: the forum's defaults) -------------

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(text) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of text.replace(/=+$/, "").toUpperCase()) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export function totpCode(secret, offsetSteps = 0, nowMs = Date.now()) {
  const counter = Math.floor(nowMs / 30_000) + offsetSteps;
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const at = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

// The forum spends each 30 s step once per member and only accepts a step
// newer than the last one spent, inside a +-1 step window. A Totp hands out
// steps -1, 0, +1 in order, so one burst gets three codes; ask for more and
// it waits for the next step.
export class Totp {
  constructor(secret) { this.secret = secret; this.lastCounter = -Infinity; }
  async next() {
    for (;;) {
      const now = Math.floor(Date.now() / 30_000);
      const counter = Math.max(now - 1, this.lastCounter + 1);
      if (counter <= now + 1) {
        this.lastCounter = counter;
        return totpCode(this.secret, counter - now);
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
}

// ---- cross-app flows ----------------------------------------------------------

export const SITES = Object.freeze({
  forum: "https://wempos-forum.com",
  blog: "https://blog.wempos-forum.com",
  chat: "https://chat.wempos-forum.com",
});

function flowHelpers(lab) {
  return {
    async accountsLogin(username, password, extra = {}) {
      const client = lab.client("accounts");
      const res = await client.post("/api/login", { username, password, ...extra });
      return { client, res };
    },
    async accountsTicket(client, site) {
      const res = await client.post("/api/sso/ticket", { return: SITES[site] ?? site });
      const match = /[?&]wt=([0-9a-f]{64})/.exec(res.json?.redirect ?? "");
      return { res, code: match ? match[1] : null };
    },
    async blogSignIn(code) {
      const client = lab.client("blog");
      const res = await client.get(`/?wt=${code}`);
      return { client, res };
    },
    async chatSignIn(code) {
      const client = lab.client("chat");
      const res = await client.post("/api/sso/redeem", { code });
      return { client, res };
    },
    // Forces blog/chat to re-check their sessions with Accounts on the next
    // request (instead of waiting out the 5-minute window).
    async expireRechecks() {
      await (await lab.d1("blog")).prepare("UPDATE sessions SET checked_at = 0").run();
      const chat = await lab.d1("chat");
      const chatCols = await chat.prepare("PRAGMA table_info(sessions)").all();
      if (chatCols.results.some((c) => c.name === "checked_at")) {
        await chat.prepare("UPDATE sessions SET checked_at = 0").run();
      }
    },
  };
}
