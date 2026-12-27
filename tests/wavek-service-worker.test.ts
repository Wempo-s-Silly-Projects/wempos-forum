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

// The service worker (Batch K, rebuilt in the perf wave 2026-12): one cache
// per deploy, filled with the WHOLE build or nothing, and every page served
// only from the build that served its HTML, so a page of build X never gets
// a file of build Y. It never touches /api/*, never caches a page, and with
// no signal answers navigations with the offline reader shell of a complete
// build. These tests drive public/sw.js in a vm with fake caches/clients and
// a fake deploy that can switch builds mid-install.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";
import { gzipSync } from "node:zlib";
import { secureResponse } from "../api/core/http.ts";
import { SW_PATH, registerServiceWorker, serviceWorkerUrl } from "#client/sw-register.js";
import { IMPORT_MAP_PATTERN } from "../scripts/vendor-importmap.ts";

const need = <T>(value: T | null | undefined, what: string): T => value ?? assert.fail(what);
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const ORIGIN = "https://wempos-forum.com";
const X = "6.0 Alpha 3@aaa1111";
const Y = "6.0 Alpha 3@bbb2222";
const CACHE = (build: string) => "forum-static-" + build;
const MANIFEST = {
  version: 1,
  build: ["/js/app.js", "/js/icons.js", "/offline.html", "/styles.css"],
  locales: ["/locales/de.json", "/locales/en.json", "/locales/es.json", "/locales/fr.json"],
  cdn: [] as { url: string; integrity: string }[],
};
const escapeAttr = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const page = (build: string, body = "") =>
  `<!doctype html><html><head><title>t</title><script type="module" src="/js/app.js"></script><meta name="app-build" content="${escapeAttr(build)}"></head><body>${body}</body></html>`;

type Key = string | { url: string };
const keyOf = (request: Key) => new URL(typeof request === "string" ? request : request.url, ORIGIN).href;

function fakeCaches(seed: Record<string, Record<string, string>> = {}) {
  const stores = new Map<string, Map<string, Response>>();
  for (const [name, files] of Object.entries(seed)) {
    stores.set(name, new Map(Object.entries(files).map(([path, body]): [string, Response] => [keyOf(path), new Response(body)])));
  }
  const cacheFor = (store: Map<string, Response>) => ({
    put: async (request: Key, response: Response) => { store.set(keyOf(request), response); },
    match: async (request: Key) => store.get(keyOf(request))?.clone(),
    keys: async () => [...store.keys()].map((url) => ({ url })),
    delete: async (request: Key) => store.delete(keyOf(request)),
  });
  return {
    stores,
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return cacheFor(store);
    },
    has: async (name: string) => stores.has(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (request: Key) => {
      for (const store of stores.values()) if (store.has(keyOf(request))) return store.get(keyOf(request))?.clone();
      return undefined;
    },
  };
}
// A complete build cache, as a finished install leaves it.
const complete = (build: string, extra: Record<string, string> = {}) => ({
  "/js/app.js": `app of ${build}`, "/js/icons.js": `icons of ${build}`, "/styles.css": `css of ${build}`,
  "/offline.html": page(build, "offline reader"), "/locales/en.json": `{"build":"${build}"}`,
  "/__forum-sw/complete": build, ...extra,
});

// A deploy's two archives (scripts/app-pack.ts), as its [build] step makes them.
const packs = (build: string): Record<string, unknown> => {
  const commit = build.split("@")[1] ?? "";
  return {
    "/js/app-pack-boot.bin": { commit, files: { "/js/app.js": `packed app of ${build}`, "/locales/en.json": `{"build":"${build}"}`, "/icons/lucide/reply.svg": "<svg/>" } },
    "/js/app-pack-rest.bin": { commit, manifest: MANIFEST, files: { "/js/icons.js": `packed icons of ${build}`, "/styles.css": `packed css of ${build}` } },
  };
};

interface Deploy { packed?: Record<string, unknown>; build: string; online: boolean; failPath?: string; afterVersion?: () => void; fetched: { url: string; cache: string | undefined }[] }

function deployFetch(deploy: Deploy) {
  return async (input: Request | string, init?: RequestInit) => {
    const request = typeof input === "string" ? new Request(new URL(input, ORIGIN), init) : input;
    const url = new URL(request.url);
    deploy.fetched.push({ url: url.pathname + url.search, cache: init?.cache ?? request.cache });
    if (!deploy.online) throw new TypeError("Failed to fetch");
    if (url.pathname === deploy.failPath) return new Response("nope", { status: 404 });
    if (url.pathname === "/api/version") {
      const [version, commit] = deploy.build.split("@");
      const reply = Response.json({ version, commit });
      deploy.afterVersion?.();
      return reply;
    }
    if (url.pathname.startsWith("/js/app-pack-")) {
      const pack = deploy.packed?.[url.pathname];
      // No archive: the asset server answers with the app's own page (200).
      if (!pack) return new Response(page(deploy.build), { headers: { "Content-Type": "text/html; charset=utf-8" } });
      return new Response(gzipSync(JSON.stringify(pack)), { headers: { "Content-Type": "application/octet-stream" } });
    }
    if (url.pathname === "/sw-manifest.json") return Response.json(MANIFEST);
    if (url.pathname.endsWith(".html") || !url.pathname.includes(".")) {
      return new Response(page(deploy.build, url.pathname), { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    const name = url.pathname.split("/").pop()?.replace(/\.\w+$/, "") ?? "";
    const content = url.pathname.startsWith("/locales/") ? `{"build":"${deploy.build}"}` : `${name} of ${deploy.build}`;
    return new Response(content, { headers: { "Content-Type": url.pathname.endsWith(".js") ? "text/javascript" : "text/plain" } });
  };
}

interface WorkerOptions {
  build?: string;
  caches?: ReturnType<typeof fakeCaches>;
  deploy?: Deploy;
  liveClients?: string[];
  fetchImpl?: ((input: Request | string, init?: RequestInit) => Promise<Response>) | null;
}

function loadWorker({ build = X, caches = fakeCaches(), deploy, liveClients = [], fetchImpl = null }: WorkerOptions = {}) {
  deploy ??= { build, online: true, fetched: [] };
  const listeners: Record<string, ((event: unknown) => void)[]> = {};
  const posted: unknown[] = [];
  const shown: { title: string; body: string; url: string; tag: string }[] = [];
  const self = {
    registration: {
      showNotification: async (title: string, options: { body: string; tag: string; data: { url: string } }) => {
        shown.push({ title, body: options.body, tag: options.tag, url: options.data.url });
      },
    },
    location: new URL(`${ORIGIN}/sw.js?build=${encodeURIComponent(build)}`),
    navigator: { languages: ["fr-FR", "en"] },
    addEventListener: (type: string, fn: (event: unknown) => void) => { (listeners[type] ??= []).push(fn); },
    skipWaiting: async () => {},
    clients: {
      claim: async () => {},
      matchAll: async () => liveClients.map((id) => ({ id, postMessage: (message: unknown) => posted.push([id, message]) })),
    },
  };
  const context = vm.createContext({
    self, caches, fetch: fetchImpl ?? deployFetch(deploy), URL, Response, Request, Headers, Promise, console,
    TextDecoder, DecompressionStream, crypto: webcrypto, btoa, Uint8Array, Array, Set, Map, String, Object, JSON, Error, TypeError, setTimeout, AbortController,
  });
  vm.runInContext(read("public/sw.js"), context);
  const fire = async (type: string, fields: Record<string, unknown> = {}): Promise<Response | null> => {
    const box: { responded: Promise<Response> | null } = { responded: null };
    const waits: Promise<unknown>[] = [];
    const event = {
      ...fields,
      respondWith: (promise: Response | Promise<Response>) => { box.responded = Promise.resolve(promise); },
      waitUntil: (promise: Promise<unknown>) => { waits.push(promise); },
    };
    for (const listener of listeners[type] ?? assert.fail(type)) listener(event);
    const response = box.responded ? await box.responded : null;
    for (let index = 0; index < waits.length; index += 1) await waits[index];
    return response;
  };
  return { fire, caches, deploy, posted, shown };
}

// What boot-loader.ts does: ask over a MessageChannel whether a build can start.
async function buildReady(worker: ReturnType<typeof loadWorker>, build: string, id: string): Promise<unknown> {
  const answers: unknown[] = [];
  await worker.fire("message", { origin: ORIGIN, data: { type: "build-ready", build }, source: { id }, ports: [{ postMessage: (answer: unknown) => answers.push(answer) }] });
  return answers[0];
}

const nav = (path: string, resultingClientId = "") => ({ request: { url: new URL(path, ORIGIN).href, method: "GET", mode: "navigate" }, resultingClientId, clientId: "" });
const sub = (path: string, clientId = "", init: RequestInit = {}) => ({ request: new Request(new URL(path, ORIGIN), init), clientId, resultingClientId: "" });
const text = async (response: Response | null) => need(response, "response").text();

test("install takes the whole build: every manifest file, en + the visitor's languages, then the complete mark", async () => {
  const worker = loadWorker();
  await worker.fire("install");
  const store = need(worker.caches.stores.get(CACHE(X)), "build cache");
  const paths = [...store.keys()].map((url) => new URL(url).pathname).sort();
  assert.deepEqual(paths, ["/__forum-sw/complete", "/js/app.js", "/js/icons.js", "/locales/en.json", "/locales/fr.json",
    "/offline.html", "/styles.css", "/sw-manifest.json"]);
  const versionChecks = worker.deploy.fetched.filter((row) => row.url === "/api/version").length;
  assert.equal(versionChecks, 2, "the live build is checked before and after");
  for (const row of worker.deploy.fetched.filter((entry) => entry.url.startsWith("/js/"))) assert.equal(row.cache, "reload", "past the HTTP cache");
});

test("with archives, install takes one download and the page starts from it", async () => {
  const deploy: Deploy = { build: X, online: true, fetched: [], packed: packs(X) };
  const worker = loadWorker({ deploy });
  assert.equal(await buildReady(worker, X, "tab"), false, "nothing installed yet");
  await worker.fire("install");
  assert.deepEqual(deploy.fetched.map((row) => [row.url, row.cache]), [["/js/app-pack-boot.bin", "reload"]]);
  assert.equal(await buildReady(worker, X, "tab"), true);
  assert.equal(await buildReady(worker, Y, "other"), false);
  const answer = need(await worker.fire("fetch", sub("/js/app.js", "tab")), "app.js");
  assert.equal(answer.headers.get("Content-Type"), "text/javascript; charset=utf-8");
  assert.equal(await answer.text(), "packed app of " + X);
  // The same after the browser stopped the worker: the archive is in the cache.
  const restarted = loadWorker({ deploy, caches: worker.caches });
  assert.equal(await text(await restarted.fire("fetch", sub("/js/app.js", "tab"))), "packed app of " + X);
  assert.equal(deploy.fetched.length, 1);
});

test("a module the page's build hasn't stored yet is refused once another build is live", async () => {
  const deploy: Deploy = { build: X, online: true, fetched: [], packed: packs(X) };
  const worker = loadWorker({ deploy });
  await worker.fire("install");
  assert.equal(await buildReady(worker, X, "tab"), true);
  const before = await Promise.all(["/js/late-a.js", "/js/late-b.js"].map((path) => worker.fire("fetch", sub(path, "tab"))));
  assert.deepEqual(before.map((answer) => answer?.ok), [true, true]);
  assert.equal(deploy.fetched.filter((row) => row.url === "/api/version").length, 1, "files asked together share one check");
  deploy.build = Y;
  const after = need(await worker.fire("fetch", sub("/js/late-c.js", "tab")), "late-c.js");
  assert.equal(after.type, "error", "a failed import, never the new build's module");
  const plain = await worker.fire("fetch", sub("/js/boot-loader.js", "tab", { mode: "no-cors" } as RequestInit));
  assert.equal(plain?.ok, true, "the plain script that starts the page over always loads");
  assert.equal(await text(await worker.fire("fetch", sub("/js/app.js", "tab"))), "packed app of " + X, "what it has still works");
});

test("small icons come out of the archive; one it lacks is fetched and kept as before", async () => {
  const deploy: Deploy = { build: X, online: true, fetched: [], packed: packs(X) };
  const worker = loadWorker({ deploy });
  await worker.fire("install");
  assert.equal(await buildReady(worker, X, "tab"), true);
  const icon = need(await worker.fire("fetch", sub("/icons/lucide/reply.svg", "tab")), "icon");
  assert.equal(icon.headers.get("Content-Type"), "image/svg+xml");
  assert.equal(await icon.text(), "<svg/>");
  assert.equal(deploy.fetched.length, 1, "only the archive");
  await worker.fire("fetch", sub("/icons/lucide/new.svg", "tab"));
  assert.equal(deploy.fetched.at(-1)?.url, "/icons/lucide/new.svg");
});

test("the rest of the build follows after start-up; only then is it good for offline", async () => {
  const deploy: Deploy = { build: X, online: true, fetched: [], packed: packs(X) };
  const worker = loadWorker({ deploy });
  await worker.fire("install");
  assert.equal(await buildReady(worker, X, "tab"), true);
  const store = need(worker.caches.stores.get(CACHE(X)), "cache");
  assert.equal(store.has(ORIGIN + "/__forum-sw/complete"), false);
  await worker.fire("message", { origin: "https://evil.test", data: { type: "finish-build" } });
  assert.equal(store.has(ORIGIN + "/__forum-sw/complete"), false);
  await Promise.all([1, 2].map(() => worker.fire("message", { origin: ORIGIN, data: { type: "finish-build" } })));
  assert.equal(store.has(ORIGIN + "/__forum-sw/complete"), true);
  assert.equal(deploy.fetched.filter((row) => row.url === "/js/app-pack-rest.bin").length, 1, "two tabs, one download");
  assert.ok(store.has(ORIGIN + "/locales/fr.json"), "the visitor's own language");
  deploy.online = false;
  const restarted = loadWorker({ deploy, caches: worker.caches });
  assert.match(await text(await restarted.fire("fetch", nav("/posts/1", "off"))), /\/offline/);
  assert.equal(await text(await restarted.fire("fetch", sub("/js/icons.js", "off"))), "packed icons of " + X);
  assert.equal(await text(await restarted.fire("fetch", sub("/styles.css", "off"))), "packed css of " + X);
});

test("opening a page stops the background download; the page asks for it again and gets it all", async () => {
  const deploy: Deploy = { build: X, online: true, fetched: [], packed: packs(X) };
  const answer = deployFetch(deploy);
  let slow = true;
  const stopped: string[] = [];
  const worker = loadWorker({ deploy, fetchImpl: (input: Request | string, init?: RequestInit) => {
    const path = new URL(typeof input === "string" ? input : input.url, ORIGIN).pathname;
    if (!slow || typeof input === "string" || path !== "/js/app-pack-rest.bin") return answer(input, init);
    return new Promise<Response>((_, reject) => {
      input.signal.addEventListener("abort", () => { stopped.push(path); reject(new Error("stopped")); });
    });
  } });
  await worker.fire("install");
  assert.equal(await buildReady(worker, X, "tab"), true);
  const first = worker.fire("message", { origin: ORIGIN, data: { type: "finish-build" } });
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  assert.deepEqual(stopped, [], "it was still running");
  await worker.fire("fetch", nav("/posts/1", "next"));
  await first;
  assert.deepEqual(stopped, ["/js/app-pack-rest.bin"]);
  const store = need(worker.caches.stores.get(CACHE(X)), "cache");
  assert.equal(store.has(ORIGIN + "/__forum-sw/complete"), false);
  assert.equal(await text(await worker.fire("fetch", sub("/js/app.js", "tab"))), "packed app of " + X, "the start-up half still works");
  slow = false;
  await worker.fire("message", { origin: ORIGIN, data: { type: "finish-build" } });
  assert.equal(store.has(ORIGIN + "/__forum-sw/complete"), true);
});

test("keeping the page's language asks for nothing when an archive already holds it", async () => {
  const deploy: Deploy = { build: X, online: true, fetched: [], packed: packs(X) };
  const worker = loadWorker({ deploy });
  await worker.fire("install");
  await worker.fire("message", { origin: ORIGIN, data: { type: "finish-build" } });
  deploy.fetched.length = 0;
  await worker.fire("message", { origin: ORIGIN, data: { type: "cache-locale", code: "en" } });
  assert.deepEqual(deploy.fetched, []);
});

test("a language asked for before the build is complete joins it once it is", async () => {
  const deploy: Deploy = { build: X, online: true, fetched: [], packed: packs(X) };
  const worker = loadWorker({ deploy });
  await worker.fire("install");
  await worker.fire("message", { origin: ORIGIN, data: { type: "cache-locale", code: "de" } });
  const store = need(worker.caches.stores.get(CACHE(X)), "cache");
  assert.equal(store.has(ORIGIN + "/locales/de.json"), false);
  await worker.fire("message", { origin: ORIGIN, data: { type: "finish-build" } });
  assert.equal(store.has(ORIGIN + "/__forum-sw/complete"), true);
  assert.equal(store.has(ORIGIN + "/locales/de.json"), true);
});

test("every stylesheet the site ships is served from the page's own build", () => {
  const listed = /const BUILD_FILES = new Set\(\[([^\]]*)\]\)/.exec(read("public/sw.js"))?.[1] ?? "";
  for (const name of readdirSync(new URL("../public", import.meta.url)).filter((file) => file.endsWith(".css"))) {
    assert.ok(listed.includes(`"/${name}"`), name);
  }
});

test("an archive from another deploy never lands in this build's cache", async () => {
  const early = loadWorker({ deploy: { build: Y, online: true, fetched: [], packed: packs(Y) } });
  await assert.rejects(early.fire("install"), /moved on/);
  assert.equal(early.caches.stores.has(CACHE(X)), false);
  // The deploy lands between the two archives: the first keeps working, the second is refused.
  const deploy: Deploy = { build: X, online: true, fetched: [], packed: packs(X) };
  const worker = loadWorker({ deploy });
  await worker.fire("install");
  deploy.build = Y;
  deploy.packed = packs(Y);
  await worker.fire("message", { origin: ORIGIN, data: { type: "finish-build" } });
  assert.equal(need(worker.caches.stores.get(CACHE(X)), "x").has(ORIGIN + "/__forum-sw/complete"), false);
  assert.equal(await buildReady(worker, X, "tab"), true);
  assert.equal(await text(await worker.fire("fetch", sub("/js/app.js", "tab"))), "packed app of " + X);
});

test("activate keeps the last build that works offline until the new one does too", async () => {
  const caches = fakeCaches({ [CACHE(X)]: complete(X) });
  const deploy: Deploy = { build: Y, online: true, fetched: [], packed: packs(Y) };
  const worker = loadWorker({ build: Y, caches, deploy });
  await worker.fire("install");
  await worker.fire("activate");
  assert.ok(caches.stores.has(CACHE(X)), "still the offline reader");
  await worker.fire("message", { origin: ORIGIN, data: { type: "finish-build" } });
  assert.equal(caches.stores.has(CACHE(X)), false);
});

test("install is all-or-nothing: one failed file fails the install and leaves no cache", async () => {
  const worker = loadWorker({ deploy: { build: X, online: true, failPath: "/js/icons.js", fetched: [] } });
  await assert.rejects(worker.fire("install"));
  assert.equal(worker.caches.stores.has(CACHE(X)), false);
});

test("a deploy landing mid-install fails it: no cache can hold two builds", async () => {
  const deploy: Deploy = { build: X, online: true, fetched: [] };
  let checks = 0;
  deploy.afterVersion = () => { checks += 1; if (checks === 1) deploy.build = Y; };
  const worker = loadWorker({ deploy });
  await assert.rejects(worker.fire("install"), /moved on|another build/);
  assert.equal(worker.caches.stores.has(CACHE(X)), false);
  const stale = loadWorker({ deploy: { build: Y, online: true, fetched: [] } }); // worker X, live Y
  await assert.rejects(stale.fire("install"), /moved on/);
});

test("build isolation: each page gets files only from its own build", async () => {
  const caches = fakeCaches({ [CACHE(X)]: complete(X), [CACHE(Y)]: complete(Y), "forum-sw-clients": {
    "/__forum-sw/client/tab-x": X, "/__forum-sw/client/tab-y": Y,
  } });
  const deploy: Deploy = { build: Y, online: true, fetched: [] };
  const worker = loadWorker({ build: Y, caches, deploy });
  for (const path of ["/js/app.js", "/js/icons.js", "/styles.css", "/locales/en.json"]) {
    assert.match(await text(await worker.fire("fetch", sub(path, "tab-x"))), new RegExp(X.replace(/[.@ ]/g, ".")), path);
    assert.match(await text(await worker.fire("fetch", sub(path, "tab-y"))), new RegExp(Y.replace(/[.@ ]/g, ".")), path);
  }
  assert.equal(deploy.fetched.length, 0, "all from cache");
});

test("a file build X's cache lacks never comes from build Y's cache; an unknown page goes to the network", async () => {
  const caches = fakeCaches({ [CACHE(X)]: complete(X), [CACHE(Y)]: complete(Y, { "/js/new.js": "new of Y" }),
    "forum-sw-clients": { "/__forum-sw/client/tab-x": X } });
  const deploy: Deploy = { build: Y, online: true, fetched: [] };
  const worker = loadWorker({ build: Y, caches, deploy });
  await worker.fire("fetch", sub("/js/new.js", "tab-x"));
  await worker.fire("fetch", sub("/js/app.js", "stranger"));
  assert.deepEqual(deploy.fetched.map((row) => [row.url, row.cache]), [["/js/new.js", "no-cache"], ["/api/version", "no-store"], ["/js/app.js", "no-cache"]]);
  deploy.online = false;
  await assert.rejects(worker.fire("fetch", sub("/js/new.js", "tab-x")), "offline + missing = error, never Y's copy");
  // an unfinished install (no complete mark) is never served either
  const half = fakeCaches({ [CACHE(X)]: { "/js/app.js": "half" }, "forum-sw-clients": { "/__forum-sw/client/t": X } });
  const halfDeploy: Deploy = { build: X, online: true, fetched: [] };
  const halfWorker = loadWorker({ caches: half, deploy: halfDeploy });
  assert.equal(await text(await halfWorker.fire("fetch", sub("/js/app.js", "t"))), "app of " + X);
});

test("a navigation ties the new page to the build in its HTML, and that survives a worker restart", async () => {
  const caches = fakeCaches({ [CACHE(X)]: complete(X), [CACHE(Y)]: complete(Y) });
  const deploy: Deploy = { build: Y, online: true, fetched: [] };
  const worker = loadWorker({ build: X, caches, deploy }); // the old worker still runs
  const html = await text(await worker.fire("fetch", nav("/posts/1", "tab-new")));
  assert.match(html, /app-build/);
  assert.equal(await text(await worker.fire("fetch", sub("/js/app.js", "tab-new"))), "app of " + Y);
  const restarted = loadWorker({ build: X, caches, deploy });
  assert.equal(await text(await restarted.fire("fetch", sub("/js/icons.js", "tab-new"))), "icons of " + Y);
  const store = need(caches.stores.get(CACHE(Y)), "Y");
  assert.ok(![...store.keys()].some((url) => url.includes("/posts/")), "pages are never cached");
});

test("offline: navigations get the offline reader shell of a complete build, and its files come from that build", async () => {
  const caches = fakeCaches({ [CACHE(X)]: complete(X) });
  const deploy: Deploy = { build: X, online: false, fetched: [] };
  const worker = loadWorker({ caches, deploy });
  assert.match(await text(await worker.fire("fetch", nav("/posts/42", "tab-off"))), /offline reader/);
  assert.equal(await text(await worker.fire("fetch", sub("/js/app.js", "tab-off"))), "app of " + X);
  const empty = loadWorker({ caches: fakeCaches(), deploy });
  await assert.rejects(empty.fire("fetch", nav("/posts/42", "t")));
});

test("the worker never answers /api/* (not even images), POSTs or unpinned other origins", async () => {
  const deploy: Deploy = { build: X, online: true, fetched: [] };
  const worker = loadWorker({ deploy });
  for (const event of [
    sub("/api/me"), sub("/api/attachments/11111111-1111-4111-8111-111111111111"), sub("/api/me/export"),
    sub("/js/app.js", "", { method: "POST", body: "x" }), sub("https://challenges.cloudflare.com/turnstile/v0/api.js"),
    sub("https://cdn.jsdelivr.net/npm/idb-keyval@6.3.0/dist/index.js"), sub("/mcp"), sub("/feed.xml"),
  ]) {
    assert.equal(await worker.fire("fetch", event), null, event.request.url);
  }
  assert.equal(deploy.fetched.length, 0);
  assert.equal(worker.caches.stores.size, 0);
});

test("activate drops old build caches, but keeps one an open tab still uses", async () => {
  const caches = fakeCaches({
    [CACHE("5.0@old")]: complete("5.0@old"), [CACHE(X)]: complete(X), [CACHE(Y)]: complete(Y), "someone-else": {},
    "forum-push-strings": {}, "forum-cdn-v1": {},
    "forum-sw-clients": { "/__forum-sw/client/open-tab": X, "/__forum-sw/client/closed-tab": "5.0@old" },
  });
  const worker = loadWorker({ build: Y, caches, liveClients: ["open-tab"] });
  await worker.fire("activate");
  assert.deepEqual([...caches.stores.keys()].sort(), [CACHE(X), CACHE(Y), "forum-cdn-v1", "forum-push-strings", "forum-sw-clients", "someone-else"].sort(),
    "only forum-static-* build caches are ever pruned (the push section owns forum-push-strings)");
  const notes = [...need(caches.stores.get("forum-sw-clients"), "notes").keys()];
  assert.deepEqual(notes.map((url) => new URL(url).pathname), ["/__forum-sw/client/open-tab"]);
});

test("pinned jsDelivr files are used and cached only when their bytes match the SRI hash", async () => {
  const body = "export const x = 1;";
  const good = "sha384-" + createHash("sha384").update(body).digest("base64");
  const bad = "sha384-" + createHash("sha384").update("other").digest("base64");
  let fetched = 0;
  const caches = fakeCaches();
  const worker = loadWorker({ caches, fetchImpl: async () => { fetched += 1; return new Response(body, { headers: { "Content-Type": "text/javascript" } }); } });
  const url = "https://cdn.jsdelivr.net/npm/idb-keyval@6.3.0/dist/index.js";
  await worker.fire("fetch", sub(url, "", { integrity: good }));
  assert.equal(await text(await worker.fire("fetch", sub(url, "", { integrity: good }))), body);
  assert.equal(fetched, 1, "second answer from the cache");
  const other = "https://cdn.jsdelivr.net/npm/zzfx@1.4.0/zzfx.js";
  await assert.rejects(worker.fire("fetch", sub(other, "", { integrity: bad })));
  assert.equal(need(caches.stores.get("forum-cdn-v1"), "cdn").has(other), false);
});

test("Background Sync wakes the open tabs to send the reply outbox", async () => {
  const worker = loadWorker({ liveClients: ["a", "b"] });
  await worker.fire("sync", { tag: "forum-outbox" });
  assert.deepEqual(JSON.parse(JSON.stringify(worker.posted)), [["a", { type: "outbox-flush" }], ["b", { type: "outbox-flush" }]]);
});

test("a language picked later joins this build's cache under the same version check", async () => {
  const caches = fakeCaches({ [CACHE(X)]: { ...complete(X), "/sw-manifest.json": JSON.stringify(MANIFEST) } });
  const worker = loadWorker({ caches });
  await worker.fire("message", { origin: ORIGIN, data: { type: "cache-locale", code: "de" } });
  await worker.fire("message", { origin: "https://evil.test", data: { type: "cache-locale", code: "es" } });
  await worker.fire("message", { origin: ORIGIN, data: { type: "cache-locale", code: "../evil" } });
  const paths = [...need(caches.stores.get(CACHE(X)), "x").keys()].map((url) => new URL(url).pathname);
  assert.ok(paths.includes("/locales/de.json"));
  assert.ok(!paths.some((path) => path.includes("evil")));
  assert.ok(!paths.includes("/locales/es.json"), "another origin's message is ignored");
});

test("a safety push shows its own words and opens its own page, never another site", async () => {
  const worker = loadWorker();
  const push = (data: unknown) => worker.fire("push", { data: { json: () => data } });
  await push({ type: "safety", text: "a removal deadline is close", url: "/?admin", tag: "safety-1" });
  await push({ type: "safety", text: "x", url: "https://evil.test/", tag: "safety-2" });
  assert.deepEqual(worker.shown, [
    { title: "Wempo's Forum", body: "a removal deadline is close", url: "/?admin", tag: "safety-1" },
    { title: "Wempo's Forum", body: "x", url: "/", tag: "safety-2" },
  ]);
});

test("registration waits for a build stamp and versions the worker URL with it", async () => {
  const registered: [string, unknown][] = [];
  const navigatorStub = { serviceWorker: { register: async (url: string, options: unknown) => { registered.push([url, options]); return { ok: true }; } } };
  const docWith = (build: string | null) => ({ querySelector: () => (build === null ? null : { content: build }) }) as never;
  assert.equal(await registerServiceWorker({ nav: navigatorStub as never, doc: docWith(null) }), null);
  assert.equal(await registerServiceWorker({ nav: navigatorStub as never, doc: docWith("") }), null);
  assert.equal(await registerServiceWorker({ nav: {} as never, doc: docWith(X) }), null);
  assert.equal(await registerServiceWorker({ nav: navigatorStub as never, doc: docWith("6.0 Alpha 3") }), null, "a version without a commit is local dev");
  await registerServiceWorker({ nav: navigatorStub as never, doc: docWith(X) });
  assert.equal(SW_PATH, "/sw.js");
  assert.deepEqual(registered, [[serviceWorkerUrl(X), { scope: "/" }]]);
  assert.equal(serviceWorkerUrl(X), "/sw.js?build=" + encodeURIComponent(X));
  const failing = { serviceWorker: { register: async () => { throw new Error("denied"); } } };
  assert.equal(await registerServiceWorker({ nav: failing as never, doc: docWith(X) }), null, "a refusal is quiet");
});

test("CSP needs no new directive: same-origin workers fall back to script-src 'self'", () => {
  const csp = secureResponse(new Response("x")).headers.get("Content-Security-Policy") ?? assert.fail("csp");
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /worker-src/);
});

test("the offline reader page: index.html's exact import map (one CSP hash), its module, no member data, REUSE", () => {
  const html = read("public/offline.html");
  const index = read("public/index.html");
  assert.equal(IMPORT_MAP_PATTERN.exec(html)?.[2], IMPORT_MAP_PATTERN.exec(index)?.[2]);
  assert.match(html, /<script type="module" src="\/js\/offline-reader\.js"><\/script>/);
  assert.equal([...html.matchAll(/<script/g)].length, 2, "the import map and the reader, nothing else");
  assert.doesNotMatch(html, /style=/i);
  assert.match(html, /<main id="main" class="panel offline-page">/);
  assert.match(html, /<link rel="icon" href="\/icons\/icon\.svg" type="image\/svg\+xml">/);
  assert.match(read("REUSE.toml"), /"public\/offline\.html"/);
  // REUSE-IgnoreStart
  assert.match(read("public/sw.js"), /SPDX-License-Identifier: AGPL-3\.0-or-later/);
  // REUSE-IgnoreEnd
});

test("sw.js keeps a clearly marked, separate push section at the end", () => {
  const source = read("public/sw.js");
  const marker = source.indexOf("// ---- push notifications");
  assert.ok(marker > source.lastIndexOf('self.addEventListener("sync"'));
});

test("app.js registers the worker after boot and starts the offline sync", () => {
  const app = read("public/js/app.js");
  assert.match(app, /from "\.\/sw-register\.js"/);
  assert.match(app, /registerServiceWorker\(/);
  assert.match(app, /startOfflineSync\(\)/);
});

test("the shell is kept clean when the asset server redirects /offline.html to /offline; a /signin redirect is left out", async () => {
  const redirectedTo = (landing: string) => async (input: Request | string, init?: RequestInit) => {
    const response = await deployFetch({ build: X, online: true, fetched: [] })(input, init);
    const path = new URL(typeof input === "string" ? input : input.url, ORIGIN).pathname;
    if (path !== "/offline.html") return response;
    Object.defineProperty(response, "redirected", { value: true });
    Object.defineProperty(response, "url", { value: ORIGIN + landing });
    return response;
  };
  const clean = loadWorker({ fetchImpl: redirectedTo("/offline") });
  await clean.fire("install");
  const shell = need(need(clean.caches.stores.get(CACHE(X)), "x").get(ORIGIN + "/offline.html"), "shell");
  assert.equal(shell.redirected, false, "a navigation can be answered with it");
  assert.match(await shell.text(), /app-build/);
  const guest = loadWorker({ fetchImpl: redirectedTo("/signin") });
  await guest.fire("install");
  const store = need(guest.caches.stores.get(CACHE(X)), "x");
  assert.equal(store.has(ORIGIN + "/offline.html"), false);
  assert.ok(store.has(ORIGIN + "/__forum-sw/complete"), "the build itself still installs");
});

test("jsDelivr blocked, silent or tampered with: the same pinned file comes from the forum itself", async () => {
  const good = "export const lib = 1;";
  const integrity = "sha384-" + Buffer.from(await webcrypto.subtle.digest("SHA-384", new TextEncoder().encode(good))).toString("base64");
  const url = "https://cdn.jsdelivr.net/npm/lib@1.0.0/index.js";
  const load = async (direct: () => Promise<Response>, copy: string) => {
    const asked: string[] = [];
    const worker = loadWorker({ fetchImpl: async (input) => {
      const address = typeof input === "string" ? input : input.url;
      asked.push(address);
      return address === url ? direct() : new Response(copy);
    } });
    const answer = await worker.fire("fetch", sub(url, "", { mode: "cors", integrity } as RequestInit)).then(async (response) => response?.text(), () => "failed");
    return { answer, asked };
  };
  const refused = async () => { throw new TypeError("blocked"); };
  assert.deepEqual(await load(async () => new Response(good), "unused"), { answer: good, asked: [url] });
  for (const direct of [refused, async () => new Response("a login page")]) {
    assert.deepEqual(await load(direct, good), { answer: good, asked: [url, "/cdn-copy/npm/lib@1.0.0/index.js"] });
  }
  assert.equal((await load(refused, "changed")).answer, "failed", "the copy is checked too");
  assert.equal((await load(() => new Promise(() => {}), good)).answer, good, "no answer at all");
});
