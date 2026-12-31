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

// Writing a post in a real browser: the composer, drafts, pictures, a poll,
// quotes, edits. The pages it lives on are in public/js/read; here it's put on
// an empty one.
/* global document, DataTransfer, ClipboardEvent, indexedDB */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { BASE_URL, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

const PNG = readFileSync(new URL("files/pic.png", import.meta.url));
const FIELD = "#post-create-body";
const SAVED_AFTER_MS = 700;

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
});
after(closeBrowser);

/** Puts a composer on the page, the way public/js/read does. */
async function compose(page, { name = "post-create", id = "post-create-body", ...dataset } = {}) {
  await page.evaluate(async (wanted) => {
    const { composer } = await import("/js/write/composer.js");
    const form = composer({ name: wanted.name, id: wanted.id, label: "your post", submitLabel: "post it" });
    Object.assign(form.dataset, wanted.dataset);
    document.querySelector("#main-content").replaceChildren(form);
  }, { name, id, dataset });
}

async function openPage(page) {
  await page.goto(`${BASE_URL}/nope`);
  await page.locator(".not-found-code").waitFor({ timeout: 10_000 });
}

async function member(username, options) {
  const person = await visitor(options);
  await signUp(person, username);
  const troubles = [];
  person.page.on("pageerror", (error) => troubles.push(error.message));
  person.page.on("console", (message) => { if (/Content Security Policy|Refused to/.test(message.text())) troubles.push(message.text()); });
  await openPage(person.page);
  return { ...person, troubles };
}

const typed = (page, selector = FIELD) => page.locator(selector).inputValue();
const said = (page) => page.locator("#status-message").textContent();

/** Pastes into the box; answers whether the browser was told to leave it to us. */
const paste = (page, content) => page.locator(FIELD).evaluate((field, { html, text, png }) => {
  const clipboardData = new DataTransfer();
  if (html) clipboardData.setData("text/html", html);
  if (text) clipboardData.setData("text/plain", text);
  if (png) clipboardData.items.add(new File([Uint8Array.from(atob(png), (char) => char.charCodeAt(0))], "shot.png", { type: "image/png" }));
  field.focus();
  const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
  // Firefox leaves files out of a made-up paste (a real one has them).
  Object.defineProperty(event, "clipboardData", { value: clipboardData });
  return !field.dispatchEvent(event);
}, content);

test("a draft survives a reload, and leaves with you when you sign out", async () => {
  const { page, troubles, close } = await member("e2edrafter");
  await compose(page);
  await page.fill(FIELD, "half a thought");
  await page.waitForTimeout(SAVED_AFTER_MS);
  await openPage(page);
  await compose(page);
  await page.locator(".draft-notice").waitFor();
  assert.equal(await typed(page), "half a thought");
  page.once("dialog", (dialog) => dialog.accept());
  await page.click(".draft-notice-discard");
  assert.equal(await typed(page), "");
  assert.equal(await page.locator(".draft-notice").count(), 0);

  await page.fill(FIELD, "second thought");
  await page.waitForTimeout(SAVED_AFTER_MS);
  const left = await page.evaluate(async () => {
    localStorage.setItem("forum-draft:u1:old", "x");
    const { default: write } = await import("/js/write/index.js");
    await write.onSignOut();
    const database = await new Promise((done) => { const request = indexedDB.open("wempos-forum-drafts"); request.onsuccess = () => done(request.result); });
    const kept = await new Promise((done) => { const request = database.transaction("drafts").objectStore("drafts").count(); request.onsuccess = () => done(request.result); });
    return [kept, localStorage.getItem("forum-draft:u1:old")];
  });
  assert.deepEqual(left, [0, null]);
  assert.deepEqual(troubles, []);
  await close();
});

test("the toolbar, the keyboard, the emoji and the capitals note change the text, and undo works", async () => {
  const { page, troubles, close } = await member("e2etyper");
  await compose(page);
  await page.fill(FIELD, "so good");
  await page.locator(FIELD).evaluate((field) => field.setSelectionRange(3, 7));
  await page.keyboard.press("Control+b");
  assert.equal(await typed(page), "so **good**");
  await page.keyboard.press("Control+b");
  assert.equal(await typed(page), "so good");
  await page.keyboard.press("Control+b");
  await page.keyboard.press("Control+z");
  assert.equal(await typed(page), "so good");

  await page.locator(FIELD).evaluate((field) => field.setSelectionRange(7, 7));
  await page.click(".composer-tool-emoji");
  await page.fill(".emoji-picker-search", "red heart");
  await page.locator('.emoji-picker-item[data-slug="red_heart"]').click();
  assert.equal(await typed(page), "so good❤️");
  assert.equal(await page.locator(".emoji-picker").count(), 0);

  await page.fill(FIELD, "WHY IS NOBODY HERE");
  await page.click(".caps-guard-fix");
  assert.equal(await typed(page), "Why is nobody here");
  await page.click(".caps-guard-undo");
  assert.equal(await typed(page), "WHY IS NOBODY HERE");
  assert.deepEqual(troubles, []);
  await close();
});

test("typing @ brings up members, and the arrows and Enter pick one", async () => {
  const { page, close } = await member("e2ementioner");
  await compose(page);
  await page.locator(FIELD).pressSequentially("hi @e2eowne");
  await page.locator(".mention-option").first().waitFor();
  assert.equal(await page.locator(FIELD).getAttribute("aria-activedescendant"), "post-create-body-mentions-0");
  await page.keyboard.press("Enter");
  assert.equal(await typed(page), "hi @e2eowner ");
  assert.equal(await page.locator(".mention-picker").isVisible(), false);
  await page.locator(FIELD).pressSequentially("@e2eowne");
  await page.locator(".mention-option").first().waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".mention-picker").isVisible(), false);
  await close();
});

test("a post with a pasted picture and a poll goes out once, however often it's tried", async () => {
  const { page, get, troubles, close } = await member("e2eposter");
  await compose(page);
  await page.fill(FIELD, "look at this");
  assert.equal(await paste(page, { text: "both", png: PNG.toString("base64") }), false);
  assert.equal(await paste(page, { png: PNG.toString("base64") }), true);
  assert.match(await page.locator(".composer-pending-note").textContent(), /shot\.png/);
  await page.click('[data-action="attach-pending-files"]');
  await page.locator(".composer-file").waitFor();

  await page.click('[data-action="open-poll-dialog"]');
  await page.fill("#poll-question", "tea or coffee?");
  await page.fill("#poll-option-1", "tea");
  await page.fill("#poll-option-2", "Tea ");
  assert.ok(await page.locator(".poll-duplicate").isVisible());
  assert.equal(await page.locator("#poll-option-2").getAttribute("aria-invalid"), "true");
  await page.fill("#poll-option-2", "coffee");
  assert.deepEqual(await page.locator(".poll-preview-option").allTextContents(), ["tea", "coffee"]);
  await page.click('#poll-dialog [type="submit"]');
  await page.locator("#poll-dialog").waitFor({ state: "hidden" });
  assert.equal(await page.inputValue("#poll-question"), "");

  // The first answer gets lost on the way back, and the two tries the page
  // makes by itself don't get through either.
  const keys = [];
  await page.route("**/api/posts", async (route) => {
    keys.push(route.request().headers()["idempotency-key"]);
    if (keys.length > 3) return route.continue();
    if (keys.length === 1) await route.fetch();
    return route.abort();
  });
  await page.locator(FIELD).press("Control+Enter");
  await page.waitForFunction(() => document.querySelector("#error-message").textContent !== "");
  await page.locator(FIELD).press("Control+Enter");
  await page.waitForURL(/\/posts\/\d+$/);
  assert.equal(keys.length, 4);
  assert.ok(keys[0]);
  assert.equal(new Set(keys).size, 1);

  const id = Number(/\d+$/.exec(page.url())[0]);
  const { posts } = await get("/api/posts");
  assert.equal(posts.filter(({ body }) => body === "look at this").length, 1);
  const post = await get(`/api/posts/${id}`);
  assert.equal(post.attachments.length, 1);
  assert.equal(post.poll.question, "tea or coffee?");
  assert.deepEqual(troubles, []);

  // It was sent, so it isn't a draft any more.
  await openPage(page);
  await compose(page);
  await page.waitForTimeout(SAVED_AFTER_MS);
  assert.equal(await typed(page), "");
  await close();
});

test("a picture's description goes with the post, stays yours to change, and is what a screen reader hears", async () => {
  const { page, get, troubles, close } = await member("e2edescriber");
  await compose(page);
  await page.fill(FIELD, "my cat");
  const pick = (name) => page.setInputFiles('[data-composer-input="images"]', { name, mimeType: "image/png", buffer: PNG });
  await pick("one.png");
  const boxes = page.getByRole("textbox", { name: "what's in this picture?" });
  await boxes.first().fill("not for long");
  await pick("two.png");
  assert.equal(await boxes.first().inputValue(), "not for long", "another picture leaves the first one's words alone");
  await boxes.nth(1).fill("a grey cat asleep on a keyboard");
  await page.locator(".composer-file-remove").first().click();
  assert.equal(await boxes.count(), 1);
  assert.equal(await boxes.first().inputValue(), "a grey cat asleep on a keyboard", "the words went with their own picture");
  await page.waitForFunction(() => document.querySelector(".composer-file-preview img").naturalWidth > 0);

  // A computer's words only go in an empty box.
  const offer = (text) => page.evaluate(async (words) => {
    const [{ offerDraft }, { attachedTo }] = [await import("/js/write/describe.js"), await import("/js/write/pictures.js")];
    const form = document.querySelector('[data-form="post-create"]');
    return offerDraft(form, attachedTo(form).files[0], words);
  }, text);
  assert.equal(await offer("a dog"), false);
  await boxes.first().fill("");
  assert.equal(await offer("a dog"), true);
  const note = page.locator(".picture-words-draft");
  assert.ok(await note.isVisible());
  await note.getByRole("button").click();
  assert.equal(await note.isVisible(), false);
  await boxes.first().fill("a grey cat asleep on a keyboard");

  await page.locator(FIELD).press("Control+Enter");
  await page.waitForURL(/\/posts\/\d+$/);
  const id = Number(/\d+$/.exec(page.url())[0]);
  const [saved] = (await get(`/api/posts/${id}`)).attachments;
  assert.deepEqual([saved.description, saved.descriptionIsDraft, saved.canDescribe], ["a grey cat asleep on a keyboard", false, true]);

  const picture = page.getByRole("button", { name: "a grey cat asleep on a keyboard. view full image" });
  await picture.click();
  const viewer = page.getByRole("dialog", { name: "full image view" });
  assert.equal(await viewer.locator(".lightbox-description").textContent(), "a grey cat asleep on a keyboard");
  await viewer.getByRole("button", { name: "change the description" }).click();
  const box = viewer.getByRole("textbox");
  assert.equal(await box.inputValue(), "a grey cat asleep on a keyboard");
  await box.fill("a tabby cat asleep on a keyboard");
  await viewer.getByRole("button", { name: "save" }).click();
  await viewer.locator(".lightbox-description", { hasText: "tabby" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "a tabby cat asleep on a keyboard. view full image" }).waitFor();
  assert.equal((await get(`/api/posts/${id}`)).attachments[0].description, "a tabby cat asleep on a keyboard");
  assert.deepEqual(troubles, []);
  await close();
});

test("answering, quoting a part and editing", async () => {
  const { page, expectStatus, get, troubles, close } = await member("e2eanswerer");
  const { id } = await expectStatus(201, "POST", "/api/posts", { body: "first line\r\nand more" });
  await page.evaluate(async (post) => {
    const { postCard } = await import("/js/read/post-card.js");
    const { composer } = await import("/js/write/composer.js");
    const { state } = await import("/js/core/state.js");
    const card = postCard(post);
    card.postBody = post.body;
    const button = (action, data) => {
      const made = Object.assign(document.createElement("button"), { type: "button", textContent: action });
      Object.assign(made.dataset, { action, ...data });
      return made;
    };
    card.append(button("quote", { quoteUsername: "e2eanswerer", quoteSnippet: "first line" }), button("edit-post", { postId: post.id }));
    const form = composer({ name: "reply", id: "reply-body", label: "your reply" });
    Object.assign(form.dataset, { postId: post.id, threadId: post.id });
    document.querySelector("#main-content").replaceChildren(card, form);
    state.page = { ...state.page, id: String(post.id) };
  }, await get(`/api/posts/${id}`));

  await page.click('[data-action="quote"]');
  await page.waitForFunction(() => document.querySelector("#reply-body").value !== "");
  assert.equal(await typed(page, "#reply-body"), "> @e2eanswerer: first line\n");
  await page.fill("#reply-body", "");
  await page.evaluate(() => {
    const body = document.querySelector(".post-card .post-body");
    body.append(Object.assign(document.createElement("span"), { className: "spoiler", textContent: "hush hush" }));
    document.getSelection().selectAllChildren(body);
  });
  await page.locator('[data-action="quote"]').dispatchEvent("click");
  await page.waitForFunction(() => document.querySelector("#reply-body").value !== "");
  assert.match(await typed(page, "#reply-body"), /first line and/);
  assert.doesNotMatch(await typed(page, "#reply-body"), /hush/);

  await page.click('[data-action="edit-post"]');
  const editor = `#post-edit-${id}-body`;
  await page.locator(editor).waitFor();
  assert.equal(await page.locator(".post-card > .post-body").isVisible(), false);
  // Nothing changed, so it doesn't ask.
  await page.click('[data-action="cancel-edit"]');
  assert.equal(await page.locator(".post-card > .post-body").isVisible(), true);
  await page.click('[data-action="edit-post"]');
  await page.fill(editor, "all new");
  await page.click('.edit-composer [type="submit"]');
  await page.waitForFunction(() => document.querySelector("#main-content .post-card") === null);
  assert.equal((await get(`/api/posts/${id}`)).body, "all new");
  assert.notEqual(await said(page), "");
  assert.deepEqual(troubles, []);
  await close();
});

test("on a phone nothing sticks out, and every button has a name", async () => {
  const { page, close } = await member("e2ephone", { viewport: { width: 390, height: 800 } });
  await compose(page);
  await page.click(".composer-tool-emoji");
  await page.locator(".emoji-picker").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
  const nameless = await page.evaluate(() => [...document.querySelectorAll("#main-content button")].filter((button) => !(button.getAttribute("aria-label") || button.textContent.trim())).length);
  assert.equal(nameless, 0);
  await close();
});

test("the modules an owner can switch on: board templates, hints, link previews, shared drafts, the forum's copy of a draft", async () => {
  const { page, troubles, close } = await member("e2emodules");
  // The forum itself has them off, so its answers are made up here.
  const answers = {
    "/api/board-templates": { templates: { general: "what happened:\n", help: "what did you try?\n" } },
    "/api/composer-messages": { message: { id: "dominating_topic" } },
    "/api/link-preview": { ok: true, preview: { url: "https://example.com/a", title: "A page", description: "About it", siteName: "", host: "example.com" } },
    "/api/shared-drafts": { drafts: [{ id: "d1", body: "soon", board: "help", author: "sam", updatedAt: "2026-12-26T10:00:00Z" }], max: 20 },
  };
  const writes = [];
  await page.route((url) => Object.hasOwn(answers, url.pathname) || /^\/api\/(shared-)?drafts\//.test(url.pathname), (route) => {
    const { pathname } = new URL(route.request().url());
    if (route.request().method() !== "GET") writes.push(`${route.request().method()} ${decodeURIComponent(pathname)}`);
    const body = pathname.endsWith("/claim") ? { body: "soon", board: null } : pathname.startsWith("/api/drafts/") ? { draft: null } : answers[pathname] ?? {};
    return route.fulfill({ json: body });
  });
  const modules = "topic-templates,composer-messages,server-drafts,shared-drafts";
  await page.evaluate((content) => document.head.append(Object.assign(document.createElement("meta"), { name: "site-modules-on", content })), modules);

  await compose(page);
  await page.waitForFunction(() => document.querySelector("#post-create-body").value !== "");
  assert.equal(await typed(page), "what happened:\n");
  await page.waitForTimeout(SAVED_AFTER_MS);
  await page.locator(FIELD).press("Control+End");
  await page.keyboard.type("it broke");
  await page.waitForTimeout(2000);
  assert.ok(writes.includes("PUT /api/drafts/post-create:new"), writes.join());

  await compose(page, { name: "reply", id: "reply-body", postId: "7", threadId: "7" });
  await page.locator("#reply-body").pressSequentially("hello there", { delay: 40 });
  await page.locator(".composer-message").waitFor();
  assert.match(await page.locator(".composer-message").textContent(), /big chunk/);

  await page.evaluate(async () => {
    const card = Object.assign(document.createElement("article"), { className: "post-card" });
    for (const [text, href] of [["https://example.com/a", "https://example.com/a"], ["look: ", "https://example.com/b"], ["", "/posts/1"]]) {
      const line = Object.assign(document.createElement("p"), { className: "post-body" });
      if (text === "look: ") line.append(text);
      line.append(Object.assign(document.createElement("a"), { href, textContent: href }));
      card.append(line);
    }
    document.querySelector("#main-content").replaceChildren(card);
    const { emit } = await import("/js/core/bus.js");
    emit("cards-drawn", document.querySelector("#main-content"));
    emit("cards-drawn", document.querySelector("#main-content"));
  });
  await page.locator(".link-preview-show").first().click();
  await page.locator(".link-preview-card").waitFor();
  assert.equal(await page.locator(".link-preview-show").count(), 0);
  assert.equal(await page.locator(".link-preview-title").getAttribute("rel"), "noopener noreferrer nofollow ugc");

  await page.evaluate(async () => {
    const box = document.createElement("div");
    document.querySelector("#main-content").replaceChildren(box);
    const { emit } = await import("/js/core/bus.js");
    emit("place", "shared-drafts", box);
  });
  await page.locator(".shared-draft > .button").first().click();
  await page.waitForFunction(() => document.querySelector(".shared-drafts-status").textContent !== "");
  assert.deepEqual(writes.filter((write) => write.includes("shared")), ["POST /api/shared-drafts/d1/claim", "DELETE /api/shared-drafts/d1"]);
  assert.deepEqual(troubles, []);
  await close();
});

test("the gallery: pick, sort, not more than fit, and take one off again", async () => {
  const { page, troubles, close } = await member("e2egallery");
  const gifs = ["a", "b", "c", "d"].map((letter, index) => ({ id: `${letter.repeat(8)}-0000-4000-8000-000000000000`, url: "/icon.png", useCount: index }));
  await page.route("**/api/gifs", (route) => route.fulfill({ json: { gifs } }));
  await page.route("**/api/gifs/*", (route) => route.fulfill({ body: PNG, contentType: "image/png" }));
  await compose(page);
  const open = async () => {
    await page.click('[data-action="open-gif-picker"]');
    await page.locator("#gif-picker").waitFor();
  };
  await open();
  const items = page.locator("#gif-grid .gif-grid-item");
  await items.nth(0).click();
  await page.selectOption("#gif-sort", "popular");
  assert.equal(await items.nth(0).getAttribute("data-gif-id"), gifs[3].id);
  assert.equal(await items.nth(3).getAttribute("aria-pressed"), "true");
  for (const place of [0, 1, 2]) await items.nth(place).click();
  assert.equal(await page.locator('.gif-grid-item[aria-pressed="true"]').count(), 3);
  await page.click('[data-action="confirm-gif-picker"]');
  assert.equal(await page.locator(".gif-chip").count(), 3);
  await page.locator(".gif-remove").first().click();
  await page.waitForFunction(() => document.querySelectorAll(".gif-chip").length === 2);
  await open();
  assert.equal(await page.locator("#gif-recents .gif-grid-item").count(), 3);
  await page.click('[data-action="cancel-gif-picker"]');
  assert.deepEqual(troubles, []);
  await close();
});

test("without animations, the gallery's pictures stand still", async () => {
  const { page, troubles, close } = await member("e2estill", { reducedMotion: "reduce" });
  const id = "aaaaaaaa-0000-4000-8000-000000000000";
  await page.route("**/api/gifs", (route) => route.fulfill({ json: { gifs: [{ id, url: `/api/gifs/${id}`, useCount: 1 }] } }));
  await page.route("**/api/gifs/*", (route) => route.fulfill({ body: PNG, contentType: "image/png" }));
  await compose(page);
  await page.click('[data-action="open-gif-picker"]');
  await page.locator("#gif-grid canvas").waitFor();
  assert.equal(await page.locator("#gif-grid img").isVisible(), false);
  await page.click("#gif-grid .gif-grid-item");
  await page.click('[data-action="confirm-gif-picker"]');
  await page.locator(".gif-chip canvas").waitFor();
  assert.deepEqual(troubles, []);
  await close();
});
