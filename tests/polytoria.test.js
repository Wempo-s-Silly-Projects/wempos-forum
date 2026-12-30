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

// The Polytoria script preview: a ```polytoria block runs in a sealed page
// that can't reach the network, the reader's cookies or the forum's own page.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cspSources } from "./helpers/csp.js";
import { forum } from "./helpers/forum.js";
import { SANDBOX_CSP, SANDBOX_PATH, SANDBOX_SCRIPT_HASH } from "../api/polytoria-sandbox.js";
import { secureResponse } from "../api/core/http.js";
import { isPolytoria } from "../public/js/text/polytoria.js";
import { ENGINE_FILES, SANDBOX_PAGE, frameMessage, loadEngine, runScript } from "../public/js/text/polytoria-run.js";
import worker from "../worker.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const PAGE = read("public/polytoria-sandbox.html");
const APP = "<!doctype html><html><head><title>t</title></head><body>app</body></html>";
const html = (body, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

// Like Cloudflare's assets: the .html address sends you to the one without.
const cloudflareFiles = async ({ url }) => {
  const { pathname } = new URL(url);
  if (pathname === "/polytoria-sandbox.html") return new Response(null, { status: 307, headers: { Location: "/polytoria-sandbox" } });
  return html(pathname === "/polytoria-sandbox" ? PAGE : APP);
};

async function ask(path, { method = "GET", files = cloudflareFiles } = {}) {
  const { env } = await forum();
  Object.assign(env, { ASSETS: { fetch: files }, CAPTCHA: "off" });
  return worker.fetch(new Request(`https://forum.test${path}`, { method }), env, { waitUntil() {} });
}

test("the sealed page has one script, the one its policy lets in", () => {
  const scripts = [...PAGE.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)];
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0][1], "");
  assert.equal(`sha256-${createHash("sha256").update(scripts[0][2]).digest("base64")}`, SANDBOX_SCRIPT_HASH);
  // Work only comes in over the private pipe, never as a message to the window.
  assert.doesNotMatch(PAGE, /addEventListener\("message"|window\.onmessage/);
});

test("the sealed page can't load, send or be framed by anybody else", () => {
  const page = new Response("", { headers: { "Content-Security-Policy": SANDBOX_CSP } });
  assert.deepEqual(cspSources(page, "script-src"), [`'${SANDBOX_SCRIPT_HASH}'`, "blob:", "'wasm-unsafe-eval'"]);
  assert.deepEqual(cspSources(page, "worker-src"), ["blob:"]);
  assert.deepEqual(cspSources(page, "frame-ancestors"), ["'self'"]);
  assert.deepEqual(cspSources(page, "sandbox"), ["allow-scripts"]);
  for (const name of ["default-src", "connect-src", "form-action", "base-uri"]) assert.deepEqual(cspSources(page, name), ["'none'"], name);
});

test("the forum's own pages may frame the sealed page, and nothing else changed for them", () => {
  const page = secureResponse(new Response("x"));
  assert.deepEqual(cspSources(page, "frame-src"), ["'self'", "https://www.youtube-nocookie.com"]);
  assert.deepEqual(cspSources(page, "frame-ancestors"), ["'none'"]);
  assert.equal(page.headers.get("X-Frame-Options"), "DENY");
  assert.ok(!cspSources(page, "script-src").some((source) => /blob:|unsafe/.test(source)));
});

test("the Worker answers the sealed page as it is, under its own policy", async () => {
  for (const path of [SANDBOX_PATH, `${SANDBOX_PATH}.html`]) {
    const reply = await ask(path);
    assert.equal(reply.status, 200, path);
    assert.equal(reply.headers.get("Content-Security-Policy"), SANDBOX_CSP);
    assert.equal(reply.headers.get("X-Frame-Options"), "SAMEORIGIN");
    assert.equal(await reply.text(), PAGE);
  }
  const head = await ask(SANDBOX_PATH, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await ask(SANDBOX_PATH, { method: "POST" })).status, 405);
});

test("the app is never framed in the sealed page's place", async () => {
  const lost = await ask(SANDBOX_PATH, { files: async () => new Response("no", { status: 404 }) });
  assert.equal(lost.status, 404);
  assert.equal(lost.headers.get("Content-Security-Policy"), SANDBOX_CSP);
  const page = await ask("/");
  assert.deepEqual(cspSources(page, "frame-ancestors"), ["'none'"]);
});

test("browser and Worker agree on the address, and the engine's files are there", () => {
  assert.equal(SANDBOX_PAGE, SANDBOX_PATH);
  for (const path of ENGINE_FILES) assert.ok(read(`public${path}`).length > 1000, path);
});

test("only a ```polytoria block can run", () => {
  for (const info of ["polytoria", " Polytoria "]) assert.ok(isPolytoria(info), info);
  for (const info of ["luau", "lua", "polytoria2", "polytoria x", ""]) assert.ok(!isPolytoria(info), info);
});

test("only the frame's own messages count, and every part of them is checked", () => {
  const frame = {};
  const from = (data, source = frame) => frameMessage({ source, data }, frame);
  assert.equal(from({ type: "ready" }, {}), null, "another window");
  assert.equal(frameMessage({ source: null, data: { type: "ready" } }, null), null, "no frame yet");
  for (const data of [null, "ready", {}, { type: "run" }]) assert.equal(from(data), null);
  assert.deepEqual(from({ type: "ready" }), { type: "ready" });
  assert.deepEqual(from({ type: "line", kind: "print", text: "hi" }), { type: "line", kind: "print", text: "hi" });
  assert.deepEqual(from({ type: "line", kind: "<b>", text: 5 }), { type: "line", kind: "note", text: "5" });
  assert.equal(from({ type: "line", kind: "print", text: "x".repeat(30_000) }).text.length, 20_000);
  const missing = "Tween is not supported in the forum preview yet";
  assert.deepEqual(from({ type: "line", kind: "error", text: missing }), { type: "line", kind: "unsupported", text: missing });
  assert.deepEqual(from({ type: "done", exitReason: "done", clock: 1.5 }), { type: "done", result: "finished", clock: 1.5 });
  assert.deepEqual(from({ type: "done", exitReason: "timeout", clock: "x" }), { type: "done", result: "stillRunning", clock: 0 });
  assert.deepEqual(from({ type: "done", exitReason: "crash", clock: -1 }), { type: "done", result: "crashed", clock: 0 });
});

test("the engine is fetched once, and again after a failure", async () => {
  const asked = [];
  await assert.rejects(loadEngine(async () => { throw new Error("offline"); }));
  const readFile = async (path) => { asked.push(path); return path; };
  const first = await loadEngine(readFile);
  assert.deepEqual(first, { code: `${ENGINE_FILES[0]}\n${ENGINE_FILES[1]}`, prelude: ENGINE_FILES[2] });
  assert.equal(await loadEngine(readFile), first);
  assert.deepEqual(asked, ENGINE_FILES);
});

test("Stop pressed before the runner is there still ends the run", async () => {
  assert.deepEqual(await runScript("print(1)", { signal: AbortSignal.abort() }), { result: "stopped" });
});
