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


// Written text on a real page. The pages that show posts are other people's
// work, so this puts texts on the page itself. The libraries come from a CDN
// that isn't reachable here: everything has to work as plain text without.
/* global document */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { waitForFocus } from "./kit.js";
import { BROWSER, BASE_URL, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
});
after(closeBrowser);

const EXTRAS = "discourse-details,footnote,discourse-local-dates,checklist,hashtags";
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const GIF = Buffer.from("R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs=", "base64");
// "аррӏе.com", with letters that aren't Latin.
const FAKE = "xn--80ak6aa92e.com";

async function open(guest) {
  const { page } = guest;
  const troubles = [];
  page.on("pageerror", (error) => troubles.push(error.message));
  page.on("console", (message) => { if (/Content Security Policy|Refused to/.test(message.text())) troubles.push(message.text()); });
  await page.goto(`${BASE_URL}/nope`);
  await page.locator(".not-found-code").waitFor({ timeout: 10_000 });
  return { ...guest, troubles };
}

/** Puts a text on the page like a post card would. */
const show = (page, body, options = {}) => page.evaluate(async (call) => {
  let on = document.querySelector('meta[name="site-modules-on"]');
  if (!on) {
    on = Object.assign(document.createElement("meta"), { name: "site-modules-on" });
    document.head.append(on);
  }
  on.content = call.extras;
  const { renderText } = await import("/js/text/index.js");
  const card = document.createElement("article");
  card.id = "card";
  card.append(...renderText(call.body, call.options));
  document.querySelector("main").replaceChildren(card);
}, { body, options, extras: EXTRAS });

const showPictures = (page, attachments) => page.evaluate(async (pictures) => {
  const { emit } = await import("/js/core/bus.js");
  const box = Object.assign(document.createElement("div"), { className: "post-attachments" });
  document.querySelector("main").replaceChildren(box);
  emit("place", "attachments", box, { attachments: pictures });
}, attachments);

test("a text with everything in it shows without the libraries, and HTML stays text", async () => {
  const { page, troubles, close } = await open(await visitor());
  await show(page, [
    "# Hello <b>you</b>", "<script>document.title = 'oops'</script> $x^2$ @someone #general", "", "- [ ] one", "> quoted", "",
    "```js\nlet a = 1;\n```", "```mermaid\ngraph TD; A-->B\n```", "[details=\"More\"]\nin here ||secret||\n[/details]", "a note[^1]", "[^1]: the *note*",
  ].join("\n"));
  const card = page.locator("#card");
  assert.equal(await card.locator("h3").textContent(), "Hello <b>you</b>");
  assert.equal(await card.locator("script, b").count(), 0);
  assert.equal(await card.locator(".mention").getAttribute("href"), "/users/someone");
  assert.equal(await card.locator(".md-checkbox").isDisabled(), true);
  assert.equal(await card.locator("pre").first().locator("code").textContent(), "let a = 1;");
  assert.equal(await card.locator("pre").nth(1).isVisible(), true);
  await card.locator("summary").click();
  await card.locator(".spoiler").focus();
  await page.keyboard.press("Enter");
  assert.equal(await card.locator(".spoiler-revealed").textContent(), "secret");
  await card.locator(".footnote-button").click();
  assert.equal(await card.locator(".footnote-inline em").textContent(), "note");
  assert.notEqual(await page.title(), "oops");
  assert.deepEqual(troubles, []);
  await close();
});

test("a new account's links are text with the address, and nothing they link to plays", async () => {
  const { page, close } = await open(await visitor());
  const body = [
    "hi [free stuff](https://bad.example/x) and [https://bad.example/z](https://bad.example/z)", "", "> [quoted](https://bad.example/y)", "", "and [rules](/rules) @wempo", "",
    "[a video](https://www.youtube.com/watch?v=dQw4w9WgXcQ)", "", "```json", JSON.stringify(Array.from({ length: 25 }, (_, n) => `https://bad.example/${n}`), null, 2), "```",
  ].join("\n");
  const card = page.locator("#card");
  const links = () => card.locator("a").evaluateAll((all) => all.map((link) => link.getAttribute("href")));
  await show(page, body, { author: { isNew: true, role: "member" } });
  assert.deepEqual(await links(), ["/rules", "/users/wempo"]);
  assert.deepEqual(await card.locator(".plain-link").allTextContents(), [
    "free stuff (https://bad.example/x)", "https://bad.example/z", "quoted (https://bad.example/y)", "a video (https://www.youtube.com/watch?v=dQw4w9WgXcQ)",
  ]);
  assert.equal(await card.locator(".json-tree-toggle, .post-embed").count(), 0);
  for (const author of [null, { isNew: false, role: "member" }, { isNew: true, role: "admin" }, { isNew: true, role: "owner" }]) {
    await show(page, body, { author });
    assert.equal(await card.locator(".plain-link").count(), 0);
    assert.ok(new Set(await links()).has("https://bad.example/x"));
    assert.equal(await card.locator(".json-tree-toggle").count(), 1);
  }
  await close();
});

test("copying a code block copies what was written", async () => {
  const { page, close } = await open(await visitor(BROWSER === "chromium" ? { permissions: ["clipboard-write"] } : {}));
  await show(page, "```console\n$ ls\na.txt\n```");
  await page.locator(".copy-code").click();
  await page.locator('.copy-code[data-copied="true"]').waitFor();
  // Pasted into a box of our own: not every browser lets a page read the clipboard.
  await page.evaluate(() => {
    const box = document.createElement("textarea");
    box.id = "paste-here";
    document.body.append(box);
    box.focus();
  });
  await page.keyboard.press("Control+V");
  assert.equal(await page.locator("#paste-here").inputValue(), "ls\na.txt");
  assert.notEqual(await page.locator(".copy-code-status").textContent(), "");
  await close();
});

test("a long post folds on a phone, and the keyboard opens it", async () => {
  const { page, close } = await open(await visitor({ viewport: { width: 390, height: 800 } }));
  await show(page, `${"long words ".repeat(120)}\n\n[the end](/end)`, { fold: 7 });
  const [box, toggle] = [page.locator(".post-body-fold"), page.locator(".post-fold-toggle")];
  assert.equal(await box.getAttribute("data-folded"), "true");
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  await toggle.click();
  assert.equal(await box.getAttribute("data-folded"), "false");
  await toggle.click();
  await page.locator("#card a").focus();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await close();
});

test("a tick in your own post is saved, and one that can't be saved goes back", async () => {
  const member = await visitor();
  await signUp(member, "ticker");
  const body = "- [ ] milk\n- [x] bread\n- [X] forever";
  const made = await member.expectStatus(201, "POST", "/api/posts", { body, board: "general" });
  const postId = made.id;
  const { page, get, close } = await open(member);
  await page.evaluate(async () => {
    const { on } = await import("/js/core/bus.js");
    on("post-text", (id, text) => { document.body.dataset.told = `${id}:${text}`; });
  });
  await show(page, body, { checklist: { postId, body } });
  const boxes = page.locator(".md-checkbox");
  assert.equal(await boxes.nth(2).isDisabled(), true);
  await boxes.first().check();
  await page.locator("body[data-told]").waitFor();
  const saved = "- [x] milk\n- [x] bread\n- [X] forever";
  assert.equal((await get(`/api/posts/${postId}`)).body, saved);
  assert.equal(await page.locator("body").getAttribute("data-told"), `${postId}:${saved}`);
  await page.route(`**/api/posts/${postId}`, (route) => route.abort());
  await boxes.nth(1).click();
  await page.waitForFunction(() => { const box = document.querySelectorAll(".md-checkbox")[1]; return box.checked && !box.disabled; });
  await close();
});

test("pictures open big; keys walk through them and close gives the keyboard back", async () => {
  const { page, troubles, close } = await open(await visitor());
  await page.route("**/api/attachments/*", (route) => route.fulfill({ body: PIXEL, contentType: "image/png" }));
  await showPictures(page, [1, 2, 3].map((id) => ({ id, version: "a", mime: "image/png", width: 1, height: 1, awaiting: id === 3, description: id === 3 ? null : `cat ${id}`, descriptionIsDraft: id === 2 })));
  assert.equal(await page.locator(".attachment-pending").count(), 1);
  const [buttons, dialog] = [page.locator(".attachment-expand"), page.locator("#attachment-lightbox")];
  await buttons.first().click();
  await page.locator("#attachment-lightbox[open]").waitFor();
  assert.equal(await dialog.locator(".lightbox-previous").isDisabled(), true);
  assert.deepEqual(await buttons.evaluateAll((all) => all.map((button) => button.getAttribute("aria-label"))), [
    "cat 1. view full image 1 of 3", "a computer's guess, nobody checked it: cat 2. view full image 2 of 3", "view full image 3 of 3",
  ]);
  const caption = dialog.locator(".lightbox-description");
  assert.equal(await caption.textContent(), "cat 1");
  await page.keyboard.press("ArrowRight");
  assert.equal(await caption.textContent(), "a computer's guess, nobody checked it: cat 2");
  await page.keyboard.press("End");
  assert.equal(await caption.textContent(), "nobody described this picture yet.");
  assert.equal(await dialog.locator(".lightbox-describe-button").isVisible(), false);
  assert.match(await page.locator("#attachment-lightbox-image").getAttribute("src"), /\/3\?v=a$/);
  await dialog.locator(".lightbox-size").click();
  assert.equal(await dialog.getAttribute("data-size"), "actual");
  await page.keyboard.press("Escape");
  assert.equal(await dialog.evaluate((node) => node.open), false);
  await waitForFocus(buttons.nth(2));
  assert.deepEqual(troubles, []);
  await close();
});

test("with animations off a GIF stands still until you play it", async () => {
  const { page, close } = await open(await visitor({ reducedMotion: "reduce" }));
  await page.route("**/api/attachments/*", (route) => route.fulfill({ body: GIF, contentType: "image/gif" }));
  await showPictures(page, [{ id: 1, version: "a", mime: "image/gif", width: 1, height: 1 }]);
  await page.locator(".attachment-expand canvas").waitFor();
  assert.equal(await page.locator("img.post-attachment").isHidden(), true);
  await page.locator(".still-gif-toggle").click();
  assert.equal(await page.locator("img.post-attachment").isHidden(), false);
  assert.equal(await page.locator(".still-gif-toggle").getAttribute("aria-pressed"), "true");
  await page.locator(".attachment-expand").click();
  await page.locator("#attachment-lightbox canvas.lightbox-still").waitFor();
  await close();
});

test("a link that may be a fake asks first; an ordinary one doesn't", async () => {
  const { page, close } = await open(await visitor());
  await show(page, `[apple](https://${FAKE}/pay) and [fine](https://example.com/)`);
  const warning = page.locator(".link-warning");
  await page.locator("#card a").first().click();
  assert.equal(await warning.locator(".link-warning-ascii").textContent(), FAKE);
  await waitForFocus(warning.locator(".link-warning-back"));
  await page.keyboard.press("Tab");
  await waitForFocus(warning.locator(".link-warning-continue"));
  await page.keyboard.press("Escape");
  assert.equal(await warning.count(), 0);
  await waitForFocus(page.locator("#card a").first());
  await page.locator("#card a").first().click({ button: "middle" });
  const [tab] = await Promise.all([page.waitForEvent("popup"), warning.locator(".link-warning-continue").click()]);
  await tab.close();
  const [ordinary] = await Promise.all([page.waitForEvent("popup"), page.locator("#card a").nth(1).click()]);
  assert.equal(await warning.count(), 0);
  await ordinary.close();
  await close();
});

test("YouTube hears nothing before you press play", async () => {
  const { page, close } = await open(await visitor());
  const outside = [];
  page.on("request", (request) => { if (!request.url().startsWith(BASE_URL)) outside.push(new URL(request.url()).hostname); });
  await show(page, "https://youtu.be/dQw4w9WgXcQ?t=65\n\nand /files/x.mp4 in a sentence");
  const play = page.locator(".embed-youtube-play");
  await play.waitFor();
  assert.deepEqual(outside.filter((host) => /youtube|google|ytimg/.test(host)), []);
  assert.equal(await page.locator(".embed").count(), 1);
  await play.click();
  assert.match(await page.locator("iframe.embed-youtube-frame").getAttribute("src"), /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?autoplay=1&start=65$/);
  await close();
});
