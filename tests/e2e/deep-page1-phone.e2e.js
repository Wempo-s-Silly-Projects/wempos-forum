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

// The forum on a phone: nothing sticks out sideways, the bar at the bottom is
// there when you need it and out of the way when you type, what opens is on
// the screen, and the last words of a page aren't under the bar.
/* global document, getComputedStyle, innerHeight, innerWidth, scrollTo */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser, Person } from "./browser.js";
import { newMember, putPosts } from "./deep-read-kit.js";
import { aPost, canBeReached, onAPage, showCard, sidewaysRoom, styleOf } from "./deep-page1-kit.js";
import { card, eventually } from "./kit.js";

after(closeBrowser);

const PHONE = { width: 390, height: 844 };
const SMALL = { width: 320, height: 640 };
const MINUTE = 60;
/** Whether all of it is on the screen. */
const onScreen = (locator) => locator.evaluate((node) => {
  const { left, top, right, bottom, width, height } = node.getBoundingClientRect();
  return width > 0 && height > 0 && left >= -1 && top >= -1 && right <= innerWidth + 1 && bottom <= innerHeight + 1;
});
/** The parts of the page that stick out of the screen sideways, by class. */
const stickingOut = (page, scope) => page.locator(scope).evaluateAll((all) => all.filter((node) => {
  const { right, width } = node.getBoundingClientRect();
  return width > 0 && right > innerWidth + 1;
}).map((node) => node.className || node.tagName));

test("a post with wide things in it: the code, the table and the long word scroll or wrap, the page doesn't", async () => {
  const wide = "word ".repeat(60).trim();
  const body = ["wide things", "", "```", wide, "```", "", `| ${"a wide column | ".repeat(12)}`, `|${" --- |".repeat(12)}`, `| ${"some longer words here | ".repeat(12)}`, "", "x".repeat(300), "", `https://example.com/${"y".repeat(300)}`].join("\n");
  for (const size of [PHONE, SMALL]) {
    await onAPage(`page1-wide-${size.width}`, async (page) => {
      await showCard(page, aPost({ body }));
      const block = page.locator(".post-body pre, .post-codeblock").first();
      await block.waitFor();
      assert.equal(await sidewaysRoom(page), 0, `the page can be pushed sideways at ${size.width}`);
      assert.equal(await block.evaluate((node) => {
        node.scrollLeft = 40;
        return node.scrollWidth > node.clientWidth ? node.scrollLeft > 0 : getComputedStyle(node).whiteSpace.includes("wrap");
      }), true, "the end of a long line of code can be read");
      assert.match(await styleOf(block, "overflow-x"), /auto|scroll/);
      for (const paragraph of await page.locator("p.post-body").all()) {
        assert.equal(await paragraph.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), true, "a long word is cut off");
      }
      const plain = await page.evaluate((words) => {
        const text = Object.assign(document.createElement("pre"), { textContent: words });
        document.querySelector("main").replaceChildren(text);
        text.scrollLeft = 40;
        return text.scrollLeft;
      }, wide);
      assert.ok(plain > 0, "a long line of plain text can't be read to its end");
      assert.equal(await sidewaysRoom(page), 0, "a long line of plain text runs off the screen");
    }, { size });
  }
});

test("the bar is there, makes room for the last words, and leaves while you type", async () => {
  const { person: me, id } = await newMember("bar");
  const [post] = await putPosts([{ by: id, body: "a post on a phone", age: 90 * MINUTE }]);
  await putPosts([1, 2, 3].map((at) => ({ by: id, under: post, age: (60 - at) * MINUTE, body: `an answer, ${at}` })));
  await me.run("page1-bar", async () => {
    const { page } = me;
    await page.setViewportSize(PHONE);
    await me.goto(`/posts/${post}`);
    await card(me, post).waitFor();
    const bar = page.locator(".mobile-bar");
    assert.equal(await bar.isVisible(), true, "the bar at the bottom is the way around on a phone");
    for (const item of await bar.locator(".mobile-bar-item").all()) {
      assert.deepEqual([await onScreen(item), await canBeReached(item)], [true, true], "every part of the bar is on the screen");
      const { height, width } = await item.boundingBox();
      assert.ok(height >= 40 && width >= 40, `too small for a finger: ${width}x${height}`);
    }
    assert.equal(await page.locator("#account-actions").isVisible(), false, "the wide screen's buttons aren't in the header too");
    assert.equal(await sidewaysRoom(page), 0);
    assert.deepEqual(await stickingOut(page, ".post-actions > *, .post-actions button, .post-actions a"), [], "a post's buttons run off the screen");

    const last = page.locator(".site-footer .legal-links a").last();
    await eventually("the footer's last link isn't under the bar", async () => {
      // Every time: a page that's still filling up gets longer.
      await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
      return canBeReached(last);
    });

    const box = page.locator(`#reply-${post}-body`);
    await box.scrollIntoViewIfNeeded();
    await box.focus();
    await bar.waitFor({ state: "hidden" });
    await box.evaluate((node) => node.blur());
    await bar.waitFor();
    await me.expectClean("the bar");
  });
});

test("what the bar's last button opens is on the screen, all of it can be reached, and it closes again", async () => {
  const { person: me } = await newMember("more");
  await me.run("page1-more", async () => {
    const { page } = me;
    for (const size of [PHONE, SMALL]) {
      await page.setViewportSize(size);
      await me.goto("/rules");
      const toggle = page.locator(".mobile-bar .nav-menu-toggle");
      await toggle.click();
      const panel = page.locator("#nav-mobile-more-panel");
      await panel.waitFor();
      await eventually(`the sheet is off the screen at ${size.width}`, () => onScreen(panel));
      const [sheet, bar] = [await panel.boundingBox(), await page.locator(".mobile-bar").boundingBox()];
      assert.ok(sheet.y + sheet.height <= bar.y + 2, "the sheet lies over the bar that closes it");
      for (const entry of [panel.locator("a").first(), panel.locator('[data-action="logout"]'), panel.locator("select")]) {
        await entry.scrollIntoViewIfNeeded();
        await eventually("something in the sheet can't be pressed", () => canBeReached(entry));
      }
      assert.equal(await sidewaysRoom(page), 0);
      await toggle.click();
      await panel.waitFor({ state: "hidden" });
    }
    await me.expectClean("the sheet");
  });
});

test("settings on a phone: the row of tabs slides, the page stays, and every tab can be pressed", async () => {
  const { person: me } = await newMember("tabsrow");
  await me.run("page1-settings-phone", async () => {
    const { page } = me;
    await page.setViewportSize(PHONE);
    await me.goto("/?settings");
    const tabs = page.locator(".settings-tab");
    await tabs.first().waitFor();
    assert.match(await styleOf(tabs.first().locator(".."), "overflow-x"), /auto|scroll/);
    for (const tab of await tabs.all()) {
      await tab.click();
      assert.equal(await tab.getAttribute("aria-selected"), "true");
      await eventually("the tab is on the screen", () => canBeReached(tab));
      await eventually("its part fits", async () => (await sidewaysRoom(page)) === 0);
      const wide = await stickingOut(page, '[role="tabpanel"]:not([hidden]) input, [role="tabpanel"]:not([hidden]) select, [role="tabpanel"]:not([hidden]) button, [role="tabpanel"]:not([hidden]) textarea');
      assert.deepEqual(wide, [], `${await tab.textContent()}: something runs off the screen`);
    }
  });
});

// Wempo, 2026-12-31: the box was 30px wide in a window of 900.
test("the search box is wide enough to type in at every width, signed in and out, also in languages with longer words", async () => {
  // Every 20px, and both sides of each step in the styles.
  const WIDTHS = [...Array.from({ length: 55 }, (_, step) => 320 + step * 20), 641, 899, 1159].sort((a, b) => a - b);
  const measure = async (person, who) => {
    const { page } = person;
    for (const language of ["en", "bg", "fil"]) {
      await page.evaluate((code) => localStorage.setItem("wempo-locale", code), language);
      await person.goto("/leaderboard");
      assert.equal(await page.evaluate(() => document.documentElement.lang), language);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 700 });
        const wide = await page.locator("#search-query").evaluate((node) => node.getBoundingClientRect().width);
        assert.ok(wide >= 200, `${who}, ${language}: ${Math.round(wide)}px wide in a window of ${width}`);
        assert.deepEqual(await stickingOut(page, ".site-header *"), [], `${who}, ${language}: the header sticks out at ${width}`);
      }
    }
  };
  const { person } = await newMember("searchwidth");
  await person.run("page1-search-width", () => measure(person, "signed in"));
  const guest = await Person.open("searchguest");
  await guest.run("page1-search-width-guest", async () => {
    await guest.goto("/leaderboard");
    await measure(guest, "signed out");
  });
});

test("reading on a phone: the header goes away and comes back, and the menus of a post say their words", async () => {
  const [reader, writer] = [await newMember("phonereader"), await newMember("phonewriter")];
  const [post] = await putPosts([{ by: writer.id, body: `a tall one\n\n${"a line of a long story\n\n".repeat(90)}`, age: 90 * MINUTE }]);
  const [reply] = await putPosts([{ by: writer.id, under: post, body: "an answer with a menu", age: 60 * MINUTE }]);
  await writer.person.close();
  await reader.person.run("page1-phone-read", async () => {
    const { page } = reader.person;
    await page.setViewportSize(PHONE);
    await reader.person.goto(`/posts/${post}`);
    await card(reader.person, post).waitFor();
    const header = page.locator(".site-header");
    const bottom = () => header.evaluate((node) => node.getBoundingClientRect().bottom);
    const to = (top) => page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), top);
    assert.ok(await bottom() > 0);
    await to(900);
    await eventually("the header makes room", async () => (await bottom()) <= 0);
    await to(700);
    await eventually("the header comes back on the way up", async () => (await bottom()) > 20);
    await eventually("it can be pressed", () => canBeReached(header.locator("a").first()));

    const words = (locator) => locator.evaluateAll((all) => all.filter((node) => node.getClientRects().length > 0)
      .map((node) => [node.getAttribute("aria-label"), getComputedStyle(node, "::after").content.replaceAll('"', "")]));
    const more = card(reader.person, post).locator(".thread-more-toggle");
    await more.scrollIntoViewIfNeeded();
    await more.click();
    const panel = card(reader.person, post).locator(".thread-more-panel");
    await panel.waitFor();
    assert.deepEqual(await stickingOut(page, ".thread-more-panel, .thread-more-panel *"), [], "the open menu runs off the screen");
    const inThread = await words(panel.locator(".icon-button"));
    assert.ok(inThread.length > 0);
    for (const [name, shown] of inThread) assert.equal(shown, name, "a button in the open menu is only a picture");

    const answer = card(reader.person, reply);
    await answer.scrollIntoViewIfNeeded();
    await answer.locator('[aria-haspopup="menu"], .post-more-toggle').first().click();
    const menu = page.locator(".post-more-menu:not([hidden])");
    await menu.waitFor();
    assert.deepEqual(await stickingOut(page, ".post-more-menu:not([hidden])"), [], "a reply's menu is off the screen");
    const inReply = await words(menu.locator(".icon-button"));
    for (const [name, shown] of inReply) assert.equal(shown, name, "a line in the menu is only a picture");
    for (const entry of await menu.locator('[role^="menuitem"]').all()) {
      await entry.scrollIntoViewIfNeeded();
      await eventually("a line of the menu is covered", () => canBeReached(entry));
    }
    await page.keyboard.press("Escape");
  });
});

const pagesFit = async (person, paths) => {
  const { page } = person;
  await page.setViewportSize(SMALL);
  for (const path of paths) {
    await person.goto(path);
    assert.equal(await sidewaysRoom(page), 0, `${path} can be pushed sideways`);
    assert.deepEqual(await stickingOut(page, "#main-content button, #main-content input, #main-content textarea, #main-content select"), [], `${path}: something to press is off the screen`);
  }
};

test("the lists and texts fit a small phone", async () => {
  const { person: me } = await newMember("fits");
  await me.run("page1-fits", async () => {
    await pagesFit(me, ["/", "/c/general", "/suggestions", "/tags", "/rules", "/about", "/privacy"]);
  });
});

test("what's yours and a thread fit a small phone", async () => {
  const { person: me, id, username } = await newMember("fitstoo");
  const [post] = await putPosts([{ by: id, body: `${"averylongwordwithoutaspace".repeat(8)}\n\nand more`, age: 90 * MINUTE }]);
  await putPosts([{ by: id, under: post, body: "long".repeat(60), age: 60 * MINUTE }]);
  await me.run("page1-fits-own", async () => {
    await pagesFit(me, ["/mine", "/bookmarks", "/take-it-down", "/notifications", `/users/${username}`, `/posts/${post}`, "/?q=words", "/no-such-page"]);
    assert.equal(await me.page.locator("h1, h2").first().textContent(), say("app.notFoundHeading"));
  });
});

test("the leaderboard: the points can be read on a phone, and on a small one the table slides", async () => {
  const { person: me, id } = await newMember("phoneleader");
  await putPosts([{ by: id, body: "a point for me", age: 90 * MINUTE }]);
  await me.run("page1-leaderboard-phone", async () => {
    const { page } = me;
    for (const size of [PHONE, SMALL]) {
      await page.setViewportSize(size);
      await me.goto("/leaderboard");
      const points = page.locator(".leaderboard-table tbody tr").first().locator("td").last();
      await points.waitFor();
      if (size === PHONE) await eventually("the points are off the screen", () => onScreen(points));
      assert.match(await styleOf(page.locator(".leaderboard-table"), "overflow-x"), /auto|scroll/);
      await eventually(`nobody gets to the points at ${size.width}`, async () => {
        await page.locator(".leaderboard-table").evaluate((node) => {
          node.querySelector("tbody tr").scrollIntoView({ block: "center", behavior: "instant" });
          node.scrollTo({ left: node.scrollWidth, behavior: "instant" });
        });
        return canBeReached(points);
      });
      assert.deepEqual([await sidewaysRoom(page), await stickingOut(page, ".leaderboard-table")], [0, []]);
    }
    await me.expectClean("the leaderboard on a phone");
  });
});

test("searching: what you looked for lately lies over the page and can be picked", async () => {
  const { person: me } = await newMember("lately");
  await me.run("page1-lately", async () => {
    const { page } = me;
    await me.goto("/rules");
    await page.evaluate(async () => {
      const { rememberSearch } = await import("/js/read/recent-searches.js");
      for (const words of ["old boats", "Red kites", "red KITES", "  "]) rememberSearch(words);
    });
    const box = page.locator("#search-query");
    const chips = page.locator(".recent-search-chip");
    await eventually("the list opens", async () => {
      await box.evaluate((node) => node.blur());
      await box.focus();
      return chips.first().isVisible();
    });
    assert.deepEqual(await chips.allTextContents(), ["red KITES", "old boats"], "the newest first, each once");
    for (const chip of await chips.all()) await eventually("the list is under the page", () => canBeReached(chip));
    await chips.nth(1).click();
    await eventually("it's searched for", () => new URL(page.url()).searchParams.get("q") === "old boats");
    assert.equal(await box.inputValue(), "old boats");
  });
});
