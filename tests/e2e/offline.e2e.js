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

// Without a line: a member reads what they opened before, and what they write
// goes out once, when the line is back. Signing out leaves nothing.
/* global caches, document, indexedDB, location, requestAnimationFrame */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, test } from "node:test";
import { openFrontDoor } from "./front-door.js";
import { startForum, ROOT } from "./server.js";
import { BASE_URL, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

const PHONE = {
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
  // Playwright's own name counts as a robot here, and robots get a bare page.
  userAgent: "Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36",
};
const HALF_A_MINUTE = 30_000;

let door;
let forum;

before(async () => {
  // Only a build with a commit in its name works offline.
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  door = await openFrontDoor();
  forum = await startForum({ COMMIT_SHA: commit, SITE_ORIGIN: door.baseUrl });
  door.leadTo(forum.baseUrl);
  await openBrowser({ ...forum, baseUrl: door.baseUrl });
  await ownerIsSetUp();
});
after(async () => {
  await closeBrowser();
  await door?.close();
  await forum?.stop();
});

// Temporary: what it looked like when a wait failed.
const look = async (page, wait, selector) => {
  try {
    return await wait;
  } catch (error) {
    const seen = await page.evaluate(async (wanted) => {
      let frames = 0;
      const count = () => { frames += 1; requestAnimationFrame(count); };
      requestAnimationFrame(count);
      await new Promise((done) => { setTimeout(done, 1000); });
      const box = document.querySelector(wanted)?.getBoundingClientRect();
      const texts = Object.fromEntries(["#status-message", "#error-message", ".form-error", ".waiting-replies"].map((name) => [name, document.querySelector(name)?.textContent.slice(0, 200)]));
      return {
        frames, count: document.querySelectorAll(wanted).length, top: box?.top, bottom: box?.bottom, high: globalThis.innerHeight, y: globalThis.scrollY,
        hidden: document.hidden, focus: document.hasFocus(), online: navigator.onLine, controlled: Boolean(navigator.serviceWorker?.controller), texts, at: location.href,
      };
    }, selector).catch(String);
    process.stdout.write(`DIAG ${selector} ${JSON.stringify(seen)}\n`);
    throw error;
  }
};

async function memberWithPost(name) {
  const member = await visitor(PHONE);
  member.page.on("console", (message) => { if (["error", "warning"].includes(message.type())) process.stdout.write(`DIAG ${name} ${message.text().slice(0, 300)}\n`); });
  await signUp(member, name);
  const { id } = await member.expectStatus(201, "POST", "/api/posts", { body: `# a day by the sea\n\n${name} saw a ||whale||`, board: "general" });
  await member.expectStatus(201, "POST", `/api/posts/${id}/replies`, { body: "what a day" });
  await member.page.goto(`${BASE_URL}/posts/${id}`);
  await member.page.locator(".replies-list .post-card").waitFor();
  return { ...member, id };
}

/** The saved posts in this browser's own database. Opening one that isn't there yet would make an empty one. */
const savedCopies = (page) => page.evaluate(async () => {
  const name = "wempos-forum-offline-threads";
  if (!(await indexedDB.databases()).some((database) => database.name === name)) return [];
  return new Promise((done, failed) => {
    const request = indexedDB.open(name);
    request.onerror = () => failed(request.error);
    request.onsuccess = () => {
      const all = request.result.transaction("threads").objectStore("threads").getAll();
      all.onsuccess = () => {
        request.result.close();
        done(all.result);
      };
    };
  });
});

async function until(check, what) {
  const end = Date.now() + HALF_A_MINUTE;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((done) => { setTimeout(done, 200); });
  }
  assert.fail(what);
}
const isSaved = (page, id) => until(async () => (await savedCopies(page)).some((thread) => thread.id === id), "the post was never saved");
const worksOffline = (page) => until(() => page.evaluate(async () => {
  const names = (await caches.keys()).filter((name) => name.startsWith("forum-static-"));
  const marks = await Promise.all(names.map(async (name) => (await caches.open(name)).match("/__forum-sw/complete")));
  return marks.some(Boolean);
}), "the build never came in whole");

const goHome = (page) => page.locator('a[href="/"]').first().evaluate((link) => link.click());

test("inside the forum: the saved list, a saved post, and the real one when the line is back", async () => {
  const { page, id, close } = await memberWithPost("offreader");
  await isSaved(page, id);
  await page.context().setOffline(true);

  await goHome(page);
  const link = page.locator(`.saved-threads a[href="/posts/${id}"]`);
  await link.waitFor();
  assert.equal(await link.innerText(), "a day by the sea");
  await link.click();
  await page.locator(".offline-note").waitFor();
  assert.equal(await page.locator("#main-content .post-card").count(), 2);
  assert.ok(await page.getByText("what a day").isVisible());

  await page.context().setOffline(false);
  await page.locator('form[data-form="reply"]').waitFor();
  assert.equal(await page.locator(".offline-note").count(), 0);
  await close();
});

test("a reply without a line waits, then goes out once", async () => {
  const { page, id, get, close } = await memberWithPost("offwriter");
  await isSaved(page, id);
  await page.waitForLoadState("networkidle"); // what sends a reply comes in by itself, before anybody presses Send
  await page.context().setOffline(true);
  const box = page.locator('form[data-form="reply"] textarea[name="body"]');
  await box.fill("written in a tunnel");
  await page.locator('form[data-form="reply"] button[type="submit"]').click();

  const waiting = page.locator(".pending-reply");
  await look(page, waiting.waitFor(), ".pending-reply");
  assert.ok((await waiting.innerText()).includes("written in a tunnel"));
  assert.equal(await box.inputValue(), "");
  assert.ok((await page.locator("#status-message").innerText()).trim());

  await page.context().setOffline(false);
  await page.locator(".replies-list").getByText("written in a tunnel").waitFor();
  assert.equal(await waiting.count(), 0);
  const { replies } = await get(`/api/posts/${id}`);
  assert.equal(replies.filter(({ body }) => body === "written in a tunnel").length, 1);
  await page.reload();
  await box.waitFor();
  assert.equal(await box.inputValue(), "", "it isn't a draft any more");
  await close();
});

test("opening the forum without a line reads the saved copy, and signing out clears it", async () => {
  const { page, id, close } = await memberWithPost("offopener");
  await isSaved(page, id);
  await worksOffline(page);
  // Firefox and WebKit open no page at all in Playwright's own offline mode.
  await door.close();

  await page.goto(`${BASE_URL}/posts/${id}`);
  await page.locator(".offline-note").waitFor();
  const text = await page.locator("#main").innerText();
  assert.ok(text.includes("what a day"), text);
  assert.ok(!text.includes("whale"), "a spoiler stays covered");
  await page.goto(`${BASE_URL}/rules`);
  await page.locator(`.saved-threads a[href="/posts/${id}"]`).waitFor();

  await door.openAgain();
  // What the browser says when the line is back: the page loads itself again.
  await page.evaluate(() => { globalThis.dispatchEvent(new Event("online")); });
  await page.locator("#main-content").waitFor();
  await page.waitForFunction(() => document.querySelector("#version-tag")?.textContent);
  await page.locator('[data-action="logout"]').first().evaluate((button) => button.click());
  await until(async () => (await savedCopies(page).catch(() => ["busy"])).length === 0, "something stayed after signing out");
  await close();
});

test("settings offer to install the forum when the browser can", async () => {
  const { page, close } = await memberWithPost("offinstaller");
  await page.goto(`${BASE_URL}/?settings=account`);
  const panel = page.locator(".install-panel");
  await panel.waitFor();
  assert.ok(!await panel.locator("button").isVisible(), "no question from the browser yet, so it says where the menu is");
  assert.ok((await panel.locator(".push-status").innerText()).trim());

  await page.evaluate(() => {
    const question = Object.assign(new Event("beforeinstallprompt"), { prompt: async () => {}, userChoice: Promise.resolve({ outcome: "accepted" }) });
    globalThis.dispatchEvent(question);
  });
  await panel.locator("button").click();
  await panel.locator("button").waitFor({ state: "hidden" });
  await close();
});
