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

// The removal desk on /take-it-down in a real browser: a guest asks, the owner
// answers. On a forum of its own, so the owner's 2FA doesn't get in the way of
// the other specs. All data is made up.
/* global document, innerWidth */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { totpAt } from "../../api/core/totp.js";
import { startForum } from "./server.js";
import { BASE_URL, PASSWORD, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

let forum;
let owner;
let member;
let post;
let requestId;

before(async () => {
  forum = await startForum();
  await openBrowser(forum);
  await ownerIsSetUp();
  [owner, member] = [await visitor({ viewport: { width: 390, height: 800 } }), await visitor()];
  await owner.expectStatus(200, "POST", "/api/auth/login", { username: "e2eowner", password: PASSWORD });
  const { secret } = await owner.expectStatus(200, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD });
  await owner.expectStatus(200, "POST", "/api/me/totp/confirm", { code: await totpAt(secret, Math.floor(Date.now() / 1000)) });
  await signUp(member, "e2eremoval");
  post = await member.expectStatus(201, "POST", "/api/posts", { body: "a made-up post about a lost sock" });
  const guest = await visitor();
  const filed = await guest.expectStatus(201, "POST", "/api/take-it-down", {
    locations: `${BASE_URL}/posts/${post.id}`, actingFor: "self", goodFaith: true, details: "", signature: "Test Person", contact: "test@example.com",
  });
  requestId = filed.id;
  await guest.close();
  owner.troubles = [];
  owner.page.on("pageerror", (error) => owner.troubles.push(error.message));
  owner.page.on("console", (message) => { if (/Content Security Policy|Refused to/.test(message.text())) owner.troubles.push(message.text()); });
});
after(async () => {
  await closeBrowser();
  await forum?.stop();
});

test("the owner sees the countdown, takes it on, and removes the post", async () => {
  const { page } = owner;
  await page.goto(`${BASE_URL}/take-it-down`);
  const request = page.locator(".take-it-down-item.is-open").filter({ hasText: `#${requestId} ` });
  await request.waitFor();
  assert.match(await request.locator(".removal-clock").textContent(), /47 h|48 h/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "nothing sticks out on a phone");
  if (process.env.E2E_SHOTS) await page.locator(".take-it-down-owner").screenshot({ path: `${process.env.E2E_SHOTS}/desk.png` });
  await request.locator(`[data-focus-key="${requestId}:ack"]`).click();
  await request.locator(`[data-focus-key="${requestId}:ack"]`).waitFor({ state: "detached" });
  const remove = request.locator(`[data-focus-key="${requestId}:remove"]`);
  await remove.click();
  await remove.click();
  await page.locator(".removal-status", { hasText: "1 posts hidden" }).waitFor();
  const guest = await visitor();
  await guest.expectStatus(404, "GET", `/api/posts/${post.id}`);
  await guest.page.goto(`${BASE_URL}/posts/${post.id}`);
  await guest.page.waitForLoadState("networkidle");
  assert.doesNotMatch(await guest.page.content(), /lost sock/);
  await guest.close();
  assert.deepEqual(owner.troubles, []);
});

test("a member sees the form and no desk", async () => {
  await member.page.goto(`${BASE_URL}/take-it-down`);
  await member.page.locator(".take-it-down-form").waitFor();
  await member.page.waitForLoadState("networkidle");
  assert.equal(await member.page.locator(".take-it-down-owner").count(), 0);
});
