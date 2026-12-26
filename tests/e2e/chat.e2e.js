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

/* global document, innerWidth */
// The old forum chat, on a forum of its own that has it switched on. It's off
// everywhere else, and then a "message" button leaves no chat behind.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startForum } from "./server.js";
import { BASE_URL, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
let forum;
let ann;
let bob;

before(async () => {
  forum = await startForum({ LEGACY_FORUM_CHAT: "on" });
  await openBrowser(forum);
  await ownerIsSetUp();
  [ann, bob] = [await visitor(), await visitor({ viewport: { width: 390, height: 800 } })];
  await signUp(ann, "e2eann");
  await signUp(bob, "e2ebob");
});
after(async () => {
  await closeBrowser();
  await forum?.stop();
});

// Profiles are another area's; the chat only needs their button.
async function pressMessage({ page }, userId) {
  await page.goto(BASE_URL + "/nope");
  await page.locator(".not-found-code").waitFor();
  await page.evaluate((id) => {
    const button = Object.assign(document.createElement("button"), { type: "button", id: "e2e-message", textContent: "message" });
    Object.assign(button.dataset, { action: "message-member", userId: id });
    document.querySelector("#main-content").prepend(button);
  }, userId);
  await page.click("#e2e-message");
}
const idOf = async (member) => (await member.get("/api/session")).user.id;

test("two members write to each other, react, and find a message again", async () => {
  assert.equal(await ann.page.locator(".chat-widget-launcher").count(), 0, "nothing until somebody presses message");
  await pressMessage(ann, await idOf(bob));
  const box = ann.page.locator(".chat-widget-input");
  await box.fill("hi bob <b>not bold</b>");
  await box.press("Shift+Enter");
  await box.pressSequentially("second line");
  await box.press("Enter");
  await ann.page.locator(".chat-widget-message.mine", { hasText: "hi bob <b>not bold</b>\nsecond line" }).waitFor();
  assert.equal(await box.inputValue(), "");

  await pressMessage(bob, await idOf(ann));
  const got = bob.page.locator(".chat-widget-message", { hasText: "hi bob" });
  await got.waitFor();
  assert.equal(await bob.page.locator(".chat-widget-new-divider").count(), 1);
  await got.locator('[data-reaction="like"]').click();
  await got.locator(".dm-reaction-active .dm-reaction-count", { hasText: "1" }).waitFor();
  await bob.page.locator(".chat-widget-input").fill("half typed");
  await ann.expectStatus(201, "POST", `/api/dm/threads/${(await ann.get("/api/dm/threads")).threads[0].id}`, { body: "still there?" });
  await bob.page.locator(".chat-widget-message", { hasText: "still there?" }).waitFor({ timeout: 40_000 });
  assert.equal(await bob.page.locator(".chat-widget-input").inputValue(), "half typed", "what's being typed stays");

  await bob.page.locator(".chat-widget-search-input").fill("HI BOB");
  await bob.page.locator(".chat-widget-search-hit mark", { hasText: "hi bob" }).click();
  await bob.page.locator(".chat-widget-message-hit", { hasText: "hi bob" }).waitFor();
  await bob.page.locator(".chat-widget-search-input").press("Escape");
  assert.equal(await bob.page.locator(".chat-widget-panel").count(), 1, "the first Escape empties the search");
  await bob.page.locator(".chat-widget-search-input").press("Escape");
  assert.equal(await bob.page.locator(".chat-widget-panel").count(), 0);
  assert.equal(await bob.page.evaluate(() => document.activeElement.className), "chat-widget-launcher");
});

test("a picture in a message, a pinned chat, and the unread count while the panel is closed", async () => {
  const { page } = ann;
  await page.locator(".chat-widget-image-input").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: Buffer.from(PIXEL, "base64") });
  await page.locator(".chat-widget-message.mine img").waitFor();
  await page.click(".chat-widget-pin");
  await page.click(".chat-widget-back");
  await page.locator(".chat-widget-thread.is-pinned").waitFor();
  await bob.page.locator(".chat-widget-launcher .chat-widget-badge:not([hidden])").waitFor({ timeout: 40_000 });
});

test("a group: made, renamed, and left", async () => {
  const { page } = ann;
  await page.click(".chat-widget-new-group-summary");
  await page.fill(".chat-widget-new-group-members", "@e2ebob, e2eowner");
  await page.fill(".chat-widget-new-group-name", "the club");
  await page.click(".chat-widget-new-group-send");
  await page.locator(".chat-widget-peer", { hasText: "the club" }).waitFor();
  await page.click(".chat-widget-group-count");
  await page.fill(".chat-widget-group-rename-input", "the band");
  await page.click(".chat-widget-group-rename-send");
  await page.locator(".chat-widget-peer", { hasText: "the band" }).waitFor();
  await page.fill(".chat-widget-group-add-input", "nobody-here");
  await page.click(".chat-widget-group-add-send");
  await page.locator(".chat-widget-send-error:not([hidden])").waitFor();
  await page.getByRole("button", { name: /e2eowner/ }).click();
  await page.locator(".chat-widget-group-member", { hasText: "e2eowner" }).waitFor({ state: "detached" });
  page.once("dialog", (dialog) => dialog.accept());
  await page.click(".chat-widget-group-leave");
  await page.locator(".chat-widget-list:visible").waitFor();
  await page.locator(".chat-widget-thread", { hasText: "the band" }).waitFor({ state: "detached" });
});

test("the lobby: a message, a reply with the name in front", async () => {
  await ann.page.click('[data-widget-tab="lobby"]');
  await ann.page.fill(".chat-widget-lobby-input", "hello everybody");
  await ann.page.press(".chat-widget-lobby-input", "Enter");
  await ann.page.locator(".chat-message.chat-mine", { hasText: "hello everybody" }).waitFor();
  await bob.page.click(".chat-widget-launcher");
  const message = bob.page.locator(".chat-message", { hasText: "hello everybody" });
  await message.locator(".chat-message-reply").click();
  await bob.page.waitForFunction(() => document.querySelector(".chat-widget-lobby-input").value === "@e2eann ");
  assert.equal(await bob.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "nothing sticks out on a phone");
});
