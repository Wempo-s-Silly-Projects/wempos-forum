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

// A deployed build on a phone: the start-up scripts come in one download, the
// forum opens without a line afterwards, and a missing archive stops nobody.
/* global caches, document */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, test } from "node:test";
import { startForum, ROOT } from "./server.js";
import { BASE_URL, closeBrowser, openBrowser, ownerIsSetUp, visitor } from "./visitor.js";

const PHONE = {
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
  // Playwright's own name counts as a robot here, and robots get a bare page.
  userAgent: "Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36",
};
// The page's own plain scripts run before there is a worker to ask.
const PLAIN = ["/js/boot-loader.js", "/js/theme-preload.js", "/js/polyfill-loader.js"];
const START_PACK = "/js/app-pack-start.bin";
const MOST_REQUESTS = 30;

let forum;

before(async () => {
  // Only a build with a commit in its name uses the worker.
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  forum = await startForum({ COMMIT_SHA: commit });
  await openBrowser(forum);
  await ownerIsSetUp();
});
after(async () => {
  await closeBrowser();
  await forum?.stop();
});

const isRunning = (page) => page.waitForFunction(() => document.querySelector("#version-tag")?.textContent);

/** Until the worker has the whole build. (waitForFunction doesn't wait for a promise's answer.) */
async function untilComplete(page) {
  for (let tries = 0; tries < 120; tries += 1) {
    const isComplete = await page.evaluate(async () => {
      const names = (await caches.keys()).filter((name) => name.startsWith("forum-static-"));
      const marks = await Promise.all(names.map(async (name) => (await caches.open(name)).match("/__forum-sw/complete")));
      return marks.some(Boolean);
    });
    if (isComplete) return;
    await page.waitForTimeout(500);
  }
  assert.fail("the build never came in whole");
}

/** What came over the line, the worker's own requests included. */
function listen(page) {
  const asked = [];
  page.context().on("request", (request) => {
    // A page's request that the worker answers isn't one over the line.
    asked.push({ path: new URL(request.url()).pathname, request });
  });
  return async () => {
    const all = await Promise.all(asked.map(async ({ path, request }) => {
      const reply = await Promise.race([request.response().catch(() => null), new Promise((done) => { setTimeout(done, 1000); })]);
      return reply?.fromServiceWorker() ? null : path;
    }));
    return all.filter(Boolean);
  };
}

test("a first visit takes its scripts from one download", async () => {
  const { page, close } = await visitor(PHONE);
  const overTheLine = listen(page);
  await page.goto(BASE_URL + "/");
  await isRunning(page);
  // What the page adds a moment later counts too.
  await page.waitForTimeout(3000);
  const paths = await overTheLine();
  const ours = paths.filter((path) => /^\/(js|locales)\//.test(path));
  assert.ok(ours.includes(START_PACK), ours.join(" "));
  assert.deepEqual(ours.filter((path) => ![START_PACK, ...PLAIN].includes(path)), []);
  assert.ok(paths.length <= MOST_REQUESTS, `${paths.length}: ${paths.join(" ")}`);
  await close();
});

test("once it's all here, a visit needs no scripts, and the offline page has its looks", async () => {
  const { page, close } = await visitor(PHONE);
  await page.goto(BASE_URL + "/");
  await isRunning(page);
  await untilComplete(page);

  const overTheLine = listen(page);
  await page.goto(BASE_URL + "/rules");
  await isRunning(page);
  const paths = await overTheLine();
  assert.deepEqual(paths.filter((path) => /^\/(?:(?:js|locales)\/|[\w-]+\.css$)/.test(path) && path !== "/js/theme-preload.js"), []);

  const kept = await page.evaluate(async () => {
    const all = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map(({ url }) => new URL(url).pathname)));
    return all.flat();
  });
  assert.deepEqual(kept.filter((path) => path.startsWith("/api/") || ["/", "/rules"].includes(path)), []);

  await page.context().setOffline(true);
  await page.goto(BASE_URL + "/c/general");
  assert.equal(await page.evaluate(() => globalThis.navigator.onLine), false);
  assert.ok((await page.locator("h1").first().innerText()).trim());
  assert.ok(await page.evaluate(() => [...document.styleSheets].every((sheet) => sheet.cssRules.length > 0) && document.styleSheets.length > 0));
  await close();
});

test("without the archive the scripts come one by one", async () => {
  const { page, close } = await visitor(PHONE);
  await page.context().route("**/*.bin", (route) => route.fulfill({ status: 404, body: "no" }));
  await page.goto(BASE_URL + "/");
  await isRunning(page);
  await close();
});
