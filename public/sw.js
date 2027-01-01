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

// The forum's service worker, registered as /sw.js?build=<version@commit>.
//
// One build, one cache, never mixed: an old script next to a new one breaks
// pages. So every page is tied to the build that served it (its app-build
// meta), and its scripts, texts and styles only come from that build.
// - Installing takes the build's start archive (scripts/app-pack.js), one
//   download instead of a file at a time. js/boot-loader.js waits for it.
// - Once the page runs it asks for the rest. Then the build is complete: it
//   works offline, and older ones that no open tab uses are dropped.
// - A file the build doesn't have comes from the network. When another build
//   is live by then, a script is refused and the page loads again.
// - Pages come from the network; offline, from the kept offline page.
// - /api/ is never touched and pages are never kept: they can be personal, and
//   a post that went away must not come back from here.
// - A tab with a ready page (js/core/ready.js) asks the Worker nothing, so there
//   the start archive's ETag says whether its build is still live.
// - Libraries from jsDelivr are kept apart, by exact version and hash.
"use strict";

const BUILD = new URL(self.location.href).searchParams.get("build") || "unversioned";
const CACHE_PREFIX = "forum-static-";
const LIBRARY_CACHE = "forum-cdn-v1";
const TAB_CACHE = "forum-sw-clients";
const READY_MARK = "X-Ready";
const TAB_PREFIX = "/__forum-sw/client/";
const COMPLETE = "/__forum-sw/complete";
const START_PACK = "/js/app-pack-start.bin";
const REST_PACK = "/js/app-pack-rest.bin";
const OFFLINE = "/offline.html";
const OFFLINE_ADDRESS = "/offline"; // where the asset server has it
const LIBRARY_ORIGIN = "https://cdn.jsdelivr.net";
const LIBRARY_COPIES = "/cdn-copy"; // api/cdn-copy.js
const LIBRARY_WAIT_MS = 5000;
const TOGETHER_MS = 50;
const LONGEST_TOGETHER_MS = 200;
const LONGEST_TURN_MS = 1000;
const HEAD_CHARS = 256 * 1024;
const SHORTEST_COMMIT = 7;
const TYPES = { js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json" };
const HASHES = { sha256: "SHA-256", sha384: "SHA-384", sha512: "SHA-512" };
const BUILD_FILES = /^\/(?:js\/|locales\/|(?:styles|responsive|fun|maintenance)\.css$)/;
// The same in every build, so any copy will do.
const MEDIA = /^\/(?:icons\/|img\/|fonts\/|og-image\.(?:png|svg)$)/;

const cacheOf = (build) => CACHE_PREFIX + build;
const here = (path) => new URL(path, self.location.origin).href;
const fresh = (path, signal) => fetch(new Request(here(path), { cache: "reload", credentials: "same-origin", signal }));

// ---- Which build

async function liveBuild() {
  const reply = await fetch("/api/version", { cache: "no-store", credentials: "same-origin" });
  if (!reply.ok) throw new Error(`the version answered ${reply.status}`);
  const { version, commit } = await reply.json();
  return [version, commit].filter((part) => typeof part === "string" && part).join("@");
}

async function mustBeLive() {
  if (await liveBuild() !== BUILD) throw new Error("the live build moved on");
}

const ENTITIES = { "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">", "&amp;": "&" };
function buildIn(html) {
  const found = /<meta name="app-build" content="([^"]*)">/.exec(html);
  return found && found[1].replace(/&(?:quot|#39|lt|gt|amp);/g, (entity) => ENTITIES[entity]);
}

/** Reads a copy of a page until its build shows up; the browser gets the original. */
async function readHead(page) {
  const reader = page.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  try {
    while (text.length < HEAD_CHARS && !text.includes("</head>")) {
      const { done, value } = await reader.read();
      if (done) break;
      text += value;
    }
    return { build: buildIn(text), isReady: text.includes('<meta name="ready" ') };
  } finally {
    reader.cancel().catch(() => {});
  }
}

// The browser stops this worker whenever it likes, so what a tab runs is also written down.
const tabs = new Map();
const readyTabs = new Set();

async function tieTab(id, build, isReady = false) {
  if (!id) return;
  tabs.set(id, build);
  const name = await build;
  if (await isReady) readyTabs.add(id);
  const headers = readyTabs.has(id) ? { [READY_MARK]: "1" } : {};
  if (name) await (await caches.open(TAB_CACHE)).put(TAB_PREFIX + encodeURIComponent(id), new Response(name, { headers }));
}

async function buildOfTab(id) {
  if (!id) return null;
  if (!tabs.has(id)) {
    const note = await (await caches.open(TAB_CACHE)).match(TAB_PREFIX + encodeURIComponent(id));
    if (!note) return null;
    tabs.set(id, note.text());
    if (note.headers.has(READY_MARK)) readyTabs.add(id);
  }
  return tabs.get(id);
}

// ---- The archives

async function unpack(reply) {
  if (!reply?.ok || !reply.body) return null;
  try {
    return await new Response(reply.body.pipeThrough(new DecompressionStream("gzip"))).json();
  } catch {
    return null; // not an archive: a deploy without one answers with a page
  }
}

/** { pack, copy } of this build's own archive, or an error. */
async function fetchPack(path, signal) {
  const reply = await fresh(path, signal);
  const copy = reply.clone();
  const pack = await unpack(reply);
  if (!pack?.files) throw new Error(`${path} isn't there`);
  const commit = BUILD.slice(BUILD.lastIndexOf("@") + 1);
  if (commit.length < SHORTEST_COMMIT || !String(pack.commit).startsWith(commit)) throw new Error(`${path} is another build's`);
  return { pack, copy };
}

// A page start asks for ~100 files, so they stay unpacked while this worker runs.
const opened = new Map();

/** A build that pages can start from, or null. */
async function openBuild(build) {
  if (opened.has(build)) return opened.get(build);
  if (!await caches.has(cacheOf(build))) return null;
  const cache = await caches.open(cacheOf(build));
  const kept = await cache.match(START_PACK);
  // Somebody else may have opened it meanwhile.
  if (kept && !opened.has(build)) opened.set(build, { cache, start: unpack(kept), rest: null });
  return opened.get(build) ?? null;
}

/** The cache of a build that has everything, or null. */
async function completeCache(build) {
  const { cache } = await openBuild(build) ?? {};
  return await cache?.match(COMPLETE) ? cache : null;
}

function packed(pack, path) {
  if (!pack || !Object.hasOwn(pack.files, path)) return null;
  return new Response(pack.files[path], { headers: { "Content-Type": TYPES[path.split(".").at(-1)], "X-Content-Type-Options": "nosniff" } });
}

async function fileOf(build, address) {
  const own = await openBuild(build);
  if (!own) return null;
  const { pathname, search } = new URL(address);
  if (search) return null;
  const found = packed(await own.start, pathname) ?? await own.cache.match(pathname);
  if (found) return found;
  // The big one is only unpacked when somebody needs it.
  own.rest ??= own.cache.match(REST_PACK).then(unpack);
  const rest = await own.rest;
  if (!rest) own.rest = null; // it may still arrive
  return packed(rest, pathname);
}

async function install() {
  if (await openBuild(BUILD)) return;
  const { copy } = await fetchPack(START_PACK);
  await (await caches.open(cacheOf(BUILD))).put(START_PACK, copy);
}

// ---- The rest, for offline

/** The addresses of the language tables this reader uses, English aside (that one is in the archive). */
function tablesFor(language, locales) {
  const tags = [language, ...self.navigator.languages ?? []].map((tag) => String(tag ?? "").toLowerCase());
  const wanted = new Set(tags.flatMap((tag) => [tag, tag.split("-")[0]]).map((tag) => `/locales/${tag}.json`));
  return locales.filter((path) => wanted.has(path.toLowerCase()) && path !== "/locales/en.json");
}

async function keepTables(cache, paths, signal) {
  const missing = [];
  for (const path of paths) if (!await cache.match(path)) missing.push(path);
  const tables = await Promise.all(missing.map((path) => fresh(path, signal)));
  if (tables.some(({ ok }) => !ok)) throw new Error("a language didn't load");
  if (tables.length) await mustBeLive();
  await Promise.all(tables.map((table, index) => cache.put(missing[index], table)));
}

// A page that was sent somewhere else can't answer for another address, so the
// kept one is a clean copy. On a members-only forum a guest lands on the
// sign-in page instead: no offline page then.
async function offlinePage(signal) {
  const page = await fresh(OFFLINE_ADDRESS, signal);
  if (!page.ok) throw new Error(`the offline page answered ${page.status}`);
  if (![OFFLINE, OFFLINE_ADDRESS].includes(new URL(page.url).pathname)) return null;
  const html = await page.text();
  if ((buildIn(html) ?? BUILD) !== BUILD) throw new Error("the offline page is another build's");
  return new Response(html, { headers: page.headers });
}

async function finish(language, signal) {
  const own = await openBuild(BUILD);
  if (!own) return;
  const { cache } = own;
  if (await cache.match(COMPLETE)) {
    const { locales } = await unpack(await cache.match(REST_PACK));
    await keepTables(cache, tablesFor(language, locales), signal);
    return;
  }
  const { pack, copy } = await fetchPack(REST_PACK, signal);
  const page = await offlinePage(signal);
  await keepTables(cache, tablesFor(language, pack.locales), signal);
  await mustBeLive();
  // Every page asks for the styles: on their own they cost no unpacking.
  const styles = Object.keys(pack.files).filter((path) => path.endsWith(".css"));
  await Promise.all([cache.put(REST_PACK, copy), page && cache.put(OFFLINE, page), ...styles.map((path) => cache.put(path, packed(pack, path)))]);
  await cache.put(COMPLETE, new Response(BUILD));
  await dropOldBuilds();
  await Promise.all(pack.libraries.map(({ url, integrity }) =>
    library(new Request(url, { mode: "cors", credentials: "omit", integrity })).catch(() => null)));
}

let finishing = null;
function finishOnce(language) {
  if (!finishing) {
    const stop = new AbortController();
    const done = finish(language, stop.signal).catch(() => {}).finally(() => { finishing = null; });
    finishing = { stop: () => stop.abort(), done };
  }
  return finishing.done;
}

async function dropOldBuilds() {
  const windows = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
  const open = new Set(windows.map(({ id }) => id));
  const keep = new Set([cacheOf(BUILD)]);
  for (const id of open) keep.add(cacheOf(await buildOfTab(id)));
  const kept = (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX));
  // Until this build works offline, the last one that does stays.
  if (!await completeCache(BUILD)) {
    for (const name of kept) if (await completeCache(name.slice(CACHE_PREFIX.length))) keep.add(name);
  }
  const notes = await caches.open(TAB_CACHE);
  for (const note of await notes.keys()) {
    const id = decodeURIComponent(new URL(note.url).pathname.slice(TAB_PREFIX.length));
    if (open.has(id)) continue;
    tabs.delete(id);
    readyTabs.delete(id);
    await notes.delete(note);
  }
  for (const name of kept.filter((one) => !keep.has(one))) {
    opened.delete(name.slice(CACHE_PREFIX.length));
    await caches.delete(name);
  }
}

// ---- Answers

async function matchesHash(body, integrity) {
  const [kind, expected] = String(integrity).split(/-(.*)/s);
  if (!HASHES[kind]) return false;
  const digest = new Uint8Array(await crypto.subtle.digest(HASHES[kind], body));
  return btoa(String.fromCharCode(...digest)) === expected;
}

async function pinned(answer, integrity) {
  const reply = await answer;
  if (!reply.ok) throw new Error(`a library answered ${reply.status}`);
  const body = await reply.arrayBuffer();
  if (!await matchesHash(body, integrity)) throw new Error("a library isn't the pinned one");
  // Made anew, so it has no address of its own: what a module imports still
  // counts from the jsDelivr address the page asked for.
  return new Response(body, { headers: { "Content-Type": reply.headers.get("Content-Type") ?? "" } });
}

/** A pinned library: kept, from jsDelivr, or from the forum's own copy when that's blocked or slow. */
async function library(request) {
  const cache = await caches.open(LIBRARY_CACHE);
  const kept = await cache.match(request.url);
  if (kept) return kept;
  const direct = pinned(fetch(request), request.integrity);
  let isIn = false;
  const late = new Promise((done) => {
    setTimeout(done, LIBRARY_WAIT_MS);
    direct.then(() => { isIn = true; }, done);
  });
  const copy = late.then(() => (isIn ? direct
    : pinned(fetch(LIBRARY_COPIES + new URL(request.url).pathname, { credentials: "same-origin" }), request.integrity)));
  const reply = await Promise.any([direct, copy]);
  await cache.put(request.url, reply.clone());
  return reply;
}

// Asked after a file came in, so a deploy in between shows. Files that come in
// together share one question, and so do those that come while one is under way,
// unless that one takes too long.
let question = null;
let underway = Promise.resolve();
let coming = 0;

/** Until the files that are on their way are in, but never long. */
async function allTogether() {
  for (let waited = 0; waited < LONGEST_TOGETHER_MS; waited += TOGETHER_MS) {
    await new Promise((wake) => { setTimeout(wake, TOGETHER_MS); });
    if (!coming) return;
  }
}

const itsTurn = () => Promise.race([underway, new Promise((wake) => { setTimeout(wake, LONGEST_TURN_MS); })]);

async function isStillLive(build) {
  question ??= Promise.all([itsTurn(), allTogether()]).then(() => {
    question = null;
    const asked = liveBuild();
    underway = asked.catch(() => {});
    return asked;
  });
  const live = await question.catch(() => "");
  return !live || live === build;
}

const tagOf = (reply) => reply?.headers.get("ETag")?.replace(/^W\//, "");
let looking = null;

/** The same question for a ready page: whether the start archive is still the one this build came with. Null when that can't be told. */
async function hasSameArchive(build) {
  const kept = tagOf(await (await openBuild(build))?.cache.match(START_PACK));
  if (!kept) return null;
  looking ??= allTogether().then(() => {
    looking = null;
    return fetch(here(START_PACK), { method: "HEAD", cache: "no-store", credentials: "same-origin" });
  });
  const live = tagOf(await looking.catch(() => null));
  return live ? live === kept : null;
}

async function buildFile({ request, clientId, resultingClientId }) {
  const id = clientId || resultingClientId;
  const build = await buildOfTab(id);
  const own = build && await fileOf(build, request.url).catch(() => null);
  if (own) return own;
  // Only modules ("cors"): js/boot-loader.js is a plain script and does the reloading.
  const isModule = request.mode === "cors" && request.url.endsWith(".js");
  coming += Number(isModule);
  const reply = await fetch(new Request(request, { cache: "no-cache" })).finally(() => { coming -= Number(isModule); });
  if (!build || !reply.ok || !isModule) return reply;
  const isLive = (readyTabs.has(id) ? await hasSameArchive(build) : null) ?? await isStillLive(build);
  return isLive ? reply : Response.error();
}

// Only a plain answer the server lets us keep, never a page.
const mayKeep = (reply) => reply.ok && ["basic", "default"].includes(reply.type) && !/no-store|private/i.test(reply.headers.get("Cache-Control") ?? "")
  && !(reply.headers.get("Content-Type") ?? "").includes("text/html");

async function media({ request }) {
  const cache = await caches.open(cacheOf(BUILD));
  const kept = await cache.match(request);
  if (kept) return kept;
  const reply = await fetch(request);
  if (mayKeep(reply)) await cache.put(request, reply.clone());
  return reply;
}

async function offlineCopy() {
  const names = (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX)).map((name) => name.slice(CACHE_PREFIX.length));
  for (const build of [BUILD, ...names]) {
    const page = await (await completeCache(build))?.match(OFFLINE);
    if (page) return { build, page };
  }
  return null;
}

async function page(event) {
  try {
    const reply = await fetch(event.request);
    if (event.resultingClientId && reply.body && (reply.headers.get("Content-Type") ?? "").includes("text/html")) {
      const head = readHead(reply.clone()).catch(() => ({ build: null, isReady: false }));
      event.waitUntil(tieTab(event.resultingClientId, head.then(({ build }) => build), head.then(({ isReady }) => isReady)));
    }
    return reply;
  } catch (error) {
    const kept = await offlineCopy();
    if (!kept) throw error;
    event.waitUntil(tieTab(event.resultingClientId, kept.build));
    return kept.page;
  }
}

self.addEventListener("install", (event) => event.waitUntil(install().then(() => self.skipWaiting())));
self.addEventListener("activate", (event) => event.waitUntil(dropOldBuilds().then(() => self.clients.claim())));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const { origin, pathname } = new URL(request.url);
  if (origin === LIBRARY_ORIGIN && request.integrity) event.respondWith(library(request));
  if (origin !== self.location.origin || pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    event.respondWith(page(event));
    // On a slow phone the rest would take half the line. The new page asks again.
    finishing?.stop();
  } else if (BUILD_FILES.test(pathname)) event.respondWith(buildFile(event));
  else if (MEDIA.test(pathname)) event.respondWith(media(event));
});

// The line is back: an open page sends the replies that wait (js/core/outbox.js).
self.addEventListener("sync", (event) => {
  if (event.tag !== "forum-outbox") return;
  event.waitUntil(self.clients.matchAll({ type: "window" }).then((windows) => {
    for (const page of windows) page.postMessage({ type: "outbox-flush" });
  }));
});

// ---- Phone notifications (api/push.js sends them, js/members/push-device.js turns them on)

// Apart from the builds, so it outlives them: the words in the member's
// language, and which member said yes in this browser.
const PUSH_CACHE = "forum-push-strings";
const PUSH_WORDS = "/__forum-push-strings.json";
const PUSH_OWNER = "/__forum-push-owner.json";
const PUSH_ICON = "/icons/icon-192.png";
const PUSH_API = "/api/me/push";
const LONGEST_WORDS = 200;
const LONGEST_NAME = 40;
const LONGEST_TAG = 64;
const COUNTED_SECONDS = 3600;
const COUNTED_TYPES = ["reply", "mention", "thread"];
const ENGLISH = {
  title: "Wempo's Forum",
  reply: "{name} replied to you",
  mention: "{name} mentioned you",
  thread: "{name} posted in a thread you follow",
  test: "phone notifications are working :3",
};

async function keepWords(strings, owner) {
  const usable = Object.keys(ENGLISH).filter((name) => typeof strings?.[name] === "string" && strings[name].trim() && strings[name].length <= LONGEST_WORDS);
  const cache = await caches.open(PUSH_CACHE);
  await cache.put(PUSH_WORDS, Response.json(Object.fromEntries(usable.map((name) => [name, strings[name]]))));
  await cache.put(PUSH_OWNER, Response.json(Number.isSafeInteger(owner) ? owner : 0));
}

const keptForPush = async (key) => (await (await caches.open(PUSH_CACHE)).match(key))?.json();

/** Only an address on this forum, never another site. */
function ownPath(path) {
  if (typeof path !== "string" || !path.startsWith("/") || !URL.canParse(path, self.location.origin)) return "/";
  const { origin, pathname, search, hash } = new URL(path, self.location.origin);
  return origin === self.location.origin ? pathname + search + hash : "/";
}

function pushedData(event) {
  try {
    return event.data.json() ?? {};
  } catch {
    return {};
  }
}

// Browsers want something shown for every push, so there's always a text.
async function showPush({ type, actor, url, tag, at }) {
  const words = { ...ENGLISH, ...await keptForPush(PUSH_WORDS).catch(() => null) };
  const name = String(actor ?? "").slice(0, LONGEST_NAME);
  const text = Object.hasOwn(ENGLISH, type ?? "") && type !== "title" ? words[type] : "";
  await self.registration.showNotification(words.title, {
    body: text.split("{name}").join(name), tag: String(tag ?? "forum").slice(0, LONGEST_TAG),
    icon: PUSH_ICON, badge: PUSH_ICON, data: { url: ownPath(url), type, at },
  });
}

/** Writes like a page does: with the member's token, asked for first. Nothing happens when mayWrite says no. */
async function writeAsMember(path, body, mayWrite = () => true) {
  const { user, csrfToken } = await (await fetch("/api/session", { credentials: "same-origin", cache: "no-store" })).json();
  if (!user || !csrfToken || !mayWrite(user)) return;
  await fetch(path, {
    method: "POST", credentials: "same-origin", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
  });
}

// A tab that's already there comes to the front. Any other tab stays as it is:
// somebody may be writing in it.
async function openPushed(path) {
  const address = here(path);
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const there = windows.find(({ url }) => url === address);
  await (there ? there.focus() : self.clients.openWindow(address));
}

// A daily total for the desk, never who.
async function countTap({ type, at }) {
  if (COUNTED_TYPES.includes(type) && Date.now() / 1000 - at <= COUNTED_SECONDS) await writeAsMember(`${PUSH_API}/opened`, { type, at });
}

function keyBytes(text) {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

/** The browser swapped or dropped its address by itself. Untold, the phone would just go quiet. */
async function renewPush({ oldSubscription: old, newSubscription: given }) {
  const manager = self.registration.pushManager;
  let next = given ?? await manager.getSubscription();
  if (!next) {
    const { publicKey } = await (await fetch(PUSH_API, { credentials: "same-origin", cache: "no-store" })).json();
    if (!publicKey) return;
    next = await manager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  }
  // Whoever is signed in by now may never have asked for them.
  const owner = await keptForPush(PUSH_OWNER);
  await writeAsMember(`${PUSH_API}/subscriptions`, { ...next.toJSON(), replaces: old?.endpoint }, ({ id }) => id === owner);
}

self.addEventListener("push", (event) => event.waitUntil(showPush(pushedData(event))));
self.addEventListener("notificationclick", (event) => {
  const { notification } = event;
  notification.close();
  event.waitUntil(Promise.all([openPushed(ownPath(notification.data?.url)), countTap(notification.data ?? {}).catch(() => {})]));
});
self.addEventListener("pushsubscriptionchange", (event) => event.waitUntil(renewPush(event).catch(() => {})));

// ---- Messages from pages

// Yes means: this tab is ours and its files come from this build.
async function answerReady({ ports, source }, build, hasReadyPage) {
  const isHeld = Boolean(await openBuild(build).catch(() => null));
  if (isHeld) {
    tabs.set(source.id, build);
    await self.clients.claim();
  }
  ports[0].postMessage(isHeld);
  if (isHeld) await tieTab(source.id, build, hasReadyPage);
}

self.addEventListener("message", (event) => {
  if (event.origin !== self.location.origin) return;
  const { type, build, isReady, language, strings, owner } = event.data ?? {};
  if (type === "build-ready" && typeof build === "string" && event.ports[0] && event.source) event.waitUntil(answerReady(event, build, isReady === true));
  if (type === "finish-build") event.waitUntil(finishOnce(language));
  if (type === "forum-push-strings") event.waitUntil(keepWords(strings, owner));
});
