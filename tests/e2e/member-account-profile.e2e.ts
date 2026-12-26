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

// A member's own profile: the editor and the status. What's saved must be there after a reload and be what others see.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { expectStatus, freshMember, saves } from "./kit.ts";
import { openSettings, say, seenBy } from "./account-kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

const EDITOR = 'form[data-form="profile-editor"]';
const STATUS = 'form[data-form="profile-status"]';

test("a link on an admin's profile can be clicked", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  const setGithub = (github: string | null) => callAs(admin, "PATCH", "/api/me", { socials: { github } });
  try {
    const saved = await setGithub("wempo-e2e-admin");
    assert.equal(saved.status, 200, JSON.stringify(saved));
    await seenBy("member_a", "admin-profile-link", async (reader) => {
      await reader.goto("/users/admin_c");
      const socials = reader.page.locator(".socials-details").first();
      await socials.locator("summary").click();
      const link = socials.locator("a.social-handle", { hasText: "wempo-e2e-admin" });
      await link.waitFor();
      assert.equal(await link.getAttribute("href"), "https://github.com/wempo-e2e-admin");
      await reader.expectClean("reading an admin's links");
    });
  } finally {
    await setGithub(null);
    await admin.close();
  }
});

test("a member edits their profile, and it stays and shows to others", async () => {
  const { person, username } = await freshMember("prof");
  await person.run("profile-editor", async () => {
    const page = person.page;
    const bio = `I collect trains ${username}`;
    await openSettings(person, "profile");
    await page.fill("#profile-bio", bio);
    await page.fill("#profile-social-github", "wempo-e2e");
    await page.fill("#profile-flair", "train fan");
    await page.fill("#profile-banner-text", "all aboard");
    await page.fill("#profile-pronouns", "they/them");
    await saves(person, "saving the profile", "PATCH", /^\/api\/me$/, () => page.click(`${EDITOR} button[type=submit]`));
    await expectStatus(person, say("profile.updated"));

    await openSettings(person, "profile");
    const kept: Record<string, string> = {
      "#profile-bio": bio, "#profile-social-github": "wempo-e2e", "#profile-flair": "train fan",
      "#profile-banner-text": "all aboard", "#profile-pronouns": "they/them",
    };
    for (const [field, value] of Object.entries(kept)) {
      assert.equal(await page.inputValue(field), value, `${field} after a reload`);
    }

    await seenBy("member_a", "profile-editor-seen", async (other) => {
      await other.goto(`/users/${username}`);
      await other.page.getByText(bio).first().waitFor();
      await other.page.locator(".profile-pronouns", { hasText: "they/them" }).first().waitFor();
      await other.page.locator(".profile-flair", { hasText: "train fan" }).first().waitFor();
      await other.page.locator(".profile-banner-text", { hasText: "all aboard" }).first().waitFor();
      const socials = other.page.locator(".socials-details").first();
      await socials.locator("summary").click();
      // A new account's links are there to read, not to click (src/client/plain-links.ts).
      await socials.locator("span.social-handle", { hasText: "wempo-e2e" }).waitFor();
      assert.equal(await socials.locator("a.social-handle").count(), 0, "a new member's link can't be clicked");
      assert.equal(await other.page.locator(EDITOR).count(), 0, "somebody else's profile offers its editor");
      await other.expectClean("reading an edited profile");
    });

    await page.fill("#profile-bio", "");
    await page.fill("#profile-pronouns", "");
    await saves(person, "emptying bio and pronouns", "PATCH", /^\/api\/me$/, () => page.click(`${EDITOR} button[type=submit]`));
    await person.goto(`/users/${username}`);
    await page.locator(".profile-flair", { hasText: "train fan" }).first().waitFor();
    assert.equal(await page.getByText(bio).count(), 0, "the removed bio still shows");
    assert.equal(await page.locator(".profile-pronouns").count(), 0, "the removed pronouns still show");
    await person.expectClean("a profile with its bio removed");
  });
});

test("a member sets a status others can read, and clears it", async () => {
  const { person, username } = await freshMember("stat");
  await person.run("profile-status", async () => {
    const page = person.page;
    await openSettings(person, "profile");
    assert.equal(await page.locator('[data-action="profile-status-clear"]').count(), 0, "a clear button with no status");
    await page.fill("#status-emoji", "🚂");
    await page.fill("#status-text", "riding the rails");
    await page.selectOption("#status-expiry", "4h");
    const set = await saves(person, "setting a status", "PUT", /^\/api\/me\/status$/, () => page.click(`${STATUS} button[type=submit]`));
    const until = (set.json() as { status?: { expiresAt?: string | null } }).status?.expiresAt;
    const hours = (new Date(until ?? 0).getTime() - Date.now()) / 3_600_000;
    assert.ok(hours > 3.9 && hours <= 4.01, `a 4 hour status ends in ${hours} hours: ${set.text}`);

    await seenBy("member_a", "profile-status-seen", async (other) => {
      await other.goto(`/users/${username}`);
      const status = other.page.locator(".profile-status").first();
      await status.filter({ hasText: "riding the rails" }).waitFor();
      await other.expectClean("reading a status");
    });

    await openSettings(person, "profile");
    await saves(person, "clearing the status", "DELETE", /^\/api\/me\/status$/, () => page.click('[data-action="profile-status-clear"]'));
    await seenBy(null, "profile-status-cleared", async (other) => {
      await other.goto(`/users/${username}`);
      await other.page.locator("h1", { hasText: username }).first().waitFor();
      assert.equal(await other.page.locator(".profile-status").count(), 0, "the cleared status still shows");
      await other.expectClean("a profile without a status");
    });
  });
});
