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

// The page around the pages: it starts, moves between pages without loading
// again, and says what's wrong when something is.
/* global window, document */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BASE_URL, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
});
after(closeBrowser);

const PHONE = { viewport: { width: 390, height: 800 } };

// Opens an address and notes every script error, blocked script and request.
async function open(path, options) {
  const guest = await visitor(options);
  const { page } = guest;
  const troubles = [];
  const asked = [];
  page.on("pageerror", (error) => troubles.push(error.message));
  page.on("console", (message) => { if (/Content Security Policy|Refused to/.test(message.text())) troubles.push(message.text()); });
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await page.goto(BASE_URL + path);
  return { ...guest, troubles, asked };
}

test("an unknown address gets the forum's own 404, with a search for its words", async () => {
  const { page, troubles, close } = await open("/nope/funny-cat");
  await page.locator(".not-found-code").waitFor({ timeout: 10_000 });
  assert.equal(await page.locator(".not-found-links a").nth(1).getAttribute("href"), "/?q=nope%20funny%20cat");
  assert.match(await page.title(), /not found/i);
  assert.ok(await page.locator(".site-footer .legal-links a[href='/take-it-down']").isVisible());
  assert.deepEqual(troubles, []);
  await close();
});

test("moving around doesn't load the page again, and Back works", async () => {
  const { page, troubles, close } = await open("/nope/first");
  await page.locator(".not-found-code").waitFor();
  await page.evaluate(() => { window.stillHere = true; });
  await page.locator(".site-footer p").evaluate((footer) => {
    const link = Object.assign(document.createElement("a"), { href: "/join?ref=e2eowner", textContent: "join" });
    footer.append(link);
  });
  await page.locator(".site-footer a[href^='/join']").click();
  await page.locator(".join-panel").waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem("forum-invite-ref")), "e2eowner");
  await page.goBack();
  await page.locator(".not-found-code").waitFor();
  assert.equal(await page.evaluate(() => window.stillHere), true);
  assert.deepEqual(troubles, []);
  await close();
});

test("a ticket in a link nobody asked for is thrown away unused", async () => {
  const { page, asked, close } = await open(`/nope?wt=${"a".repeat(64)}&x=1`);
  await page.locator(".not-found-code").waitFor();
  assert.equal(new URL(page.url()).search, "?x=1");
  assert.ok(!asked.includes("/api/auth/sso/redeem"));
  await close();
});

test("a ticket this tab went to fetch is tried, and a refusal says so", async () => {
  const guest = await visitor();
  const { page } = guest;
  await page.evaluate(() => sessionStorage.setItem("wempo-sso-started", String(Date.now())));
  await page.goto(`${BASE_URL}/?wt=${"b".repeat(64)}`);
  await page.locator("main .sso-entry-button").waitFor({ timeout: 10_000 });
  assert.equal(await page.evaluate(() => sessionStorage.getItem("wempo-sso-started")), "0");
  assert.equal(new URL(page.url()).search, "");
  // Nothing is drawn over the refusal: a link here is a real page load.
  await page.evaluate(() => { window.stillHere = true; });
  await page.locator(".site-header a[href='/']").first().click();
  await page.waitForFunction(() => window.stillHere === undefined, null, { timeout: 10_000 });
  await guest.close();
});

test("signed in: the menu knows you, and signing out forgets what was kept", async () => {
  const member = await visitor();
  await signUp(member, "e2eshell");
  const { page } = member;
  await page.goto(`${BASE_URL}/nope`);
  await page.locator("#account-actions", { hasText: "e2eshell" }).waitFor({ timeout: 10_000 });
  await page.evaluate(() => {
    sessionStorage.setItem("forum-invite-ref", "somebody");
    localStorage.setItem("forum-theme", "dark");
  });
  await page.evaluate(() => {
    const button = Object.assign(document.createElement("button"), { type: "button", textContent: "out", id: "out" });
    button.dataset.action = "logout";
    document.querySelector("main").append(button);
  });
  await page.locator("#out").click();
  await page.locator("#account-actions a[href='/signin']").first().waitFor({ timeout: 10_000 });
  assert.deepEqual(await page.evaluate(() => [sessionStorage.getItem("forum-invite-ref"), localStorage.getItem("forum-theme")]), [null, "dark"]);
  assert.equal((await member.get("/api/session")).user, null);
  await member.close();
});

test("the look is there before the first paint, in the reader's language", async () => {
  const guest = await visitor({ ...PHONE, locale: "de-DE" });
  const { page } = guest;
  await page.evaluate(() => {
    localStorage.setItem("forum-theme", "dark");
    localStorage.setItem("forum-text-size", "larger");
    localStorage.setItem("forum-contrast", "on");
  });
  await page.goto(`${BASE_URL}/nope`);
  await page.locator(".not-found-code").waitFor({ timeout: 10_000 });
  assert.deepEqual(await page.evaluate(() => {
    const { dataset, classList, lang } = document.documentElement;
    return [dataset.theme, dataset.textSize, classList.contains("high-contrast"), lang];
  }), ["dark", "larger", true, "de"]);
  assert.ok(await page.locator(".mobile-bar").isVisible());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "nothing sticks out on a phone");
  await guest.close();
});

test("? shows the shortcuts, and typing in a box doesn't", async () => {
  const { page, close } = await open("/nope");
  await page.locator(".not-found-code").waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  await page.keyboard.press("?");
  await page.locator("dialog.shortcut-help[open]").waitFor({ timeout: 5000 });
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelector("main").append(Object.assign(document.createElement("input"), { id: "box" })));
  await page.locator("#box").fill("");
  await page.locator("#box").press("?");
  assert.equal(await page.locator("dialog.shortcut-help[open]").count(), 0);
  await close();
});

test("a browser that blocks storage loads the page once, not forever", async () => {
  const guest = await visitor();
  const { page } = guest;
  let loads = 0;
  page.on("request", (request) => { if (request.isNavigationRequest()) loads += 1; });
  await page.addInitScript(() => Object.defineProperty(window, "sessionStorage", { get() { throw new Error("blocked"); } }));
  await page.route("**/api/session", (route) => route.fulfill({ status: 401, json: { error: "captcha required" } }));
  await page.goto(`${BASE_URL}/nope`);
  await page.locator("main .error-copy").waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  assert.equal(loads, 1);
  await guest.close();
});
