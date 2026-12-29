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

// The Polytoria script preview and world viewer (beta, owner decisions via
// the coordinator 2026-12-26): ```polytoria blocks get a lazy Run button whose
// script runs in a sealed, sandboxed, network-less page; `.poly` worlds can be
// attached (2 MB) and open in 3D. Pins the sealed page's own policy and hash,
// the forum's frame-src, the worker route, the attachment intake and egress,
// the frame message checks, the Run wiring and the world card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import * as constants from "../constants.ts";
import { POLYTORIA_SANDBOX_CSP, polytoriaSandboxHeaders, secureResponse } from "../api/core/http.ts";
import { polyWorldResponse, sniffPolyWorld } from "../api/core/poly-world.ts";
import { readComposedBody } from "../api/attachments.ts";
import { makeAssets, makeEnv } from "./helpers/d1.ts";
import { call } from "./helpers/seed.ts";
import {
  POLYTORIA_RUNTIME_FILES, POLYTORIA_SANDBOX_PATH, readFrameMessage, runPolytoriaPreview, type PreviewResult,
} from "#client/polytoria-run.js";
import { createPolytoriaPanel, isPolytoriaFence } from "#client/polytoria-panel.js";
import { POLY_WORLD_MIME as CLIENT_POLY_MIME, createPolyWorldCard } from "#client/embeds/poly-world-card.js";
import { parseInWorker } from "#client/embeds/poly-world.js";
import { classifyEmbed } from "#client/embeds/classify.js";
import {
  COMPOSER_ACCEPT, MAX_COMPOSER_WORLD_BYTES, addComposerFiles, isComposerWorldFile,
} from "#client/attachments.js";
import { prepareImageUploads } from "#client/upload-prep.js";
import { createPostCard, renderBodyBlocks } from "#client/render.js";
import { asFake, FakeNode, findByClass, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";

const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const directive = (csp: string, name: string) => (csp.match(new RegExp(`(?:^|; )${name} ([^;]+)`)) ?? [])[1]?.split(/\s+/) ?? null;
const tick = () => new Promise((resolve) => setImmediate(resolve));
const need = <T>(value: T | null | undefined, what = "value"): T => value ?? assert.fail(what);
const SANDBOX_HTML = "public/polytoria-sandbox.html";
const JSON_WORLD = new TextEncoder().encode('{"Version":"2.0","Objects":[]}');

// ---------------------------------------------------------------- mirrors

test("client constants mirror constants.ts", () => {
  assert.equal(POLYTORIA_SANDBOX_PATH, constants.POLYTORIA_SANDBOX_PATH);
  assert.equal(CLIENT_POLY_MIME, constants.POLY_WORLD_MIME);
  assert.equal(MAX_COMPOSER_WORLD_BYTES, constants.MAX_POLY_WORLD_BYTES);
  assert.equal(constants.MAX_POLY_WORLD_BYTES, 2 * 1024 * 1024);
});

// ---------------------------------------------------------------- the sealed page

test("the sealed page's one inline script matches POLYTORIA_SANDBOX_SCRIPT_HASH", () => {
  const html = read(SANDBOX_HTML);
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)];
  assert.equal(scripts.length, 1, "exactly one script");
  assert.equal(scripts[0]?.[1], "", "inline, no src or attributes");
  const hash = "sha256-" + createHash("sha256").update(scripts[0]?.[2] ?? "", "utf8").digest("base64");
  assert.equal(hash, constants.POLYTORIA_SANDBOX_SCRIPT_HASH);
});

test("the sealed page only listens to its parent and loads nothing", () => {
  const html = read(SANDBOX_HTML);
  // Jobs only arrive on the private port handed to the parent with "ready";
  // the page has no window-wide message listener at all.
  assert.match(html, /parentWin\.postMessage\(\{ type: "ready" \}, "\*", \[pipe\.port2\]\)/);
  assert.doesNotMatch(html, /addEventListener\("message"|window\.onmessage/);
  assert.doesNotMatch(html, /\bsrc=|<link|fetch\(|XMLHttpRequest|importScripts|innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
});

test("the sealed page's policy: hash-only script, blob workers, wasm, no network, framed by the forum only", () => {
  const csp = POLYTORIA_SANDBOX_CSP;
  assert.deepEqual(directive(csp, "default-src"), ["'none'"]);
  assert.deepEqual(directive(csp, "script-src"), [`'${constants.POLYTORIA_SANDBOX_SCRIPT_HASH}'`, "blob:", "'wasm-unsafe-eval'"]);
  assert.deepEqual(directive(csp, "worker-src"), ["blob:"]);
  assert.deepEqual(directive(csp, "connect-src"), ["'none'"]);
  assert.deepEqual(directive(csp, "frame-ancestors"), ["'self'"]);
  assert.deepEqual(directive(csp, "sandbox"), ["allow-scripts"]);
  for (const name of ["img-src", "style-src", "font-src", "media-src", "object-src", "frame-src", "form-action", "base-uri"]) {
    assert.deepEqual(directive(csp, name), ["'none'"], name);
  }
  assert.doesNotMatch(csp, /unsafe-inline|'unsafe-eval'|https?:|\*/);
  const headers = polytoriaSandboxHeaders();
  assert.equal(headers.get("X-Frame-Options"), "SAMEORIGIN");
  assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
});

test("the forum's own policy: frame-src gains 'self' only; wasm and blob scripts stay out; frame-ancestors stays 'none'", () => {
  const csp = secureResponse(new Response("x")).headers.get("Content-Security-Policy") ?? "";
  assert.deepEqual(directive(csp, "frame-src"), ["'self'", constants.YOUTUBE_EMBED_ORIGIN]);
  assert.deepEqual(directive(csp, "frame-ancestors"), ["'none'"]);
  assert.doesNotMatch(csp, /wasm-unsafe-eval|unsafe-eval|unsafe-inline/);
  assert.ok(!directive(csp, "script-src")?.includes("blob:"));
  assert.equal(secureResponse(new Response("x")).headers.get("X-Frame-Options"), "DENY");
});

const sandboxAssets = () => makeAssets((request) => {
  const { pathname } = new URL(request.url);
  if (pathname === "/polytoria-sandbox" || pathname === "/polytoria-sandbox.html") {
    return new Response(read(SANDBOX_HTML), { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  return new Response("<!doctype html><html><head><title>t</title></head><body>shell</body></html>", {
    status: 200, headers: { "Content-Type": "text/html; charset=utf-8" },
  });
});

test("worker: the sandbox route serves the static page under its own policy, never the app shell", async () => {
  for (const path of ["/polytoria-sandbox", "/polytoria-sandbox.html"]) {
    const env = makeEnv({ ASSETS: sandboxAssets() });
    const response = await call(env, path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("Content-Security-Policy"), POLYTORIA_SANDBOX_CSP, path);
    assert.equal(response.headers.get("X-Frame-Options"), "SAMEORIGIN", path);
    const body = await response.text();
    assert.equal(body, read(SANDBOX_HTML), "byte for byte, unstamped");
  }
  const page = await call(makeEnv({ ASSETS: sandboxAssets() }), "/");
  const csp = page.headers.get("Content-Security-Policy") ?? "";
  assert.deepEqual(directive(csp, "frame-ancestors"), ["'none'"]);
  assert.doesNotMatch(csp, /wasm-unsafe-eval/);
});

test("worker: the sandbox route refuses writes", async () => {
  const response = await call(makeEnv({ ASSETS: sandboxAssets() }), "/polytoria-sandbox", { method: "POST" });
  assert.equal(response.status, 405);
});

// ---------------------------------------------------------------- runtime assets

test("runtime files exist where the runner fetches them, and stay off the Worker", () => {
  for (const path of POLYTORIA_RUNTIME_FILES) assert.ok(read("public" + path).length > 1000, path);
  assert.ok(read("public/polytoria/world/parse-worker.js").includes("parseWorld"));
  const wrangler = read("wrangler.toml");
  for (const list of wrangler.match(/run_worker_first = \[[^\]]+\]/g) ?? []) assert.match(list, /"!\/polytoria\/\*"/);
  assert.match(read("REUSE.toml"), /public\/polytoria\/runner\.js/);
});

test("ported world modules build no HTML and load nothing from Polytoria's servers", () => {
  const dir = new URL("public/polytoria/world/", ROOT);
  for (const name of readdirSync(dir)) {
    const source = readFileSync(new URL(name, dir), "utf8");
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|fetch\(|https?:\/\/(?!github\.com\/Polytoria\/|www\.gnu\.org\/)/, name);
    assert.match(source, /SPDX-License-Identifie[r]: AGPL-3\.0-or-later/, name);
  }
});

// ---------------------------------------------------------------- .poly intake

test("sniffPolyWorld: the four world formats pass, anything else does not", () => {
  const bytes = (...values: number[]) => new Uint8Array([...values, 0, 0, 0]);
  assert.ok(sniffPolyWorld(bytes(0x50, 0x4b, 0x03, 0x04)), "zip");
  assert.ok(sniffPolyWorld(bytes(0x28, 0xb5, 0x2f, 0xfd)), "zstd");
  assert.ok(sniffPolyWorld(JSON_WORLD), "json");
  assert.ok(sniffPolyWorld(bytes(0xef, 0xbb, 0xbf, 0x3c)), "xml with bom");
  assert.ok(!sniffPolyWorld(bytes(0x89, 0x50, 0x4e, 0x47)), "png");
  assert.ok(!sniffPolyWorld(new Uint8Array([0x7b])), "too short");
  assert.ok(!sniffPolyWorld(new Uint8Array(constants.MAX_POLY_WORLD_BYTES + 1).fill(0x7b)), "over the cap");
});

test("polyWorldResponse: an opaque download that can never render as a document", async () => {
  const response = need(polyWorldResponse(JSON_WORLD, "private, max-age=300"));
  assert.equal(response.headers.get("Content-Type"), constants.POLY_WORLD_MIME);
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(response.headers.get("Content-Disposition") ?? "", /^attachment;/);
  assert.equal(response.headers.get("Content-Security-Policy"), "default-src 'none'; sandbox");
  assert.equal((await response.arrayBuffer()).byteLength, JSON_WORLD.length);
  assert.equal(polyWorldResponse(new TextEncoder().encode("GIF89a......"), "x"), null);
});

const uploadRequest = (name: string, bytes: Uint8Array) => {
  const form = new FormData();
  form.append("body", "look at my world");
  form.append("images", new File([bytes], name));
  return new Request("https://forum.test/api/posts", { method: "POST", body: form });
};

test("readComposedBody: a .poly world is stored as a world under its own type", async () => {
  const { files } = await readComposedBody(uploadRequest("Main.poly", JSON_WORLD), makeEnv());
  assert.equal(files.length, 1);
  assert.equal(files[0]?.mime, constants.POLY_WORLD_MIME);
  assert.equal(files[0]?.width, null);
  assert.equal(files[0]?.preApproved, false, "worlds go through review like images");
});

test("readComposedBody: over 2 MB is refused before reading; a .poly that isn't a world is refused", async () => {
  const big = new Uint8Array(constants.MAX_POLY_WORLD_BYTES + 1).fill(0x7b);
  await assert.rejects(readComposedBody(uploadRequest("big.poly", big), makeEnv()), (error: { status?: number }) => error.status === 413);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  await assert.rejects(readComposedBody(uploadRequest("fake.poly", png), makeEnv()), (error: { status?: number }) => error.status === 400);
  // An image path never accepts a world just because of its bytes.
  await assert.rejects(readComposedBody(uploadRequest("world.png", JSON_WORLD), makeEnv()), (error: { status?: number }) => error.status === 400);
});

// ---------------------------------------------------------------- frame messages

test("readFrameMessage: only the frame's own window is heard, and every field is narrowed", () => {
  const frame = {};
  assert.equal(readFrameMessage({ source: {}, data: { type: "ready" } }, frame), null, "another window");
  assert.equal(readFrameMessage({ source: frame, data: { type: "ready" } }, null), null, "no frame yet");
  assert.equal(readFrameMessage({ source: frame, data: "ready" }, frame), null, "not an object");
  assert.equal(readFrameMessage({ source: frame, data: { type: "run" } }, frame), null, "unknown type");
  assert.deepEqual(readFrameMessage({ source: frame, data: { type: "ready" } }, frame), { type: "ready" });
  assert.deepEqual(readFrameMessage({ source: frame, data: { type: "line", kind: "<b>", text: 5 } }, frame),
    { type: "line", line: { kind: "note", text: "5" } });
  assert.deepEqual(readFrameMessage({ source: frame, data: { type: "line", kind: "error", text: "not supported in the forum preview yet: Tween" } }, frame),
    { type: "line", line: { kind: "unsupported", text: "not supported in the forum preview yet: Tween" } });
  assert.deepEqual(readFrameMessage({ source: frame, data: { type: "done", exitReason: "done", clock: 2.5 } }, frame),
    { type: "done", reason: "finished", clock: 2.5 });
  assert.deepEqual(readFrameMessage({ source: frame, data: { type: "done", exitReason: "crash", clock: "x" } }, frame),
    { type: "done", reason: "crashed", clock: 0 });
});

// A fake page: a window that keeps its message listeners, and a body.
type FakeMessage = { source: unknown; data: unknown; ports: unknown[] };
function fakePage() {
  const listeners: ((event: FakeMessage) => void)[] = [];
  const view = {
    addEventListener: (_type: string, fn: (event: FakeMessage) => void) => listeners.push(fn),
    removeEventListener: (_type: string, fn: (event: FakeMessage) => void) => {
      const index = listeners.indexOf(fn);
      if (index >= 0) listeners.splice(index, 1);
    },
  };
  const body = new FakeNode("body");
  const document = makeFakeDocument({ defaultView: view, body });
  const send = (source: unknown, data: unknown, ports: unknown[] = []) => { for (const fn of [...listeners]) fn({ source, data, ports }); };
  return { document, body, send, listeners };
}

const engine = () => Promise.resolve({ workerCode: "/* engine */", prelude: "-- prelude" });

test("runPolytoriaPreview: a sandboxed, allow-scripts-only frame; the job goes over only after its ready", async () => {
  const { document, body, send, listeners } = fakePage();
  const lines: unknown[] = [];
  const results: PreviewResult[] = [];
  runPolytoriaPreview(toDom(document), "print(1)", { line: (line) => lines.push(line), finish: (result) => results.push(result) }, { load: engine });
  await tick();
  const frame = need(findByClass(body, "polytoria-sandbox-frame"), "frame");
  assert.equal(frame.getAttribute("sandbox"), "allow-scripts");
  assert.equal(frame.src, "/polytoria-sandbox");
  const posted: unknown[] = [];
  const port = { postMessage: (message: unknown) => posted.push(message) };
  const contentWindow = {};
  frame.contentWindow = contentWindow;
  send({}, { type: "ready" }, [port]);
  assert.equal(posted.length, 0, "a ready from another window is ignored");
  send(contentWindow, { type: "ready" }, [port]);
  assert.equal(posted.length, 1);
  const job = posted[0] as { type: string; code: string; job: { source: string; prelude: string } };
  assert.equal(job.type, "run");
  assert.equal(job.code, "/* engine */");
  assert.equal(job.job.source, "print(1)");
  send({}, { type: "line", kind: "print", text: "spoofed" });
  send(contentWindow, { type: "line", kind: "print", text: "1" });
  send(contentWindow, { type: "done", exitReason: "done", clock: 0 });
  assert.deepEqual(lines, [{ kind: "print", text: "1" }]);
  assert.deepEqual(results, [{ kind: "finished", clock: 0 }]);
  assert.equal(findByClass(body, "polytoria-sandbox-frame"), null, "frame discarded");
  assert.equal(listeners.length, 0, "listener removed");
});

test("runPolytoriaPreview: stop and the hard timeout both throw the frame away", async () => {
  const stopped = fakePage();
  const results: PreviewResult[] = [];
  const run = runPolytoriaPreview(toDom(stopped.document), "while true do end", { line() {}, finish: (result) => results.push(result) }, { load: engine });
  await tick();
  run.stop();
  assert.deepEqual(results, [{ kind: "stopped" }]);
  assert.equal(findByClass(stopped.body, "polytoria-sandbox-frame"), null);

  const slow = fakePage();
  const late: PreviewResult[] = [];
  runPolytoriaPreview(toDom(slow.document), "while true do end", { line() {}, finish: (result) => late.push(result) }, { load: engine, hardKillMs: 5 });
  await tick();
  const frame = need(findByClass(slow.body, "polytoria-sandbox-frame"));
  const contentWindow = {};
  frame.contentWindow = contentWindow;
  slow.send(contentWindow, { type: "ready" }, [{ postMessage() {} }]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(late, [{ kind: "timed-out" }]);
  assert.equal(findByClass(slow.body, "polytoria-sandbox-frame"), null);
});

test("runPolytoriaPreview: an engine that fails to load finishes as load-failed with no frame", async () => {
  const page = fakePage();
  const results: PreviewResult[] = [];
  runPolytoriaPreview(toDom(page.document), "x", { line() {}, finish: (result) => results.push(result) }, { load: () => Promise.reject(new Error("404")) });
  await tick();
  assert.deepEqual(results, [{ kind: "load-failed" }]);
  assert.equal(findByClass(page.body, "polytoria-sandbox-frame"), null);
});

// ---------------------------------------------------------------- Run wiring

test("only a ```polytoria fence gets the panel", () => {
  assert.ok(isPolytoriaFence("polytoria"));
  assert.ok(isPolytoriaFence(" Polytoria "));
  for (const info of ["luau", "lua", "polytoria2", "", null]) assert.ok(!isPolytoriaFence(info), String(info));
  const document = makeFakeDocument();
  const article = new FakeNode("article");
  renderBodyBlocks({ body: "```polytoria\nprint(\"hi\")\n```\n\n```luau\nprint(2)\n```" }, toDom(document), toDom(article));
  const panels = Array.from(article.children).filter((node) => String(node.className).includes("polytoria-preview"));
  assert.equal(panels.length, 1);
});

test("the panel loads nothing until Run, then paints every line with textContent", async () => {
  const document = makeFakeDocument();
  let imported = 0;
  type Handlers = { line(line: { kind: string; text: string }): void; finish(result: PreviewResult): void };
  const captured: { handlers?: Handlers; source?: string } = {};
  const panel = asFake(createPolytoriaPanel(toDom(document), () => "print('<b>hi</b>')", () => {
    imported += 1;
    return Promise.resolve({
      runPolytoriaPreview: (_document: unknown, code: string, given: Handlers) => {
        captured.source = code;
        captured.handlers = given;
        return { stop() {} };
      },
    } as never);
  }));
  assert.equal(imported, 0, "nothing loads before Run");
  const run = need(findByClass(panel, "polytoria-run"));
  assert.ok(need(findByClass(panel, "polytoria-preview-note")).textContent.length > 0);
  await run.fire("click");
  await tick();
  assert.equal(imported, 1);
  assert.equal(captured.source, "print('<b>hi</b>')");
  const handlers = need(captured.handlers);
  handlers.line({ kind: "print", text: "<b>hi</b>" });
  handlers.line({ kind: "unsupported", text: "not supported in the forum preview yet: Tween" });
  handlers.finish({ kind: "finished", clock: 1 });
  const output = need(findByClass(panel, "polytoria-output"));
  assert.equal(output.children.length, 2);
  assert.equal(output.children[0]?.textContent, "<b>hi</b>\n");
  assert.equal(output.children[0]?.children.length, 0, "markup stays text");
  assert.ok(String(output.children[1]?.className).includes("polytoria-line-unsupported"));
  assert.equal(run.disabled, false);
});

test("new browser sources build no HTML and never call fetch directly", () => {
  for (const path of [
    "src/client/polytoria-run.ts", "src/client/polytoria-panel.ts",
    "src/client/embeds/poly-world.ts", "src/client/embeds/poly-world-card.ts",
  ]) {
    const source = read(path);
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\bfetch\(|XMLHttpRequest/, path);
  }
  const runner = read("src/client/polytoria-run.ts");
  assert.match(runner, /setAttribute\("sandbox", "allow-scripts"\)/);
  assert.equal(runner.match(/setAttribute\("sandbox"/g)?.length, 1, "one sandbox attribute, allow-scripts only");
});

// ---------------------------------------------------------------- worlds in posts

test("classify: a same-origin .poly link is a world; off-origin stays a link", () => {
  assert.deepEqual(classifyEmbed("/files/Main.poly", "https://forum.test"), { kind: "world", url: "https://forum.test/files/Main.poly", name: "Main.poly" });
  assert.equal(classifyEmbed("https://evil.example/Main.poly", "https://forum.test"), null);
});

test("composer: .poly files are accepted up to 2 MB and skip the image pipeline", async () => {
  assert.match(COMPOSER_ACCEPT, /\.poly/);
  const small = new File([JSON_WORLD], "Main.poly");
  const big = new File([new Uint8Array(MAX_COMPOSER_WORLD_BYTES + 1)], "Big.poly");
  assert.ok(isComposerWorldFile(small));
  const { files, notices } = addComposerFiles([], [small, big]);
  assert.deepEqual(files.map((file) => file.name), ["Main.poly"]);
  assert.equal(notices.length, 1);
  const prepared = await prepareImageUploads([small]);
  assert.equal(prepared[0], small, "sent as chosen");
});

test("a world attachment renders the open-in-3D card, not an image", () => {
  const document = makeFakeDocument();
  const card = asFake(createPostCard({
    id: 1, title: "t", body: "b", username: "a", created_at: 1,
    attachments: [{ id: "00000000-0000-0000-0000-000000000001", version: 1, mime: constants.POLY_WORLD_MIME }],
  } as never, toDom(document)));
  const strip = need(findByClass(card, "post-attachments"));
  assert.ok(findByClass(strip, "embed-world"));
  assert.equal(findByClass(strip, "post-attachment"), null);
});

test("the world card loads nothing until pressed, then hands over to the viewer", async () => {
  const document = makeFakeDocument();
  const opened: string[] = [];
  const card = asFake(createPolyWorldCard(toDom(document), { url: "/api/attachments/x?v=1", name: "Main.poly" }, () => Promise.resolve({
    openPolyWorld: (_document: unknown, _stage: unknown, url: string) => {
      opened.push(url);
      return Promise.resolve();
    },
  } as never)));
  assert.deepEqual(opened, []);
  const link = need(findByClass(card, "embed-original"));
  assert.equal(link.getAttribute("href"), "/api/attachments/x?v=1");
  await need(findByClass(card, "embed-world-load")).fire("click");
  await tick();
  assert.deepEqual(opened, ["/api/attachments/x?v=1"]);
});

test("parseInWorker: a parse that never answers is killed at the timeout", async () => {
  let terminated = 0;
  const worker = { onmessage: null, onerror: null, postMessage() {}, terminate() { terminated += 1; } };
  await assert.rejects(parseInWorker(new ArrayBuffer(4), () => worker, 5), (error: Error) => error.name === "TimeoutError");
  assert.equal(terminated, 1);
});
