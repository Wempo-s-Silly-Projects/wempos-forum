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

/* global Request, URL, Response, Buffer, console, setTimeout, process */
// One runner process: loads one build, plays its share of the case list
// against fresh copies of the template databases and writes one recording
// per case (JSON lines). Run by lib/record.js; never imports a build twice.
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";
import { D1, dumpTables, diffTables, idCounters, openDatabase, totalChanges } from "./d1.js";
import { EPOCH_MS, installDeterminism, nowMs, outbound, resetDeterminism, setClock } from "./determinism.js";
import { ADMIN_ORIGIN, AGENT_TOKEN, ORIGIN, PEPPER, RELAY_TOKEN, WORLDS, searchTemplate, sha256, templateName } from "./world.js";
import { pretendAnubis } from "./pretend-anubis.js";
import { pretendAi } from "./pretend-ai.js";
import { pretendWeb } from "./pretend-web.js";
import { buildRequest } from "./requests.js";
import { diffRecordings } from "./compare.js";
import { FunctionCoverage } from "./coverage.js";
import { readJsonLines, readLines, recordingId, writeLines } from "./lines.js";

const BODY_TEXT_CAP = 256 * 1024;
const WAIT_UNTIL_TIMEOUT_MS = 3000;

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
  ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml", ".mp3": "audio/mpeg", ".webmanifest": "application/manifest+json",
};

// Workers static assets with single-page-application fallback, served from
// the build's own public/ folder.
function makeAssets(publicDir) {
  return {
    async fetch(input) {
      const request = input instanceof Request ? input : new Request(String(input));
      const url = new URL(request.url);
      let rel = decodeURIComponent(url.pathname);
      const tryFiles = [rel, rel + ".html", join(rel, "index.html")];
      for (const candidate of tryFiles) {
        const full = normalize(join(publicDir, candidate));
        if (!full.startsWith(publicDir) || !existsSync(full)) continue;
        try {
          const data = readFileSync(full);
          return new Response(request.method === "HEAD" ? null : data, {
            status: 200,
            headers: { "Content-Type": MIME[extname(full)] ?? "application/octet-stream", ETag: `"${createHash("sha1").update(data).digest("hex").slice(0, 16)}"` },
          });
        } catch { /* a directory */ }
      }
      rel = "/index.html";
      const data = readFileSync(join(publicDir, rel));
      return new Response(request.method === "HEAD" ? null : data, { status: 200, headers: { "Content-Type": MIME[".html"] } });
    },
  };
}

function limiterNames(buildDir) {
  const names = new Set();
  for (const file of ["constants.ts", "constants.js", "api/core/constants.js", "api/core/http.js", "api/core/rate-limit.js"]) {
    const path = join(buildDir, file);
    if (!existsSync(path)) continue;
    for (const match of readFileSync(path, "utf8").matchAll(/["']([A-Z][A-Z_]*_RATE_LIMITER)["']/g)) names.add(match[1]);
  }
  for (const name of ["READ", "WRITE", "GUEST_SESSION", "REGISTER", "LOGIN", "TOTP", "SETUP", "POST_WRITE", "PASSWORD_CHANGE", "REPORT", "AVATAR_UPLOAD", "IMAGE_UPLOAD", "REACTION"]) {
    names.add(name + "_RATE_LIMITER");
  }
  return [...names].sort();
}

function makeEnv(world, d1, assets, limiters, calls, searchDb = null) {
  const spec = WORLDS[world];
  const env = {
    FORUM_DB: d1,
    ASSETS: assets,
    PASSWORD_PEPPER: PEPPER,
    CAPTCHA: "off",
    RELAY_TOKEN,
    AGENT_TOKENS: JSON.stringify({ [sha256(AGENT_TOKEN)]: 14 }),
    VERSION: "9.9.9-referee",
    COMMIT_SHA: "referee",
    AI: {
      async run(model, input) {
        calls.ai.push(String(model));
        return pretendAi(input);
      },
    },
    MAIL_FETCH: async (input) => { outbound.push({ method: "MAIL", url: String(input?.url ?? input) }); return new Response("{}", { status: 200 }); },
    LINK_PREVIEW_FETCH: async (input) => { outbound.push({ method: "PREVIEW", url: String(input?.url ?? input) }); return pretendWeb(input) ?? new Response("", { status: 404 }); },
    ...spec.env,
  };
  if (spec.services) {
    env.CHAT = { fetch: async (request) => { outbound.push({ method: `CHAT ${request.method}`, url: request.url }); return Response.json({ accounts: [], reports: [], messages: [] }); } };
    env.ACCOUNTS_WORKER = { fetch: async (request) => { outbound.push({ method: `ACCOUNTS ${request.method}`, url: request.url }); return Response.json({ userId: 3, username: "alice", role: "member" }); } };
  }
  if (spec.robotCheck) env.ANUBIS = pretendAnubis(outbound);
  if (searchDb) env.SEARCH_DB = searchDb;
  if (world === "modules-on") env.LEGACY_FORUM_CHAT = "on";
  for (const name of limiters) {
    env[name] = {
      async limit({ key } = {}) {
        calls.limits.push(`${name} ${key}`);
        return { success: !spec.limited };
      },
    };
  }
  return env;
}

async function readBody(response) {
  const type = (response.headers.get("Content-Type") ?? "").toLowerCase();
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length === 0) return { kind: "none" };
  if (type.includes("json")) {
    try { return { kind: "json", value: JSON.parse(buffer.toString("utf8")) }; } catch { /* fall through */ }
  }
  if (/text\/|xml|javascript|json/.test(type) && buffer.length <= BODY_TEXT_CAP) return { kind: "text", value: buffer.toString("utf8") };
  return { kind: "bytes", length: buffer.length, sha256: createHash("sha256").update(buffer).digest("hex") };
}

function headersOf(response) {
  const out = {};
  response.headers.forEach((value, key) => { if (key !== "set-cookie") out[key] = value; });
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  if (cookies.length) out["set-cookie"] = cookies;
  return out;
}

function caseSeed(id) {
  return createHash("sha256").update(id).digest().readUInt32LE(0);
}

// One request, or one tick of the scheduled jobs (method CRON, the schedule
// as its path), with the clock moved on when the check asks for that.
async function play(worker, testCase, env, ctx) {
  if (testCase.later) setClock(EPOCH_MS + testCase.later * 1000);
  if (testCase.method !== "CRON") return worker.fetch(buildRequest(testCase), env, ctx);
  await worker.scheduled({ cron: testCase.path, scheduledTime: nowMs(), noRetry() {} }, env, ctx);
  return new Response(null, { status: 204 });
}

// A case gets a random id, so a check that goes on with the case it just
// opened calls it %case%.
function withNewestCase(sqlite, step) {
  if (!step.path.includes("%case%")) return step;
  const id = sqlite.prepare("SELECT public_id FROM mod_cases ORDER BY id DESC LIMIT 1").get()?.public_id ?? "0000000000";
  return { ...step, path: step.path.replace("%case%", id) };
}

// What a build does after it has answered: done, or given up on.
function finished(pending) {
  return Promise.race([
    Promise.allSettled(pending),
    new Promise((resolve) => setTimeout(() => resolve("timeout"), WAIT_UNTIL_TIMEOUT_MS)),
  ]);
}

const MAX_HOPS = 4;

// Goes where the answer points, the way a browser would: same person, the
// cookies it was just handed, on whichever of our hosts comes next.
async function followRedirects(worker, testCase, first, env, ctx) {
  const hops = [];
  const jar = new Map();
  let last = first;
  let from = testCase.host === "admin" ? ADMIN_ORIGIN : ORIGIN;
  while (hops.length < MAX_HOPS && last.headers.location) {
    for (const cookie of last.headers["set-cookie"] ?? []) jar.set(cookie.split("=")[0], cookie.split(";")[0]);
    const url = new URL(last.headers.location, from);
    if (url.origin !== ORIGIN && url.origin !== ADMIN_ORIGIN) break;
    from = url.origin;
    const path = url.pathname + url.search;
    const response = await worker.fetch(buildRequest({ viewer: testCase.viewer, method: "GET", path, host: from === ADMIN_ORIGIN ? "admin" : undefined, cookies: [...jar.values()] }), env, ctx);
    last = { path, status: response.status, headers: headersOf(response), body: await readBody(response) };
    hops.push(last);
  }
  return hops;
}

function openSearch(templatesDir, scratch, name, index) {
  const source = join(templatesDir, searchTemplate(name) + ".sqlite");
  if (!existsSync(source)) return null;
  const path = join(scratch, `${name}-${index}.search.sqlite`);
  copyFileSync(source, path);
  const sqlite = openDatabase(path);
  return { sqlite, path, template: searchRows(sqlite) };
}

const searchRows = (sqlite) => ({ post_search: sqlite.prepare("SELECT rowid AS id, body FROM post_search ORDER BY rowid").all().map((row) => JSON.stringify(row)) });

function closeSlot({ sqlite, path, search }) {
  sqlite.close();
  rmSync(path, { force: true });
  if (!search) return;
  search.sqlite.close();
  rmSync(search.path, { force: true });
}

// Where a list says there is more, ask for the next page the way the client
// does. The names are development's own; a list without one has no next page.
const NEXT_PAGE = [["nextBefore", "before"], ["nextCursor", "cursor"], ["cursor", "after"], ["hasMore", "page"]];

export function nextPagePath(path, body) {
  if (body?.kind !== "json" || !body.value || typeof body.value !== "object") return null;
  for (const [field, param] of NEXT_PAGE) {
    const value = body.value[field];
    if (value === undefined || value === null || value === false || typeof value === "object") continue;
    const url = new URL(path, "https://referee.invalid");
    url.searchParams.set(param, param === "page" ? String(Number(url.searchParams.get("page") ?? (path.includes("page=0") ? 0 : 1)) + 1) : String(value));
    return url.pathname + url.search;
  }
  return null;
}

// A build may keep things in memory for a few seconds (the maintenance switch
// and the word filter do). The frozen clock would keep them forever and leak
// one case into the next, so after a write or a change of world a few
// throwaway reads are sent, each time an hour later than the last: whatever is
// cached expires and is read again from the world the next case plays in.
const SETTLE_REQUESTS = [
  { viewer: "guest", method: "GET", path: "/api/session", world: "default" },
  { viewer: "owner", method: "GET", path: "/api/admin/filter", world: "default" },
];
const SETTLE_STEP_MS = 60 * 60 * 1000;
const SETTLE_SESSION_SECONDS = 100 * 365 * 24 * 60 * 60;

function makeSettler(worker) {
  let count = 0;
  return async (env, pastMs = 0) => {
    count = Math.max(count + 1, Math.ceil(pastMs / SETTLE_STEP_MS) + 1);
    resetDeterminism(1, EPOCH_MS + count * SETTLE_STEP_MS);
    const pending = [];
    const ctx = { waitUntil(promise) { pending.push(Promise.resolve(promise)); }, passThroughOnException() {}, props: {} };
    for (const request of SETTLE_REQUESTS) {
      try { await (await worker.fetch(buildRequest(request), env, ctx)).arrayBuffer(); } catch { /* a build that can't answer shows up in the cases */ }
    }
    await Promise.race([Promise.allSettled(pending), new Promise((resolve) => setTimeout(resolve, WAIT_UNTIL_TIMEOUT_MS))]);
  };
}

export async function runShard({ buildDir, templatesDir, cases, out, baseline = null, coverage = null }) {
  installDeterminism();
  const ran = coverage ? new FunctionCoverage(buildDir) : null;
  const entry = ["worker.js", "worker.ts"].find((name) => existsSync(join(buildDir, name)));
  const worker = (await import(pathToFileURL(join(buildDir, entry)).href)).default;
  const assets = makeAssets(join(buildDir, "public"));
  const limiters = limiterNames(buildDir);
  const scratch = mkdtempSync(join(tmpdir(), "referee-db-"));
  const open = new Map(); // template name -> { sqlite, path, dirty }
  const dumps = new Map();
  const realConsole = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
  const silence = () => { for (const key of Object.keys(realConsole)) console[key] = () => {}; };
  writeFileSync(out, "");
  const settle = makeSettler(worker);
  // Its own database copies: hours ahead, a read may tidy away sessions.
  const settleDbs = new Map();
  const settleDb = (name) => {
    if (!settleDbs.has(name)) {
      const path = join(scratch, `${name}-settle.sqlite`);
      copyFileSync(join(templatesDir, name + ".sqlite"), path);
      const sqlite = openDatabase(path);
      sqlite.prepare("UPDATE sessions SET expires_at = expires_at + ?").run(SETTLE_SESSION_SECONDS);
      settleDbs.set(name, sqlite);
    }
    return new D1(settleDbs.get(name));
  };
  let farthest = 0; // how far ahead a check has moved the clock, in ms
  let settledWorld = null; // the world the build's memory was last read from
  let index = 0;
  for (const testCase of cases) {
    index += 1;
    const name = templateName(testCase.world);
    let slot = open.get(name);
    if (!slot || slot.dirty) {
      if (slot) closeSlot(slot);
      const path = join(scratch, `${name}-${index}.sqlite`);
      copyFileSync(join(templatesDir, name + ".sqlite"), path);
      slot = { sqlite: openDatabase(path), path, dirty: false, search: openSearch(templatesDir, scratch, name, index) };
      open.set(name, slot);
      if (!dumps.has(name)) dumps.set(name, dumpTables(slot.sqlite));
    }
    if (settledWorld !== testCase.world) {
      silence();
      await settle(makeEnv(testCase.world, settleDb(name), assets, limiters, { limits: [], ai: [] }), farthest);
      Object.assign(console, realConsole);
      settledWorld = testCase.world;
    }
    ran?.take(); // whatever ran since the last check isn't this one's
    resetDeterminism(caseSeed(testCase.id));
    outbound.length = 0;
    const calls = { limits: [], ai: [] };
    const d1 = new D1(slot.sqlite);
    const search = WORLDS[testCase.world].search && slot.search ? slot.search : null;
    const env = makeEnv(testCase.world, d1, assets, limiters, calls, search && new D1(search.sqlite));
    const pending = [];
    const ctx = { waitUntil(promise) { pending.push(Promise.resolve(promise)); }, passThroughOnException() {}, props: {} };
    const before = totalChanges(slot.sqlite);
    const searchBefore = search && totalChanges(search.sqlite);
    const idsBefore = idCounters(slot.sqlite);
    const record = { id: testCase.id };
    silence();
    try {
      for (const step of testCase.before ?? []) {
        await play(worker, withNewestCase(slot.sqlite, { ...testCase, upload: undefined, later: 0, ...step }), env, ctx);
        if (pending.length) await finished(pending); // each step is its own visit
      }
      const response = await play(worker, withNewestCase(slot.sqlite, testCase), env, ctx);
      record.status = response.status;
      record.headers = headersOf(response);
      record.body = await readBody(response);
      if (testCase.follow) record.follow = await followRedirects(worker, testCase, record, env, ctx);
      const nextPath = testCase.world.startsWith("busy") ? nextPagePath(testCase.path, record.body) : null;
      if (nextPath) {
        const next = await worker.fetch(buildRequest({ ...testCase, path: nextPath }), env, ctx);
        record.next = { path: nextPath, status: next.status, body: await readBody(next) };
      }
    } catch (error) {
      record.threw = `${error?.name ?? "Error"}: ${String(error?.message ?? error).slice(0, 300)}`;
    }
    if (pending.length) {
      const settled = await finished(pending);
      record.waitUntil = settled === "timeout" ? "timeout" : settled.map((s) => s.status).join(",");
    }
    Object.assign(console, realConsole);
    ran?.take(coverage.numbers.get(testCase.id));
    if (totalChanges(slot.sqlite) !== before) {
      record.db = diffTables(dumps.get(name), dumpTables(slot.sqlite));
      slot.dirty = true;
      settledWorld = null;
    } else if (idCounters(slot.sqlite) !== idsBefore) {
      slot.dirty = true; // an ignored insert changes no row but still uses up an id
    }
    if (search && totalChanges(search.sqlite) !== searchBefore) {
      record.db = { ...record.db, ...diffTables(slot.search.template, searchRows(search.sqlite)) };
      slot.dirty = true;
      settledWorld = null;
    }
    const ahead = Math.max(0, ...[testCase, ...(testCase.before ?? [])].map((step) => (step.later ?? 0) * 1000));
    if (ahead) {
      farthest = Math.max(farthest, ahead);
      settledWorld = null;
    }
    if (outbound.length) record.outbound = outbound.map((o) => `${o.method} ${o.url}`);
    if (calls.limits.length) record.rateLimits = calls.limits;
    if (calls.ai.length) record.ai = calls.ai;
    record.queries = d1.queries;
    const line = JSON.stringify(record);
    // Mutant hunting: stop at the first case that differs from the baseline.
    if (!baseline) appendFileSync(out, line + "\n");
    else if (line !== baseline.get(testCase.id)) {
      const diffs = diffRecordings(JSON.parse(baseline.get(testCase.id)), JSON.parse(line));
      if (diffs.length) {
        writeFileSync(out + ".first-diff.json", JSON.stringify({ case: testCase, diffs: diffs.slice(0, 8) }));
        break;
      }
    }
  }
  ran?.write(coverage.out);
  for (const slot of open.values()) closeSlot(slot);
  for (const sqlite of settleDbs.values()) sqlite.close();
  rmSync(scratch, { recursive: true, force: true });
}

// Hunting stops at the first difference, so play the routes the changed files
// serve first, then the rest in shuffled blocks (a block keeps its world, so
// databases aren't reopened for every case). The verdict is the same in any
// order; only the time to reach it changes.
const SHUFFLE_BLOCK = 64;

export function mostLikelyFirst(cases, touched, inventoryFile) {
  const served = JSON.parse(readFileSync(inventoryFile, "utf8")).filter((p) => p.files.some((file) => touched.includes(file)));
  const strings = new Set(served.filter((p) => p.kind === "string").map((p) => p.path));
  const regexes = served.filter((p) => p.kind === "regex").map((p) => new RegExp(p.source, p.flags));
  const first = [];
  const blocks = [];
  let rest = 0;
  for (const testCase of cases) {
    const path = testCase.path.split("?")[0];
    if (strings.has(path) || regexes.some((re) => re.test(path))) { first.push(testCase); continue; }
    if (rest % SHUFFLE_BLOCK === 0) blocks.push([]);
    blocks[blocks.length - 1].push(testCase);
    rest += 1;
  }
  const shuffled = blocks.map((block) => [caseSeed(block[0].id), block]).sort((x, y) => x[0] - y[0]);
  return [...first, ...shuffled.flatMap(([, block]) => block)];
}

// Child entry: node lib/runner.js <job.json>
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const job = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const only = job.only ? new Set(JSON.parse(readFileSync(job.only, "utf8"))) : null;
  const numbers = new Map(); // check id -> its place in the whole list
  const cases = [];
  let number = -1;
  let turn = 0;
  for (const testCase of readJsonLines(job.casesFile)) {
    number += 1;
    if (only && !only.has(number)) continue;
    if (turn % job.shards === job.shard) { cases.push(testCase); numbers.set(testCase.id, number); }
    turn += 1;
  }
  let baseline = null;
  if (job.baseline) {
    const wanted = new Set(cases.map((c) => c.id));
    baseline = new Map();
    for (const line of readLines(job.baseline)) {
      const id = recordingId(line);
      if (wanted.has(id)) baseline.set(id, line);
    }
  }
  if (job.reverse) cases.reverse();
  if (job.touched) cases.splice(0, cases.length, ...mostLikelyFirst(cases, job.touched, job.inventory));
  await runShard({ buildDir: job.buildDir, templatesDir: job.templatesDir, cases, out: job.out, baseline, coverage: job.coverage ? { out: job.coverage, numbers } : null });
  if (job.reverse) writeLines(job.out, [...readLines(job.out)].reverse());
  process.exit(existsSync(job.out + ".first-diff.json") ? 3 : 0);
}
