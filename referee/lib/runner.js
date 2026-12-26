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
import { D1, dumpTables, diffTables, openDatabase, totalChanges } from "./d1.js";
import { installDeterminism, outbound, resetDeterminism } from "./determinism.js";
import { AGENT_TOKEN, PEPPER, RELAY_TOKEN, WORLDS, sha256, templateName } from "./world.js";
import { buildRequest } from "./requests.js";
import { diffRecordings } from "./compare.js";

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

function makeEnv(world, d1, assets, limiters, calls) {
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
      async run(model) {
        calls.ai.push(String(model));
        return { response: "referee ai answer", translated_text: "referee translation", result: { response: "referee ai answer" } };
      },
    },
    MAIL_FETCH: async (input) => { outbound.push({ method: "MAIL", url: String(input?.url ?? input) }); return new Response("{}", { status: 200 }); },
    LINK_PREVIEW_FETCH: async (input) => { outbound.push({ method: "PREVIEW", url: String(input?.url ?? input) }); return new Response("", { status: 404 }); },
    ...spec.env,
  };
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

export async function runShard({ buildDir, templatesDir, cases, out, baseline = null }) {
  installDeterminism();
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
  let index = 0;
  for (const testCase of cases) {
    index += 1;
    const name = templateName(testCase.world);
    let slot = open.get(name);
    if (!slot || slot.dirty) {
      if (slot) { slot.sqlite.close(); rmSync(slot.path, { force: true }); }
      const path = join(scratch, `${name}-${index}.sqlite`);
      copyFileSync(join(templatesDir, name + ".sqlite"), path);
      slot = { sqlite: openDatabase(path), path, dirty: false };
      open.set(name, slot);
      if (!dumps.has(name)) dumps.set(name, dumpTables(slot.sqlite));
    }
    resetDeterminism(caseSeed(testCase.id));
    outbound.length = 0;
    const calls = { limits: [], ai: [] };
    const d1 = new D1(slot.sqlite);
    const env = makeEnv(testCase.world, d1, assets, limiters, calls);
    const pending = [];
    const ctx = { waitUntil(promise) { pending.push(Promise.resolve(promise)); }, passThroughOnException() {}, props: {} };
    const before = totalChanges(slot.sqlite);
    const record = { id: testCase.id };
    silence();
    try {
      const response = await worker.fetch(buildRequest(testCase), env, ctx);
      record.status = response.status;
      record.headers = headersOf(response);
      record.body = await readBody(response);
    } catch (error) {
      record.threw = `${error?.name ?? "Error"}: ${String(error?.message ?? error).slice(0, 300)}`;
    }
    if (pending.length) {
      const settled = await Promise.race([
        Promise.allSettled(pending),
        new Promise((resolve) => setTimeout(() => resolve("timeout"), WAIT_UNTIL_TIMEOUT_MS)),
      ]);
      record.waitUntil = settled === "timeout" ? "timeout" : settled.map((s) => s.status).join(",");
    }
    Object.assign(console, realConsole);
    if (totalChanges(slot.sqlite) !== before) {
      record.db = diffTables(dumps.get(name), dumpTables(slot.sqlite));
      slot.dirty = true;
    }
    if (outbound.length) record.outbound = outbound.map((o) => `${o.method} ${o.url}`);
    if (calls.limits.length) record.rateLimits = calls.limits;
    if (calls.ai.length) record.ai = calls.ai;
    record.queries = d1.queries;
    appendFileSync(out, JSON.stringify(record) + "\n");
    // Mutant hunting: stop at the first case that differs from the baseline.
    if (baseline) {
      const diffs = diffRecordings(baseline.get(testCase.id), JSON.parse(JSON.stringify(record)));
      if (diffs.length) {
        writeFileSync(out + ".first-diff.json", JSON.stringify({ case: testCase, diffs: diffs.slice(0, 8) }));
        break;
      }
    }
  }
  for (const slot of open.values()) slot.sqlite.close();
  rmSync(scratch, { recursive: true, force: true });
}

// Child entry: node lib/runner.js <job.json>
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const job = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const all = readFileSync(job.casesFile, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const cases = all.filter((_, i) => i % job.shards === job.shard);
  let baseline = null;
  if (job.baseline) {
    const wanted = new Set(cases.map((c) => c.id));
    baseline = new Map();
    for (const line of readFileSync(job.baseline, "utf8").split("\n")) {
      if (!line) continue;
      const id = line.slice(7, line.indexOf('","'));
      if (!wanted.has(id)) continue;
      const rec = JSON.parse(line);
      baseline.set(rec.id, rec);
    }
  }
  await runShard({ buildDir: job.buildDir, templatesDir: job.templatesDir, cases, out: job.out, baseline });
  process.exit(existsSync(job.out + ".first-diff.json") ? 3 : 0);
}
