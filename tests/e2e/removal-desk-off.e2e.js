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

// The removal page with the removal clock switched off, like the live site: a
// guest fills in the form, the owner reads it in the list and removes the post.
// All data is made up.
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
  forum = await startForum({ REMOVAL_CLOCK: "off" });
  await openBrowser(forum);
  await ownerIsSetUp();
  [owner, member] = [await visitor({ viewport: { width: 390, height: 800 } }), await visitor()];
  await owner.expectStatus(200, "POST", "/api/auth/login", { username: "e2eowner", password: PASSWORD });
  const { secret } = await owner.expectStatus(200, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD });
  await owner.expectStatus(200, "POST", "/api/me/totp/confirm", { code: await totpAt(secret, Math.floor(Date.now() / 1000)) });
  await signUp(member, "e2enoclock");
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

test("the owner still gets the plain list, with nothing of the clock, and can remove the post", async () => {
  const { page } = owner;
  const answer = await owner.expectStatus(200, "GET", "/api/admin/take-it-down");
  assert.deepEqual(["alerts", "search", "drills"].filter((name) => name in answer), []);
  await page.goto(`${BASE_URL}/take-it-down`);
  const request = page.locator(".take-it-down-item").filter({ has: page.locator("strong", { hasText: `#${requestId} ·` }) });
  await request.waitFor();
  assert.equal(await page.locator(".removal-clock, .removal-alerts").count(), 0);
  if (process.env.E2E_SHOTS) await page.locator(".take-it-down-owner").screenshot({ path: `${process.env.E2E_SHOTS}/desk-off.png` });
  const remove = request.locator("button").first();
  await remove.click();
  await remove.click();
  await request.locator("button").first().waitFor({ state: "detached" });
  const guest = await visitor();
  await guest.expectStatus(404, "GET", `/api/posts/${post.id}`);
  await guest.close();
  assert.deepEqual(owner.troubles, []);
});

test("the plain list can decline a request, and a hold stops a delete until it's released", async () => {
  const { page } = owner;
  const kept = await member.expectStatus(201, "POST", "/api/posts", { body: "a made-up post about a found sock" });
  const guest = await visitor();
  const { id } = await guest.expectStatus(201, "POST", "/api/take-it-down", {
    locations: `${BASE_URL}/posts/${kept.id}`, actingFor: "self", goodFaith: true, details: "", signature: "Test Person", contact: "test@example.com",
  });
  await page.goto(`${BASE_URL}/take-it-down`);
  const request = page.locator(".take-it-down-item").filter({ has: page.locator("strong", { hasText: `#${id} ·` }) });
  const twice = async (button) => {
    await button.click();
    await button.click();
  };
  await twice(request.locator("button").nth(1));
  await request.locator("strong", { hasText: "declined" }).waitFor();
  await guest.expectStatus(200, "GET", `/api/posts/${kept.id}`);
  await guest.close();

  await page.getByLabel("post number or username").fill(String(kept.id));
  await page.getByRole("button", { name: "put on hold" }).click();
  const hold = page.locator(".take-it-down-holds li", { hasText: `post #${kept.id} by e2enoclock` });
  await hold.waitFor();
  await member.expectStatus(409, "DELETE", `/api/posts/${kept.id}`);
  await twice(hold.locator("button"));
  await hold.waitFor({ state: "detached" });
  await member.expectStatus(200, "DELETE", `/api/posts/${kept.id}`);
  assert.deepEqual(owner.troubles, []);
});
