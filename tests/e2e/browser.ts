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
// pinned, hash-checked vendor cache (scripts/vendor-fetch.ts) and every
// other outside request is refused and counted as a problem. Same bytes
// every run, no network, no live site.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page, type Response } from "playwright";
import { VENDOR_PINS } from "../../src/client/vendor-cdn.ts";
import { saveTouched, writeSentFrom } from "./coverage.ts";
import { ROOT } from "./server.ts";

export const BASE_URL = process.env.E2E_BASE_URL ?? "";
export const ADMIN_URL = process.env.E2E_ADMIN_URL ?? "";
export const SETUP_SECRET = process.env.E2E_SETUP_SECRET ?? "";
export const PASSWORD = "correct horse battery staple 42";
// Each wait is bounded; a step that needs longer is a fault, not a flake.
export const STEP_MS = 10_000;

const CDN = "https://cdn.jsdelivr.net/npm/";
const VENDOR_DIR = join(ROOT, "public", "js", "vendor");
const cdnFiles = new Map<string, string>(
  (VENDOR_PINS as readonly (readonly string[])[]).map(([file, spec]) => [CDN + spec, join(VENDOR_DIR, file as string)]),
);
const TYPES: Record<string, string> = {
  js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", wasm: "application/wasm",
};

// Everything that isn't this machine goes to a proxy that doesn't exist. The
// route filter in Person.open only sees a request's first address, so a
// redirect to the live site would slip past it; it can't slip past this.
const LOCAL_ONLY = { server: "http://127.0.0.1:9", bypass: "localhost,*.localhost,127.0.0.1" };
const isLocal = (url: string): boolean => /^(localhost|127\.0\.0\.1|.+\.localhost)$/.test(new URL(url).hostname);

let browser: Browser | null = null;
const unsaved = new Set<() => void>();
export async function getBrowser(): Promise<Browser> {
  browser ??= await chromium.launch({ proxy: LOCAL_ONLY });
  return browser;
}
export async function closeBrowser(): Promise<void> {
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
export function stateFile(who: string): string {
  const dir = process.env.E2E_STATE_DIR ?? "";
  assert.ok(dir, "E2E_STATE_DIR is not set: run the check with `pnpm e2e`");
  return join(dir, `${who}.json`);
}

// One write's answer, read before the page could move on.
export interface Answer { status: number; ok: boolean; text: string; json(): unknown }

// maybe: may come any number of times, or never.
export interface Expected { method?: string; path: RegExp; status: number; maybe?: boolean }

export class Person {
  readonly name: string;
  readonly context: BrowserContext;
  readonly page: Page;
  readonly problems: string[] = [];
  private readonly touched: string[] = [];
  private closed = false;
  private allowed: Expected[] = [];

  private constructor(name: string, context: BrowserContext, page: Page) {
    this.name = name;
    this.context = context;
    this.page = page;
  }

  // Opens a fresh browser profile. With a name from the world step
  // (owner, member_a, ...), it starts signed in as that person.
  static async open(name: string, signedInAs?: string): Promise<Person> {
    assert.ok(BASE_URL, "E2E_BASE_URL is not set: run the check with `pnpm e2e`");
    const storageState = signedInAs ? stateFile(signedInAs) : undefined;
    const launched = await getBrowser();
    // Headless Chromium says so in its user agent, and the forum then treats a
    // signed-out visitor as a crawler (api/core/crawler-budget.ts): a copy of
    // the feed up to 60 s old. People don't get that, so say what people say.
    const userAgent = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${launched.version().split(".")[0]}.0.0.0 Safari/537.36`;
    const context = await launched.newContext({ userAgent, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", ...(storageState ? { storageState } : {}) });
    context.setDefaultTimeout(STEP_MS);
    const page = await context.newPage();
    const person = new Person(name, context, page);
    unsaved.add(person.save);
    // What this person clicks and submits (tests/e2e/coverage.ts).
    await context.exposeBinding("e2eTouched", (_source, key: string) => { person.touched.push(key); });
    await context.addInitScript(() => {
      const note = (key: string) => (globalThis as unknown as { e2eTouched(key: string): void }).e2eTouched(key);
      const doc = (globalThis as unknown as { document: { addEventListener(type: string, listener: (event: { target: TouchTarget | null }) => void, capture: boolean): void } }).document;
      interface TouchTarget { closest?(selector: string): { getAttribute(name: string): string | null } | null }
      doc.addEventListener("click", ({ target }) => {
        const name = target?.closest?.("button[data-action]")?.getAttribute("data-action");
        if (name) note(`action ${name}`);
      }, true);
      doc.addEventListener("submit", ({ target }) => {
        const name = target?.closest?.("form[data-form]")?.getAttribute("data-form");
        if (name) note(`form ${name}`);
      }, true);
    });
    // Which line of the client sent each write: Chromium keeps the call stack
    // behind every request, across awaits once the debugger agent is on.
    const devtools = await context.newCDPSession(page);
    devtools.on("Network.requestWillBeSent", ({ request, initiator }) => {
      const site = writeSentFrom(request.method, initiator.stack);
      if (site) person.touched.push(site);
    });
    await devtools.send("Network.enable");
    await devtools.send("Debugger.enable");
    await devtools.send("Debugger.setAsyncCallStackDepth", { maxDepth: 16 });
    await context.route(() => true, async (route) => {
      const url = route.request().url();
      if (url.startsWith(BASE_URL) || (ADMIN_URL && url.startsWith(ADMIN_URL)) || url.startsWith("data:") || url.startsWith("blob:")) {
        return route.fallback();
      }
      const file = cdnFiles.get(url.split("?")[0] as string);
      if (file && existsSync(file)) {
        const ext = file.split(".").pop() ?? "";
        return route.fulfill({
          status: 200, body: readFileSync(file),
          headers: { "content-type": TYPES[ext] ?? "application/octet-stream", "access-control-allow-origin": "*" },
        });
      }
      person.problems.push(`outside request refused: ${url}`);
      return route.abort("blockedbyclient");
    });
    page.on("request", (request) => {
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

  private judge(response: Response): void {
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
    this.problems.push(`${method} ${url.pathname} answered ${status}`);
  }

  // The next matching answer is expected (say a 403 a member must get).
  allow(rule: Expected): void {
    this.allowed.push(rule);
  }

  async goto(path: string): Promise<void> {
    await this.page.goto(BASE_URL + path, { waitUntil: "domcontentloaded" });
    await this.settle();
  }

  // Waits for the network to go quiet (bounded) so judged answers are in.
  async settle(): Promise<void> {
    await this.page.waitForLoadState("networkidle", { timeout: STEP_MS }).catch(() => {
      this.problems.push(`page still busy after ${STEP_MS} ms at ${this.page.url()}`);
    });
    await this.checkHidden();
  }

  // Anything marked hidden has to be gone from the screen. A CSS display rule
  // beats the browser's own [hidden] rule, and then it quietly stays there.
  // The emoji credit shows on purpose (public/fonts/twemoji/twemoji.css).
  // A page that moves on while it is being read gets read again once it's there.
  private async checkHidden(looksLeft = 3): Promise<void> {
    if (this.page.isClosed()) return;
    const shown = await this.page.locator('[hidden]:not([hidden="until-found"], [data-emoji-credit])').evaluateAll((elements) =>
      elements.filter((element) => (element as unknown as { getClientRects(): { length: number } }).getClientRects().length > 0)
        .map((element) => (element as unknown as { cloneNode(deep: boolean): { outerHTML: string } }).cloneNode(false).outerHTML.slice(0, 160)))
      .catch((error: unknown) => {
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
  async write(method: string, path: RegExp, step: () => Promise<unknown>): Promise<Answer> {
    const [response] = await Promise.all([
      this.page.waitForResponse((r) => r.request().method() === method && path.test(new URL(r.url()).pathname), { timeout: STEP_MS }),
      step(),
    ]);
    // Read the body now: a page that navigates after the write drops it.
    const text = await response.text().catch(() => "");
    await this.settle();
    return { status: response.status(), ok: response.ok(), text, json: () => JSON.parse(text) as unknown };
  }

  async errorLine(): Promise<string> {
    return (await this.page.locator("#error-message").textContent().catch(() => ""))?.trim() ?? "";
  }

  async statusLine(): Promise<string> {
    return (await this.page.locator("#status-message").textContent().catch(() => ""))?.trim() ?? "";
  }

  // The oracle. Call after every action.
  async expectClean(step: string): Promise<void> {
    await this.checkHidden();
    const line = await this.errorLine();
    const problems = [...this.problems, ...(line ? [`error shown to ${this.name}: "${line}"`] : [])];
    this.problems.length = 0;
    const leftover = this.allowed.filter((rule) => !rule.maybe).map((rule) => `expected ${rule.method ?? ""} ${rule.path} ${rule.status} never came`);
    this.allowed = [];
    assert.deepEqual([...problems, ...leftover], [], `${this.name}, ${step}`);
  }

  async saveState(who: string): Promise<void> {
    const state = await this.context.storageState();
    // The browser trusts its remembered emoji list for five minutes. Someone
    // opened from this file later should ask the forum for today's list.
    const origins = state.origins.map((origin) => ({ ...origin, localStorage: origin.localStorage.filter(({ name }) => name !== "community-emoji.v1") }));
    writeFileSync(stateFile(who), JSON.stringify({ ...state, origins }));
  }

  // Screenshot + page text for a failed step, in .e2e-out/ (git-ignored).
  async snapshot(label: string): Promise<void> {
    const dir = join(ROOT, ".e2e-out");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${this.name}-${label}`.replace(/[^a-z0-9_-]+/gi, "-"));
    await this.page.screenshot({ path: `${file}.png`, fullPage: true }).catch(() => undefined);
    writeFileSync(`${file}.txt`, `${this.page.url()}\n\n${await this.page.locator("body").innerText().catch(() => "")}`);
    writeFileSync(`${file}.html`, await this.page.content().catch(() => ""));
  }

  // Runs a test body as this person, saving a snapshot if it fails.
  async run(label: string, body: () => Promise<void>): Promise<void> {
    try {
      await body();
    } catch (error) {
      await this.snapshot(label);
      throw error;
    } finally {
      await this.close();
    }
  }

  private readonly save = (): void => { saveTouched(this.touched); };

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.save();
    unsaved.delete(this.save);
    await this.context.close();
  }
}
