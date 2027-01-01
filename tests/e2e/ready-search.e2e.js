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

/* global document */
// The search that runs in the reader's browser, on a real self-hosted forum
// that makes its own ready files: the Worker never hears what a guest looks for.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { startForum } from "../../deploy/host/server.js";
import { SqliteD1 } from "../../deploy/host/sqlite-d1.js";
import { BROWSER_NAME, OVER_THE_LIMIT, openReadyServer } from "./ready-kit.js";
import { ROOT } from "./server.js";
import { BASE_URL, PASSWORD, closeBrowser, openBrowser, signUp, visitor } from "./visitor.js";

const PEOPLE = { userAgent: BROWSER_NAME, locale: "en-US" };
const SETUP_SECRET = "made-up-for-this-check-only-0123456789";
const PEBBLES = 45; // three pages of results
// The publisher rests 35 s after setup switches modules off, and then the last
// pages wait 30 s for company (api/ready/publisher.js). So a minute isn't enough.
const PATIENCE_MS = 120_000;
// The browser asks for these by itself.
const NOT_THE_PAGES = /^GET \/(?:manifest\.webmanifest|sw\.js|cdn-copy\/)/;
const BUSY = "search isn't working right now";

const data = mkdtempSync(join(tmpdir(), "forum-search-"));
let site;
let forum;
let ann;
let bob;
let lighthouse;
let reply;

const results = (page) => page.locator(".full-search-result");
const asked = () => site.count().filter((one) => !NOT_THE_PAGES.test(one));
const hasFile = async (path) => (await forum.readyTarget.answer(new Request(site.baseUrl + path, { method: "HEAD" }))) !== null;
const manifest = async () => (await forum.readyTarget.answer(new Request(`${site.baseUrl}/ready/search/index.json`)))?.text();

async function until(what, isTrue) {
  const end = Date.now() + PATIENCE_MS;
  while (Date.now() < end) {
    if (await isTrue()) return;
    await new Promise((done) => { setTimeout(done, 100); });
  }
  assert.fail(`waited two minutes for ${what}`);
}

/** Search files that say something else than now, once the publisher has nothing left to do. */
async function published(change) {
  const old = await manifest();
  await change();
  let last = null;
  let since = Date.now();
  await until("the new search files", async () => {
    const now = await manifest();
    if (now !== last) [last, since] = [now, Date.now()];
    return now && now !== old && Date.now() - since > 3000;
  });
}

async function begin(page, path) {
  await page.goto(BASE_URL + path);
  await page.waitForFunction(() => document.querySelector("#version-tag")?.textContent);
  await page.waitForLoadState("networkidle");
}

async function typeIn(page, words) {
  await page.fill("#search-query", words);
  await page.press("#search-query", "Enter");
  await page.waitForURL((url) => url.searchParams.get("q") === words);
}

/** Changes the database from outside: [[sql, ...values]]. */
async function rows(statements) {
  const database = new SqliteD1(join(data, "forum.sqlite"));
  await database.batch(statements.map(([sql, ...values]) => database.prepare(sql).bind(...values)));
  database.close();
}

const leave = async (page) => {
  await page.goto("about:blank");
  await page.waitForTimeout(500);
};

before(async () => {
  site = await openReadyServer({ hasFile });
  writeFileSync(join(data, "forum.env"), `CAPTCHA=off\nPORT=0\nREADY_PAGES=on\nSITE_ORIGIN=${site.baseUrl}\n`);
  writeFileSync(join(data, "secrets.env"), `PASSWORD_PEPPER=${randomBytes(32).toString("hex")}\nSETUP_SECRET=${SETUP_SECRET}\n`);
  Object.assign(process.env, { FORUM_DATA: data, PORT: "0" });
  forum = await startForum(ROOT);
  site.leadTo(forum.url);
  await openBrowser({ baseUrl: site.baseUrl, setupSecret: SETUP_SECRET });
  const owner = await visitor(PEOPLE);
  await owner.expectStatus(201, "POST", "/api/setup", { username: "e2eowner", password: PASSWORD, setupKey: SETUP_SECRET });
  [ann, bob] = [await visitor(PEOPLE), await visitor(PEOPLE)];
  await signUp(ann, "annsearch");
  await signUp(bob, "bobsearch");
  const { id: annId } = await ann.get("/api/users/annsearch");
  const now = Math.floor(Date.now() / 1000);
  await rows(Array.from({ length: PEBBLES }, (_, n) => ["INSERT INTO posts (author_id, body, board, visibility, created_at, last_activity_at) VALUES (?, ?, 'general', 'public', ?, ?)",
    annId, `pebble number ${n + 1}`, now - n * 60, now - n * 60]));
  await published(async () => {
    lighthouse = (await ann.expectStatus(201, "POST", "/api/posts", { body: "The lighthouse keeper\n\npaints a <b>butterfly</b> every Sunday", board: "help" })).id;
    reply = (await bob.expectStatus(201, "POST", `/api/posts/${lighthouse}/replies`, { body: "mine only paints walruses" })).id;
  });
  await owner.close();
  // An ordinary page, so their browsers know they're members.
  for (const { page } of [ann, bob]) {
    await begin(page, "/notifications");
    await leave(page);
  }
});
after(async () => {
  await closeBrowser();
  await site?.close();
  await forum?.close();
  rmSync(data, { recursive: true, force: true });
});

test("a guest searches from the header, with a typo and all, and the Worker hears nothing", async () => {
  const { page, close } = await visitor(PEOPLE);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  site.count();
  await begin(page, "/");
  const list = page.waitForRequest(/\/ready\/search\/index\.json$/);
  await page.focus("#search-query"); // about to type, so the files can come already
  await list;
  await typeIn(page, "lighthose buterfly");
  await results(page).first().waitFor();
  assert.equal(new URL(page.url()).pathname, "/search");
  const hit = results(page).first();
  assert.deepEqual(await hit.locator("mark").allTextContents(), ["lighthouse", "butterfly"]);
  assert.match(await hit.textContent(), /help.*annsearch.*20\d\d/s);
  assert.equal(await hit.locator(".full-search-title").getAttribute("href"), `/posts/${lighthouse}`);
  assert.equal(await page.getByText("all of these words").count(), 0);
  // An address with other words in it, opened directly.
  await begin(page, "/search?q=walruses");
  await results(page).first().locator(".full-search-title").click();
  await page.waitForURL(`${BASE_URL}/posts/${lighthouse}#reply-${reply}`);
  await page.locator(`#reply-${reply}.reply-target`).waitFor();
  await begin(page, "/search?q=zzqxv");
  await page.locator("#main-content .empty-state").waitFor();
  assert.deepEqual(asked(), []);
  assert.deepEqual(problems, []);
  await close();
});

test("show more, and newest first", async () => {
  const { page, close } = await visitor(PEOPLE);
  site.count();
  await begin(page, "/search?q=pebble");
  await results(page).nth(19).waitFor();
  assert.equal(await results(page).count(), 20);
  await page.getByRole("button", { name: "show more" }).click();
  await results(page).nth(39).waitFor();
  await page.getByRole("button", { name: "show more" }).click();
  await results(page).nth(PEBBLES - 1).waitFor();
  assert.equal(await page.getByRole("button", { name: "show more" }).count(), 0);
  const titles = await page.locator(".full-search-title").allTextContents();
  assert.equal(new Set(titles).size, PEBBLES, "nothing twice");
  await page.locator(".search-filter", { hasText: "newest" }).click();
  await page.locator('.search-filter[aria-current="page"]', { hasText: "newest" }).waitFor();
  await results(page).nth(19).waitFor();
  assert.deepEqual((await page.locator(".full-search-title").allTextContents()).slice(0, 3), ["pebble number 1", "pebble number 2", "pebble number 3"]);
  assert.deepEqual(asked(), []);
  await close();
});

test("a post that was hidden is gone from the results", async () => {
  const { page, close } = await visitor(PEOPLE);
  await begin(page, "/search?q=walruses");
  await results(page).first().waitFor();
  const began = Date.now();
  // What every way of hiding writes; any write makes the publisher look.
  await rows([["UPDATE posts SET visibility = 'hidden' WHERE id = ?", reply]]);
  await ann.page.goto(`${BASE_URL}/api/version`);
  await ann.expectStatus(200, "PUT", `/api/posts/${lighthouse}/bookmark`);
  await until("the reply to go", async () => {
    await begin(page, "/search?q=walruses");
    return await results(page).count() === 0;
  });
  assert.ok(Date.now() - began < PATIENCE_MS);
  await page.locator("#main-content .empty-state").waitFor();
  await leave(ann.page);
  await close();
});

test("without search files a guest gets the forum's own search, or hears that there's none", async () => {
  const { page, close } = await visitor(PEOPLE);
  await page.route("**/ready/search/**", (route) => route.fulfill({ status: 404 }));
  site.count();
  await begin(page, "/search?q=lighthouse");
  await page.locator(`.post-list a[href="/posts/${lighthouse}"]`).first().waitFor();
  assert.ok(asked().some((one) => one.startsWith("GET /api/search?q=lighthouse")));
  site.refuse(OVER_THE_LIMIT);
  try {
    let loads = 0;
    page.on("load", () => { loads += 1; });
    await begin(page, "/search?q=lighthouse");
    await page.getByText(BUSY).waitFor();
    await page.waitForTimeout(1500);
    assert.equal(loads, 1);
    assert.equal(await page.locator("#full-search-query").inputValue(), "lighthouse", "the box is still there");
  } finally {
    site.refuse(null);
  }
  await close();
});

test("a member searches the files, too, unless there's a block between them and somebody", async () => {
  const { page } = bob;
  await begin(page, "/");
  site.count();
  await typeIn(page, "lighthouse");
  await results(page).first().waitFor();
  const paths = asked();
  assert.ok(paths.includes("GET /api/me/blocks"), paths.join("\n"));
  assert.ok(!paths.some((one) => one.includes("/api/search")), paths.join("\n"));
  const { id: annId } = await bob.get("/api/users/annsearch");
  await bob.expectStatus(200, "POST", `/api/users/${annId}/block`);
  await begin(page, "/search?q=lighthouse");
  assert.equal(await results(page).count(), 0);
  assert.equal(await page.locator("#main-content").getByText("keeper").count(), 0);
  assert.ok(asked().some((one) => one.startsWith("GET /api/search?")));
  // The other way round, too.
  await leave(page);
  await begin(ann.page, "/search?q=pebble");
  assert.ok(asked().some((one) => one.startsWith("GET /api/search?")));
  await leave(ann.page);
});
