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

// The look of small parts, by what a person would notice: words don't stick to
// the edge of their box, no button is the browser's own grey one, rows are
// rows, lists don't lean to the right, and what should grow grows.
/* global document, getComputedStyle, NodeFilter */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { onAPage, showText, sidewaysRoom, styleOf } from "./deep-page1-kit.js";

after(closeBrowser);

/** Puts parts in the page: ["div.some-class", { attribute: value }, ...parts or words]. */
const put = (page, ...parts) => page.evaluate((all) => {
  const make = (part) => {
    if (typeof part === "string") return part;
    const [name, attributes = {}, ...inside] = part;
    const [tag, ...classes] = name.split(".");
    const node = document.createElement(tag);
    node.classList.add(...classes);
    for (const [key, value] of Object.entries(attributes)) if (key === "style") node.style.cssText = value; else node.setAttribute(key, value);
    node.append(...inside.map(make));
    return node;
  };
  document.querySelector("main").replaceChildren(...all.map(make));
}, parts);

/** Per class: how far the first words are from the start edge of the box, and the last ones from its end. */
const roomIn = (page, names) => page.evaluate((all) => all.map((name) => {
  const box = document.querySelector(`main .${name}`);
  const edge = box.getBoundingClientRect();
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  let [left, right, top, bottom] = [Infinity, Infinity, Infinity, Infinity];
  while (walk.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(walk.currentNode);
    for (const at of range.getClientRects()) {
      [left, right] = [Math.min(left, at.left - edge.left), Math.min(right, edge.right - at.right)];
      [top, bottom] = [Math.min(top, at.top - edge.top), Math.min(bottom, edge.bottom - at.bottom)];
    }
  }
  return [name, Math.round(left), Math.round(right), Math.round(top), Math.round(bottom)];
}), names);
const boxes = (locator) => locator.evaluateAll((all) => all.map((one) => { const { x, y, width, height } = one.getBoundingClientRect(); return { x, y, width, height, right: x + width, bottom: y + height }; }));
const LONG = "these are so many words that they surely need a second line in any box that is only this wide";

test("words keep off the edges of the box they're in", () => onAPage("more-room", async (page) => {
  const names = ["panel", "attachment-pending", "profile-banned-banner", "flagged-content", "notification-item", "canned-replies-item", "thread-more-panel", "post-quote",
    "edit-history-panel", "preview-replies", "desk-nav-link", "desk-settings-cat", "post-card", "report-card", "ban-card", "welcome-banner", "suggestion-badge", "role-badge"];
  const tagOf = (name) => (["notification-item", "canned-replies-item", "desk-settings-cat"].includes(name) ? "button" : "div");
  await put(page, ["div", { style: "width: 320px" }, ...names.map((name) => [`${tagOf(name)}.${name}`, {}, name.endsWith("badge") ? "new" : LONG])]);
  const tight = (await roomIn(page, names)).filter(([, left, right, top, bottom]) => left < 5 || right < 4 || top < 0 || bottom < 0);
  assert.deepEqual(tight, []);
}));

const BUTTONS = ["footnote-button", "composer-tool", "desk-settings-cat", "canned-replies-item", "post-edited-history", "notification-item", "embed-youtube-play", "embed-model-load", "lightbox-close", "lightbox-step", "emoji-picker-item"];
test("no button is the browser's own grey one, and rows of choices start at the same side", () => onAPage("more-buttons", async (page) => {
  for (const theme of ["light", "dark"]) {
    await page.evaluate((name) => { document.documentElement.dataset.theme = name; }, theme);
    await put(page, ["div", { style: "width: 300px; display: grid" }, ["button", { id: "plain", style: "all: revert" }, "plain"], ...BUTTONS.map((name) => [`button.${name}`, {}, "words"])]);
    const plain = await styleOf(page.locator("#plain"), "background-color");
    const grey = [];
    for (const name of BUTTONS) if (await styleOf(page.locator(`main .${name}`), "background-color") === plain && await styleOf(page.locator(`main .${name}`), "background-image") === "none") grey.push(name);
    assert.deepEqual(grey, [], theme);
  }
  for (const [name, left, right] of await roomIn(page, ["desk-settings-cat", "canned-replies-item", "notification-item"])) assert.ok(left < 20 && right > 100, `${name} doesn't start at the side: ${left}, ${right}`);
  for (const name of ["canned-replies-item", "notification-item"]) {
    const [{ height }] = await boxes(page.locator(`main .${name}`));
    assert.ok(height >= 32, `${name} is only ${height} high`);
  }
  assert.match(await styleOf(page.locator("main .post-edited-history"), "text-decoration-line"), /underline/, "nobody sees that 'edited' can be pressed");
}));

test("lists and rows: the menu goes down, pictures and their close button share a line, and nothing leans", () => onAPage("more-rows", async (page) => {
  const link = (words) => ["li", {}, ["a.desk-nav-link", { href: "#x" }, words]];
  await put(page, ["ul.desk-nav-list", {}, link("reports"), link("bans"), link("tags")], ["ul.personal-tags", {}, ["li", {}, "soup"], ["li", {}, "fish"]],
    ["div.emoji-review-previews", {}, ["span.one", {}, "big"], ["span.two", {}, "small"]], ["div.gif-picker-head", {}, ["h3", {}, "gifs"], ["button.button", {}, "close"]],
    ["div", { style: "display: flex; width: 90px" }, ["span", { style: "flex: 0 0 80px" }, "wide"], ["button.icon-button", { "aria-label": "x" }]],
    ["blockquote.post-quote", {}, "said"], ["div", {}, ["div.form-field.a", {}, ["label", {}, "name"]], ["div.form-field.b", {}, ["label", {}, "words"]]],
    ["div", {}, ["div.post-notice.a", {}, "locked"], ["div.post-notice.b", {}, "slow"]]);
  // Every one of them is said, not only the first.
  const wrong = [];
  const want = (is, what) => { if (!is) wrong.push(what); };
  const [first, second, third] = await boxes(page.locator(".desk-nav-list > li"));
  want(second.y >= first.bottom && third.y >= second.bottom && first.x === third.x, "the menu's lines aren't below each other");
  const [[list], tags] = [await boxes(page.locator(".personal-tags")), await boxes(page.locator(".personal-tags > li"))];
  want(tags[0].x - list.x < 2, "the tags lean to the right");
  want(tags[1].x > tags[0].right, "tags side by side");
  const looks = await boxes(page.locator(".emoji-review-previews > span"));
  want(looks[1].x > looks[0].right + 4, "both sizes side by side, a bit apart");
  const [[head], [close]] = [await boxes(page.locator(".gif-picker-head")), await boxes(page.locator(".gif-picker-head button"))];
  want(Math.abs(head.right - close.right) < 2, "close is at the end of its line");
  const [icon] = await boxes(page.locator("main .icon-button"));
  want(icon.width >= 36 && icon.height >= 36, `a finger can't hit ${icon.width} x ${icon.height}`);
  const quote = page.locator(".post-quote");
  want(Number.parseFloat(await styleOf(quote, "border-inline-start-width")) >= 2 && await styleOf(quote, "border-inline-start-style") === "solid", "a quote has its line");
  for (const name of ["form-field", "post-notice"]) {
    const [above, below] = await boxes(page.locator(`main .${name}`));
    want(below.y - above.bottom >= 6, `two of ${name} stick together`);
  }
  assert.deepEqual(wrong, []);
}));

test("the header: everything on one height, with room between, and the bar on top can be seen", () => onAPage("more-header", async (page) => {
  const middles = (await boxes(page.locator(".header-inner > *:visible"))).filter(({ width }) => width > 0).map(({ y, height }) => y + height / 2);
  assert.ok(middles.length >= 3 && Math.max(...middles) - Math.min(...middles) <= 4, `not on one height: ${middles}`);
  const [[box], [button]] = [await boxes(page.locator(".header-search input")), await boxes(page.locator(".header-search form button").first())];
  assert.ok(button.x - box.right >= 2 || box.x - button.right >= 2, "the search box and its button stick together");
  await page.evaluate(async () => {
    const { createProgressBar } = await import("/js/core/polish.js");
    globalThis.bar = createProgressBar();
    globalThis.bar.start();
  });
  const bar = page.locator("#nprogress .bar");
  assert.doesNotMatch(await styleOf(bar, "background-color"), /, 0\)$/, "the bar has no colour");
  const [line] = await boxes(bar);
  assert.ok(line.height >= 2 && line.y < 2 && line.right > 20 && line.right < 1000, `where the bar is: ${JSON.stringify(line)}`);
  await page.evaluate(() => globalThis.bar.done());
  await bar.waitFor({ state: "detached" });
  await page.evaluate(() => globalThis.bar.start());
  await bar.waitFor({ state: "attached" });
  await page.evaluate(() => { document.dir = "rtl"; globalThis.bar.done(); globalThis.bar.start(); });
  const [mirrored] = await boxes(bar.last());
  assert.ok(mirrored.x > 0, "in Arabic it starts at the right");
}));

test("a box to write in grows with the words, up to a point; code keeps its lines; a tree's arrow turns", () => onAPage("more-grow", async (page) => {
  await put(page, ["form", { "data-form": "try" }, ["div.form-field", {}, ["textarea", { name: "body" }]]]);
  const area = page.locator("main textarea");
  const high = async (lines) => { await area.fill(Array.from({ length: lines }, (_, n) => `line ${n}`).join("\n")); return (await boxes(area))[0].height; };
  const [few, some, many] = [await high(1), await high(12), await high(200)];
  assert.ok(few >= 90 && some > few + 60 && many >= some && many <= 500, `heights: ${few}, ${some}, ${many}`);
  await showText(page, "```js\nconst a = 1;\nconst b = 2;\nconst c = 3;\n```");
  const lines = await page.locator("#card .post-codeblock code").first().evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return new Set([...range.getClientRects()].map(({ top }) => Math.round(top / 8))).size;
  });
  assert.ok(lines >= 3, `three lines of code stand on ${lines}`);
  await put(page, ["div.json-tree", {}, ["div.json-formatter-row.json-formatter-open", {}, ["a.json-formatter-toggler-link", {}, ["span.json-formatter-toggler", {}]]]]);
  const arrow = await page.locator(".json-formatter-toggler").evaluate((node) => { const { display, transform } = getComputedStyle(node, "::after"); return [display, transform]; });
  assert.ok(arrow[0] !== "inline" && arrow[1] !== "none", `an open one's arrow points down: ${arrow}`);
}));

test("a player's button fills its picture with the words in the middle, and old searches wrap on a phone", () => onAPage("more-player", async (page) => {
  await put(page, ["div.embed", {}, ["div.embed-youtube-stage", {}, ["button.embed-youtube-play", {}, ["span.x", { style: "width: 24px; height: 24px" }], ["span.y", {}, "a much longer title"]]]],
    ["div", { style: "position: relative; height: 1px; width: 300px" }, ["div.recent-searches", { role: "group" }, ["span.recent-searches-title", {}, "searched before"], ["div.recent-searches-list", {}, ...Array.from({ length: 8 }, (_, n) => ["button.button", {}, `an old search ${n}`])], ["button.button.recent-searches-clear", {}, "clear"]]]);
  const [[stage], [play], [word], [title]] = await Promise.all([".embed-youtube-stage", ".embed-youtube-play", ".x", ".y"].map((name) => boxes(page.locator(`main ${name}`))));
  assert.ok(stage.width - play.width < 4 && stage.height - play.height < 4, "only a part of it can be pressed");
  const middle = ({ x, width }) => x + width / 2;
  for (const one of [word, title]) assert.ok(Math.abs(middle(one) - middle(stage)) < 3, "its picture and words aren't in the middle");
  const [[old], items, [title2], [list]] = await Promise.all([".recent-searches", ".recent-searches button", ".recent-searches-title", ".recent-searches-list"].map((name) => boxes(page.locator(`main ${name}`))));
  assert.ok(list.y >= title2.bottom - 1, "the searches don't start below their title");
  assert.deepEqual(items.filter((one) => one.right > old.right + 1), [], "old searches stick out");
  assert.equal(await sidewaysRoom(page), 0, "the page can be pushed sideways");
}, { size: { width: 390, height: 800 } }));

test("a countdown has its picture, a different one as time runs out", () => onAPage("more-clock", async (page) => {
  const looks = await page.evaluate(async () => {
    const { paintClock } = await import("/js/read/removal-desk-parts.js");
    return [40, 20, 5, -1].map((hours) => {
      const clock = document.createElement("p");
      clock.className = "removal-clock";
      clock.dataset.due = new Date(Date.now() + hours * 3_600_000).toISOString();
      document.querySelector("main").append(clock);
      paintClock(document, clock, Date.now());
      const [icon] = clock.children;
      const { width, height } = icon.getBoundingClientRect();
      return [width >= 10 && height >= 10 && width <= 40, getComputedStyle(icon).maskImage || getComputedStyle(icon).webkitMaskImage];
    });
  });
  assert.ok(looks.every(([seen, picture]) => seen && picture !== "none"), "no picture to see");
  assert.ok(new Set(looks.map(([, picture]) => picture)).size >= 3, "the same picture all the time");
}));

for (const theme of ["light", "dark"]) {
  test(`what waits for a look can be read in the ${theme} theme`, () => onAPage(`more-pending-${theme}`, async (page) => {
    await page.evaluate((name) => { document.documentElement.dataset.theme = name; }, theme);
    await put(page, ["p.attachment-pending", {}, "waits for a look"], ["p.ink", { style: "color: var(--ink)" }, "ink"]);
    assert.equal(await styleOf(page.locator(".attachment-pending"), "color"), await styleOf(page.locator(".ink"), "color"));
  }));
}
