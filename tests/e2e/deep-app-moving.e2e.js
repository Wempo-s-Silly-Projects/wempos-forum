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

// Getting around: titles, menus, the bar on a phone, back and forth, and what
// a page leaves behind when you go.
/* global MouseEvent, addEventListener, document, location, requestAnimationFrame */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { BASE_URL, closeBrowser } from "./browser.js";
import { guest } from "./deep-app-kit.js";
import { asks, newMember, putPosts } from "./deep-read-kit.js";
import { card, cardControl, eventually, expectStatus, unique } from "./kit.js";

after(closeBrowser);

const HOME_TITLE = say("app.siteName", { siteName: "Wempo's Forum" });
const PHONE = { width: 390, height: 800 };
// Which menu entries say "you are here".
const current = (page, scope) => page.locator(`${scope} [aria-current="page"]`).evaluateAll((links) => links.map((link) => link.getAttribute("href")));
const isOpen = (toggle) => toggle.getAttribute("aria-expanded").then((value) => value === "true");
const titled = (page, wanted) => eventually(() => `a page called ${wanted}`, async () => (await page.title()) === wanted);

test("menus say where you are, and close when you press elsewhere, tab on or press Escape", async () => {
  const { person: me, username } = await newMember("mover");
  await me.run("deep-app-menus", async () => {
    const page = me.page;
    const browse = page.locator("#account-actions .nav-browse .nav-menu-toggle");
    const panel = page.locator("#account-actions .nav-browse .nav-menu-panel");
    const pageTitle = (name) => `${name} · ${HOME_TITLE}`;
    await me.goto("/");
    await titled(page, HOME_TITLE);
    assert.deepEqual(await current(page, ".mobile-bar"), ["/"]);
    await browse.click();
    await panel.waitFor();
    await panel.locator('a[href="/c/help"]').click();
    await page.waitForURL(`${BASE_URL}/c/help`);
    await titled(page, pageTitle(await page.locator('.nav-browse a[href="/c/help"]').textContent()));
    await eventually("the menu closes on the way", async () => !(await isOpen(browse)));
    assert.deepEqual(await current(page, ".mobile-bar"), []);

    await browse.click();
    await panel.waitFor();
    await panel.locator('a[href="/rules"]').focus();
    await page.keyboard.press("Escape");
    assert.equal(await isOpen(browse), false, "Escape closes it");
    assert.equal(await browse.evaluate((button) => button === document.activeElement), true, "and the button has the keyboard again");
    await browse.click();
    await page.locator("#main-content").evaluate((main) => main.click());
    assert.equal(await isOpen(browse), false, "a press elsewhere closes it");
    await browse.click();
    await panel.locator('a[href="/rules"]').focus();
    await page.locator("#search-query").focus();
    assert.equal(await isOpen(browse), false, "so does moving on with the keyboard");
    await browse.click();
    await panel.locator('a[href="/rules"]').focus();
    await panel.locator('a[href="/tags"]').focus();
    assert.equal(await isOpen(browse), true, "moving inside keeps it open");
    await panel.locator('a[href="/tags"]').click();
    await titled(page, pageTitle(say("app.pageTags")));
    await eventually("tags is where we are", async () => (await current(page, ".nav-browse")).join() === "/tags");

    // Settings live at the front page's address, but aren't home.
    await me.goto("/?settings");
    await titled(page, pageTitle(say("settings.title")));
    await page.locator("#account-actions .nav-account").waitFor();
    assert.equal((await current(page, ".mobile-bar")).includes("/"), false);
    me.allow({ path: /^\/api\/users\//, status: 404, maybe: true });
    await me.goto(`/users/${username}`);
    await eventually("my own profile", async () => (await current(page, ".mobile-bar")).join() === `/users/${username}`);
    await me.goto(`/users/${username}x`);
    await page.locator("#account-actions .nav-account").waitFor();
    assert.deepEqual(await current(page, ".mobile-bar"), [], "someone with a longer name isn't me");
    me.problems.length = 0;

    // With a key held, the browser opens a tab of its own and this page stays.
    await me.goto("/rules");
    for (const key of ["Control", "Shift", "Meta", "Alt"]) {
      const stays = await page.evaluate((held) => {
        const link = document.querySelector('.site-header a[href="/"]');
        let taken = null;
        addEventListener("click", (event) => { taken = event.defaultPrevented; event.preventDefault(); }, { once: true });
        link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, [`${{ Control: "ctrl", Shift: "shift", Meta: "meta", Alt: "alt" }[held]}Key`]: true }));
        return !taken && location.pathname === "/rules";
      }, key);
      assert.equal(stays, true, `${key} + click is the browser's own`);
    }
    await me.expectClean("the menus");
  });
});

test("on a phone: the bar has what a guest may ask for, and the header gets out of the way", async () => {
  const visitor = await guest("phone-guest");
  const { person: me, id } = await newMember("phone");
  await visitor.run("deep-app-phone-guest", async () => {
    await visitor.page.setViewportSize(PHONE);
    await visitor.goto("/rules");
    const bar = visitor.page.locator(".mobile-bar > a");
    await bar.first().waitFor();
    assert.deepEqual(await bar.evaluateAll((links) => links.map((link) => link.getAttribute("href"))), ["/", "/mine", "/notifications", "/signin"]);
    assert.deepEqual(await bar.allTextContents(), [say("shell.home"), say("shell.myPosts"), say("shell.alertsShort"), say("shell.signIn")]);
    await bar.nth(1).click();
    await visitor.page.getByText(say("feed.signInMine")).waitFor();
    await visitor.expectClean("the guest's bar");
  });
  await me.run("deep-app-phone", async () => {
    const page = me.page;
    await page.setViewportSize(PHONE);
    const [post] = await putPosts([{ by: id, body: `${unique("tall")}\n\n${"a line of a long story\n\n".repeat(120)}` }]);
    await me.goto(`/posts/${post}`);
    await card(me, post).waitFor();
    const header = page.locator(".site-header.headroom");
    const pinned = () => header.evaluate((node) => (node.classList.contains("headroom--unpinned") ? "away" : "here"));
    const scrollTo = (y) => page.evaluate((top) => scrollTo({ top, behavior: "instant" }), y);
    const becomes = (wanted, why) => eventually(why, async () => (await pinned()) === wanted);
    await scrollTo(600);
    await becomes("away", "going down, the header leaves");
    await scrollTo(500);
    await becomes("here", "going up, it comes back");
    await scrollTo(900);
    await becomes("away", "and leaves again");
    await scrollTo(60);
    await becomes("here", "at the top it is always there");
    await scrollTo(500);
    await becomes("away", "down again");
    await header.locator("a, button").first().evaluate((node) => node.focus({ preventScroll: true }));
    await becomes("here", "the keyboard in it brings it back");
    await scrollTo(1200);
    await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
    assert.equal(await pinned(), "here", "and keeps it there");
    const bar = await page.locator(".mobile-bar > a").evaluateAll((links) => links.map((link) => link.id || link.getAttribute("href")));
    assert.deepEqual(bar, ["/", "/mine", "/notifications", "mobile-profile"]);
    await me.expectClean("the phone's header");
  });
});

test("going away leaves nothing behind: no colours, no message, no loading bar, and no way back to a deleted post", async () => {
  const { person: me, username, id } = await newMember("leaver");
  await me.run("deep-app-leaving", async () => {
    const page = me.page;
    await asks(me, "PATCH", "/api/me", { profileAccent: "#4d8fc4" });
    const accent = () => page.locator("#main-content").evaluate((main) => main.style.getPropertyValue("--profile-accent"));
    await me.goto(`/users/${username}`);
    await eventually("the profile has its colour", async () => (await accent()) !== "");
    const noBar = () => eventually("the loading bar is gone once the page is there", async () => (await page.locator("#nprogress").count()) === 0);
    await noBar();
    await page.locator("#account-actions .nav-browse .nav-menu-toggle").click();
    await page.locator('#account-actions .nav-browse a[href="/tags"]').click();
    await page.waitForURL(`${BASE_URL}/tags`);
    await me.settle();
    assert.equal(await accent(), "", "a profile's colour stays on its own page");
    assert.equal(await page.locator("#main-content").evaluate((main) => main.classList.contains("profile-section")), false);
    await noBar();

    const [doomed, kept] = await putPosts([{ by: id, body: unique("doomed") }, { by: id, body: unique("kept") }]);
    await me.goto("/mine");
    await card(me, doomed).locator(`a[href="/posts/${doomed}"]`).first().click();
    await page.waitForURL(`${BASE_URL}/posts/${doomed}`);
    await (await cardControl(me, doomed, '[data-action="delete-post"]')).click();
    const question = page.locator("#confirm-dialog[open]");
    await question.waitFor();
    assert.deepEqual([await question.locator("#confirm-block").isVisible(), await question.locator("#confirm-delete").textContent()], [false, say("common.delete")]);
    await question.locator('[data-action="confirm-cancel"]').click();
    await question.waitFor({ state: "detached" });
    await (await cardControl(me, doomed, '[data-action="delete-post"]')).click();
    await page.click("#confirm-delete");
    await page.waitForURL(`${BASE_URL}/`);
    await expectStatus(me, say("profile.postDeleted"));
    await page.goBack();
    await page.waitForURL(`${BASE_URL}/mine`);
    await card(me, kept).waitFor();
    await eventually("the message went with its page", async () => (await me.statusLine()) === "");
    await me.expectClean("deleting and going back");

    // Blocking asks with a button of its own.
    const { person: other, username: otherName } = await newMember("leaver");
    await other.close();
    await me.goto(`/users/${otherName}`);
    await page.click('[data-action="block-user"]');
    await question.waitFor();
    assert.deepEqual([await question.locator("#confirm-delete").isVisible(), await question.locator("#confirm-block").textContent()], [false, say("common.block")]);
    await question.locator('[data-action="confirm-cancel"]').click();
    await me.expectClean("the question");
  });
});

test("a page that isn't there offers a search for the words in its address", async () => {
  const me = await guest();
  await me.run("deep-app-not-found", async () => {
    const page = me.page;
    const offered = async (path) => {
      await me.goto(path);
      await page.locator(".not-found-code").waitFor();
      const links = page.locator(".not-found-links a");
      assert.equal(await links.first().textContent(), say("app.notFoundHome"));
      return (await links.count()) === 2 ? [await links.nth(1).textContent(), await links.nth(1).getAttribute("href")] : null;
    };
    assert.deepEqual(await offered("/posts/how-to_make-a.nice-Map-with-many-words.html"), [say("app.notFoundSearch", { query: "how to make nice Map" }), "/?q=how%20to%20make%20nice%20Map"]);
    assert.equal(await offered("/c/index.php"), null, "nothing worth a search");
    assert.equal(await page.title(), `${say("app.pageNotFound")} · ${HOME_TITLE}`);
    await offered("/one/b%C3%BCro");
    await page.locator(".not-found-links a").nth(1).click();
    await page.getByText(say("feed.searchResultsFor", { query: "one büro" })).waitFor();
    await me.expectClean("a page that isn't there");
  });
});

test("an address keeps only what it may ask for: a search's time and order, a saved folder", async () => {
  const { person: me } = await newMember("address");
  await me.run("deep-app-address", async () => {
    const page = me.page;
    // The filters that are on, as the page says it.
    const filters = async (address) => {
      await me.goto(address);
      await page.getByText(say("feed.searchResultsFor", { query: "pancakes" })).waitFor();
      return page.locator('.search-filter[aria-current="page"]').allTextContents();
    };
    assert.deepEqual(await filters("/?q=pancakes&since=week&sort=new"), [say("search.sinceWeek"), say("search.sortNew")]);
    assert.deepEqual(await filters("/?q=pancakes&since=forever&sort=worst"), [say("search.sinceAny"), say("search.sortRelevant")], "nonsense is the usual");
    await page.locator(".search-filter", { hasText: say("search.sinceMonth") }).click();
    await page.waitForURL(`${BASE_URL}/?q=pancakes&since=month`);
    await page.locator(".search-filter", { hasText: say("search.sinceAny") }).click();
    await page.waitForURL(`${BASE_URL}/?q=pancakes`);

    const name = unique("shelf");
    const { folder } = await asks(me, "POST", "/api/me/bookmark-folders", { name }, 201);
    await me.goto(`/bookmarks?folder=${folder.id}`);
    await page.getByRole("heading", { name, exact: true }).waitFor();
    await me.goto("/bookmarks?folder=0");
    await page.locator(".saved-filters").waitFor();
    assert.equal(await page.getByRole("heading", { name, exact: true }).count(), 0);
    await me.expectClean("the addresses");
  });
});
