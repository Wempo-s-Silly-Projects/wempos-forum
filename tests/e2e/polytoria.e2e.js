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

// A Polytoria script in a post, in a real browser: it runs in its sealed page,
// prints, can be stopped, and can't reach anything.
/* global document, window, Worker */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BASE_URL, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

const FRAME = ".polytoria-sandbox-frame";
let author;

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
  author = await visitor();
  await signUp(author, "e2epoly");
});
after(closeBrowser);

async function openScript(script) {
  const { id } = await author.expectStatus(201, "POST", "/api/posts", { body: `a script\n\n\`\`\`polytoria\n${script}\n\`\`\``, board: "general" });
  await author.page.goto(`${BASE_URL}/posts/${id}`);
  const card = author.page.locator(`#main-content article[data-post-id="${id}"]`).first();
  const panel = card.locator(".polytoria-preview");
  await panel.waitFor();
  return { card, panel, id };
}

test("a script runs and what it prints is only text", async () => {
  const troubles = [];
  const { page } = author;
  const keep = (error) => troubles.push(error.message);
  const asked = [];
  page.on("pageerror", keep);
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  const { panel } = await openScript('local count = 1\ncount += 2\nprint("hello from the box", count)\nprint("<b>bold</b>")');
  assert.ok(!asked.some((path) => path.startsWith("/polytoria")), "nothing loads before the press");
  await panel.locator(".polytoria-run").click();
  await panel.locator(".polytoria-line-print", { hasText: /hello from the box\s+3/ }).waitFor();
  await panel.locator(".polytoria-line-print", { hasText: "<b>bold</b>" }).waitFor();
  assert.equal(await panel.locator(".polytoria-output b").count(), 0);
  await panel.locator(".polytoria-status", { hasText: "done" }).waitFor();
  assert.equal(await page.locator(FRAME).count(), 0);
  // A second press starts clean.
  await panel.locator(".polytoria-run").click();
  await panel.locator(".polytoria-status", { hasText: "done" }).waitFor();
  assert.equal(await panel.locator(".polytoria-line-print").count(), 2);
  page.off("pageerror", keep);
  assert.deepEqual(troubles, []);
});

test("an endless script ends by itself, and Stop ends it sooner", async () => {
  const { page } = author;
  const { panel } = await openScript("while true do end");
  await panel.locator(".polytoria-run").click();
  await page.locator(FRAME).waitFor({ state: "attached" });
  await page.locator(FRAME).waitFor({ state: "detached" });
  await panel.locator(".polytoria-run").click();
  await panel.locator(".polytoria-status", { hasText: "running" }).waitFor();
  await panel.locator(".polytoria-stop").click();
  await panel.locator(".polytoria-status", { hasText: "stopped" }).waitFor();
  assert.equal(await panel.locator(".polytoria-run").evaluate((node) => node === node.ownerDocument.activeElement), true, "the keyboard is lost when Stop goes away");
  assert.equal(await page.locator(FRAME).count(), 0);
});

test("thousands of values and hundreds of pcalls in each other don't break the engine", async () => {
  const { panel } = await openScript(`local function deep() return pcall(deep) end
print("deep", select("#", deep()))
local many = {}
for i = 1, 5000 do many[i] = i end
local function same(...) return ... end
print("many", select("#", pcall(same, table.unpack(many))), select("#", coroutine.wrap(same)(table.unpack(many))))`);
  await panel.locator(".polytoria-run").click();
  await panel.locator(".polytoria-line-print", { hasText: /many\s+5001\s+5000/ }).waitFor();
  await panel.locator(".polytoria-line-print", { hasText: /deep\s+\d+/ }).waitFor();
  await panel.locator(".polytoria-status", { hasText: "done" }).waitFor();
});

test("a long line of code scrolls in its own box and doesn't stretch the list", async () => {
  const { page } = author;
  const { id } = await openScript(`print("${"long ".repeat(60)}")`);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(BASE_URL);
    const card = page.locator(`#main-content article[data-post-id="${id}"]`);
    await card.locator(".polytoria-preview").waitFor();
    const sticksOut = await card.evaluate((node) => node.getBoundingClientRect().width - node.parentElement.clientWidth);
    assert.ok(sticksOut <= 1, `${width}: the card is ${sticksOut} px wider than its list`);
  }
});

test("an engine that breaks says so right away, and the button works again", async () => {
  const { page } = author;
  const broken = (route) => route.fulfill({ contentType: "text/javascript", body: "const createPolyRunner = async () => { throw new Error('broken'); };" });
  await page.route("**/polytoria/runner.js", broken);
  const { panel } = await openScript("print(1)");
  await panel.locator(".polytoria-run").click();
  await panel.locator(".polytoria-status", { hasText: "crashed" }).waitFor({ timeout: 6_000 });
  assert.equal(await panel.locator(".polytoria-run").isEnabled(), true);
  await page.unroute("**/polytoria/runner.js", broken);
});

test("the panel is out of the way while you edit the post", async () => {
  const { card, panel } = await openScript("print(1)");
  await card.locator('[data-action="edit-post"]').first().evaluate((button) => button.click());
  await card.locator(".edit-composer").waitFor();
  assert.equal(await panel.isVisible(), false);
  await card.locator('[data-action="cancel-edit"]').click();
  assert.equal(await panel.isVisible(), true);
});

test("the sealed page has no origin, no network and no way to other scripts", async () => {
  const { page } = author;
  await page.goto(`${BASE_URL}/polytoria-sandbox`);
  const seen = await page.evaluate(async () => {
    const fails = async (work) => { try { await work(); return false; } catch { return true; } };
    const fromWorker = await new Promise((done) => {
      const work = "fetch('" + document.baseURI + "').then(() => postMessage('got it'), () => postMessage('refused'))";
      const worker = new Worker(URL.createObjectURL(new Blob([work], { type: "text/javascript" })));
      worker.onmessage = ({ data }) => done(data);
      worker.onerror = () => done("no worker");
    });
    return {
      origin: window.origin, fromWorker,
      fetch: await fails(() => fetch("/api/version")), cookie: await fails(() => document.cookie), storage: await fails(() => localStorage.length),
    };
  });
  assert.deepEqual(seen, { origin: "null", fromWorker: "refused", fetch: true, cookie: true, storage: true });
});
