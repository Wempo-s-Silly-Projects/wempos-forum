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

// Batch K item 4: a small hand-written service worker (Workbox needs a build
// step this no-bundler repo does not have). It caches static assets under a
// cache named by the deploy's build stamp, so every deploy invalidates it;
// it never touches /api/*, never caches a page (HTML can carry personal
// data), and answers a failed navigation with the static offline page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { secureResponse } from "../api/core/http.ts";
import { SW_PATH, registerServiceWorker, serviceWorkerUrl } from "#client/sw-register.js";

const need = <T>(value: T | null | undefined, what: string): T => value ?? assert.fail(what);
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const ORIGIN = "https://wempos-forum.com";
const BUILD = "5.75.0@abc1234";

type Req = string | { url: string };
type SwRequest = { url: string; cache?: string };

function fakeCaches(seed: Record<string, [string, Response][]> = {}) {
  const stores = new Map(Object.entries(seed).map(([name, entries]): [string, Map<string, Response>] => [name, new Map(entries)]));
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return {
      put: async (request: Req, response: Response) => { store.set(typeof request === "string" ? request : request.url, response); },
      addAll: async (urls: string[]) => { for (const url of urls) store.set(new URL(url, ORIGIN).href, new Response("cached " + url)); },
      match: async (request: Req) => store.get(typeof request === "string" ? new URL(request, ORIGIN).href : request.url),
    };
  };
  return {
    stores,
    open,
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (request: Req) => {
      const url = typeof request === "string" ? new URL(request, ORIGIN).href : request.url;
      for (const store of stores.values()) if (store.has(url)) return store.get(url);
      return undefined;
    },
  };
}

function loadWorker({ caches = fakeCaches(), fetchImpl = async () => new Response("net") }: { caches?: ReturnType<typeof fakeCaches>; fetchImpl?: (request: SwRequest) => Promise<Response> } = {}) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const self = {
    location: new URL(`${ORIGIN}/sw.js?build=${encodeURIComponent(BUILD)}`),
    addEventListener: (type: string, fn: (event: unknown) => void) => { listeners[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const context = vm.createContext({ self, caches, fetch: fetchImpl, URL, Response, Request, Promise, console });
  vm.runInContext(read("public/sw.js"), context);
  const fire = async (type: string, request: unknown): Promise<Response | null> => {
    let responded = null as Promise<Response> | null;
    const waits: Promise<unknown>[] = [];
    const event = {
      request,
      respondWith: (promise: Response | Promise<Response>) => { responded = Promise.resolve(promise); },
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
    };
    (listeners[type] ?? assert.fail(type))(event);
    await Promise.all(waits);
    return responded ? await responded : null;
  };
  return { listeners, fire, caches };
}

const get = (path: string, mode = "cors", headers: Record<string, string> = {}) =>
  ({ url: new URL(path, ORIGIN).href, method: "GET", mode, headers: new Headers(headers) });

test("install precaches the offline page and stylesheets under the build-named cache", async () => {
  const worker = loadWorker();
  await worker.fire("install", null);
  const store = worker.caches.stores.get("forum-static-" + BUILD) ?? assert.fail("store");
  assert.ok(store, [...worker.caches.stores.keys()].join(","));
  assert.ok(store.has(`${ORIGIN}/offline.html`));
  assert.ok(store.has(`${ORIGIN}/styles.css`));
});

test("activate drops older forum caches and leaves unrelated caches alone", async () => {
  const caches = fakeCaches({ "forum-static-5.74.0@old": [], ["forum-static-" + BUILD]: [], "someone-else": [] });
  const worker = loadWorker({ caches });
  await worker.fire("activate", null);
  assert.deepEqual([...caches.stores.keys()].sort(), ["forum-static-" + BUILD, "someone-else"].sort());
});

test("the worker never answers /api/* requests (not even images), POSTs or other origins", async () => {
  let fetched = 0;
  const worker = loadWorker({ fetchImpl: async () => { fetched += 1; return new Response("x"); } });
  for (const request of [
    get("/api/me"), get("/api/attachments/11111111-1111-4111-8111-111111111111"), get("/api/me/export"),
    { ...get("/js/app.js"), method: "POST" }, get("https://challenges.cloudflare.com/turnstile/v0/api.js"),
    get("/mcp"), get("/feed.xml"),
  ]) {
    assert.equal(await worker.fire("fetch", request), null, request.url);
  }
  assert.equal(fetched, 0);
  assert.equal(worker.caches.stores.size, 0);
});

test("navigations go to the network, are never cached, and fall back to the offline page", async () => {
  const caches = fakeCaches();
  let online = true;
  const worker = loadWorker({
    caches,
    fetchImpl: async () => {
      if (!online) throw new TypeError("offline");
      return new Response("<html>personal</html>", { headers: { "Content-Type": "text/html" } });
    },
  });
  await worker.fire("install", null);
  const page = await worker.fire("fetch", get("/posts/1", "navigate"));
  assert.equal(await need(page, "page").text(), "<html>personal</html>");
  const store = caches.stores.get("forum-static-" + BUILD) ?? assert.fail("store");
  assert.ok(![...store.keys()].some((url) => url.endsWith("/posts/1")), "a page is never cached");
  online = false;
  const offline = await worker.fire("fetch", get("/posts/1", "navigate"));
  assert.equal(await need(offline, "offline").text(), "cached /offline.html");
});

// A browser hands the worker a real Request, which networkFirstScript clones
// with new Request(request, init); the plain-object get() cannot be cloned.
const script = (path: string) => new Request(new URL(path, ORIGIN));

test("JavaScript modules revalidate online to prevent mixed-build exports; other assets remain cache-first", async () => {
  let fetched = 0;
  const scriptCacheModes: (string | undefined)[] = [];
  const worker = loadWorker({
    fetchImpl: async (request) => {
      fetched += 1;
      const url = typeof request === "string" ? request : request.url;
      if (url.endsWith("/js/app.js")) scriptCacheModes.push(request.cache);
      if (url.endsWith("/locales/fr.json")) return new Response("{}", { headers: { "Cache-Control": "no-store" } });
      if (url.endsWith("/icons/odd.svg")) return new Response("<html>", { headers: { "Content-Type": "text/html" } });
      return new Response("asset " + url, { headers: { "Content-Type": "text/javascript" } });
    },
  });
  const first = await worker.fire("fetch", script("/js/app.js"));
  assert.equal(await need(first, "first").text(), `asset ${ORIGIN}/js/app.js`);
  const second = await worker.fire("fetch", script("/js/app.js"));
  assert.equal(await need(second, "second").text(), `asset ${ORIGIN}/js/app.js`);
  assert.equal(fetched, 2, "JavaScript is revalidated with the network on every request");
  assert.deepEqual(scriptCacheModes, ["no-cache", "no-cache"], "script fetches bypass the browser HTTP cache");
  await worker.fire("fetch", get("/styles.css"));
  await worker.fire("fetch", get("/styles.css"));
  assert.equal(fetched, 3, "non-script assets remain cache-first");
  await worker.fire("fetch", script("/locales/fr.json"));
  await worker.fire("fetch", get("/icons/odd.svg"));
  const store = worker.caches.stores.get("forum-static-" + BUILD) ?? assert.fail("store");
  assert.deepEqual([...store.keys()], [`${ORIGIN}/js/app.js`, `${ORIGIN}/styles.css`]);
});

test("translations revalidate online too, so a new build never paints an old build's strings", async () => {
  const modes: (string | undefined)[] = [];
  let online = true;
  const worker = loadWorker({
    fetchImpl: async (request) => {
      if (!online) throw new TypeError("offline");
      modes.push(request.cache);
      return new Response(`{"v":${modes.length}}`, { headers: { "Content-Type": "application/json" } });
    },
  });
  const first = await worker.fire("fetch", script("/locales/en.json"));
  assert.equal(await need(first, "first").text(), '{"v":1}');
  const second = await worker.fire("fetch", script("/locales/en.json"));
  assert.equal(await need(second, "second").text(), '{"v":2}', "a cached copy never wins over the network");
  assert.deepEqual(modes, ["no-cache", "no-cache"], "locale fetches bypass the browser HTTP cache");
  online = false;
  const offline = await worker.fire("fetch", script("/locales/en.json"));
  assert.equal(await need(offline, "offline").text(), '{"v":2}', "the last copy is kept for offline use");
});

test("registration waits for a build stamp and versions the worker URL with it", async () => {
  const registered: [string, unknown][] = [];
  const nav = { serviceWorker: { register: async (url: string, options: unknown) => { registered.push([url, options]); return { ok: true }; } } };
  const docWith = (build: string | null) => ({ querySelector: () => (build === null ? null : { content: build }) }) as never;
  assert.equal(await registerServiceWorker({ nav: nav as never, doc: docWith(null) }), null);
  assert.equal(await registerServiceWorker({ nav: nav as never, doc: docWith("") }), null);
  assert.equal(await registerServiceWorker({ nav: {} as never, doc: docWith(BUILD) }), null);
  await registerServiceWorker({ nav: nav as never, doc: docWith(BUILD) });
  assert.equal(SW_PATH, "/sw.js");
  assert.deepEqual(registered, [[serviceWorkerUrl(BUILD), { scope: "/" }]]);
  assert.equal(serviceWorkerUrl(BUILD), "/sw.js?build=" + encodeURIComponent(BUILD));
  const failing = { serviceWorker: { register: async () => { throw new Error("denied"); } } };
  assert.equal(await registerServiceWorker({ nav: failing as never, doc: docWith(BUILD) }), null, "a refusal is quiet");
});

test("CSP needs no new directive: same-origin workers fall back to script-src 'self'", () => {
  const csp = secureResponse(new Response("x")).headers.get("Content-Security-Policy") ?? assert.fail("csp");
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /worker-src/);
});

test("the offline page is static, script-free, carries the icon links and is REUSE-annotated", () => {
  const html = read("public/offline.html");
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /style=/i);
  assert.match(html, /<link rel="icon" href="\/icons\/icon\.svg" type="image\/svg\+xml">/);
  assert.match(html, /<link rel="stylesheet" href="\/styles\.css">/);
  assert.match(read("REUSE.toml"), /"public\/offline\.html"/);
  // REUSE-IgnoreStart
  assert.match(read("public/sw.js"), /SPDX-License-Identifier: AGPL-3\.0-or-later/);
  // REUSE-IgnoreEnd
});

test("app.js registers the worker after boot", () => {
  const app = read("public/js/app.js");
  assert.match(app, /from "\.\/sw-register\.js"/);
  assert.match(app, /registerServiceWorker\(/);
});
