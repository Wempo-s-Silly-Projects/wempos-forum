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

// The slow-phone check (`pnpm e2e:phone`): every page below on a Pixel 5 over a
// 150 ms, 1.6 Mbit line, a first visit and a return visit. The line itself is
// slow (slow-line.js), so the service worker's downloads are too. Chromium also
// gets a CPU four times slower; Firefox has no such switch.
//
// Then: coming back during the offline download, jsDelivr blocked, and pretend
// deploys, where no page may ever run scripts of two builds.
//
//   E2E_BROWSER=firefox   another browser
//   E2E_PAGE=member       only pages with "member" in their name
/* global document, requestAnimationFrame */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import * as playwright from "playwright";
import { startForum, ROOT } from "./server.js";
import { openSlowLine, openTunnel } from "./slow-line.js";
import { BROWSER, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

const FIRST_MS = 2000;
const RETURN_MS = 1000;
const KB_BEFORE_CONTENT = 150;
// A member's page also asks for their notices, and the settings for what every
// tab shows, plus the scripts of those tabs: only few visits start there.
const MOST_REQUESTS = { guest: 30, member: 34, settings: 64 };
const QUIET_MS = 7000; // the offline download that follows the start fits in here
const WAIT_MS = 45_000;
const CPU_SLOWDOWN = 4;
const REPLIES = 100;
const FILLER = "the quick brown fox builds a silly little forum and says hi to everyone here :3 ".repeat(4);
const REST_PACK = "/js/app-pack-rest.bin";
const IS_CHROMIUM = BROWSER === "chromium";

const POST = "#main-content .post-body";
let newest;
let longest;
// [name, address, what the visitor came for, whether they're a member]
const PAGES = [
  ["home", () => "/", POST],
  ["board", () => "/c/general", POST],
  ["post", () => `/posts/${newest}`, POST],
  [`${REPLIES} replies`, () => `/posts/${longest}`, POST],
  ["search", () => "/?q=fox", POST],
  ["sign-in", () => "/signin", "#signin-username"],
  ["sign-up", () => "/register", "#signup-username"],
  ["profile", () => "/users/e2ephone", "#main-content .profile-flair-row"],
  ["rules", () => "/rules", "#main-content h2"],
  ["terms", () => "/terms", "#main-content .legal-draft ~ .post-body"],
  ["tags", () => "/tags", "#main-content .tag-index"],
  ["leaderboard", () => "/leaderboard", "#main-content .leaderboard-row"],
  ["home, member", () => "/", POST, true],
  ["post, member", () => `/posts/${newest}`, POST, true],
  ["own posts, member", () => "/mine", POST, true],
  ["saved posts, member", () => "/bookmarks", POST, true],
  ["notifications, member", () => "/notifications", "#main-content .notification-item", true],
  ["settings, member", () => "/?settings", "#main-content h1", true],
];

let forum;
let line;
let cookies;
let liveCommit;
const closing = [];

async function seed() {
  const [author, friend] = [await visitor(), await visitor()];
  await signUp(author, "e2ephone");
  await signUp(friend, "e2efriend");
  const people = [author, friend];
  const write = async (index, path, body) => (await people[index % 2].expectStatus(201, "POST", path, { body, board: "general" })).id;
  const posts = [];
  for (let index = 0; index < 12; index += 1) posts.push(await write(index, "/api/posts", `# post number ${index}\n\n${FILLER}\n- one\n- **two**`));
  [longest, newest] = posts.slice(-2);
  for (let index = 0; index < REPLIES; index += 1) await write(index, `/api/posts/${longest}/replies`, `reply ${index} ${FILLER}`);
  // Half of them by somebody else, so there are notices to show.
  for (let index = 0; index < 12; index += 1) await write(index, `/api/posts/${newest}/replies`, `reply ${index} ${FILLER}`);
  await author.expectStatus(200, "PUT", `/api/posts/${newest}/bookmark`, {});
  cookies = await author.page.context().cookies();
}

before(async () => {
  line = await openSlowLine();
  // Only a build with a commit in its name uses the service worker.
  liveCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  forum = await startForum({ COMMIT_SHA: liveCommit });
  line.leadTo(forum.baseUrl);
  line.isSlow = false;
  await openBrowser({ ...forum, baseUrl: line.baseUrl, directUrl: forum.baseUrl });
  try {
    await ownerIsSetUp();
    await seed();
  } finally {
    await closeBrowser();
  }
  line.isSlow = true;
});
after(async () => {
  for (const close of closing.reverse()) await close();
  await line?.close();
  await forum?.stop();
});

// A machine's own proxy (cloud containers have one) would fetch jsDelivr for
// real, past the slow line: these browsers never hear of it.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/proxy/i.test(name)));

async function launch({ hasCdn = true } = {}) {
  const options = { env, executablePath: process.env.E2E_EXECUTABLE || undefined };
  if (IS_CHROMIUM) {
    options.args = [
      `--ignore-certificate-errors-spki-list=${line.certificateKey}`, "--no-proxy-server",
      `--host-resolver-rules=MAP cdn.jsdelivr.net 127.0.0.1:${hasCdn ? line.port : 1}, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1`,
    ];
  } else {
    const tunnel = await openTunnel(line.port, hasCdn);
    closing.push(tunnel.close);
    options.proxy = { server: tunnel.address };
  }
  const browser = await playwright[BROWSER].launch(options);
  closing.push(() => browser.close());
  return browser;
}

/** A page on a Pixel 5 that notes the first moment `wanted` can be seen. */
async function phone(browser, wanted, isMember = false) {
  const { isMobile, userAgent, viewport, screen, deviceScaleFactor, hasTouch } = playwright.devices["Pixel 5"];
  const pixel = { viewport, screen, deviceScaleFactor, hasTouch };
  // Firefox has no phone mode, and can't pass for Chrome.
  const looks = IS_CHROMIUM ? { ...pixel, userAgent, isMobile } : { ...pixel, ignoreHTTPSErrors: true };
  const context = await browser.newContext({ ...looks, locale: "en-US" });
  if (isMember) await context.addCookies(cookies);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((selector) => {
    const look = () => {
      if (document.querySelector(selector)?.getClientRects().length) globalThis.contentAt = performance.now();
      else requestAnimationFrame(look);
    };
    look();
  }, wanted);
  if (IS_CHROMIUM) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });
  return { page, errors, close: () => context.close() };
}

async function appIsUp(page) {
  const deadline = performance.now() + WAIT_MS;
  while (performance.now() < deadline) {
    // While the page changes there's nobody to answer.
    const isUp = await page.evaluate(() => globalThis.contentAt > 0 && !document.querySelector(".first-screen")
      && Boolean(document.querySelector("#version-tag")?.textContent)).catch(() => false);
    if (isUp) return;
    await page.waitForTimeout(100);
  }
  const shown = await page.evaluate(() => document.querySelector("main")?.innerText.slice(0, 300)).catch((error) => error.message);
  assert.fail(`the app isn't up after ${WAIT_MS} ms; the page shows: ${shown}`);
}

async function visit(page, path, quietMs = 1000) {
  const from = line.log.length;
  const start = performance.now();
  await page.goto(line.baseUrl + path, { waitUntil: "commit" });
  await appIsUp(page);
  await page.waitForTimeout(quietMs);
  const ms = await page.evaluate(() => Math.max(globalThis.contentAt, performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0));
  // The line notes a file when it answers: what was asked before belongs to the visit before.
  // Speed notes are sent while a page is being left: that one is the page before.
  // The tab's icon is the browser's own business: headless Chromium never asks, Firefox asks for two.
  const seen = line.log.slice(from).filter(({ asked, path }) => asked >= start && path !== "/api/vitals" && !path.startsWith("/icons/icon"));
  const bytes = seen.filter(({ at }) => at <= start + ms).reduce((sum, entry) => sum + entry.bytes, 0);
  return { ms: Math.round(ms), kb: Math.round(bytes / 1024), seen };
}

function report(text) {
  process.stdout.write(`${text}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

test("every page is fast on a slow phone", async (t) => {
  const browser = await launch();
  report(`\n| ${BROWSER} | first visit | KB before content | requests | return visit | requests |\n| --- | --- | --- | --- | --- | --- |`);
  for (const [name, address, wanted, isMember] of PAGES.filter(([title]) => title.includes(process.env.E2E_PAGE ?? ""))) {
    await t.test(name, async () => {
      const { page, errors, close } = await phone(browser, wanted, isMember);
      try {
        const first = await visit(page, address(), QUIET_MS);
        const again = await visit(page, address());
        report(`| ${name} | ${first.ms} ms | ${first.kb} | ${first.seen.length} | ${again.ms} ms | ${again.seen.length} |`);
        const most = MOST_REQUESTS[name.startsWith("settings") ? "settings" : isMember ? "member" : "guest"];
        assert.deepEqual(errors, []);
        assert.ok(first.ms <= FIRST_MS, `the first visit took ${first.ms} ms, at most ${FIRST_MS}`);
        assert.ok(first.kb <= KB_BEFORE_CONTENT, `${first.kb} KB before the content, at most ${KB_BEFORE_CONTENT}`);
        assert.ok(first.seen.length <= most, `${first.seen.length} requests, at most ${most}:\n${first.seen.map(({ path }) => path).join("\n")}`);
        assert.ok(again.ms <= RETURN_MS, `the return visit took ${again.ms} ms, at most ${RETURN_MS}`);
      } finally {
        await close();
      }
    });
  }
});

test("coming back while the offline copy still downloads is fast too", async () => {
  const { page, errors, close } = await phone(await launch(), POST);
  const from = line.log.length;
  try {
    await page.goto(line.baseUrl + "/", { waitUntil: "commit" });
    const deadline = performance.now() + WAIT_MS;
    // The line notes a file when it starts to send it.
    const download = () => line.log.slice(from).find(({ path }) => path.startsWith(REST_PACK));
    while (!download() && performance.now() < deadline) await page.waitForTimeout(20);
    assert.equal(download()?.isDone, false, "the offline copy is on its way");
    const back = await visit(page, `/posts/${newest}`);
    report(`\n${BROWSER}, back during the offline download: ${back.ms} ms`);
    assert.deepEqual(errors, []);
    assert.ok(back.ms <= RETURN_MS, `took ${back.ms} ms, at most ${RETURN_MS}`);
  } finally {
    await close();
  }
});

test("with jsDelivr blocked the forum still starts", async () => {
  const { page, errors, close } = await phone(await launch({ hasCdn: false }), POST);
  const from = line.log.length;
  try {
    await page.goto(line.baseUrl + "/", { waitUntil: "commit" });
    await appIsUp(page);
    // The app doesn't wait for its libraries, so the first copy can come after it.
    const deadline = performance.now() + WAIT_MS;
    const asked = () => line.log.slice(from).map(({ path }) => path);
    while (!asked().some((path) => path.startsWith("/cdn-copy/")) && performance.now() < deadline) await page.waitForTimeout(100);
    const paths = asked();
    assert.deepEqual(errors, []);
    assert.ok(paths.some((path) => path.startsWith("/cdn-copy/")), "a library came from the forum's own copies");
    assert.deepEqual(paths.filter((path) => path.startsWith("/npm/")), [], "jsDelivr is out of reach");
  } finally {
    await close();
  }
});

// ---- Pretend deploys

const marked = (script, commit) => `${script}\n;(globalThis.buildsRun ??= []).push("${commit}");\n`;

/** Every answer as a deploy of `commit` would give it: each script says which build it's from. */
const deploy = (commit) => (path, answer) => {
  const { pathname } = new URL(path, line.baseUrl);
  if (answer.status !== 200) return answer;
  if (pathname.startsWith("/js/app-pack-")) {
    const pack = JSON.parse(gunzipSync(answer.body));
    const files = Object.fromEntries(Object.entries(pack.files).map(([name, text]) => [name, name.endsWith(".js") ? marked(text, commit) : text]));
    return { ...answer, body: gzipSync(JSON.stringify({ ...pack, commit, files })) };
  }
  if (pathname.startsWith("/js/") && pathname.endsWith(".js")) return { ...answer, body: Buffer.from(marked(answer.body, commit)) };
  const isPage = String(answer.headers["content-type"]).includes("text/html");
  if (isPage || pathname === "/api/version") return { ...answer, body: Buffer.from(answer.body.toString().replaceAll(liveCommit, commit)) };
  return answer;
};

test("a deploy never mixes the scripts of two builds", async () => {
  const { page, errors, close } = await phone(await launch(), POST);
  const buildsRun = () => page.evaluate(() => [...new Set(globalThis.buildsRun)]);
  const reload = async () => {
    await page.reload({ waitUntil: "commit" });
    await appIsUp(page);
  };
  try {
    line.rewrite = deploy("aaaa111");
    await page.goto(line.baseUrl + "/", { waitUntil: "commit" });
    await appIsUp(page);
    assert.deepEqual(await buildsRun(), ["aaaa111"]);

    // A deploy while the tab is open and doesn't have its whole build yet: a
    // script it still misses is refused, never taken from the new build.
    line.rewrite = deploy("bbbb222");
    const isRefused = await page.evaluate(() => import("/js/read/text-views.js").then(() => false, () => true));
    assert.deepEqual(await buildsRun(), ["aaaa111"], "an open tab stays with its build");
    assert.equal(isRefused, true);
    await reload();
    assert.deepEqual(await buildsRun(), ["bbbb222"], "a reload is all new");

    // A deploy between the page and its scripts.
    line.rewrite = (path, answer) => {
      if (String(answer.headers["content-type"]).includes("text/html")) line.rewrite = deploy("dddd444");
      return deploy("cccc333")(path, answer);
    };
    await reload();
    const ran = await buildsRun();
    assert.equal(ran.length, 1, `scripts of ${ran.join(" and ")} ran in one page`);
    assert.deepEqual(errors, []);
  } finally {
    line.rewrite = null;
    await close();
  }
});
