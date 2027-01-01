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

// An owner rescues a forum from saved web pages through the real page: the
// files are read in the browser, the owner says what the pages can't, and a
// visitor reads the old topics. Then the same from a forum that is still open;
// there only the crawl's three answers are played, because the real Worker
// never asks an address on this machine (tests/rescue-crawl.test.js has it).
/* global document, innerWidth, indexedDB */
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { TOTP_STEP, totpAt } from "../../api/core/totp.js";
import { frameHead } from "../../public/js/import-readers/pages/crawl-rules.js";
import { demoFiles } from "../helpers/teapot-talk.js";
import { BASE_URL, closeBrowser, openBrowser, ownerIsSetUp, PASSWORD, visitor } from "./visitor.js";

const START = "start reading the forum";
const LOGIN_WALL = 2; // the closed board as a visitor saw it
const OLD = "https://teapot-talk.example/forum/";
let owner;
let secret;

const codeAt = (later) => totpAt(secret, Math.floor(Date.now() / 1000) + later);
const switchImport = (enabled) => owner.expectStatus(200, "PUT", "/api/admin/modules", { id: "community-import", enabled });

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
  owner = await visitor();
  await owner.expectStatus(200, "POST", "/api/auth/login", { username: "e2eowner", password: PASSWORD });
  await owner.expectStatus(200, "POST", "/api/me/facts", { country: "CA", age: { birthYear: 1990, birthMonth: 5 } });
  ({ secret } = await owner.expectStatus(200, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD }));
  await owner.expectStatus(200, "POST", "/api/me/totp/confirm", { code: await codeAt(0) });
  await switchImport(true);
});
/** The next files start with this forum: no old forum, switch off, no tags, no second step. */
async function cleanUp() {
  const { forums } = await owner.expectStatus(200, "GET", "/api/admin/import/packed/status");
  for (const { id } of forums) while ((await owner.expectStatus(200, "POST", "/api/admin/import/packed/remove", { id })).left);
  await switchImport(false);
  const { tags } = await owner.expectStatus(200, "GET", "/api/tags");
  for (const { id } of tags) await owner.expectStatus(200, "DELETE", `/api/admin/tags/${id}`);
  await owner.expectStatus(200, "POST", "/api/me/totp/disable", { currentPassword: PASSWORD, code: await codeAt(TOTP_STEP) });
}
after(() => cleanUp().finally(closeBrowser));

const panel = () => owner.page.locator(".community-import");
const setup = () => panel().locator(".import-upload");
/** This file's forum in the list: files before it in the same walk leave theirs. */
const takeOutOurs = () => panel().locator(".import-packed", { hasText: "Teapot Talk" }).getByRole("button", { name: "take this old forum out again" });
const press = (name) => panel().getByRole("button", { name, exact: true }).click();
const tickAgreements = async () => {
  await setup().locator(".import-consents").first().waitFor();
  for (const box of await setup().locator(".import-consents input[type=checkbox]:visible").all()) await box.check();
};
const shot = async (name) => {
  if (process.env.E2E_SHOTS) await owner.page.screenshot({ path: join(process.env.E2E_SHOTS, `${name}.png`), fullPage: true });
};
/** Looks at it wide and on a phone. */
async function looks(name) {
  for (const width of [1200, 390]) {
    await owner.page.setViewportSize({ width, height: 844 });
    assert.ok(await owner.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} fits at ${width}`);
    await shot(`${name}-${width}`);
  }
  await owner.page.setViewportSize({ width: 1280, height: 720 });
}

async function openPages() {
  await owner.page.goto(`${BASE_URL}/admin/import`);
  await press("saved web pages");
}
const payloads = (files) => Promise.all(files.map(async (file) => ({ name: file.name, mimeType: file.type, buffer: Buffer.from(await file.arrayBuffer()) })));
const packedAsked = () => {
  const sent = [];
  owner.page.on("request", (request) => { if (request.url().includes("/api/admin/import/packed/") && request.method() !== "GET") sent.push(request.url()); });
  return sent;
};
const inFocus = (selector) => owner.page.waitForFunction((where) => document.activeElement?.matches(where), selector);

test("saved pages: it says what's missing before it starts", async () => {
  await openPages();
  await looks("rescue-start");
  await press(START);
  assert.equal(await setup().getByLabel("your community's name").evaluate((field) => field === document.activeElement), true, "the first empty field is next");
  await setup().getByLabel("your community's name").fill("Teapot Talk");
  await tickAgreements();
  await press(START);
  await setup().locator("[role=status]", { hasText: "saved pages or archives" }).waitFor();
  await setup().getByLabel("saved pages or archives").setInputFiles({ name: "cake.html", mimeType: "text/html", buffer: Buffer.from("<!doctype html><html><body><p>a recipe</p></body></html>") });
  await press(START);
  await setup().getByText("couldn't find any forum topics").waitFor();
});

test("the owner is asked first, a board without a tick stays out, and a cut-off import carries on", async () => {
  const { page } = owner;
  const sent = packedAsked();
  const files = await payloads(demoFiles().toSpliced(LOGIN_WALL, 1));
  await setup().getByLabel("your community's name").fill("Teapot Talk");
  await setup().getByLabel("your old forum's address, so pictures").fill(OLD);
  await tickAgreements();
  await setup().getByLabel("saved pages or archives").setInputFiles(files);
  await press(START);
  await setup().getByText("could anybody read these boards").waitFor();
  await inFocus(".import-choices");
  const total = setup().locator(".import-choices > [role=status]");
  const says = (words) => page.waitForFunction(([where, wanted]) => document.querySelector(where).textContent.startsWith(wanted), [".import-choices > [role=status]", words]);
  assert.match(await total.textContent(), /^16 posts in 4 topics/);
  assert.match(await setup().locator(".import-choices li").allTextContents().then((all) => all.join("\n")), /nobody saved a copy of · 213/);
  // Their time zone is only known for half the year, so the page asks which one it was.
  await setup().getByLabel("which time zone their times are in").selectOption("Europe/Berlin");
  const board = setup().getByLabel("Kiln Keepers (members only) · 2 posts");
  assert.equal(await board.isChecked(), false);
  await board.check();
  await says("18 posts in 5 topics");
  await board.uncheck();
  await says("16 posts in 4 topics");
  await setup().getByLabel("people who asked to be left out").fill("mossy");
  await looks("rescue-questions");
  assert.deepEqual(sent, [], "nothing was sent yet");
  await press("next");
  await setup().getByText("nobody can see it yet").waitFor();
  await inFocus(".import-ready");
  await looks("rescue-ready");

  // The page closes here. The same files and answers go on with the same import.
  await page.reload();
  await panel().getByText("this one didn't finish coming in").waitFor();
  assert.equal(await setup().getByLabel("your community's name").inputValue(), "Teapot Talk");
  await tickAgreements();
  await setup().getByLabel("saved pages or archives").setInputFiles(files.slice(1));
  await press(START);
  await setup().getByText("that's not the file this upload started with").waitFor();
  await setup().getByLabel("saved pages or archives").setInputFiles(files);
  sent.length = 0;
  await press(START);
  await setup().getByLabel("people who asked to be left out").fill("mossy");
  await setup().getByLabel("which time zone their times are in").selectOption("Europe/Berlin");
  await press("next");
  await setup().getByText("nobody can see it yet").waitFor();
  assert.deepEqual(sent.filter((url) => /start|remove/.test(url)), [], "it is the same import");

  // Other answers start over, so nothing of the first try stays in between.
  await page.reload();
  await tickAgreements();
  await setup().getByLabel("saved pages or archives").setInputFiles(files);
  await press(START);
  await setup().getByLabel("people who asked to be left out").fill("");
  await setup().getByLabel("which time zone their times are in").selectOption("Europe/Berlin");
  await press("next");
  await setup().getByText("nobody can see it yet").waitFor();
  assert.deepEqual(sent.filter((url) => /start|remove/.test(url)).map((url) => url.split("/").at(-1)), ["remove", "start"]);
  await press("bring it in");
  await takeOutOurs().waitFor();
  await looks("rescue-open");
});

test("a visitor reads an old topic, and nothing private is there", async () => {
  const guest = await visitor();
  await guest.page.goto(BASE_URL);
  await guest.page.getByText("white stoneware").first().waitFor();
  await guest.page.locator("article", { hasText: "white stoneware" }).first().locator("a[href*='/posts/']").first().click();
  await guest.page.getByText("It's the pot. The lip is too round").waitFor();
  assert.match(guest.page.url(), /\/posts\/\d+/);
  await guest.page.setViewportSize({ width: 1200, height: 844 });
  if (process.env.E2E_SHOTS) await guest.page.screenshot({ path: join(process.env.E2E_SHOTS, "rescue-visitor-1200.png") });
  for (const words of ["Saucer Lane", "bring clay", "kettle.kid@example.com"]) assert.equal((await guest.get(`/api/search?q=${encodeURIComponent(words)}`)).posts.length, 0, words);
  await guest.close();
});

// ---- the old forum is still open ----

const front = `<!doctype html><html><head><title>Teapot Talk</title></head><body id="phpbb"><ul class="topiclist forums">${[[1, "Spouts &amp; Handles", 2], [2, "Tea Itself", 3]]
  .map(([id, name, topics]) => `<li class="row"><dl class="icon"><dt><a href="./viewforum.php?f=${id}" class="forumtitle">${name}</a></dt><dd class="topics">${topics} <dfn>Topics</dfn></dd></dl></li>`).join("")}</ul>
<div class="copyright">Powered by <a href="http://www.phpbb.com/">phpBB</a></div></body></html>`;

/** Plays /crawl/*: the forum's pages come out of the same made-up files. */
async function playCrawl() {
  const pages = new Map([[OLD, front]]);
  for (const file of demoFiles()) {
    const html = await file.text();
    const url = new URL(/<link rel="canonical" href="([^"]+)"/.exec(html)[1]);
    if (!/Logout/.test(html)) pages.set(url.href, html);
  }
  const find = (asked) => {
    const { pathname, searchParams } = new URL(asked);
    const same = [...pages].find(([address]) => {
      const other = new URL(address);
      return other.pathname === pathname && ["f", "t"].some((name) => searchParams.has(name) && searchParams.get(name) === other.searchParams.get(name)) && (searchParams.get("start") ?? "0") === (other.searchParams.get("start") ?? "0");
    });
    return pages.get(asked) ?? same?.[1];
  };
  const played = { calls: [], isStuck: false };
  await owner.page.route("**/api/admin/import/crawl/*", async (route) => {
    const what = route.request().url().split("/").at(-1);
    const body = route.request().postDataJSON();
    played.calls.push([what, body]);
    if (what === "start") {
      const code = "wempos-rescue-madeupcode";
      return route.fulfill({ status: 201, json: { ok: true, code, base: OLD, file: { name: `${code}.txt`, address: `${OLD}${code}.txt`, text: code }, meta: { name: "WemposForumRescue", content: code } } });
    }
    if (what === "verify") return route.fulfill({ json: { ok: true, how: "file", base: OLD, robots: { rules: [], delay: 0 }, gapMs: 1000 } });
    if (played.isStuck) return undefined; // never answers
    const parts = body.urls.flatMap((url) => {
      const html = find(url);
      const bytes = Buffer.from(html ?? "");
      return [frameHead({ asked: url, url, status: html ? 200 : 404, type: "text/html; charset=utf-8", at: 1262300000, size: bytes.length, ...(html ? {} : { error: "gone" }) }), bytes];
    });
    if (played.calls.filter(([name]) => name === "pages").length === 2) played.isStuck = true;
    return route.fulfill({ contentType: "application/octet-stream", body: Buffer.concat(parts) });
  });
  return played;
}

const keptPages = () => owner.page.evaluate(() => new Promise((resolve) => {
  const opening = indexedDB.open("wempo-rescue", 1);
  opening.onsuccess = () => {
    const asked = opening.result.transaction("pages").objectStore("pages").count();
    asked.onsuccess = () => { opening.result.close(); resolve(asked.result); };
  };
}));

test("a forum that is still open: proof first, pause, carry on after a reload, and the copy is gone once it's in", async () => {
  await owner.page.bringToFront();
  await owner.page.goto(`${BASE_URL}/admin/import`);
  owner.page.on("dialog", (dialog) => dialog.accept());
  await takeOutOurs().click();
  await takeOutOurs().waitFor({ state: "detached" });
  const played = await playCrawl();
  await openPages();
  await setup().getByLabel("your community's name").fill("Teapot Talk");
  await setup().getByLabel("your old forum's address, so pictures").fill(OLD);
  await tickAgreements();
  await setup().getByText("is the old forum still open?").click();
  await press("next");
  await inFocus(".import-crawl-proof");
  assert.equal(await setup().getByLabel("first show that the forum is yours").inputValue(), "wempos-rescue-madeupcode");
  assert.match(await setup().getByLabel("or put this tag").inputValue(), /^<meta name="WemposForumRescue" content="wempos-rescue-madeupcode">$/);
  await looks("rescue-proof");
  await press("check");
  const progress = setup().locator(".import-crawl-progress");
  await progress.filter({ hasText: /^\d+ pages copied from/ }).waitFor();
  await owner.page.waitForFunction(() => /^[2-9]/.test(document.querySelector(".import-crawl-progress").textContent));
  await looks("rescue-copying");
  await press("pause");
  await panel().getByRole("button", { name: "carry on", exact: true }).waitFor();
  const before = await keptPages();
  assert.ok(before >= 2, `${before} pages are kept`);

  await owner.page.reload();
  await press("saved web pages");
  await progress.filter({ hasText: /^\d+ pages copied from/ }).waitFor();
  played.isStuck = false;
  played.calls.length = 0;
  await press("carry on");
  await setup().getByText("that's every page visitors can open").waitFor();
  assert.ok(!played.calls.some(([, body]) => body?.urls?.includes(OLD)), "what is here isn't asked for again");
  await looks("rescue-copied");
  await setup().getByLabel("your community's name").fill("Teapot Talk");
  await setup().getByLabel("your old forum's address, so pictures").fill(OLD);
  await tickAgreements();
  await press(START);
  await setup().getByText("16 posts in 4 topics").waitFor();
  await press("next");
  await press("bring it in");
  await takeOutOurs().waitFor();
  assert.equal(await keptPages(), 0, "nothing of the copy stays in this browser");
});
