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

/* global document */
// The fun extras in a real page. The libraries come from another address,
// which these browsers can't reach: everything has to be fine without them.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BASE_URL, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

let member;

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
  member = await visitor();
  await signUp(member, "e2efun");
  await member.page.goto(BASE_URL + "/nope");
  await member.page.locator(".not-found-code").waitFor();
});
after(closeBrowser);

// What the settings page, the welcome card and the writing box do.
const place = (name) => member.page.evaluate(async (spot) => {
  const { emit } = await import("/js/core/bus.js");
  const box = Object.assign(document.createElement("form"), { id: `spot-${spot}` });
  document.querySelector("#main-content").prepend(box);
  emit("place", spot, box, () => {});
}, name);

test("the switches start on, and remember being turned off", async () => {
  const { page } = member;
  await place("fun-switches");
  const switches = page.locator("#spot-fun-switches .fun-extras-switch");
  await switches.first().waitFor();
  assert.deepEqual(await switches.evaluateAll((all) => all.map(({ checked }) => checked)), Array(6).fill(true));
  await place("sketch-button");
  await page.locator("#spot-sketch-button .fun-sketch-open").waitFor();
  await page.locator('[data-fun-key="sketch"]').uncheck();
  assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem("forum-fun-extras")))).sketch, false);
});

test("the tour button and the drawing board do nothing bad without their library", async () => {
  const { page } = member;
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await place("tour-button");
  await page.click("#spot-tour-button .newcomer-tour");
  await page.click("#spot-sketch-button .fun-sketch-open");
  assert.equal(await page.locator(".fun-sketch, .driver-popover").count(), 0);
  assert.deepEqual(problems, []);
});

test("with the old forum chat off, a message button leaves no chat behind", async () => {
  const { page } = member;
  await page.evaluate(() => {
    const button = Object.assign(document.createElement("button"), { type: "button", id: "e2e-message" });
    Object.assign(button.dataset, { action: "message-member", userId: 1 });
    document.querySelector("#main-content").prepend(button);
  });
  await Promise.all([page.waitForResponse((reply) => reply.url().endsWith("/api/dm/threads")), page.locator("#e2e-message").dispatchEvent("click")]);
  await page.locator("#error-message", { hasText: /\S/ }).waitFor();
  assert.equal(await page.locator(".chat-widget-launcher, .chat-widget-panel").count(), 0);
});
