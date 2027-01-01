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

// Browser side of the check: one Chromium per test file, one context per
// person, and an oracle that every step runs through. A person is "clean"
// when no request failed that the step didn't expect (any 5xx, any 4xx on
// /api/), the page threw nothing, the console logged no error and the
// forum's own error line (#error-message) is empty. A false "your post
// didn't go up" after a post that went up fails here even when the test
// forgot to look for it.
//
// Nothing leaves the machine: requests to jsDelivr are answered from the
// pinned, hash-checked copies in libraries.js and every
// other outside request is refused and counted as a problem. Same bytes
// every run, no network, no live site.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { saveTouched, watchTouches } from "./coverage.js";
import { libraryFile } from "./libraries.js";
import { changeRows } from "./rows.js";
import { ROOT } from "./server.js";

export const BASE_URL = process.env.E2E_BASE_URL ?? "";
export const ADMIN_URL = process.env.E2E_ADMIN_URL ?? "";
export const SETUP_SECRET = process.env.E2E_SETUP_SECRET ?? "";
export const PASSWORD = "correct horse battery staple 42";
// Each wait is bounded; a step that needs longer is a fault, not a flake.
export const STEP_MS = 10_000;
// Every request answered up to this much late, at random, on pages three times
// slower (scripts/e2e.js): finds checks that look before the page is done.
const LATE_MS = Number(process.env.E2E_LATE_MS ?? 0);

async function makeLate(context, page) {
  await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: 3 });
  // What a spec plays itself comes late as well: first its note of what was asked, then the answer.
  const late = () => delay(Math.random() * LATE_MS);
  const route = page.route.bind(page);
  page.route = (url, handler, options) => route(url, async (asked, request) => {
    const fulfill = asked.fulfill.bind(asked);
    asked.fulfill = async (answer) => {
      await late();
      return fulfill(answer);
    };
    await late();
    return handler(asked, request);
  }, options);
}

const TYPES = {
  js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", wasm: "application/wasm",
};

// Everything that isn't this machine goes to a proxy that doesn't exist. The
// route filter in Person.open only sees a request's first address, so a
// redirect to the live site would slip past it; it can't slip past this.
const LOCAL_ONLY = { server: "http://127.0.0.1:9", bypass: "localhost,*.localhost,127.0.0.1" };
const isLocal = (url) => /^(localhost|127\.0\.0\.1|.+\.localhost)$/.test(new URL(url).hostname);

// Playwright turns the browser's own cache off once requests are routed, and
// then every page asks for every script again: four in five requests, and the
// forum busy with nothing else. So these are fetched once per test file and
// remembered, like a browser would. Same list as run_worker_first in
// wrangler.toml: plain files, the same for everybody. Only good answers are kept.
const PLAIN_FILE = /^\/(?:(?:js|icons|fonts|img|locales)\/|(?:styles|responsive|fun)\.css$)/;
const plainFiles = new Map();
async function getPlainFile(url) {
  // 127.0.0.1, because Node can't look up forum.localhost everywhere.
  const response = await fetch(`http://127.0.0.1:${url.port}${url.pathname}${url.search}`);
  const headers = Object.fromEntries(response.headers);
  // fetch() already unpacked the body.
  delete headers["content-encoding"];
  delete headers["content-length"];
  return { status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) };
}
async function plainFile(request) {
  const url = new URL(request.url());
  if (request.method() !== "GET" || request.headers().range || !PLAIN_FILE.test(url.pathname)) return null;
  const kept = plainFiles.get(url.href) ?? getPlainFile(url);
  plainFiles.set(url.href, kept);
  const file = await kept.catch(() => null);
  if (file?.status === 200) return file;
  plainFiles.delete(url.href);
  return null;
}

let browser = null;
const unsaved = new Set();
export async function getBrowser() {
  browser ??= await chromium.launch({ proxy: LOCAL_ONLY, ...(process.env.E2E_EXECUTABLE ? { executablePath: process.env.E2E_EXECUTABLE } : {}) });
  return browser;
}
export async function closeBrowser() {
  // Specs that never close their people still count what those people did.
  try {
    for (const save of unsaved) save();
  } finally {
    unsaved.clear();
    await browser?.close();
    browser = null;
  }
}

// Where the world step keeps each person's signed-in browser state.
export function stateFile(who) {
  const dir = process.env.E2E_STATE_DIR ?? "";
  assert.ok(dir, "E2E_STATE_DIR is not set: run the check with `pnpm e2e`");
  return join(dir, `${who}.json`);
}

// One write's answer, read before the page could move on.

// maybe: may come any number of times, or never.

// Another spec may delete a post or turn a picture down while this page is
// still fetching it. Then a 404 is right. It's a fault only when the forum's
// own records say the picture is up: approved, on a post anybody may read.
const PICTURES = [
  [/^\/api\/attachments\/([^/]+)$/, `WITH RECURSIVE above(id, parent_id, visibility) AS (
      SELECT p.id, p.parent_id, p.visibility FROM attachments a JOIN posts p ON p.id = a.post_id WHERE a.id = ? AND a.status = 'approved'
      UNION ALL SELECT p.id, p.parent_id, p.visibility FROM posts p JOIN above ON p.id = above.parent_id)
    SELECT 1 WHERE EXISTS (SELECT 1 FROM above) AND NOT EXISTS (SELECT 1 FROM above WHERE visibility <> 'public')`],
  [/^\/api\/avatars\/(\d+)$/, "SELECT 1 FROM users WHERE id = ? AND avatar_mime IS NOT NULL"],
  [/^\/api\/emoji\/i\/(\d+)$/, "SELECT 1 FROM community_emoji WHERE id = ? AND status IN ('approved', 'pending')"],
];
async function shouldBeUp(path) {
  const [pattern, sql] = PICTURES.find(([wanted]) => wanted.test(path));
  const [{ rows }] = await changeRows([sql, pattern.exec(path)[1]]);
  return rows.length > 0;
}

export class Person {
  name;
  context;
  page;
  problems = [];
  touched = [];
  closed = false;
  allowed = [];
  lostPictures = [];
  // What the page has asked for and not got yet.
  open = new Set();

  constructor(name, context, page) {
    this.name = name;
    this.context = context;
    this.page = page;
  }

  // Opens a fresh browser profile. With a name from the world step
  // (owner, member_a, ...), it starts signed in as that person.
  static async open(name, signedInAs, device = {}) {
    assert.ok(BASE_URL, "E2E_BASE_URL is not set: run the check with `pnpm e2e`");
    const storageState = signedInAs ? stateFile(signedInAs) : undefined;
    const launched = await getBrowser();
    // Headless Chromium says so in its user agent, and the forum then treats a
    // signed-out visitor as a crawler (api/core/crawler-budget.js): a copy of
    // the feed up to 60 s old. People don't get that, so say what people say.
    const userAgent = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${launched.version().split(".")[0]}.0.0.0 Safari/537.36`;
    const context = await launched.newContext({ userAgent, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", ...device, ...(storageState ? { storageState } : {}) });
    context.setDefaultTimeout(STEP_MS);
    const page = await context.newPage();
    if (LATE_MS > 0) await makeLate(context, page);
    const person = new Person(name, context, page);
    unsaved.add(person.save);
    await watchTouches(context, page, (key) => { person.touched.push(key); });
    await context.route(() => true, async (route) => {
      const url = route.request().url();
      if (LATE_MS > 0) await delay(Math.random() * LATE_MS);
      if (url.startsWith(BASE_URL) || (ADMIN_URL && url.startsWith(ADMIN_URL)) || url.startsWith("data:") || url.startsWith("blob:")) {
        const file = await plainFile(route.request());
        return file ? route.fulfill(file) : route.fallback();
      }
      const file = libraryFile(url);
      if (file && existsSync(file)) {
        const ext = url.split("?")[0].split(".").pop();
        return route.fulfill({
          status: 200, body: readFileSync(file),
          headers: { "content-type": TYPES[ext] ?? "application/octet-stream", "access-control-allow-origin": "*" },
        });
      }
      person.problems.push(`outside request refused: ${url}`);
      return route.abort("blockedbyclient");
    });
    page.on("requestfinished", (request) => person.open.delete(request));
    page.on("requestfailed", (request) => person.open.delete(request));
    page.on("request", (request) => {
      person.open.add(request);
      if (request.redirectedFrom() && !isLocal(request.url())) person.problems.push(`redirected outside: ${request.url()}`);
    });
    page.on("dialog", (dialog) => { void dialog.accept(); });
    page.on("pageerror", (error) => person.problems.push(`page error: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const text = message.text();
      // The browser logs every failed request too; those are judged by status below.
      if (/^Failed to load resource/.test(text)) return;
      person.problems.push(`console error: ${text.slice(0, 300)}`);
    });
    page.on("response", (response) => person.judge(response));
    return person;
  }

  judge(response) {
    const url = new URL(response.url());
    const status = response.status();
    const method = response.request().method();
    const isApi = url.pathname.startsWith("/api/");
    if (status < 400 || (!isApi && status < 500)) return;
    const index = this.allowed.findIndex((rule) =>
      rule.status === status && rule.path.test(url.pathname) && (!rule.method || rule.method === method));
    if (index >= 0) {
      if (!this.allowed[index]?.maybe) this.allowed.splice(index, 1);
      return;
    }
    if (status === 404 && response.request().resourceType() === "image" && PICTURES.some(([wanted]) => wanted.test(url.pathname))) {
      this.lostPictures.push(url.pathname);
      return;
    }
    this.problems.push(`${method} ${url.pathname} answered ${status}`);
  }

  // The next matching answer is expected (say a 403 a member must get).
  allow(rule) {
    this.allowed.push(rule);
  }

  async goto(path) {
    await this.page.goto(BASE_URL + path, { waitUntil: "domcontentloaded" });
    await this.settle();
  }

  // Waits for the network to go quiet (bounded) so judged answers are in.
  async settle() {
    await this.page.waitForLoadState("networkidle", { timeout: STEP_MS }).catch(() => {
      const waiting = [...this.open].map((request) => `${request.method()} ${request.url().slice(0, 200)}`);
      this.problems.push(`page still busy after ${STEP_MS} ms at ${this.page.url()}, waiting for: ${waiting.join(", ") || "nothing"}`);
    });
    await this.checkHidden();
  }

  // Anything marked hidden has to be gone from the screen. A CSS display rule
  // beats the browser's own [hidden] rule, and then it quietly stays there.
  // The emoji credit shows on purpose (public/fonts/twemoji/twemoji.css).
  // A page that moves on while it is being read gets read again once it's there.
  // A menu that opens between being found and being measured isn't hidden any more.
  async checkHidden(looksLeft = 3) {
    if (this.page.isClosed()) return;
    const shown = await this.page.locator('[hidden]:not([hidden="until-found"], [data-emoji-credit])').evaluateAll((elements) =>
      elements.filter((element) => element.hasAttribute("hidden") && element.getClientRects().length > 0)
        .map((element) => element.cloneNode(false).outerHTML.slice(0, 160)))
      .catch((error) => {
        if (looksLeft > 1 && String(error).includes("Execution context was destroyed")) return null;
        throw error;
      });
    if (!shown) {
      await this.page.waitForLoadState("networkidle", { timeout: STEP_MS });
      return this.checkHidden(looksLeft - 1);
    }
    for (const element of new Set(shown)) this.problems.push(`${element} is marked hidden but still shows at ${this.page.url()}`);
  }

  // Runs one step and waits for the write it sends; returns that answer.
  async write(method, path, step) {
    const [response] = await Promise.all([
      this.page.waitForResponse((r) => r.request().method() === method && path.test(new URL(r.url()).pathname), { timeout: STEP_MS }),
      step(),
    ]);
    // Read the body now: a page that navigates after the write drops it.
    const text = await response.text().catch(() => "");
    await this.settle();
    return { status: response.status(), ok: response.ok(), text, json: () => JSON.parse(text) };
  }

  async errorLine() {
    return (await this.page.locator("#error-message").textContent().catch(() => ""))?.trim() ?? "";
  }

  async statusLine() {
    return (await this.page.locator("#status-message").textContent().catch(() => ""))?.trim() ?? "";
  }

  // The oracle. Call after every action.
  async expectClean(step) {
    await this.checkHidden();
    const line = await this.errorLine();
    for (const path of new Set(this.lostPictures.splice(0))) if (await shouldBeUp(path)) this.problems.push(`GET ${path} answered 404, and the picture is up`);
    const problems = [...this.problems, ...(line ? [`error shown to ${this.name}: "${line}"`] : [])];
    this.problems.length = 0;
    const leftover = this.allowed.filter((rule) => !rule.maybe).map((rule) => `expected ${rule.method ?? ""} ${rule.path} ${rule.status} never came`);
    this.allowed = [];
    assert.deepEqual([...problems, ...leftover], [], `${this.name}, ${step}`);
  }

  async saveState(who) {
    const state = await this.context.storageState();
    // The browser trusts its remembered emoji list for five minutes. Someone
    // opened from this file later should ask the forum for today's list.
    const origins = state.origins.map((origin) => ({ ...origin, localStorage: origin.localStorage.filter(({ name }) => name !== "community-emoji.v1") }));
    writeFileSync(stateFile(who), JSON.stringify({ ...state, origins }));
  }

  // Screenshot + page text for a failed step, in .e2e-out/ (git-ignored).
  async snapshot(label) {
    const dir = join(ROOT, ".e2e-out");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${this.name}-${label}`.replace(/[^a-z0-9_-]+/gi, "-"));
    await this.page.screenshot({ path: `${file}.png`, fullPage: true }).catch(() => undefined);
    writeFileSync(`${file}.txt`, `${this.page.url()}\n\n${await this.page.locator("body").innerText().catch(() => "")}`);
    writeFileSync(`${file}.html`, await this.page.content().catch(() => ""));
  }

  // Runs a test body as this person, saving a snapshot if it fails.
  async run(label, body) {
    try {
      await body();
    } catch (error) {
      await this.snapshot(label);
      throw error;
    } finally {
      await this.close();
    }
  }

  save = () => { saveTouched(this.touched); };

  async close() {
    if (this.closed) return;
    this.closed = true;
    this.save();
    unsaved.delete(this.save);
    await this.context.close();
  }
}
