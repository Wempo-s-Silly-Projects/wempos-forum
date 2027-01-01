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

// How a build reaches a page: js/boot-loader.js waits for the service worker
// (/sw.js), and the worker never mixes two builds.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { test } from "node:test";
import vm from "node:vm";
import { gzipSync } from "node:zlib";

const read = (path) => readFileSync(new URL(`../public/${path}`, import.meta.url), "utf8");
const SITE = "https://forum.test";
const OLD = "6.0 Alpha 3@aaa1111";
const NEW = "6.0 Alpha 3@bbb2222";
const settle = () => pause(5);

// ---- The worker

const keyOf = (key) => new URL(typeof key === "string" ? key : key.url, SITE).href;

function fakeCaches() {
  const all = new Map();
  const open = async (name) => {
    if (!all.has(name)) all.set(name, new Map());
    const kept = all.get(name);
    return {
      match: async (key) => kept.get(keyOf(key))?.clone(),
      put: async (key, reply) => {
        if (reply.bodyUsed) throw new TypeError("already read");
        kept.set(keyOf(key), new Response(await reply.arrayBuffer(), { headers: reply.headers }));
      },
      delete: async (key) => kept.delete(keyOf(key)),
      keys: async () => [...kept.keys()].map((url) => ({ url })),
    };
  };
  return { open, has: async (name) => all.has(name), keys: async () => [...all.keys()], delete: async (name) => all.delete(name) };
}

/** A server with one live build. files(path) can answer something else. */
function fakeServer(build) {
  const server = { build, asked: [], files: () => null };
  const pack = (files, more) => new Response(gzipSync(JSON.stringify({ commit: `${server.build.split("@")[1]}cafe`, files, ...more })));
  server.fetch = async (input, init) => {
    const request = new Request(typeof input === "string" ? new URL(input, SITE) : input, init);
    const { origin, pathname } = new URL(request.url);
    const path = origin === SITE ? pathname : request.url;
    server.asked.push(path);
    const own = await server.files(path, request);
    if (own) return own;
    if (server.isDown) throw new TypeError("offline");
    if (path === "/api/version") return Response.json({ version: server.build.split("@")[0], commit: server.build.split("@")[1] });
    if (path === "/js/app-pack-start.bin") return pack({ "/js/app.js": `app of ${server.build}`, "/locales/en.json": "{}" });
    if (path === "/js/app-pack-rest.bin") {
      return pack({ "/js/late.js": `late of ${server.build}`, "/styles.css": `css of ${server.build}` }, { locales: ["/locales/de.json", "/locales/fr.json"], libraries: [] });
    }
    const type = ["/", "/mine", "/offline"].includes(path) ? "text/html" : "text/plain";
    const body = type === "text/html" ? `<head><meta name="app-build" content="${server.build}"></head>${path}` : `${path} of ${server.build}`;
    const reply = new Response(body, { headers: { "Content-Type": type } });
    Object.defineProperty(reply, "url", { value: request.url });
    return reply;
  };
  return server;
}

function startWorker(server, caches, build, windows = [], timerLimit = 20) {
  const heard = {};
  const self = {
    location: new URL(`${SITE}/sw.js?build=${encodeURIComponent(build)}`), navigator: { languages: ["de-AT"] },
    addEventListener: (type, listener) => { heard[type] = listener; }, skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => windows.map((id) => (typeof id === "string" ? { id } : id)) },
  };
  vm.runInNewContext(read("sw.js"), {
    self, caches, fetch: server.fetch, URL, Request, Response, TextDecoderStream, DecompressionStream, AbortController, crypto, btoa,
    setTimeout: (work, ms) => setTimeout(work, Math.min(ms, timerLimit)),
  });
  const send = async (type, event) => {
    const waits = [];
    let answer;
    heard[type]({ ...event, waitUntil: (work) => { waits.push(work); }, respondWith: (work) => { answer = work; } });
    const reply = await answer;
    await Promise.all(waits);
    return reply;
  };
  return {
    send,
    install: async () => { await send("install"); await send("activate"); },
    finish: (language) => send("message", { origin: SITE, data: { type: "finish-build", language }, ports: [] }),
    isReady: async (tab, wanted) => {
      let said = null;
      await send("message", { origin: SITE, data: { type: "build-ready", build: wanted }, source: { id: tab }, ports: [{ postMessage: (value) => { said = value; } }] });
      return said;
    },
    page: (tab, path = "/") => send("fetch", { request: Object.defineProperty(new Request(SITE + path), "mode", { value: "navigate" }), clientId: "", resultingClientId: tab }),
    file: (tab, path) => send("fetch", { request: new Request(SITE + path), clientId: tab, resultingClientId: "" }),
    library: (url, integrity) => send("fetch", { request: Object.defineProperty(new Request(url), "integrity", { value: integrity }), clientId: "a", resultingClientId: "" }),
  };
}

const textOf = async (reply) => (await reply).text();

test("installing takes one download, and a tab's files then come from it", async () => {
  const server = fakeServer(OLD);
  const worker = startWorker(server, fakeCaches(), OLD);
  await worker.install();
  assert.deepEqual(server.asked, ["/js/app-pack-start.bin"]);
  assert.equal(await worker.isReady("a", OLD), true);
  assert.equal(await worker.isReady("a", NEW), false);
  const script = await worker.file("a", "/js/app.js");
  assert.equal(await script.text(), `app of ${OLD}`);
  assert.match(script.headers.get("Content-Type"), /^text\/javascript/);
  assert.equal(server.asked.length, 1);
  assert.equal(await textOf(worker.file("a", "/js/late.js")), `/js/late.js of ${OLD}`, "not here yet: from the network");
});

test("an archive of another build, or none, stops the installing", async () => {
  const caches = fakeCaches();
  await assert.rejects(startWorker(fakeServer(NEW), caches, OLD).install(), /another build/);
  const bare = fakeServer(OLD);
  bare.files = (path) => (path.endsWith(".bin") ? new Response("<!doctype html>") : null);
  await assert.rejects(startWorker(bare, caches, OLD).install(), /isn't there/);
  assert.deepEqual(await caches.keys(), []);
});

test("the rest follows, with the reader's languages, and then it works offline", async () => {
  const server = fakeServer(OLD);
  const caches = fakeCaches();
  const worker = startWorker(server, caches, OLD);
  await worker.install();
  await worker.finish("fr");
  assert.ok(server.asked.includes("/locales/de.json") && server.asked.includes("/locales/fr.json"));
  server.isDown = true;
  // The browser may have stopped the worker meanwhile.
  const again = startWorker(server, caches, OLD);
  assert.match(await textOf(again.page("b", "/posts/1")), /offline$/);
  for (const [path, text] of [["/js/late.js", `late of ${OLD}`], ["/styles.css", `css of ${OLD}`], ["/locales/fr.json", `/locales/fr.json of ${OLD}`]]) {
    assert.equal(await textOf(again.file("b", path)), text);
  }
});

test("a language picked later joins, and nothing else is downloaded again", async () => {
  const server = fakeServer(OLD);
  const worker = startWorker(server, fakeCaches(), OLD);
  await worker.install();
  await worker.finish("en");
  server.asked = [];
  await worker.finish("fr");
  await worker.finish("fr");
  assert.deepEqual(server.asked, ["/locales/fr.json", "/api/version"]);
});

test("a deploy in the middle: the rest is dropped, and an open tab never gets the new build's script", async () => {
  const server = fakeServer(OLD);
  const caches = fakeCaches();
  const worker = startWorker(server, caches, OLD, ["a"]);
  await worker.install();
  await worker.page("a");
  server.build = NEW;
  await worker.finish("en");
  assert.equal(await (await caches.open(`forum-static-${OLD}`)).match("/__forum-sw/complete"), undefined);
  assert.equal((await worker.file("a", "/js/late.js")).type, "error");
  assert.equal(await textOf(worker.file("a", "/js/app.js")), `app of ${OLD}`);
  // The new worker comes: the open tab keeps its build, a new one gets the new.
  const next = startWorker(server, caches, NEW, ["a", "b"]);
  await next.install();
  await next.page("b");
  assert.equal(await textOf(next.file("a", "/js/app.js")), `app of ${OLD}`);
  assert.equal(await textOf(next.file("b", "/js/app.js")), `app of ${NEW}`);
  // Nobody has the old one open any more.
  const last = startWorker(server, caches, NEW, ["b"]);
  await last.finish("en");
  assert.equal(await caches.has(`forum-static-${OLD}`), false);
});

test("a tab with a ready page goes by the archive's ETag and leaves the Worker alone", async () => {
  const server = fakeServer(OLD);
  const caches = fakeCaches();
  const files = (path, request) => {
    if (path === "/js/app-pack-start.bin") {
      const tag = `W/"${server.build}"`;
      if (request.method === "HEAD") return new Response(null, { headers: { ETag: tag } });
      return new Response(gzipSync(JSON.stringify({ commit: `${server.build.split("@")[1]}cafe`, files: {} })), { headers: { ETag: tag } });
    }
    return path === "/" ? new Response(`<head><meta name="app-build" content="${OLD}"><meta name="ready" content="1"></head>`, { headers: { "Content-Type": "text/html" } }) : null;
  };
  server.files = files;
  await startWorker(server, caches, OLD).install();
  // The browser may stop it at any time: what a tab runs is written down.
  await startWorker(server, caches, OLD).page("a");
  const worker = startWorker(server, caches, OLD);
  assert.match(await textOf(worker.file("a", "/js/late.js")), /late/);
  server.build = NEW;
  assert.equal((await worker.file("a", "/js/later.js")).type, "error", "another build went live");
  assert.ok(!server.asked.includes("/api/version"));
  await worker.page("b", "/mine");
  await worker.file("b", "/js/later.js");
  assert.ok(server.asked.includes("/api/version"), "an ordinary page asks like before");
});

test("files that trickle in share questions about the live build: one at a time, each asked after its file", async () => {
  const server = fakeServer(OLD);
  const worker = startWorker(server, fakeCaches(), OLD, [], 1000);
  await worker.install();
  await textOf(worker.page("a"));
  let open = 0;
  let most = 0;
  let isAnswerSlow = true;
  server.files = async (path) => {
    if (path !== "/api/version" || !isAnswerSlow) return null;
    open += 1;
    most = Math.max(most, open);
    await pause(100);
    open -= 1;
    return null;
  };
  const from = server.asked.length;
  const files = [];
  for (const name of ["one", "two", "three", "four"]) {
    files.push(textOf(worker.file("a", `/js/${name}.js`)));
    await pause(25);
  }
  assert.deepEqual(await Promise.all(files), ["one", "two", "three", "four"].map((name) => `/js/${name}.js of ${OLD}`));
  const questions = server.asked.slice(from).filter((path) => path === "/api/version").length;
  assert.equal(most, 1);
  assert.ok(questions <= 2, `${questions} questions`);

  isAnswerSlow = false;
  server.build = NEW;
  assert.equal((await worker.file("a", "/js/five.js")).type, "error", "a deploy after the last question still shows");
});

test("a question that gets no answer doesn't hold up the files after it", async () => {
  const server = fakeServer(OLD);
  const worker = startWorker(server, fakeCaches(), OLD);
  await worker.install();
  await textOf(worker.page("a"));
  let answer = () => {};
  let isFirst = true;
  server.files = async (path) => {
    if (path !== "/api/version" || !isFirst) return null;
    isFirst = false;
    await new Promise((done) => { answer = done; });
    return null;
  };
  const from = server.asked.length;
  const stuck = textOf(worker.file("a", "/js/one.js"));
  while (!server.asked.slice(from).includes("/api/version")) await pause(10);
  const later = await Promise.race([textOf(worker.file("a", "/js/two.js")), pause(3000)]);
  answer();
  assert.equal(later, `/js/two.js of ${OLD}`);
  assert.equal(await stuck, `/js/one.js of ${OLD}`);
});

test("files asked for together are checked together, also when one takes longer", async () => {
  const server = fakeServer(OLD);
  const worker = startWorker(server, fakeCaches(), OLD);
  await worker.install();
  await textOf(worker.page("a"));
  server.files = async (path) => (path === "/js/slow.js" ? pause(45) : null);
  const from = server.asked.length;
  await Promise.all([worker.file("a", "/js/quick.js"), worker.file("a", "/js/slow.js")]);
  assert.deepEqual(server.asked.slice(from), ["/js/quick.js", "/js/slow.js", "/api/version"]);
});

test("the API and other people's sites are left alone, and no page is kept", async () => {
  const server = fakeServer(OLD);
  const caches = fakeCaches();
  const worker = startWorker(server, caches, OLD);
  await worker.install();
  assert.equal(await worker.file("a", "/api/session"), undefined);
  assert.equal(await worker.library("https://cdn.jsdelivr.net/npm/x@1.0.0/x.js", ""), undefined);
  await worker.page("a", "/mine");
  for (const name of await caches.keys()) {
    const kept = await (await caches.open(name)).keys();
    assert.ok(!kept.some(({ url }) => url.endsWith("/mine")), name);
  }
});

test("a site in maintenance, or behind a lock, is what an old worker shows too", async () => {
  const server = fakeServer(OLD);
  const worker = startWorker(server, fakeCaches(), OLD);
  await worker.install();
  await worker.page("a", "/posts/1");
  await worker.finish("de");
  // /sw.js and the scripts are files that stay up; every page is the server's word.
  for (const [status, words] of [[503, "be right back"], [401, "this site is locked"]]) {
    server.files = (path) => (path.endsWith(".bin") || path.endsWith(".js") ? null : new Response(words, { status, headers: { "Content-Type": "text/html" } }));
    for (const path of ["/", "/posts/1", "/search?q=river"]) {
      const reply = await worker.page("b", path);
      assert.deepEqual([reply.status, await reply.text()], [status, words], path);
    }
    const updated = startWorker(server, fakeCaches(), OLD);
    await updated.install();
    await updated.finish("de");
    server.isDown = true;
    server.files = () => null;
    await assert.rejects(updated.page("c", "/posts/1"), /offline/, "nothing was kept that could stand in");
    server.isDown = false;
  }
});

test("a library: jsDelivr first, the forum's copy when that's blocked, never changed bytes", async () => {
  const url = "https://cdn.jsdelivr.net/npm/small@1.0.0/index.js";
  const integrity = "sha384-" + createHash("sha384").update("good").digest("base64");
  const run = async (there, here) => {
    const server = fakeServer(OLD);
    server.files = (path) => {
      const text = path === url ? there : here;
      if (text === null) throw new TypeError("blocked");
      return new Response(text);
    };
    const worker = startWorker(server, fakeCaches(), OLD, [], 200);
    const text = await textOf(worker.library(url, integrity));
    assert.equal(await textOf(worker.library(url, integrity)), text);
    await pause(250);
    return { text, asked: server.asked };
  };
  assert.deepEqual(await run("good", "good"), { text: "good", asked: [url] });
  const both = [url, "/cdn-copy/npm/small@1.0.0/index.js"];
  assert.deepEqual(await run(null, "good"), { text: "good", asked: both });
  assert.deepEqual(await run("bad", "good"), { text: "good", asked: both });
  await assert.rejects(run(null, "bad"));
});

// ---- The page's side

function fakeWorker(build, state) {
  const listeners = [];
  const worker = {
    scriptURL: `${SITE}/sw.js?build=${encodeURIComponent(build)}`, state,
    addEventListener: (_, listener) => listeners.push(listener),
    become: (next) => {
      worker.state = next;
      for (const listener of listeners) listener();
    },
    postMessage: (message, [port]) => port.postMessage(message.build === build),
  };
  return worker;
}

class FakeLine {
  port1 = {};

  port2 = { postMessage: (data) => queueMicrotask(() => this.port1.onmessage({ data })) };
}

function boot({ ready, build = OLD, live = build, restarted = "", controller = null, register = async () => ({}), hasWorkers = true }) {
  const seen = { started: [], registered: [], reloads: 0 };
  const stored = new Map(restarted ? [["forum-boot-restart", restarted]] : []);
  const timers = [];
  const failures = [];
  const entry = { localName: "script", attributes: [{ name: "src", value: "/js/app.js" }], hasAttribute: () => false };
  const container = { controller, register: (address) => {
    seen.registered.push(address);
    return register();
  } };
  const heard = {};
  const page = {
    document: {
      documentElement: { dataset: ready ? { ready } : {} },
      querySelector: (selector) => (selector === ".install-panel" ? null : { content: build }), getElementById: () => ({ content: { children: [entry] } }),
      createElement: (localName) => ({ localName, setAttribute(name, value) { this[name] = value; }, addEventListener: (_, listener) => failures.push(listener) }),
      head: { append: ({ src }) => { seen.started.push(src); } },
    },
    navigator: hasWorkers ? { serviceWorker: container } : {},
    MessageChannel: FakeLine,
    fetch: async () => Response.json({ version: live.split("@")[0], commit: live.split("@")[1] }),
    sessionStorage: { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) },
    location: { reload: () => { seen.reloads += 1; } },
    setTimeout: (work) => timers.push(work),
    clearTimeout: (id) => { timers[id - 1] = () => {}; },
    addEventListener: (type, listener) => { heard[type] = listener; },
  };
  vm.runInNewContext(read("js/boot-loader.js"), page);
  return Object.assign(seen, {
    heard,
    install: page.forumInstall,
    fail: () => failures.forEach((listener) => listener()),
    timeIsUp: () => timers.forEach((work) => work()),
  });
}
const STARTED = ["/js/app.js"];

test("no workers, or a local copy without a commit: the scripts start right away", () => {
  assert.deepEqual(boot({ hasWorkers: false }).started, STARTED);
  const local = boot({ build: "6.0 Alpha 3" });
  assert.deepEqual([local.started, local.registered], [STARTED, []]);
});

test("a return visit starts at once; a first one waits for the worker", async () => {
  const back = boot({ controller: fakeWorker(OLD, "activated") });
  await settle();
  assert.deepEqual([back.started, back.registered], [STARTED, []]);
  const worker = fakeWorker(OLD, "installing");
  const first = boot({ controller: fakeWorker("5@0ld0ld0", "activated"), register: async () => ({ installing: worker }) });
  await settle();
  assert.deepEqual([first.started, first.registered], [[], [`/sw.js?build=${encodeURIComponent(OLD)}`]]);
  worker.become("activated");
  await settle();
  assert.deepEqual(first.started, STARTED);
});

test("a guest on a ready page gets no worker, and nobody asks which build is live", async () => {
  const guest = boot({ ready: "guest", live: NEW });
  await settle();
  assert.deepEqual([guest.started, guest.registered, guest.reloads], [STARTED, [], 0]);
  const member = boot({ ready: "member", register: async () => ({ installing: fakeWorker(OLD, "activated") }) });
  await settle();
  assert.deepEqual([member.started, member.registered.length], [STARTED, 1]);
});

test("a worker that is refused, fails or never answers: the scripts start anyway, once", async () => {
  const refused = boot({ register: async () => { throw new Error("private window"); } });
  await settle();
  assert.deepEqual(refused.started, STARTED);
  const worker = fakeWorker(OLD, "installing");
  const failed = boot({ register: async () => ({ installing: worker }) });
  await settle();
  worker.become("redundant");
  await settle();
  assert.deepEqual(failed.started, STARTED);
  const silent = boot({ register: () => new Promise(() => {}) });
  await settle();
  assert.deepEqual(silent.started, []);
  silent.timeIsUp();
  silent.timeIsUp();
  assert.deepEqual(silent.started, STARTED);
});

test("another build went live meanwhile: the page loads again, but only once", async () => {
  const register = async () => { throw new Error("the live build moved on"); };
  const page = boot({ live: NEW, register });
  await settle();
  assert.deepEqual([page.reloads, page.started], [1, []]);
  const again = boot({ live: NEW, restarted: NEW, register });
  await settle();
  assert.deepEqual([again.reloads, again.started], [0, STARTED]);
  const late = boot({ live: NEW, controller: fakeWorker(OLD, "activated") });
  await settle();
  late.fail();
  await settle();
  assert.equal(late.reloads, 1);
});

test("the browser's install question is kept from before the app is there", () => {
  const page = boot({ controller: fakeWorker(OLD, "activated") });
  assert.deepEqual({ ...page.install }, { question: null, isDone: false });
  const question = {};
  page.heard.beforeinstallprompt(question);
  assert.equal(page.install.question, question);
  page.heard.appinstalled();
  assert.equal(page.install.isDone, true);
});

test("when the line is back, open pages are told to send what waits", async () => {
  const told = [];
  const worker = startWorker(fakeServer(OLD), fakeCaches(), OLD, [{ id: "a", postMessage: ({ type }) => told.push(type) }]);
  await worker.send("sync", { tag: "something-else" });
  assert.deepEqual(told, []);
  await worker.send("sync", { tag: "forum-outbox" });
  assert.deepEqual(told, ["outbox-flush"]);
});
