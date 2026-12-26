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

// The slow-phone gate (`pnpm e2e:phone`): every page below, on a Pixel 5 sized
// screen over a 150 ms / 1.6 Mbps line, first visit and return visit. The line
// is slowed at the server (slow-line.ts), so the service worker's downloads
// are slow too. Chromium also gets a 4x slower CPU; Firefox has no such switch.
//
// The second half pretends to deploy (every module is marked with the build it
// came from) and checks that no page ever runs modules of two builds.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { chromium, devices, firefox, type Browser, type BrowserContext, type Page } from "playwright";
import { BASE_URL, Person, closeBrowser, stateFile } from "./browser.ts";
import { callAs } from "./people.ts";
import { fromCdn, startLineTunnel, startSlowLine, type Answer, type SlowLine } from "./slow-line.ts";

const COLD_CONTENT_MS = 2000;
const WARM_CONTENT_MS = 1000;
const KB_BEFORE_CONTENT = 150;
// A member's page also reads their notices and tag rights.
const COLD_REQUESTS = { guest: 30, member: 34 };
const QUIET_MS = 7000; // long enough for the offline download that follows start-up
const WAIT_MS = 45_000;
const CPU_SLOWDOWN = 4;
const LONG_THREAD_REPLIES = 100;
const FILLER = "the quick brown fox builds a silly little forum and says hi to everyone here :3 ".repeat(4);

const POST = ".post-card .post-body";
interface Target { readonly name: string; readonly path: () => string; readonly shows: string; readonly member?: boolean; readonly requests?: number }
let thread = 0;
let longThread = 0;
const TARGETS: readonly Target[] = [
  { name: "home", path: () => "/", shows: POST },
  { name: "thread", path: () => `/posts/${thread}`, shows: POST },
  { name: "search", path: () => "/?q=fox", shows: POST },
  { name: "sign-in", path: () => "/signin", shows: "#signin-username" },
  { name: "home, member", path: () => "/", shows: POST, member: true },
  { name: "thread, member", path: () => `/posts/${thread}`, shows: POST, member: true },
  { name: "100 replies", path: () => `/posts/${longThread}`, shows: POST },
  { name: "profile", path: () => "/users/member_a", shows: ".profile-card h1, [data-first-screen] h1" },
  { name: "rules", path: () => "/rules", shows: "main h2" },
  { name: "terms", path: () => "/terms", shows: ".legal-draft ~ .post-body" },
  { name: "tags", path: () => "/tags", shows: ".tag-index" },
  { name: "leaderboard", path: () => "/leaderboard", shows: ".leaderboard-row" },
  { name: "notifications, member", path: () => "/notifications", shows: ".notification-item", member: true },
  { name: "saved posts, member", path: () => "/bookmarks", shows: POST, member: true },
  { name: "own posts, member", path: () => "/mine", shows: POST, member: true },
  { name: "settings, member", path: () => "/?settings", shows: ".settings-hub h1, [data-first-screen] h1", member: true, requests: 40 }, // every tab's own data
];

let line: SlowLine;
let tunnel: { port: number; stop(): Promise<void> };
let blockedTunnel: typeof tunnel;
const browsers: Browser[] = [];

// A machine's own proxy (cloud containers set one) would fetch jsDelivr for
// real, past the slow line: these browsers never hear of it.
const NO_PROXY_ENV = Object.fromEntries(Object.entries(process.env)
  .flatMap(([name, value]) => (value === undefined || /proxy/i.test(name) ? [] : [[name, value] as const])));
// `cdn: false`: an ad blocker or a school network that refuses jsDelivr.
async function launch(engine: string, { cdn = true } = {}): Promise<Browser> {
  const browser = engine === "firefox"
    ? await firefox.launch({ env: NO_PROXY_ENV, proxy: { server: `http://127.0.0.1:${(cdn ? tunnel : blockedTunnel).port}` } })
    : await chromium.launch({ env: NO_PROXY_ENV, args: [`--ignore-certificate-errors-spki-list=${line.certificateKey}`, "--no-proxy-server",
      `--host-resolver-rules=MAP cdn.jsdelivr.net 127.0.0.1:${cdn ? line.port : 1}`] });
  browsers.push(browser);
  return browser;
}

async function phone(browser: Browser, member = false): Promise<BrowserContext> {
  const isFirefox = browser.browserType().name() === "firefox";
  const { isMobile, ...pixel } = devices["Pixel 5"] ?? assert.fail("no Pixel 5 profile");
  const cookies = member
    ? (JSON.parse(readFileSync(stateFile("member_a"), "utf8")) as { cookies: { domain: string }[] }).cookies.map((cookie) => ({ ...cookie, domain: "localhost" }))
    : [];
  return browser.newContext({
    ...pixel, ...(isFirefox ? { ignoreHTTPSErrors: true } : { isMobile }), locale: "en-US",
    storageState: { cookies, origins: [] } as unknown as NonNullable<Parameters<Browser["newContext"]>[0]>["storageState"] & object,
  });
}

// Notes, inside the page, the first moment the wanted content has a size.
async function openPage(context: BrowserContext, shows: string): Promise<{ page: Page; errors: string[] }> {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript({ content: `(() => { const look = () => {
    const found = document.querySelector(${JSON.stringify(shows)});
    if (found && found.getClientRects().length) globalThis.contentAt = performance.now();
    else requestAnimationFrame(look);
  }; look(); })()` });
  if (context.browser()?.browserType().name() === "chromium") {
    await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });
  }
  return { page, errors };
}

// In-page code is text here: these files are checked with the Worker's types.
const APP_IS_UP = `!document.querySelector("[data-first-screen]") && Boolean(document.querySelector("#account-actions")?.childElementCount)`;
const CONTENT_AT = `Math.max(globalThis.contentAt, performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0)`;
// Asked from outside: the page's CSP (rightly) refuses waitForFunction's eval.
async function until(page: Page, expression: string): Promise<void> {
  const deadline = performance.now() + WAIT_MS;
  while (performance.now() < deadline) {
    if (await page.evaluate<boolean>(expression).catch(() => false)) return;
    await page.waitForTimeout(100);
  }
  const shown = await page.evaluate<string>(`document.querySelector("main")?.innerText.slice(0, 300) ?? ""`).catch(() => "");
  throw new Error(`still waiting after ${WAIT_MS} ms for: ${expression}\nthe page shows: ${shown}`);
}
const appIsUp = (page: Page) => until(page, APP_IS_UP);

interface Visit { readonly content: number; readonly kbBefore: number; readonly requests: number; readonly paths: string; readonly statuses: [string, number][] }
async function visit(page: Page, path: string, quietMs: number): Promise<Visit> {
  const from = line.log.length;
  const start = performance.now();
  await page.goto(line.origin + path, { waitUntil: "commit" });
  await until(page, "globalThis.contentAt > 0");
  await appIsUp(page);
  await page.waitForTimeout(quietMs);
  const content = await page.evaluate<number>(CONTENT_AT);
  // A page sends its /api/vitals note only while it is being left, so one that
  // turns up during a visit is the page before saying goodbye, not this one.
  const seen = line.log.slice(from).filter((entry) => entry.path !== "/api/vitals");
  const before = seen.filter((entry) => entry.at <= start + content).reduce((sum, entry) => sum + entry.bytes, 0);
  return { content: Math.round(content), kbBefore: Math.round(before / 1024), requests: seen.length, paths: seen.map((entry) => entry.path).join("\n"), statuses: seen.map((entry) => [entry.path, entry.status]) };
}

function report(row: string): void {
  process.stdout.write(row + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, row + "\n");
}

// ---- pretend deploys -------------------------------------------------------

let liveCommit = "";
const mark = (source: string, commit: string) => `${source}\n;(globalThis.buildsRun ??= []).push("${commit}");\n`;

// Every answer as deploy `commit` would give it.
const deploy = (commit: string) => (path: string, answer: Answer): Answer => {
  const { pathname } = new URL(path, "https://forum.invalid");
  const type = String(answer.headers["content-type"] ?? "");
  if (answer.status !== 200) return answer;
  if (pathname.startsWith("/js/app-pack-")) {
    const pack = JSON.parse(gunzipSync(answer.body).toString()) as { files: Record<string, string> };
    const files = Object.fromEntries(Object.entries(pack.files).map(([name, text]) => [name, name.endsWith(".js") ? mark(text, commit) : text]));
    return { ...answer, body: gzipSync(JSON.stringify({ ...pack, commit, files })) };
  }
  if (pathname.startsWith("/js/") && pathname.endsWith(".js")) return { ...answer, body: Buffer.from(mark(answer.body.toString(), commit)) };
  if (type.includes("text/html")) return { ...answer, body: Buffer.from(answer.body.toString().replaceAll("@" + liveCommit, "@" + commit)) };
  if (pathname === "/api/version") return { ...answer, body: Buffer.from(answer.body.toString().replaceAll(liveCommit, commit)) };
  return answer;
};

const buildsRun = (page: Page) => page.evaluate<string[]>("[...new Set(globalThis.buildsRun)]");
const pageBuild = (page: Page) => page.evaluate<string>(`document.querySelector('meta[name="app-build"]').content.split("@")[1]`);

before(async () => {
  assert.ok(BASE_URL, "run this with `pnpm e2e:phone`");
  const [a, b] = [await Person.open("member_a", "member_a"), await Person.open("member_b", "member_b")];
  await a.goto("/");
  await b.goto("/");
  const write = async (index: number, path: string, body: object): Promise<number> => {
    const answer = await callAs(index % 2 ? a : b, "POST", path, body);
    assert.equal(answer.status, 201, `seeding ${path}: ${JSON.stringify(answer.data)}`);
    const data = answer.data as { id?: number; post?: { id?: number } };
    return Number(data.post?.id ?? data.id);
  };
  for (let index = 0; index < 12; index += 1) {
    longThread = thread;
    thread = await write(index, "/api/posts", { body: `thread number ${index}\n\n${FILLER}\n- one\n- **two**`, board: "general" });
  }
  for (let index = 0; index < 12; index += 1) await write(index, `/api/posts/${thread}/replies`, { body: `reply ${index} ${FILLER}` });
  for (let index = 0; index < LONG_THREAD_REPLIES; index += 1) await write(index, `/api/posts/${longThread}/replies`, { body: `reply ${index} ${FILLER}` });
  const saved = await callAs(a, "PUT", `/api/posts/${thread}/bookmark`, {});
  assert.ok(saved.status < 300, `saving a post: ${JSON.stringify(saved.data)}`);
  await a.close();
  await b.close();
  await closeBrowser();
  // By address: Node can't look up *.localhost names.
  const version = `http://127.0.0.1:${new URL(BASE_URL).port}/api/version`;
  liveCommit = String((await (await fetch(version)).json<{ commit?: unknown }>()).commit);
  assert.match(liveCommit, /^[0-9a-f]{7,}$/, "the forum must be stamped like a deploy");
  line = await startSlowLine(BASE_URL);
  tunnel = await startLineTunnel(line.port);
  blockedTunnel = await startLineTunnel(line.port, { cdn: false });
});

after(async () => {
  for (const browser of browsers) await browser.close();
  await tunnel?.stop();
  await blockedTunnel?.stop();
  await line?.stop();
});

for (const engine of (process.env.E2E_BROWSERS ?? "chromium").split(",")) {
  test(`${engine}: every page is fast on a slow phone`, async (t) => {
    const browser = await launch(engine);
    report(`\n| ${engine} | first visit | KB before content | requests | return visit | requests |\n| --- | --- | --- | --- | --- | --- |`);
    for (const target of TARGETS.filter(({ name }) => name.includes(process.env.E2E_PAGE ?? ""))) {
      await t.test(target.name, async () => {
        const context = await phone(browser, target.member);
        try {
          const { page, errors } = await openPage(context, target.shows);
          const cold = await visit(page, target.path(), QUIET_MS);
          const warm = await visit(page, target.path(), 1000);
          report(`| ${target.name} | ${cold.content} ms | ${cold.kbBefore} | ${cold.requests} | ${warm.content} ms | ${warm.requests} |`);
          assert.deepEqual(errors, []);
          const live = cold.statuses.filter(([path]) => path === "/api/live");
          assert.deepEqual(live, [["/api/live", 101]], "the live connection opens once, on the first try");
          assert.ok(cold.content <= COLD_CONTENT_MS, `first visit took ${cold.content} ms, limit ${COLD_CONTENT_MS}`);
          assert.ok(cold.kbBefore <= KB_BEFORE_CONTENT, `${cold.kbBefore} KB before content, limit ${KB_BEFORE_CONTENT}`);
          const limit = target.requests ?? (target.member ? COLD_REQUESTS.member : COLD_REQUESTS.guest);
          assert.ok(cold.requests <= limit, `${cold.requests} requests on a first visit, limit ${limit}:\n${cold.paths}`);
          assert.ok(warm.content <= WARM_CONTENT_MS, `return visit took ${warm.content} ms, limit ${WARM_CONTENT_MS}`);
        } finally {
          await context.close();
        }
      });
    }
  });

  test(`${engine}: coming back while the offline copy is still downloading is fast too`, async () => {
    const browser = await launch(engine);
    const context = await phone(browser);
    try {
      const { page, errors } = await openPage(context, POST);
      const from = line.log.length;
      await page.goto(line.origin + "/", { waitUntil: "commit" });
      await appIsUp(page);
      const deadline = performance.now() + WAIT_MS;
      // The line notes a file when it starts to send it.
      while (!line.log.slice(from).some((entry) => entry.path.startsWith("/js/app-pack-rest.bin")) && performance.now() < deadline) await page.waitForTimeout(50);
      const back = await visit(page, `/posts/${thread}`, 1000);
      report(`\n${engine}: back during the offline download: ${back.content} ms`);
      assert.deepEqual(errors, []);
      assert.ok(back.content <= WARM_CONTENT_MS, `took ${back.content} ms, limit ${WARM_CONTENT_MS}`);
    } finally {
      await context.close();
    }
  });

  test(`${engine}: with jsDelivr blocked the forum still starts, or says what is wrong`, async () => {
    const browser = await launch(engine, { cdn: false });
    // The Worker's own copy route asks the real jsDelivr (tests/cdn-copy.test.ts
    // covers it); here its answer comes from the vendor cache.
    line.rewrite = (path, answer) => (path.startsWith("/cdn-copy/") ? fromCdn(path.slice("/cdn-copy".length)) : answer);
    const context = await phone(browser);
    const bare = await browser.newContext({ ignoreHTTPSErrors: engine === "firefox", serviceWorkers: "block" });
    try {
      const { page, errors } = await openPage(context, POST);
      await page.goto(line.origin + "/", { waitUntil: "commit" });
      const blocked = await page.evaluate<boolean>(`fetch("https://cdn.jsdelivr.net/npm/nanoevents@10.0.0/index.js").then(() => false, () => true)`);
      assert.equal(blocked, true, "jsDelivr must be out of reach here");
      await appIsUp(page);
      assert.deepEqual(errors, []);
      assert.equal(await page.locator("#boot-notice").isVisible(), false);

      // No service worker to help (some private windows): a plain message.
      const plain = await bare.newPage();
      await plain.goto(line.origin + "/", { waitUntil: "commit" });
      await until(plain, `document.querySelector("#boot-notice")?.hidden === false`);
      assert.equal(await plain.locator("#boot-notice strong").innerText(), "cdn.jsdelivr.net", "it names what is blocked");
    } finally {
      line.rewrite = null;
      await context.close();
      await bare.close();
    }
  });

  test(`${engine}: a deploy never mixes old and new modules`, async () => {
    const browser = await launch(engine);
    const context = await phone(browser);
    try {
      const { page, errors } = await openPage(context, POST);
      line.rewrite = deploy("aaaa111");
      await page.goto(line.origin + "/", { waitUntil: "commit" });
      await appIsUp(page);
      assert.deepEqual(await buildsRun(page), ["aaaa111"]);

      // Deployed while the tab is open, before its whole build is stored: a
      // module it still lacks is refused, never taken from the new build.
      line.rewrite = deploy("bbbb222");
      const refused = await page.evaluate<boolean>(`import("/js/routes/pages.js").then(() => false, () => true)`);
      assert.deepEqual(await buildsRun(page), ["aaaa111"], "an open tab stays on its build");
      assert.equal(refused, true);

      await page.reload({ waitUntil: "commit" });
      await appIsUp(page);
      assert.equal(await pageBuild(page), "bbbb222");
      assert.deepEqual(await buildsRun(page), ["bbbb222"], "a reload is all new");

      // Deployed between the page's HTML and its modules.
      line.rewrite = (path, answer) => {
        const html = String(answer.headers["content-type"] ?? "").includes("text/html");
        if (html) line.rewrite = deploy("dddd444");
        return deploy("cccc333")(path, answer);
      };
      await page.reload({ waitUntil: "commit" });
      await appIsUp(page);
      const mixed = await buildsRun(page);
      assert.equal(mixed.length, 1, `modules of ${mixed.join(" and ")} ran in one page`);
      assert.deepEqual(errors, []);
    } finally {
      line.rewrite = null;
      await context.close();
    }
  });
}
