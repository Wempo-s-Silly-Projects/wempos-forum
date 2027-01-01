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

// The forum on a tablet: the menu is a rail down the side that stays in view,
// everything is big enough for a finger, and lying down the boards stand
// beside the posts. A laptop of the same width keeps its header.
/* global Image, document, getComputedStyle, innerHeight, innerWidth, scrollTo */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { canBeReached, sidewaysRoom } from "./deep-page1-kit.js";
import { asks } from "./deep-read-kit.js";
import { eventually } from "./kit.js";

after(closeBrowser);

const TOUCH = { hasTouch: true, isMobile: true };
const SIZES = {
  "a small one": { width: 744, height: 1133 },
  "a big one": { width: 820, height: 1180 },
  "one lying down": { width: 1180, height: 820 },
  "a phone lying down": { width: 844, height: 390 },
};
const FINGER = 43.5;
const LYING_DOWN = SIZES["one lying down"];

/** Opens the forum as member_a on a screen of this size and runs the check. */
async function onATablet(label, viewport, check, device = TOUCH) {
  const person = await Person.open(label, "member_a", { ...device, viewport });
  await person.run(label, () => check(person.page, person));
}

const boxOf = async (locator) => {
  const box = await locator.boundingBox();
  assert.ok(box, `${locator} isn't on the page`);
  return box;
};

/** What's too small to hit with a finger, as "class widthxheight". Boxes to tick have their label. */
const tooSmall = (page) => page.evaluate((finger) => [...document.querySelectorAll("button, a.button, a.feed-tab, a.feed-view, summary, select, input:not([type=checkbox], [type=radio], [type=color])")]
  .filter((node) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !node.matches(".clr-field button"))
  .map((node) => ({ name: node.className || node.tagName, ...node.getBoundingClientRect().toJSON() }))
  .filter(({ width, height }) => width > 2 && (width < finger || height < finger))
  .map(({ name, width, height }) => `${name} ${Math.round(width)}x${Math.round(height)}`), FINGER);

for (const [kind, size] of Object.entries(SIZES)) {
  test(`${kind}: the rail is always there, beside the page, and what "more" opens fits`, async () => {
    await onATablet(`tablet-rail-${size.width}`, size, async (page, person) => {
      await person.goto("/");
      const rail = page.locator(".mobile-bar");
      await rail.locator("#mobile-profile").waitFor();
      await page.locator(".post-card").first().waitFor();
      assert.equal(await page.locator("#account-actions").isVisible(), false, "the header has the same menu again");
      await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
      for (const item of await rail.locator(".mobile-bar-item").all()) assert.equal(await canBeReached(item), true, "a part of the rail can't be pressed");
      const side = await boxOf(rail);
      assert.ok(side.height > side.width, "it runs along the bottom, like on a phone");
      assert.ok((await boxOf(page.locator("main"))).x >= side.x + side.width, "the rail lies on the page");
      assert.equal(await sidewaysRoom(page), 0);

      const toggle = rail.locator(".nav-menu-toggle");
      await toggle.click();
      const panel = page.locator("#nav-mobile-more-panel");
      await panel.waitFor();
      const { x, y, width, height } = await boxOf(panel);
      const screen = await page.evaluate(() => [innerWidth, innerHeight]);
      assert.ok(x >= side.x + side.width && y >= 0 && x + width <= screen[0] && y + height <= screen[1], "the menu is off the screen or on the rail");
      for (const entry of [panel.locator("a").first(), panel.locator('[data-action="logout"]'), panel.locator("select")]) {
        await entry.scrollIntoViewIfNeeded();
        await eventually("something in the menu can't be pressed", () => canBeReached(entry));
      }
      await toggle.click();
      await panel.waitFor({ state: "hidden" });
    });
  });
}

test("everything on the main pages is big enough for a finger, and the keyboard tips are gone", async () => {
  await onATablet("tablet-fingers", SIZES["a small one"], async (page, person) => {
    for (const path of ["/", "/users/member_b", "/?settings"]) {
      await person.goto(path);
      await page.locator("main :is(button, select)").first().waitFor();
      assert.deepEqual(await tooSmall(page), [], path);
      assert.equal(await sidewaysRoom(page), 0, path);
    }
    await person.goto("/");
    await page.locator(".post-card .post-time, .post-card time").first().waitFor();
    assert.equal(await page.locator(".composer-shortcut, .post-keys-hint").filter({ visible: true }).count(), 0);
    const post = await page.locator("article.post-card").first().getAttribute("data-post-id");
    await asks(person, "POST", `/api/posts/${post}/replies`, { body: "typed with a finger" }, 201);
    await person.goto(`/posts/${post}`);
    await page.locator("main .post-keys-hint").waitFor({ state: "attached" });
    assert.equal(await page.locator("main :is(.post-keys-hint, .shortcut-sheet)").filter({ visible: true }).count(), 0, "keyboard tips above the replies");
  });
});

test("lying down, the boards stand beside the posts and stay in view", async () => {
  await onATablet("tablet-boards", LYING_DOWN, async (page, person) => {
    await person.goto("/");
    const boards = page.locator(".feed-tabs");
    const list = page.locator(".post-list");
    await list.locator(".post-card").first().waitFor();
    const [left, right] = [await boxOf(boards), await boxOf(list)];
    assert.ok(left.x + left.width <= right.x, "the boards aren't beside the posts");
    await list.locator(".post-card").last().scrollIntoViewIfNeeded();
    for (const board of await boards.locator("a").all()) assert.equal(await canBeReached(board), true, "a board scrolled away");
  });
});

test("the rail shows a dot when something new came in, and says how many", async () => {
  await onATablet("tablet-dot", LYING_DOWN, async (page, person) => {
    await person.goto("/about");
    const alerts = page.locator('.mobile-bar-item[href="/notifications"]');
    await alerts.waitFor();
    await page.evaluate(async () => (await import("/js/core/nav.js")).setUnread(3));
    assert.equal(await alerts.locator("[data-notification-count]").isVisible(), true);
    assert.match(await alerts.getAttribute("aria-label"), /\b3\b/);
    await page.evaluate(async () => (await import("/js/core/nav.js")).setUnread(0));
    assert.equal(await alerts.locator("[data-notification-count]").isVisible(), false);
  });
});

test("a laptop of the same width keeps its header, without a rail", async () => {
  await onATablet("tablet-laptop", LYING_DOWN, async (page, person) => {
    await person.goto("/");
    await page.locator("#notification-bell").waitFor();
    assert.equal(await page.locator(".mobile-bar").isVisible(), false);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).paddingInlineStart), "0px");
  }, {});
});

test("the pictures for the home screen show the W from icon.svg, in its colors", async () => {
  await onATablet("tablet-home-icons", SIZES["a big one"], async (page, person) => {
    await person.goto("/rules");
    for (const [name, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["apple-touch-icon.png", 180]]) {
      const seen = await page.evaluate(async (src) => {
        const picture = Object.assign(new Image(), { src });
        await picture.decode();
        const { naturalWidth: width, naturalHeight: height } = picture;
        const pen = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d");
        pen.drawImage(picture, 0, 0);
        const at = (x, y) => [...pen.getImageData(Math.round(x * width), Math.round(y * height), 1, 1).data].join();
        const { data } = pen.getImageData(0, 0, width, height);
        let yellow = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i] === 243 && data[i + 1] === 207 && data[i + 2] === 103) yellow += 1;
        return { width, height, edge: at(0.5, 0.03), betweenLegs: at(0.5, 0.65), yellow: yellow / (width * height), corner: at(0, 0) };
      }, `/icons/${name}`);
      assert.deepEqual([seen.width, seen.height], [size, size], name);
      assert.deepEqual([seen.edge, seen.betweenLegs], ["29,22,13,255", "29,22,13,255"], `${name} has another background`);
      assert.ok(seen.yellow > 0.05 && seen.yellow < 0.2, `${name} has no yellow W: ${seen.yellow}`);
      // iOS rounds the corners itself and fills see-through ones with black.
      if (name === "apple-touch-icon.png") assert.equal(seen.corner, "29,22,13,255", name);
    }
  });
});
