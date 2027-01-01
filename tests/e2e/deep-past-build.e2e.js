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

// Bugs around a new version: a page of the old one that kept loading itself,
// ran scripts of two versions at once, or said "blocked" for no reason, and a
// worker that waited for ever. The worker's file runs as an ordinary one here,
// so its parts can be asked one by one with a network that's played.
/* global document, caches, tabs, library, isStillLive, buildFile, renewPush, Worker */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, Person, closeBrowser } from "./browser.js";
import { onAPage } from "./deep-page1-kit.js";
import { firstAnswer } from "./deep-server1-kit.js";
import { eventually } from "./kit.js";

after(closeBrowser);

const OLD = "0.0.1@0123456789abcdef";
const APP = "**/js/app.js*";
const isRunning = (page) => page.waitForFunction(() => document.querySelector("#version-tag")?.textContent);

/** A guest whose first page is one of an old build; counts how often it's loaded. */
async function withOldPage(label, check) {
  const guest = await Person.open(label);
  await guest.run(label, async () => {
    const { page } = guest;
    const loads = { count: 0, isOld: () => true };
    await page.route(`${BASE_URL}/about`, async (route) => {
      loads.count += 1;
      if (!loads.isOld()) return route.fallback();
      const { text, headers } = await firstAnswer(`${BASE_URL}/about`);
      const html = text.replace(/<meta name="app-build"[^>]*>/, "").replace("<head>", `<head><meta name="app-build" content="${OLD}">`);
      return route.fulfill({ body: html, contentType: "text/html", headers: { "content-security-policy": headers["content-security-policy"] ?? "" } });
    });
    await check(page, loads);
  });
}

test("a page of an old build loads again, once, and starts anyway when that didn't help", () => withOldPage("past-restart", async (page, loads) => {
  const startedOn = [];
  loads.isOld = () => startedOn.length === 0;
  page.on("request", (request) => { if (new URL(request.url()).pathname === "/js/app.js") startedOn.push(loads.count); });
  await page.goto(`${BASE_URL}/about`, { waitUntil: "commit" });
  await isRunning(page);
  assert.equal(startedOn[0], 2, "no script of the old page runs before it had its second chance");
}));

test("a script that's gone because a new build is out loads the page again", () => withOldPage("past-restart-late", async (page, loads) => {
  let isOut = false;
  loads.isOld = () => !isOut;
  await page.route("**/api/version", (route) => (isOut ? route.fallback() : route.fulfill({ json: { version: "0.0.1", commit: "0123456789abcdef" } })));
  await page.route(APP, async (route) => {
    if (isOut) return route.fallback();
    isOut = true;
    return route.fulfill({ status: 404, body: "gone" });
  });
  await page.goto(`${BASE_URL}/about`, { waitUntil: "commit" });
  await eventually("it loads again", () => loads.count === 2);
  await isRunning(page);
}));

test("a very slow start says what may be in the way, and takes it back once it runs", async () => {
  const guest = await Person.open("past-slow-start");
  await guest.run("past-slow-start", async () => {
    const { page } = guest;
    let goOn;
    const held = new Promise((done) => { goOn = done; });
    await page.route(APP, async (route) => { await held; await route.fallback(); });
    await page.clock.install();
    const asked = page.waitForRequest(APP);
    await page.goto(`${BASE_URL}/about`, { waitUntil: "commit" });
    await asked;
    const notice = page.locator("#boot-notice");
    await page.clock.runFor(20_000);
    assert.equal(await notice.isVisible(), false, "slow isn't blocked");
    await page.clock.runFor(15_000);
    await notice.waitFor();
    goOn();
    await notice.waitFor({ state: "hidden" });
    await isRunning(page);
  });
});

/** Runs in the worker: the network is `answers` (address -> text, "never" or "no"), and waiting goes 50 times as fast. */
function playNetwork(answers) {
  globalThis.asked = [];
  globalThis.realTimeout ??= globalThis.setTimeout;
  globalThis.setTimeout = (run, ms, ...words) => globalThis.realTimeout(run, ms / 50, ...words);
  globalThis.fetch = (what, options) => {
    const { pathname, origin } = new URL(typeof what === "string" ? what : what.url, globalThis.location.origin);
    const address = origin === globalThis.location.origin ? pathname : origin + pathname;
    globalThis.asked.push([address, options?.body ? JSON.parse(options.body) : null]);
    const list = answers[address];
    const answer = Array.isArray(list) ? list.shift() : list;
    if (answer === "never") return new Promise(() => {});
    return answer === undefined || answer === "no" ? Promise.reject(new TypeError("no line")) : Promise.resolve(new Response(answer, { headers: { "Content-Type": "application/json" } }));
  };
}

test("the worker: a library from the forum when its own address is blocked or silent, never two builds in one page, and it never waits for ever", () => onAPage("past-worker", async (page) => {
  const started = page.waitForEvent("worker");
  await page.evaluate((build) => { globalThis.forumWorker = new Worker(`/sw.js?build=${encodeURIComponent(build)}`); }, OLD);
  const worker = await started;
  const LIBRARY = "https://cdn.jsdelivr.net/npm/some@1.0.0/file.js";
  const bring = (direct, copy, body = "words") => worker.evaluate(async ([url, answer, own, text]) => {
    await caches.delete("forum-cdn-v1");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
    globalThis.answers = { [url]: answer, "/cdn-copy/npm/some@1.0.0/file.js": own };
    globalThis.play(globalThis.answers);
    const come = library(new Request(url, { integrity: `sha256-${btoa(String.fromCharCode(...digest))}` })).then((reply) => reply.text(), () => "failed");
    return Promise.race([come, new Promise((done) => { globalThis.realTimeout(done, 3000, "still waiting"); })]);
  }, [LIBRARY, direct, copy, body]);
  await worker.evaluate(`globalThis.play = ${playNetwork}`);
  assert.equal(await bring("words", "no"), "words");
  assert.equal(await bring("no", "words"), "words", "the address is blocked");
  assert.equal(await bring("never", "words"), "words", "the address says nothing");
  assert.equal(await bring("other words", "words"), "words", "not the pinned one");
  assert.equal(await bring("no", "other words"), "failed", "a copy that isn't the pinned one");

  const live = (version, commit) => JSON.stringify({ version, commit });
  const [mine, other] = [live("0.0.1", "0123456789abcdef"), live("0.0.2", "fedcba9876543210")];
  const script = (version, mode = "cors") => worker.evaluate(async ([build, answer, how]) => {
    globalThis.play({ "/js/some.js": "export {}", "/api/version": answer });
    tabs.set("tab", Promise.resolve(build));
    const reply = await buildFile({ clientId: "tab", request: new Request("/js/some.js", { mode: how }) });
    return reply.type === "error" ? "refused" : reply.text();
  }, [OLD, version, mode]);
  assert.equal(await script(mine), "export {}");
  assert.equal(await script(other), "refused", "a script of another build");
  assert.equal(await script(other, "same-origin"), "export {}", "a plain script does its own looking");

  assert.equal(await worker.evaluate(async ([build, answer]) => {
    globalThis.play({ "/api/version": ["never", answer] });
    isStillLive(build);
    await new Promise((done) => { globalThis.realTimeout(done, 50); });
    return Promise.race([isStillLive(build), new Promise((done) => { globalThis.realTimeout(done, 3000, "still waiting"); })]);
  }, [OLD, mine]), true, "a question that hangs doesn't hold up the next");

  // The words for a phone's notifications, and who they're for.
  const words = (owner, strings) => worker.evaluate(async ([who, texts]) => {
    const event = new MessageEvent("message", { origin: globalThis.location.origin, data: { type: "forum-push-strings", strings: texts, owner: who } });
    let work;
    event.waitUntil = (done) => { work = done; };
    globalThis.dispatchEvent(event);
    await work;
    return (await (await caches.open("forum-push-strings")).match("/__forum-push-strings.json")).json();
  }, [owner, strings]);
  assert.deepEqual(await words(9, { reply: "{name} said hi", mention: "m".repeat(201), test: " ", other: "x" }), { reply: "{name} said hi" }, "only what fits");
  await worker.evaluate(() => { globalThis.registration ??= { pushManager: null }; });
  const renew = (user) => worker.evaluate(async (who) => {
    globalThis.play({ "/api/session": JSON.stringify({ user: { id: who }, csrfToken: "t" }), "/api/me/push/subscriptions": "{}" });
    await renewPush({ oldSubscription: { endpoint: "https://push.example/old" }, newSubscription: { toJSON: () => ({ endpoint: "https://push.example/new" }) } });
    return globalThis.asked.filter(([address]) => address !== "/api/session");
  }, user);
  assert.deepEqual(await renew(9), [["/api/me/push/subscriptions", { endpoint: "https://push.example/new", replaces: "https://push.example/old" }]]);
  assert.deepEqual(await renew(8), [], "whoever is here now never asked for them");
  assert.equal(await worker.evaluate(async () => {
    let isHeard = false;
    const event = new MessageEvent("message", { origin: "https://elsewhere.example", data: { type: "forum-push-strings", strings: {}, owner: 1 } });
    event.waitUntil = () => { isHeard = true; };
    globalThis.dispatchEvent(event);
    return isHeard;
  }), false, "another site's word counts for nothing");
}));
