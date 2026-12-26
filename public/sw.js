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

// The forum's service worker, hand-written (Workbox needs a build step this
// repo does not have). Registered as /sw.js?build=<deploy stamp>.
//
// One deploy, one cache, never mixed (perf wave 2026-12). Mixing files from
// two builds once broke pages (an old icons.js under a new render.js), so:
// - Install fills forum-static-<build> with EVERY file in /sw-manifest.json
//   (all of /js, the CSS, en.json plus the visitor's languages, the offline
//   shell). It asks /api/version before and after; if the live build isn't
//   this worker's build both times, or any file fails, the install fails and
//   the half-filled cache is dropped. A "complete" mark goes in last.
// - Deploys normally carry two archives of those same files (scripts/
//   app-pack.ts), each stamped with its commit. Then install takes only the
//   start-up one and marks the build "ready": js/boot-loader.js waits for that
//   and starts the page from it, one download instead of ~200. The rest (and
//   the offline shell) follows once the page runs, and only then is the build
//   "complete" and used for offline. An archive with another commit is refused.
// - Every page is tied to the build that served its HTML: the worker reads
//   the page's <meta name="app-build"> as it streams past and remembers it by
//   client id (kept in a small cache, since the worker can be stopped at any
//   time). Scripts, locales and CSS for that page come only from that build's
//   complete cache. A page with no known build, or a file the cache doesn't
//   have, goes to the network exactly like before (never to another build's
//   cache).
// - Navigations are network first. With no signal they get the offline
//   reader shell from a complete cache, and the page is tied to that build.
// - Old caches go on activate, except ones a still-open tab is using.
// - /api/* is never answered or stored here (it can carry personal data);
//   pages are never cached. Pinned jsDelivr files (SRI-checked) are kept in
//   their own cache: their URLs carry an exact version, so they never change.
"use strict";

const BUILD = new URL(self.location.href).searchParams.get("build") || "unversioned";
const CACHE_PREFIX = "forum-static-";
const CACHE_NAME = CACHE_PREFIX + BUILD;
const CDN_CACHE = "forum-cdn-v1";
const CLIENT_CACHE = "forum-sw-clients";
const CLIENT_KEY_PREFIX = "/__forum-sw/client/";
const COMPLETE_MARK = "/__forum-sw/complete";
const READY_MARK = "/__forum-sw/ready";
const BOOT_PACK = "/js/app-pack-boot.bin";
const REST_PACK = "/js/app-pack-rest.bin";
const PACKED_TYPES = { js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json", svg: "image/svg+xml" };
const MANIFEST_URL = "/sw-manifest.json";
const OFFLINE_URL = "/offline.html";
const OFFLINE_ADDRESS = "/offline"; // where the asset server serves it
const VERSION_URL = "/api/version";
const CDN_ORIGIN = "https://cdn.jsdelivr.net";
const PRECACHE_CONCURRENCY = 6;
const HEAD_SCAN_BYTES = 256 * 1024;
// Files tied to a build: modules, translation tables, stylesheets.
const BUILD_PREFIXES = ["/js/", "/locales/"];
const BUILD_FILES = new Set(["/styles.css", "/responsive.css", "/fun.css", "/maintenance.css"]);
// Media is the same in every build, so it's plain cache-first.
const MEDIA_PREFIXES = ["/icons/", "/img/", "/fonts/"];
const ICON_PREFIX = "/icons/lucide/"; // also in the start-up archive
const MEDIA_FILES = new Set(["/og-image.png", "/og-image.svg"]);

const isBuildFile = (url) => BUILD_FILES.has(url.pathname) || BUILD_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
const isMedia = (url) => MEDIA_FILES.has(url.pathname) || MEDIA_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));

// Only a plain, successful answer that the server allows to be stored, and
// never an HTML document.
function isStorable(response) {
  if (!response || !response.ok || (response.type && response.type !== "basic" && response.type !== "default" && response.type !== "cors")) return false;
  const cacheControl = (response.headers.get("Cache-Control") || "").toLowerCase();
  if (/no-store|private/.test(cacheControl)) return false;
  return !(response.headers.get("Content-Type") || "").toLowerCase().includes("text/html");
}

// ---- build identity -------------------------------------------------------

async function liveBuild() {
  const response = await fetch(VERSION_URL, { cache: "no-store", credentials: "same-origin" });
  if (!response.ok) throw new Error("version " + response.status);
  const info = await response.json();
  const version = typeof info?.version === "string" ? info.version : "";
  const commit = typeof info?.commit === "string" ? info.commit : "";
  return [version, commit].filter(Boolean).join("@");
}

const unescapeAttribute = (value) => value.replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

function buildFromHtml(text) {
  const match = /<meta name="app-build" content="([^"]*)">/.exec(text);
  return match ? unescapeAttribute(match[1]) : null;
}

// Reads a copy of a page's stream just far enough to find its build stamp
// (the worker writes it at the end of <head>); the browser gets the original.
async function scanBuild(response) {
  if (!response.body || typeof response.body.getReader !== "function") return buildFromHtml(await response.text());
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (text.length < HEAD_SCAN_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      const found = buildFromHtml(text);
      if (found !== null) return found;
      if (text.includes("</head>")) return null;
    }
    return buildFromHtml(text);
  } finally {
    reader.cancel().catch(() => {});
  }
}

const clientBuilds = new Map();

function rememberClient(clientId, buildPromise) {
  if (!clientId) return Promise.resolve();
  clientBuilds.set(clientId, buildPromise);
  return buildPromise.then(async (build) => {
    if (!build) return;
    const store = await caches.open(CLIENT_CACHE);
    await store.put(CLIENT_KEY_PREFIX + encodeURIComponent(clientId), new Response(build));
  }).catch(() => {});
}

async function buildForClient(clientId) {
  if (!clientId) return null;
  const known = clientBuilds.get(clientId);
  if (known) return known;
  const store = await caches.open(CLIENT_CACHE);
  const saved = await store.match(CLIENT_KEY_PREFIX + encodeURIComponent(clientId));
  const build = saved ? await saved.text() : null;
  if (build) clientBuilds.set(clientId, Promise.resolve(build));
  return build;
}

// A build's cache only counts once its install finished (the mark goes last).
async function completeCache(build) {
  const name = CACHE_PREFIX + build;
  if (!(await caches.has(name))) return null;
  const cache = await caches.open(name);
  return (await cache.match(COMPLETE_MARK)) ? cache : null;
}

// ---- archives (scripts/app-pack.ts) ----------------------------------------

// Unpacked archives and opened caches, per build, for as long as this worker
// runs: a page start asks for ~200 files, so none may cost a cache lookup.
const openBuilds = new Map();

// null for anything that isn't an archive (a deploy without one answers with
// the app's own page) or a browser that can't unzip.
async function unpack(response) {
  if (!response || !response.ok || !response.body || typeof DecompressionStream !== "function") return null;
  try {
    const pack = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json();
    return pack && typeof pack.commit === "string" && pack.commit && pack.files ? pack : null;
  } catch {
    return null;
  }
}

async function fetchPack(url, signal) {
  const response = await fetch(new Request(new URL(url, self.location.origin).href, { cache: "reload", credentials: "same-origin", ...(signal ? { signal } : {}) }));
  const copy = response.clone();
  const pack = await unpack(response);
  if (!pack) return null;
  if (!BUILD.endsWith("@" + pack.commit)) throw new Error("the live build moved on");
  return { pack, copy };
}

// A build a page can start from: its start-up archive, or all of it, is in.
async function openBuild(build) {
  const known = openBuilds.get(build);
  if (known) return known;
  const name = CACHE_PREFIX + build;
  if (!(await caches.has(name))) return null;
  const cache = await caches.open(name);
  if (!(await cache.match(READY_MARK)) && !(await cache.match(COMPLETE_MARK))) return null;
  // Another request may have opened it meanwhile: keep one copy in memory.
  if (!openBuilds.has(build)) openBuilds.set(build, { cache, boot: cache.match(BOOT_PACK).then(unpack), rest: null });
  return openBuilds.get(build);
}

function packedResponse(pack, path) {
  if (!pack || !Object.hasOwn(pack.files, path)) return null;
  const type = PACKED_TYPES[path.slice(path.lastIndexOf(".") + 1)] || "application/octet-stream";
  return new Response(pack.files[path], { headers: { "Content-Type": type, "X-Content-Type-Options": "nosniff" } });
}

async function fileFromBuild(build, address) {
  const opened = await openBuild(build);
  if (!opened) return null;
  const url = new URL(address);
  const path = url.search ? "" : url.pathname;
  const started = packedResponse(await opened.boot, path);
  if (started) return started;
  const stored = await opened.cache.match(address);
  if (stored) return stored;
  // Big and rarely needed, so it's only unpacked when a file asks for it.
  opened.rest ??= opened.cache.match(REST_PACK).then(unpack);
  const rest = await opened.rest;
  if (!rest) opened.rest = null; // it may still arrive (downloadRest)
  return packedResponse(rest, path);
}

// ---- install: the whole build or nothing ----------------------------------

function wantedLocales(manifest) {
  const listed = new Set(manifest.locales || []);
  const wanted = new Set(["/locales/en.json"]);
  const languages = (self.navigator && self.navigator.languages) || [];
  for (const language of languages) {
    const lower = String(language).toLowerCase();
    for (const code of [lower, lower.split("-")[0]]) {
      for (const path of listed) {
        if (path.toLowerCase() === "/locales/" + code + ".json") wanted.add(path);
      }
    }
  }
  return [...wanted].filter((path) => listed.has(path));
}

async function fetchAll(urls, init) {
  const results = new Array(urls.length);
  let next = 0;
  const lane = async () => {
    while (next < urls.length) {
      const index = next++;
      const response = await fetch(new Request(new URL(urls[index], self.location.origin).href, init));
      if (!response.ok) throw new Error("precache " + urls[index] + " " + response.status);
      results[index] = response;
    }
  };
  await Promise.all(Array.from({ length: Math.min(PRECACHE_CONCURRENCY, urls.length) }, lane));
  return results;
}

// The asset server sends browsers from /offline.html to /offline; a
// redirected answer can't serve a navigation, so keep a clean copy. A guest
// on a members-only forum lands on /signin instead: null, no offline reader
// for them (guests save nothing anyway).
async function cleanShell(shell) {
  if (!shell.redirected) return shell;
  const landed = new URL(shell.url).pathname;
  if (landed !== OFFLINE_URL && landed !== OFFLINE_ADDRESS) return null;
  return new Response(await shell.blob(), { status: shell.status, statusText: shell.statusText, headers: shell.headers });
}

// True when the shell says it's this build's; false when it doesn't say.
async function checkShellBuild(shell) {
  const shellBuild = buildFromHtml(await shell.clone().text());
  if (shellBuild !== null && shellBuild !== BUILD) throw new Error("offline shell from another build");
  return shellBuild !== null;
}

// Pinned CDN files the boot preloads: best effort, they aren't tied to a build.
const cacheCdnFiles = (manifest) => Promise.all((manifest.cdn || []).map((row) => cacheCdn(new Request(row.url, {
  mode: "cors", credentials: "omit", integrity: row.integrity,
})).catch(() => null)));

async function installBuild() {
  // Installing a build that already works again changes nothing.
  if (await openBuild(BUILD)) return;
  const boot = await fetchPack(BOOT_PACK);
  if (!boot) {
    await precacheBuild();
    return;
  }
  await caches.delete(CACHE_NAME);
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(BOOT_PACK, boot.copy);
    await cache.put(READY_MARK, new Response(BUILD));
    openBuilds.set(BUILD, { cache, boot: Promise.resolve(boot.pack), rest: null });
  } catch (error) {
    await caches.delete(CACHE_NAME);
    throw error;
  }
}

// The second half, once the page is running (js/sw-register.js asks). If it
// can't finish, the build stays "ready" and the next page load asks again.
async function downloadRest(signal) {
  const opened = await openBuild(BUILD);
  if (!opened || (await completeCache(BUILD))) return;
  const { cache } = opened;
  const rest = await fetchPack(REST_PACK, signal);
  if (!rest) return;
  const { manifest, files } = rest.pack;
  const locales = wantedLocales(manifest).filter((path) => path !== "/locales/en.json");
  const [shellResponse, ...tables] = await fetchAll([OFFLINE_ADDRESS, ...locales], { cache: "reload", credentials: "same-origin" });
  const shell = await cleanShell(shellResponse);
  const stamped = shell && await checkShellBuild(shell);
  // The archive and the shell name their build; a language table doesn't.
  if ((!stamped || locales.length) && (await liveBuild()) !== BUILD) throw new Error("the live build moved on");
  // Every page asks for the stylesheets: stored on their own, they don't cost
  // unpacking this whole archive.
  const sheets = Object.keys(files).filter((path) => path.endsWith(".css"));
  await Promise.all([
    cache.put(REST_PACK, rest.copy),
    cache.put(MANIFEST_URL, new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/json" } })),
    shell ? cache.put(OFFLINE_URL, shell) : null,
    ...locales.map((path, index) => cache.put(path, tables[index])),
    ...sheets.map((path) => cache.put(path, packedResponse(rest.pack, path))),
  ]);
  await cache.put(COMPLETE_MARK, new Response(BUILD));
  await pruneCaches();
  await cacheCdnFiles(manifest);
}

let finishing = null;
let finishingStop = null;
function finishBuild() {
  if (finishing) return finishing;
  const stop = new AbortController();
  finishingStop = stop;
  finishing = downloadRest(stop.signal).finally(() => {
    finishing = null;
    if (finishingStop === stop) finishingStop = null;
  });
  return finishing;
}

// Opening a page always goes first: on a slow phone this archive would take
// half the line. The new page asks for it again once it is running.
const yieldToPage = () => finishingStop?.abort();

// A deploy without archives: every file by itself.
async function precacheBuild() {
  if ((await liveBuild()) !== BUILD) throw new Error("the live build moved on");
  const manifestResponse = await fetch(MANIFEST_URL, { cache: "reload" });
  if (!manifestResponse.ok) throw new Error("no manifest");
  const manifest = await manifestResponse.clone().json();
  const urls = [...(manifest.build || []), ...wantedLocales(manifest)];
  await caches.delete(CACHE_NAME);
  try {
    // cache: "reload" skips the HTTP cache, which could hold an older build.
    const responses = await fetchAll(urls, { cache: "reload", credentials: "same-origin" });
    const shellIndex = urls.indexOf(OFFLINE_URL);
    const shell = shellIndex >= 0 ? await cleanShell(responses[shellIndex]) : null;
    const skipShell = !shell;
    if (shell) {
      responses[shellIndex] = shell;
      await checkShellBuild(shell);
    }
    if ((await liveBuild()) !== BUILD) throw new Error("the live build moved on");
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(urls.map((url, index) => (skipShell && index === shellIndex ? null : cache.put(url, responses[index]))));
    await cache.put(MANIFEST_URL, manifestResponse);
    await cache.put(COMPLETE_MARK, new Response(BUILD));
  } catch (error) {
    await caches.delete(CACHE_NAME);
    throw error;
  }
  await cacheCdnFiles(manifest);
}

// A locale the page picked later (settings) joins this build's cache, under
// the same version check. Asked too early (the build is still downloading), it
// waits in `laterLocale` until the build is complete.
let laterLocale = "";
async function addLocale(code) {
  const path = "/locales/" + encodeURIComponent(String(code)) + ".json";
  const cache = await completeCache(BUILD);
  laterLocale = cache ? "" : code;
  if (!cache || (await fileFromBuild(BUILD, new URL(path, self.location.origin).href))) return;
  const manifest = await (await cache.match(MANIFEST_URL))?.json();
  if (!manifest || !(manifest.locales || []).includes(path)) return;
  if ((await liveBuild()) !== BUILD) return;
  const response = await fetch(path, { cache: "reload", credentials: "same-origin" });
  if (!response.ok || (await liveBuild()) !== BUILD) return;
  await cache.put(path, response);
}

// ---- answers --------------------------------------------------------------

async function sha(algorithm, buffer) {
  const digest = new Uint8Array(await crypto.subtle.digest(algorithm, buffer));
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const SRI_ALGORITHMS = { sha256: "SHA-256", sha384: "SHA-384", sha512: "SHA-512" };

// Pinned jsDelivr files: only used and stored once their bytes match the SRI
// hash. When jsDelivr is blocked or doesn't answer in time, the forum's own
// address has the same pinned files (api/cdn-copy.ts).
const CDN_WAIT_MS = 5000;

async function pinnedFile(answer, integrity) {
  const response = await answer;
  const [algorithm, expected] = String(integrity || "").split(/-(.*)/s);
  if (!response.ok || !SRI_ALGORITHMS[algorithm]) throw new Error("no such pinned file");
  const body = await response.arrayBuffer();
  if ((await sha(SRI_ALGORITHMS[algorithm], body)) !== expected) throw new Error("not the pinned file");
  // Made anew, so it has no address of its own: a module's own imports then
  // still count from the jsDelivr address the page asked for.
  return new Response(body, { headers: { "Content-Type": response.headers.get("Content-Type") || "" } });
}

async function cacheCdn(request) {
  const cache = await caches.open(CDN_CACHE);
  const cached = await cache.match(request.url);
  if (cached) return cached;
  const direct = pinnedFile(fetch(request), request.integrity);
  const tooLate = new Promise((wake) => { setTimeout(wake, CDN_WAIT_MS); });
  const response = await Promise.race([direct, tooLate]).catch(() => null) || await Promise.any([
    direct,
    pinnedFile(fetch("/cdn-copy" + new URL(request.url).pathname, { credentials: "same-origin" }), request.integrity),
  ]);
  await cache.put(request.url, response.clone());
  return response;
}

async function buildFile(event) {
  const request = event.request;
  const build = await buildForClient(event.clientId || event.resultingClientId);
  if (build) {
    const hit = await fileFromBuild(build, request.url);
    if (hit) return hit;
  }
  // Unknown page or file: the network, past the HTTP cache. Never another
  // build's copy, and nothing stored (only install writes a build cache).
  const response = await fetch(new Request(request, { cache: "no-cache" }));
  // A tab opened just before a deploy may not have its whole build yet: a new
  // build's module must not join it. The import fails, and the page reloads.
  // Modules only (mode "cors"): js/boot-loader.js, a plain script, does that.
  if (build && response.ok && request.mode === "cors" && request.url.endsWith(".js") && !(await stillLive(build))) return Response.error();
  return response;
}

// Asked after the file came in, so a deploy in between shows. Files that come
// in together share one question. No answer: the file is used as before.
let liveQuestion = null;
async function stillLive(build) {
  liveQuestion ??= new Promise((wake) => { setTimeout(wake, 50); }).then(() => {
    liveQuestion = null;
    return liveBuild();
  });
  const live = await liveQuestion.catch(() => "");
  return !live || live === build;
}

async function anyCompleteShell() {
  const own = await completeCache(BUILD);
  const ownShell = own && await own.match(OFFLINE_URL);
  if (ownShell) return { build: BUILD, shell: ownShell };
  for (const name of await caches.keys()) {
    if (!name.startsWith(CACHE_PREFIX)) continue;
    const build = name.slice(CACHE_PREFIX.length);
    const cache = await completeCache(build);
    const shell = cache && await cache.match(OFFLINE_URL);
    if (shell) return { build, shell };
  }
  return null;
}

async function navigate(event) {
  const request = event.request;
  try {
    const response = await fetch(request);
    const type = (response.headers.get("Content-Type") || "").toLowerCase();
    if (event.resultingClientId && type.includes("text/html")) {
      event.waitUntil(rememberClient(event.resultingClientId, scanBuild(response.clone()).catch(() => null)));
    }
    return response;
  } catch (error) {
    const found = await anyCompleteShell();
    if (!found) throw error;
    event.waitUntil(rememberClient(event.resultingClientId, Promise.resolve(found.build)));
    return found.shell;
  }
}

async function cacheFirstMedia(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (isStorable(response)) await cache.put(request, response.clone());
  return response;
}

async function iconFile(event) {
  const build = await buildForClient(event.clientId);
  const hit = build && await fileFromBuild(build, event.request.url).catch(() => null);
  return hit || cacheFirstMedia(event.request);
}

// Drops build caches no open tab needs (and their client notes).
async function pruneCaches() {
  const windows = self.clients && typeof self.clients.matchAll === "function"
    ? await self.clients.matchAll({ includeUncontrolled: true, type: "window" })
    : [];
  const liveIds = new Set(windows.map((client) => client.id));
  const keep = new Set([CACHE_NAME]);
  for (const id of liveIds) {
    const build = await buildForClient(id);
    if (build) keep.add(CACHE_PREFIX + build);
  }
  // Until this build works offline, the last one that does stays.
  if (!(await completeCache(BUILD))) {
    for (const name of await caches.keys()) {
      if (name.startsWith(CACHE_PREFIX) && (await completeCache(name.slice(CACHE_PREFIX.length)))) keep.add(name);
    }
  }
  const notes = await caches.open(CLIENT_CACHE);
  for (const key of await notes.keys()) {
    const id = decodeURIComponent(new URL(key.url).pathname.slice(CLIENT_KEY_PREFIX.length));
    if (!liveIds.has(id)) {
      await notes.delete(key);
      clientBuilds.delete(id);
    }
  }
  const names = await caches.keys();
  await Promise.all(names
    .filter((name) => name.startsWith(CACHE_PREFIX) && !keep.has(name))
    .map((name) => {
      openBuilds.delete(name.slice(CACHE_PREFIX.length));
      return caches.delete(name);
    }));
}

self.addEventListener("install", (event) => {
  event.waitUntil(installBuild().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(pruneCaches().then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin === CDN_ORIGIN && request.integrity) {
    event.respondWith(cacheCdn(request));
    return;
  }
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    event.respondWith(navigate(event));
    yieldToPage();
    return;
  }
  if (isBuildFile(url)) {
    event.respondWith(buildFile(event));
    return;
  }
  if (url.pathname.startsWith(ICON_PREFIX)) {
    event.respondWith(iconFile(event));
    return;
  }
  if (isMedia(url)) event.respondWith(cacheFirstMedia(request));
});

// ---- messages and Background Sync (offline reply outbox) -------------------

// js/boot-loader.js asks this before it starts a page's modules. Yes means the
// page is tied to that build and controlled, so its files come from here.
async function answerReady(event, build) {
  const port = event.ports?.[0];
  const clientId = event.source?.id;
  if (!port || !clientId) return;
  const ready = Boolean(await openBuild(build).catch(() => null));
  if (ready) {
    clientBuilds.set(clientId, Promise.resolve(build));
    await self.clients.claim();
  }
  port.postMessage(ready);
  if (ready) await rememberClient(clientId, Promise.resolve(build));
}

self.addEventListener("message", (event) => {
  if (event.origin !== self.location.origin) return;
  const data = event.data || {};
  if (data.type === "build-ready" && typeof data.build === "string") event.waitUntil(answerReady(event, data.build));
  if (data.type === "finish-build") event.waitUntil(finishBuild().then(() => laterLocale && addLocale(laterLocale)).catch(() => {}));
  if (data.type === "cache-locale" && typeof data.code === "string" && /^[A-Za-z-]{2,12}$/.test(data.code)) {
    event.waitUntil(addLocale(data.code).catch(() => {}));
  }
});

// The outbox lives in the page (it needs the member's CSRF token), so a sync
// wakes the open tabs and they send. No open tab: the next page load sends.
self.addEventListener("sync", (event) => {
  if (event.tag !== "forum-outbox") return;
  event.waitUntil(self.clients.matchAll({ type: "window" })
    .then((windows) => { for (const client of windows) client.postMessage({ type: "outbox-flush" }); }));
});

// ---- push notifications ----------------------------------------------------
// ===========================================================================
// Push notifications (phone notifications, api/push.ts). Self-contained:
// keep this whole section at the END of the file and don't reuse anything
// from the caching part above (or let that part reuse anything here).
// - The server sends an encrypted JSON payload {type, actor?, text?,
//   picture?, url, tag}; private-message payloads only carry the sender and
//   text when the member asked for that (default: neither).
// - The words come from the settings page in the member's language (posted
//   as "forum-push-strings") and live in their own cache, which the
//   build-named static cache cleanup above never deletes. English if none.
// - A tap opens the payload's same-origin path (focusing a tab already there).
// ===========================================================================
const PUSH_WORDS_CACHE = "forum-push-strings";
const PUSH_WORDS_KEY = "/__forum-push-strings.json";
const PUSH_OWNER_KEY = "/__forum-push-owner.json";
const PUSH_WORD_NAMES = ["title", "reply", "mention", "thread", "dm", "dmFrom", "picture", "test"];
const PUSH_FALLBACK_WORDS = {
  title: "Wempo's Forum",
  reply: "{name} replied to you",
  mention: "{name} mentioned you",
  thread: "{name} posted in a thread you follow",
  dm: "you've got a new private message",
  dmFrom: "new message from {name}",
  picture: "sent a picture",
  test: "phone notifications are working :3",
};

function pushCleanWords(raw) {
  const words = {};
  if (!raw || typeof raw !== "object") return words;
  for (const name of PUSH_WORD_NAMES) {
    const value = raw[name];
    if (typeof value === "string" && value.trim() && value.length <= 200) words[name] = value;
  }
  return words;
}

async function pushWords() {
  try {
    const cache = await caches.open(PUSH_WORDS_CACHE);
    const stored = await cache.match(PUSH_WORDS_KEY);
    return { ...PUSH_FALLBACK_WORDS, ...(stored ? pushCleanWords(await stored.json()) : {}) };
  } catch {
    return { ...PUSH_FALLBACK_WORDS };
  }
}

const pushFill = (template, name) => String(template).split("{name}").join(String(name || "").slice(0, 40));

// Only a same-origin path ("/posts/1", "/?settings"), never another site.
function pushSafePath(url) {
  if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//") || url.includes("\\")) return "/";
  try {
    const resolved = new URL(url, self.location.origin);
    return resolved.origin === self.location.origin ? resolved.pathname + resolved.search + resolved.hash : "/";
  } catch {
    return "/";
  }
}

function pushText(data, words) {
  const actor = typeof data.actor === "string" ? data.actor : "";
  const text = typeof data.text === "string" ? data.text.slice(0, 200) : "";
  switch (data.type) {
    case "reply":
    case "mention":
    case "thread":
      return { title: words.title, body: pushFill(words[data.type], actor) };
    case "dm":
      if (actor && (text || data.picture === true)) return { title: pushFill(words.dmFrom, actor), body: text || words.picture };
      return { title: words.title, body: actor ? pushFill(words.dmFrom, actor) : words.dm };
    case "test":
      return { title: words.title, body: words.test };
    // Removal-deadline alerts for the owner and the second responder only
    // (the server picks who). It writes the words, and they never say
    // anything about the request itself.
    case "safety":
      return { title: words.title, body: text };
    default:
      return { title: words.title, body: words.dm };
  }
}

async function pushShow(event) {
  let data;
  try {
    data = (event.data && event.data.json()) || {};
  } catch {
    data = {};
  }
  const { title, body } = pushText(data, await pushWords());
  const tag = typeof data.tag === "string" ? data.tag.slice(0, 64) : "forum";
  const opened = { type: data.type, at: data.at };
  return self.registration.showNotification(title, {
    body, tag, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { url: pushSafePath(data.url), opened },
  });
}

// A write from the worker itself: it asks for the member's CSRF token first,
// like a page does at start-up. Signed out or offline: nothing happens.
async function pushPost(path, body, mayUse = () => true) {
  const response = await fetch("/api/session", { credentials: "same-origin", cache: "no-store" });
  const session = response.ok ? await response.json() : {};
  const token = session.csrfToken;
  if (!token || !(await mayUse(session.user))) return null;
  return fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
    body: JSON.stringify(body),
  });
}

// Staff see how many people came back within an hour of a notification: a
// daily total, never who (api/push.ts handleOpened).
const PUSH_COUNTED = ["reply", "mention", "thread", "dm"];
async function pushCountOpened(opened) {
  if (!opened || !PUSH_COUNTED.includes(opened.type) || typeof opened.at !== "number") return;
  if (Date.now() / 1000 - opened.at > 3600) return;
  await pushPost("/api/me/push/opened", { type: opened.type, at: opened.at }).catch(() => null);
}

function pushKeyBytes(value) {
  const base64 = (value + "===".slice((value.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

// The browser threw its subscription away or swapped it by itself. Tell the
// forum the new one, or the phone would just go quiet.
async function pushIsOwner(user) {
  const cache = await caches.open(PUSH_WORDS_CACHE);
  const stored = await cache.match(PUSH_OWNER_KEY);
  return Boolean(user && stored && (await stored.json()) === user.id);
}

// Only for the member who turned notifications on here: anyone else signed in
// now never asked for them.
async function pushRenew(event) {
  let next = event.newSubscription || await self.registration.pushManager.getSubscription();
  if (!next) {
    const response = await fetch("/api/me/push", { credentials: "same-origin", cache: "no-store" });
    const info = response.ok ? await response.json() : {};
    if (!info.publicKey) return;
    next = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKeyBytes(info.publicKey) });
  }
  const old = event.oldSubscription ? event.oldSubscription.endpoint : undefined;
  await pushPost("/api/me/push/subscriptions", { ...next.toJSON(), replaces: old }, pushIsOwner);
}

async function pushOpen(path) {
  const target = new URL(path, self.location.origin).href;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // A tab already on that page gets focus; otherwise a new one opens, so a
  // half-written post in another tab is never navigated away.
  for (const client of windows) {
    if (client.url === target && typeof client.focus === "function") return client.focus();
  }
  return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
}

self.addEventListener("push", (event) => {
  event.waitUntil(pushShow(event));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  // The page opens first; the count can never hold it up or stop it.
  event.waitUntil(Promise.all([pushOpen(pushSafePath(data.url)), pushCountOpened(data.opened)]));
});

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(pushRenew(event).catch(() => {}));
});

// The settings page hands over the notification words in the member's
// language. Same-origin pages only; known names, short strings.
self.addEventListener("message", (event) => {
  if (event.origin !== self.location.origin) return;
  const message = event.data;
  if (!message || message.type !== "forum-push-strings") return;
  const words = pushCleanWords(message.strings);
  const kept = (value) => new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } });
  event.waitUntil(caches.open(PUSH_WORDS_CACHE).then((cache) => Promise.all([
    cache.put(PUSH_WORDS_KEY, kept(words)),
    cache.put(PUSH_OWNER_KEY, kept(Number.isSafeInteger(message.owner) ? message.owner : 0)),
  ])));
});
// ===== end of push notifications =====
