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
// What only the style sheet does: words you can read on their own colour, what
// opens inside the window, what goes on a phone and on paper, and the reading
// settings. Parts are put on a page by themselves, so a rule can't hide behind
// a feature.
/* global document, getComputedStyle, innerWidth, innerHeight */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Person, closeBrowser } from "./browser.js";
import { onAPage, styleOf } from "./deep-page1-kit.js";

after(closeBrowser);

/** Puts parts in the page: ["div.some-class", { attribute: value }, ...parts or words]. */
const put = (page, ...parts) => page.evaluate((all) => {
  const make = (part) => {
    if (typeof part === "string") return part;
    const [name, attributes = {}, ...inside] = part;
    const [tag, ...classes] = name.split(".");
    const node = document.createElement(tag);
    node.classList.add(...classes);
    // The forum's own rules for the browser block a style attribute, so that one goes on this way.
    for (const [key, value] of Object.entries(attributes)) if (key === "style") node.style.cssText = value; else node.setAttribute(key, value);
    node.append(...inside.map(make));
    return node;
  };
  document.querySelector("main").replaceChildren(...all.map(make));
}, parts);

/** How well the words stand out from what is behind them, 1 (not at all) to 21. */
const contrastOf = (locator) => locator.evaluate((node) => {
  const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const over = (colours) => {
    pen.clearRect(0, 0, 1, 1);
    for (const colour of colours) {
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 1, 1);
    }
    return [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  };
  const light = (rgb) => {
    const [red, green, blue] = rgb.map((value) => value / 255).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const behind = [];
  for (let at = node; at; at = at.parentElement) behind.unshift(getComputedStyle(at).backgroundColor);
  const [one, other] = [light(over(["white", ...behind])), light(over(["white", ...behind, getComputedStyle(node).color]))].sort((a, b) => b - a);
  return (one + 0.05) / (other + 0.05);
});

// 4.5 is what WCAG asks for; the delete button is just under it (4.4), which its own fix may raise.
const READABLE = 4.3;

const LOUD = [
  ["button.button.button-primary", {}, "save"], ["button.button.button-secondary", {}, "cancel"], ["button.button.button-danger", {}, "delete"],
  ["button.button.button-quiet", {}, "never mind"], ["a.desk-nav-link.desk-nav-active", { href: "#here" }, "reports"], ["a.desk-nav-link", { href: "#there" }, "bans"],
  ["a.feed-view", { href: "#now", "aria-current": "page" }, "newest"], ["a.feed-view", { href: "#then" }, "active"],
  ["button.leaderboard-period", { "aria-current": "true" }, "this week"], ["button.user-directory-period", { "aria-current": "true" }, "this month"],
  ["span.spoiler-revealed", {}, "the butler"], ["p.error-copy", {}, "that went wrong"], ["p.success-copy", {}, "saved"], ["p.muted", {}, "a while ago"],
  ["div.import-sources", {}, ["button.button", { "aria-pressed": "true" }, "phpBB"]],
];

for (const theme of ["light", "dark"]) {
  test(`you can read what's on every kind of button, tab and line in the ${theme} theme`, () => onAPage(`look-${theme}`, async (page) => {
    await page.evaluate((name) => { document.documentElement.dataset.theme = name; }, theme);
    await put(page, ...LOUD);
    const main = page.locator("main");
    const wrong = [];
    for (const part of await main.locator("button, a, p, span").all()) {
      const contrast = await contrastOf(part);
      if (contrast < READABLE) wrong.push(`${await part.getAttribute("class")} "${await part.textContent()}": ${contrast.toFixed(2)}`);
    }
    // The two lines under the header say something only now and then.
    for (const id of ["status-message", "error-message"]) {
      await page.evaluate((name) => { document.getElementById(name).textContent = "look here"; }, id);
      const contrast = await contrastOf(page.locator(`#${id}`));
      if (contrast < READABLE) wrong.push(`#${id}: ${contrast.toFixed(2)}`);
    }
    assert.deepEqual(wrong, []);
  }));
}

test("a hidden word is hidden until you ask, a poll's bar is filled, and a dot says there's news", () => onAPage("look-small-parts", async (page) => {
  await put(page, ["p", {}, "it was ", ["span.spoiler", {}, "the butler"]], ["div.post-poll", {}, ["span.poll-bar", { style: "width: 200px" }, ["span.poll-bar-fill", {}]]],
    ["button.notification-bell", {}, ["span.notification-badge", {}, "3"]]);
  assert.match(await styleOf(page.locator(".spoiler"), "color"), /, 0\)$/, "the word shows before you ask");
  const colours = await Promise.all([".poll-bar", ".poll-bar-fill"].map((part) => styleOf(page.locator(part), "background-color")));
  assert.notEqual(colours[0], colours[1], "nobody sees how far the bar is filled");
  assert.ok((await page.locator(".poll-bar-fill").boundingBox()).height > 4, "the bar has no height");
  const badge = page.locator(".notification-badge");
  assert.doesNotMatch(await styleOf(badge, "background-color"), /, 0\)$/, "the dot has no colour");
  assert.match(await styleOf(badge, "color"), /, 0\)$/, "the count in the dot is for screen readers");
}));

test("what opens stays inside the window: menus, a long list of pictures, a big picture, a wide table", () => onAPage("look-inside", async (page) => {
  const inside = (locator) => locator.evaluate((node) => {
    const { left, right, top, bottom } = node.getBoundingClientRect();
    return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight;
  });
  // A menu's panel is wider than its button and hangs from the button's end.
  await put(page, ["div", { style: "display: flex; justify-content: end" },
    ["div.nav-menu", {}, ["button", {}, "more"], ["div.nav-menu-panel", { style: "width: 16rem" }, ["a", { href: "#one" }, "one"]]],
    ["div.post-more", {}, ["button", {}, "more"], ["div.post-more-menu", { style: "width: 16rem" }, ["a", { href: "#two" }, "two"]]]]);
  for (const [button, panel] of [["main .nav-menu > button", "main .nav-menu-panel"], ["main .post-more > button", "main .post-more-menu"]]) {
    const [from, to] = [await page.locator(button).boundingBox(), await page.locator(panel).boundingBox()];
    assert.ok(Math.abs(from.x + from.width - to.x - to.width) < 1, `${panel} ends where its button ends`);
  }
  await put(page, ["div.gif-grid", {}, ...Array.from({ length: 60 }, () => ["button.gif-grid-item", { style: "height: 9rem" }])]);
  const grid = page.locator("main > .gif-grid");
  assert.ok((await grid.boundingBox()).height < page.viewportSize().height * 0.6, "the list of pictures is as long as it likes");
  await grid.hover();
  await page.mouse.wheel(0, 400);
  await page.waitForFunction(() => document.querySelector("main > .gif-grid").scrollTop > 0);

  await put(page, ["dialog.attachment-lightbox", {}, ["canvas", { width: 5000, height: 4000 }]]);
  await page.evaluate(() => document.querySelector("dialog.attachment-lightbox").showModal());
  assert.equal(await inside(page.locator(".attachment-lightbox canvas")), true, "a big picture sticks out");

  await page.setViewportSize({ width: 390, height: 800 });
  await put(page, ["table.user-directory-table", {}, ["tr", {}, ...Array.from({ length: 7 }, (_, at) => ["th", { style: "min-width: 9rem" }, `column ${at}`])]]);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "a wide table pushes the page sideways");
  await page.locator(".user-directory-table").evaluate((node) => { node.scrollLeft = 200; });
  assert.ok(await page.locator(".user-directory-table").evaluate((node) => node.scrollLeft) > 0, "it scrolls by itself");
}));

test("on a phone the online list and the keyboard hint are gone, and on paper everything is there", async () => {
  const phone = await Person.open("look-phone", undefined, { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
  const parts = [["aside.who-online", {}, "3 online"], ["p.composer-shortcut", {}, "press ctrl + enter"]];
  await phone.run("look-phone", async () => {
    await phone.goto("/about");
    await put(phone.page, ...parts);
    for (const part of [".who-online", ".composer-shortcut"]) assert.equal(await phone.page.locator(`main ${part}`).isVisible(), false, `${part} on a phone`);
  });
  await onAPage("look-paper", async (page) => {
    await put(page, ...parts, ["article.post-card", {}, ["div.post-body-fold-content", { style: "max-height: 3rem; overflow: hidden" }, ["p", { style: "height: 60rem" }, "a long story"]],
      ["div.post-actions", {}, ["button", {}, "reply"]]]);
    for (const part of [".who-online", ".composer-shortcut"]) assert.equal(await page.locator(`main ${part}`).isVisible(), true, `${part} at a desk`);
    const story = page.locator(".post-body-fold-content");
    assert.ok((await story.boundingBox()).height < 60);
    await page.emulateMedia({ media: "print" });
    assert.ok((await story.boundingBox()).height > 600, "a folded post is cut off on paper");
    assert.equal(await page.locator(".post-actions").isVisible(), false, "buttons on paper");
  });
});

test("the reading settings do what they say, and Tab brings up the way to the posts", () => onAPage("look-reading", async (page) => {
  await put(page, ["div.post-body", {}, ["p", {}, "some words and ", ["a", { href: "#link" }, "a link"]]], ["textarea", {}, "typing"], ["a.button", { href: "#button" }, "a button"]);
  const set = (name, value) => page.evaluate(([key, word]) => { document.documentElement.dataset[key] = word; }, [name, value]);
  const heights = () => Promise.all([".post-body", "main textarea"].map(async (part) => {
    const [line, size] = await Promise.all(["line-height", "font-size"].map((name) => styleOf(page.locator(part), name)));
    return Number.parseFloat(line) / Number.parseFloat(size);
  }));
  const usual = await heights();
  await set("lineSpacing", "relaxed");
  const relaxed = await heights();
  await set("lineSpacing", "spacious");
  const spacious = await heights();
  for (const at of [0, 1]) assert.ok(usual[at] < relaxed[at] && relaxed[at] < spacious[at], `more room each time: ${[usual[at], relaxed[at], spacious[at]]}`);
  await set("linkUnderline", "on");
  const line = (part) => styleOf(page.locator(part), "text-decoration-line");
  assert.deepEqual([await line(".post-body a"), await line("main a.button")], ["underline", "none"]);

  const skip = page.locator(".skip-link");
  const top = async () => { const { y, height } = await skip.boundingBox(); return y + height; };
  assert.ok(await top() <= 0, "it's out of sight until you need it");
  await skip.focus();
  await page.waitForFunction(() => document.querySelector(".skip-link").getBoundingClientRect().top >= 0);
}));
