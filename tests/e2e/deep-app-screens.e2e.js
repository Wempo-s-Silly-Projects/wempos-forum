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

// What the whole page follows: unread alerts, the other tabs, light and dark,
// a language, a table you sort, and reports of what broke.
/* global document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { BASE_URL, closeBrowser } from "./browser.js";
import { guest } from "./deep-app-kit.js";
import { newMember, now, putPosts } from "./deep-read-kit.js";
import { eventually, unique } from "./kit.js";
import { changeRows } from "./rows.js";
import { signOut } from "./visitor-kit.js";

after(closeBrowser);

const HOME_TITLE = say("app.siteName", { siteName: "Wempo's Forum" });
const titled = (page, wanted) => eventually(() => `a page called ${wanted}`, async () => (await page.title()) === wanted);

test("unread alerts: one is a dot, the number is in the tab only for who wants it, and more than 99 is 99+", async () => {
  const { person: me, id } = await newMember("unread");
  await me.run("deep-app-unread", async () => {
    const page = me.page;
    const [post] = await putPosts([{ by: id, body: unique("noticed") }]);
    const [reply] = await putPosts([{ by: id, under: post, body: "hi" }]);
    const alerts = (count) => changeRows(["INSERT INTO notifications (user_id, target_post_id, reply_id, created_at) SELECT ?, ?, ?, ? FROM json_each(?)",
      id, post, reply, now(), JSON.stringify(Array(count).fill(0))]);
    const dot = page.locator("#notification-bell [data-notification-count]");
    const shows = async (title, name) => {
      await me.goto("/rules");
      await page.locator("#notification-bell").waitFor();
      await titled(page, `${title}${say("app.pageRules")} · ${HOME_TITLE}`);
      assert.equal(await page.locator("#notification-bell").getAttribute("aria-label"), name);
      return dot.isVisible();
    };
    assert.equal(await shows("", say("bell.label")), false);
    await alerts(1);
    assert.equal(await shows("", say("bell.labelUnread", { count: 1 })), true, "one is enough for the dot");
    await page.evaluate(() => localStorage.setItem("forum-tab-unread", "on"));
    await shows("(1) ", say("bell.labelUnread", { count: 1 }));
    await alerts(98);
    await shows("(99) ", say("bell.labelUnread", { count: 99 }));
    await alerts(1);
    await shows("(99+) ", say("bell.labelUnread", { count: 100 }));
    await page.evaluate(() => localStorage.setItem("forum-tab-unread", "off"));
    await shows("", say("bell.labelUnread", { count: 100 }));
    await me.expectClean("the alerts");
  });
});

test("two tabs: light and dark and signing out reach the other one, and the device's own look is followed again", async () => {
  const { person: me } = await newMember("tabs");
  await me.run("deep-app-tabs", async () => {
    const page = me.page;
    await me.goto("/rules");
    const second = await me.context.newPage();
    await second.goto(`${BASE_URL}/tags`);
    await second.locator("#account-actions .nav-account").waitFor();
    const look = (tab) => tab.evaluate(() => document.documentElement.dataset.theme);
    const saved = () => page.evaluate(() => localStorage.getItem("forum-theme"));
    const toggle = page.locator("#theme-toggle");
    assert.deepEqual([await look(page), await toggle.getAttribute("aria-label")], ["light", say("theme.switchToDark")]);
    await toggle.click();
    assert.deepEqual([await look(page), await toggle.getAttribute("aria-label"), await saved()], ["dark", say("theme.switchToLight"), "dark"]);
    await eventually("the other tab is dark too", async () => (await look(second)) === "dark");
    await page.reload();
    assert.equal(await look(page), "dark", "remembered");
    // The button works from the moment its label is right.
    await eventually("the button is ready", async () => (await toggle.getAttribute("aria-label")) === say("theme.switchToLight"));
    await toggle.click();
    assert.deepEqual([await look(page), await saved()], ["light", "system"], "what the device has anyway isn't a choice");
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.reload();
    await eventually("it follows the device", async () => (await look(page)) === "dark");

    await signOut(me);
    await second.locator('#account-actions a[href="/signin"]').waitFor();
    assert.equal(await second.locator("#account-actions .nav-account").count(), 0, "signed out here is signed out there");
  });
});

test("the live line hears which post you read and when you leave it, and what it says about alerts shows at once", async () => {
  const { person: me, id } = await newMember("online");
  await me.run("deep-app-live", async () => {
    const page = me.page;
    const [post] = await putPosts([{ by: id, body: unique("watched") }]);
    const heard = [];
    let line;
    await page.routeWebSocket("**/api/live", (socket) => {
      line = socket;
      socket.onMessage((message) => heard.push(JSON.parse(message).watch));
      socket.send(JSON.stringify({ t: "hello", unread: 0, online: [] }));
    });
    await me.goto(`/posts/${post}`);
    await eventually("the post is watched", () => heard.at(-1) === post);
    line.send(JSON.stringify({ t: "unread", count: 2 }));
    await page.locator("#notification-bell [data-notification-count]").waitFor();
    await page.locator(".site-header a[href='/']").first().click();
    await eventually("nothing is watched any more", () => heard.at(-1) === 0);
    await me.expectClean("the live line");
  });
});

test("a table sorts by its numbers, both ways, by mouse and keyboard", async () => {
  const me = await guest();
  await me.run("deep-app-sorting", async () => {
    const page = me.page;
    await page.evaluate(async () => {
      const { polish } = await import("/js/core/polish.js");
      const table = Object.assign(document.createElement("table"), { className: "leaderboard-table" });
      const fill = (row, tag, words) => words.forEach((text) => row.append(Object.assign(document.createElement(tag), { textContent: text })));
      fill(table.createTHead().insertRow(), "th", ["name", "points"]);
      const body = table.createTBody();
      for (const row of [["Zoe", "9"], ["anna", "1,200"], ["Bob", "10"]]) fill(body.insertRow(), "td", row);
      const box = document.createElement("div");
      box.append(table);
      document.querySelector("#main-content").replaceChildren(box);
      polish(box);
    });
    const names = () => page.locator(".leaderboard-table tbody tr td:first-child").allTextContents();
    const header = (index) => page.locator(".leaderboard-table th").nth(index);
    await header(1).click();
    assert.deepEqual([await names(), await header(1).getAttribute("aria-sort")], [["Zoe", "Bob", "anna"], "ascending"]);
    await header(1).focus();
    await page.keyboard.press("Enter");
    assert.deepEqual([await names(), await header(1).getAttribute("aria-sort")], [["anna", "Bob", "Zoe"], "descending"]);
    await header(0).click();
    assert.deepEqual([await names(), await header(0).getAttribute("aria-sort"), await header(1).getAttribute("aria-sort")], [["anna", "Bob", "Zoe"], "ascending", null]);
    await me.expectClean("sorting");
  });
});

test("a language read from right to left turns the page, and stays after a reload", async () => {
  const me = await guest();
  await me.run("deep-app-language", async () => {
    const page = me.page;
    // Picking a language loads the page again, so a look can come in between.
    const now = () => page.evaluate(() => [document.documentElement.lang, document.documentElement.dir, localStorage.getItem("wempo-locale")]).catch(() => []);
    await page.locator("#account-actions .language-picker select").selectOption("he");
    await eventually("the page turned", async () => (await now()).join() === "he,rtl,he");
    await page.reload();
    await eventually("still turned", async () => (await now()).join() === "he,rtl,he");
    assert.notEqual(await page.locator('#account-actions a[href="/signin"]').textContent(), say("common.signIn"));
    await page.locator("#account-actions .language-picker select").selectOption("de");
    await eventually("and back", async () => (await now()).join() === "de,ltr,de");
    await me.expectClean("the languages");
  });
});

test("a broken script is reported without an address, and not at all when the browser asks for privacy", async () => {
  const reports = async (privacy) => {
    const me = await guest(`reporter-${privacy}`);
    const sent = [];
    await me.run(`deep-app-reports-${privacy}`, async () => {
      const page = me.page;
      await page.route("**/api/client-errors", (route) => {
        sent.push(route.request().postDataJSON());
        return route.fulfill({ status: 204 });
      });
      await page.addInitScript((wish) => {
        Object.defineProperty(Navigator.prototype, "sendBeacon", { value: undefined, configurable: true });
        if (wish !== "none") Object.defineProperty(Navigator.prototype, wish, { get: () => (wish === "doNotTrack" ? "1" : true), configurable: true });
      }, privacy);
      for (const path of ["/rules", "/no/such/secret-place"]) {
        await me.goto(path);
        await page.locator('#account-actions a[href="/signin"]').waitFor();
        await page.evaluate(async () => {
          const { reportError } = await import("/js/core/telemetry.js");
          reportError("window-error", new Error("it broke"));
        });
      }
      await me.settle();
      await me.expectClean("the reports");
    });
    return sent;
  };
  const [all, ...none] = [await reports("none"), await reports("globalPrivacyControl"), await reports("doNotTrack")];
  assert.deepEqual(all.map(({ route, kind, message }) => [route, kind, message]), [["rules", "window-error", "it broke"], ["home", "window-error", "it broke"]]);
  assert.doesNotMatch(JSON.stringify(all), /secret-place/);
  assert.deepEqual(none, [[], []]);
});
