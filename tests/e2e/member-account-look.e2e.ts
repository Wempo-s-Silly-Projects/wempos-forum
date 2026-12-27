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

// The two parts of a profile an admin looks at first: profile CSS and the
// picture. Until they're approved only the member and staff may see them.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, seenBy, userId } from "./account-kit.ts";
import { closeBrowser } from "./browser.ts";
import { expectStatus, freshMember, PICTURE, refused, saves } from "./kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

test("a member's profile CSS waits for an admin, goes live once approved, and can be removed", async () => {
  const { person, username } = await freshMember("css");
  await person.run("profile-css", async () => {
    const page = person.page;
    const sheet = `link[href*="/profile.css"]`;
    await openSettings(person, "profile");
    await page.fill("#profile-css-input", "p { letter-spacing: 3px; }");
    await saves(person, "saving CSS", "POST", /^\/api\/me\/css$/, () => page.click('[data-action="save-profile-css"]'));
    await expectStatus(person, say("profile.cssSaved"));
    const id = await userId(person, username);
    await seenBy("member_a", "profile-css-waiting", async (other) => {
      await other.goto(`/users/${username}`);
      await other.page.locator("h1", { hasText: username }).first().waitFor();
      assert.equal(await other.page.locator(sheet).count(), 0, "CSS nobody approved is already live");
      await refused(other, "a member approving CSS", "POST", `/api/admin/css/${id}/approve?version=${"0".repeat(32)}`, {}, 403);
    });

    await seenBy("admin_c", "profile-css-approve", async (admin) => {
      const queue = await callAs(admin, "GET", "/api/admin/css");
      const mine = (queue.data as { cssSubmissions: { userId: number; version: string }[] }).cssSubmissions.find((row) => row.userId === id);
      assert.ok(mine, `the CSS isn't in the queue: ${JSON.stringify(queue)}`);
      const done = await callAs(admin, "POST", `/api/admin/css/${id}/approve?version=${mine.version}`);
      assert.equal(done.status, 200, `approving CSS: ${JSON.stringify(done)}`);
    });
    await seenBy("member_a", "profile-css-live", async (other) => {
      await other.goto(`/users/${username}`);
      await other.page.locator(sheet).first().waitFor({ state: "attached" });
      await other.expectClean("a profile with approved CSS");
    });

    await openSettings(person, "profile");
    await saves(person, "removing CSS", "DELETE", /^\/api\/me\/css$/, () => page.click('[data-action="clear-profile-css"]'));
    await expectStatus(person, say("profile.cssRemoved"));
    await person.goto(`/users/${username}`);
    await page.locator("h1", { hasText: username }).first().waitFor();
    assert.equal(await page.locator(sheet).count(), 0, "the removed CSS is still on the profile");
    await person.expectClean("a profile with its CSS removed");
  });
});

test("a member's new picture waits for an admin, and others see it once it's approved", async () => {
  const { person, username } = await freshMember("pic");
  await person.run("profile-picture", async () => {
    const page = person.page;
    await openSettings(person, "profile");
    await page.setInputFiles("#profile-avatar", PICTURE);
    await saves(person, "uploading a picture", "POST", /^\/api\/me\/avatar$/, async () => {
      await page.click('form[data-form="avatar"] button[type=submit]');
      await page.locator(".profile2-crop-dialog button.primary").click();
    });
    await expectStatus(person, say("profile.pictureUpdated"));
    await person.goto(`/users/${username}`);
    await page.locator(".avatar-pending-badge").first().waitFor();
    await person.expectClean("the own profile with a waiting picture");

    const id = await userId(person, username);
    await seenBy("member_a", "profile-picture-waiting", async (other) => {
      await other.goto(`/users/${username}`);
      await other.page.locator("h1", { hasText: username }).first().waitFor();
      assert.equal(await other.page.locator(`img[src*="/api/avatars/${id}"]`).count(), 0, "a picture nobody approved shows to others");
      await other.expectClean("a profile whose picture waits");
      await refused(other, "the waiting picture's own address", "GET", `/api/avatars/${id}`, {}, 404);
    });
    await seenBy("admin_c", "profile-picture-approve", async (admin) => {
      const queue = await callAs(admin, "GET", "/api/admin/avatars");
      const text = JSON.stringify(queue.data);
      const rows = Object.values(queue.data as Record<string, unknown>).find(Array.isArray) as Record<string, unknown>[] | undefined;
      const mine = rows?.find((row) => Number(row.userId ?? row.id) === id);
      assert.ok(mine, `the picture isn't in the queue: ${text}`);
      const done = await callAs(admin, "POST", `/api/admin/avatars/${id}/approve`, { pendingVersion: mine.pendingVersion });
      assert.equal(done.status, 200, `approving a picture: ${JSON.stringify(done)}`);
    });
    await seenBy("member_a", "profile-picture-live", async (other) => {
      await other.goto(`/users/${username}`);
      const image = other.page.locator(`img[src*="/api/avatars/${id}"]`).first();
      await image.waitFor();
      const width = await image.evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth);
      assert.ok(width > 0, "the approved picture doesn't load");
      await other.expectClean("a profile with an approved picture");
    });
  });
});
