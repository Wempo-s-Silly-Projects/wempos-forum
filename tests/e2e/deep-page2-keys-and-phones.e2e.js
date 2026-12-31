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

// Things that only went wrong for some people: with a keyboard, on a phone,
// or with animations switched off.
/* global document, getComputedStyle */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { draw, lists, onAPlayedPage, pretendUser } from "./deep-page2-kit.js";
import { eventually, waitForFocus } from "./kit.js";

after(closeBrowser);

const LONG = "averylongwordwithoutanybreak".repeat(12);

test("taking a row off a list keeps the keyboard in the list, but never pulls it back from elsewhere", async () => {
  let words = ["one", "two", "three"].map((word) => ({ action: "block", word }));
  let hold = null;
  await onAPlayedPage("page2-list-keys", async ({ method, path }) => {
    if (!path.startsWith("/api/admin/watched-words")) return undefined;
    if (method === "GET") {
      await hold;
      return { words };
    }
    words = words.slice(1);
    return {};
  }, async (page) => {
    await draw(page, "desk/word-lists", "watchedWords", { words });
    const list = page.locator(".watched-words-list");
    const removes = list.getByRole("button", { name: say("watchedWords.remove") });
    await removes.first().focus();
    await page.keyboard.press("Enter");
    await lists(list.locator("code"), ["two", "three"]);
    await waitForFocus(list);

    let letGo;
    hold = new Promise((resolve) => { letGo = resolve; });
    await removes.first().focus();
    await page.keyboard.press("Enter");
    const box = page.locator("[name=word]");
    await box.focus();
    letGo();
    await lists(list.locator("code"), ["three"]);
    await waitForFocus(box, "the list takes the keyboard from somebody who went on typing");
  });
});

test("with animations off the badge star stands still, and it's there", async () => {
  await onAPlayedPage("page2-still-star", () => undefined, async (page) => {
    await pretendUser(page, { id: 9, username: "fish", role: "member" });
    await page.evaluate(async () => {
      const line = Object.assign(document.createElement("p"), { className: "profile-next-badge", textContent: "20 to go" });
      line.dataset.funBadge = "profile.badgeNew";
      document.querySelector("#main-content").replaceChildren(line);
      await (await import("/js/fun/effects.js")).runEffects(document);
    });
    const star = page.locator(".fun-badge-art svg path").first();
    const width = () => star.evaluate((node) => node.getBoundingClientRect().width);
    await eventually("the star can't be seen", async () => await width() > 5);
  });
});

test("on a phone the desk's appeals, staff log and site health stay on the screen", async () => {
  const speed = { band: "needs-improvement", p75: 1234.4, count: 1200 };
  const pages = [
    ["desk/people-pages", "appeals", { appeals: [{ id: 1, kind: "ban", status: "pending", username: "fish", body: LONG, createdAt: "2026-03-01T10:00:00Z" }] }, ".appeal-body"],
    ["desk/staff-log", "staffLog", { actions: [{ at: "2026-03-01T10:00:00Z", actor: { username: "admin_c" }, method: "POST", path: `/${LONG}` }], nextBefore: null }, ".desk-cases-events li"],
    ["desk/health", "siteHealth", {
      health: { retentionDays: 45, rows: [{ route: "/posts/:id", metric: "LCP", week: speed, month: speed }] },
      seen: { enabled: true, days: 7, retentionDays: 60, totals: [], routes: [], referrers: [] },
      pushed: { configured: true, membersOn: 0, membersSignedIn: 0, daily: [] },
    }, ".health-table"],
  ];
  for (const width of [390, 320]) {
    await onAPlayedPage(`page2-phone-${width}`, () => undefined, async (page) => {
      for (const [file, name, data, part] of pages) {
        await draw(page, file, name, data);
        await page.locator(part).first().waitFor();
        // The page cuts off what sticks out, so ask how far its parts want to go.
        const end = await page.evaluate(() => {
          const scrolls = (node) => ["auto", "scroll"].includes(getComputedStyle(node).overflowX);
          const main = document.querySelector("#main-content");
          const inside = (node) => node !== main && (scrolls(node) || inside(node.parentElement));
          return Math.max(...[...main.querySelectorAll("*")].filter((node) => !inside(node.parentElement))
            .map((node) => node.getBoundingClientRect().left + (scrolls(node) ? node.clientWidth : Math.max(node.clientWidth, node.scrollWidth))));
        });
        assert.ok(end <= width, `${name} goes on to ${Math.round(end)} px on a screen of ${width}`);
      }
    }, { size: { width, height: 800 } });
  }
});
