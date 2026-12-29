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

// The owner (stored role "admin", shown as "owner"): the role changes only
// the owner may make, the full erase, and the tools the other roles must not
// reach. Every account the owner changes is a fresh member made in the test.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { ADMIN_URL, closeBrowser, Person } from "./browser.js";
import { postAs, refused, unique } from "./kit.js";
import { deskPage, openDesk, seeStatus, userId } from "./owner-kit.js";
import { callAs, signUp, turnOnTwoSteps } from "./people.js";

after(closeBrowser);

test("the owner promotes a fresh member to admin, they get the desk, and the owner demotes them back", async () => {
  const name = unique("promo");
  const member = await Person.open(name);
  await signUp(member, name);
  const owner = await Person.open("owner", "owner");
  try {
    await owner.run("promote-demote", async () => {
      const page = owner.page;
      await owner.goto(`/users/${name}`);
      const id = await userId(owner, name);
      const promoted = await owner.write("POST", new RegExp(`^/api/admin/users/${id}/promote$`), () =>
        page.click(`form[data-form="admin-promote"][data-user-id="${id}"] button[type=submit]`));
      assert.equal(promoted.status, 200, `promoting: ${promoted.text}`);
      await seeStatus(owner, "they're an admin now!");
      await owner.goto(`/users/${name}`);
      await page.locator(`form[data-form="admin-demote"][data-user-id="${id}"]`).waitFor();
      await owner.expectClean("promoting a member");

      // The new admin now gets the desk, but not the owner's pages.
      // It only opens once they have two-factor sign-in.
      await refused(member, "staff tools without two-factor sign-in", "GET", "/api/admin/reports", undefined, 403);
      await turnOnTwoSteps(member);
      await openDesk(member, name);
      const rail = member.page.locator(".desk-nav-list");
      await rail.locator('a[href="/admin/reports"]').waitFor();
      assert.equal(await rail.locator('a[href="/admin/settings"]').count(), 0, "an admin must not see site settings");
      assert.equal(await rail.locator('a[href="/admin/experiments"]').count(), 0, "an admin must not see experiments");
      await member.expectClean("the new admin opens the desk");

      const demoted = await owner.write("POST", new RegExp(`^/api/admin/users/${id}/demote$`), () =>
        page.click(`form[data-form="admin-demote"][data-user-id="${id}"] button[type=submit]`));
      assert.equal(demoted.status, 200, `demoting: ${demoted.text}`);
      await seeStatus(owner, "they're back to being a member.");
      await owner.goto(`/users/${name}`);
      await page.locator(`form[data-form="admin-promote"][data-user-id="${id}"]`).waitFor();
      await owner.expectClean("demoting the admin");

      // Back to a member: the desk turns them away.
      await member.page.reload({ waitUntil: "domcontentloaded" });
      await member.page.locator("h1").filter({ hasText: "moderation desk" }).waitFor();
      await member.page.getByText("only admins can use the desk, sorry!").waitFor();
      await member.settle();
      await member.expectClean("the demoted member opens the desk");
    });
  } finally {
    await member.close();
  }
});

test("the owner erases a fresh member after typing their username, and everything they wrote goes", async () => {
  const name = unique("erase");
  const member = await Person.open(name);
  await signUp(member, name);
  const postId = await postAs(member, `${unique("erased")} my last words`);
  const reader = await Person.open("member_b", "member_b");
  const owner = await Person.open("owner", "owner");
  try {
    await owner.run("erase", async () => {
      const page = owner.page;
      await owner.goto(`/users/${name}`);
      const id = await userId(owner, name);
      const erase = new RegExp(`^/api/admin/users/${id}/erase$`);
      const send = () => page.click(`form[data-form="admin-erase"][data-user-id="${id}"] button[type=submit]`);
      await page.locator("details.profile-erase summary").click();

      // The wrong name: refused with a reason, and the account stays.
      await page.fill("#profile-erase-confirm", `${name}x`);
      owner.allow({ method: "POST", path: erase, status: 400 });
      const wrong = await owner.write("POST", erase, send);
      assert.equal(wrong.status, 400, `a wrong name: ${wrong.text}`);
      assert.equal(await owner.errorLine(), "type the member's username exactly to erase the account.");
      assert.equal(await userId(owner, name), id, "the account is still there");

      await page.fill("#profile-erase-confirm", name);
      const erased = await owner.write("POST", erase, send);
      assert.equal(erased.status, 200, `erasing: ${erased.text}`);
      await seeStatus(owner, "account erased.");
      await owner.expectClean("erasing the account");
    });

    // Gone for everyone: the profile, the post and the member's own session.
    reader.allow({ method: "GET", path: new RegExp(`^/api/users/${name}$`), status: 404 });
    assert.equal((await callAs(reader, "GET", `/api/users/${name}`)).status, 404, "the erased profile");
    reader.allow({ method: "GET", path: new RegExp(`^/api/posts/${postId}$`), status: 404 });
    assert.equal((await callAs(reader, "GET", `/api/posts/${postId}`)).status, 404, "the erased member's post");
    await reader.expectClean("looking up the erased account");
    const session = await callAs(member, "GET", "/api/session");
    assert.equal(session.data.user ?? null, null, "the erased member is signed out");
  } finally {
    await member.close();
    await reader.close();
  }
});

test("an admin and a member can't reach the owner's tools", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  await admin.run("admin-no-owner-tools", async () => {
    const page = admin.page;
    await admin.goto("/users/member_a");
    await page.locator(".page-heading, h1").first().waitFor();
    assert.equal(await page.locator('form[data-form="admin-promote"], form[data-form="admin-demote"], form[data-form="admin-erase"]').count(), 0,
      "an admin must not get role or erase controls");
    await admin.expectClean("an admin views a member's profile");

    admin.allow({ method: "PUT", path: /^\/api\/admin\/settings$/, status: 403 });
    const settings = await callAs(admin, "PUT", "/api/admin/settings", { key: "fast-edit", value: true });
    assert.equal(settings.status, 403, `an admin saving a site setting: ${JSON.stringify(settings)}`);
    await admin.expectClean("an admin tries to save a site setting");

    await openDesk(admin, "admin_c");
    await deskPage(admin, "settings");
    assert.equal(await page.locator(".desk-settings").count(), 0, "an admin must not get the site settings page");
    assert.equal(await page.locator(".desk-nav-list a[href='/admin/settings']").count(), 0);
    await admin.expectClean("an admin opens /admin/settings");
  });

  const member = await Person.open("member_a", "member_a");
  await member.run("member-no-desk", async () => {
    await member.page.goto(ADMIN_URL + "/admin/settings", { waitUntil: "domcontentloaded" });
    await member.page.getByText("only admins can use the desk, sorry!").waitFor();
    await member.settle();
    assert.equal(await member.page.locator(".desk-settings, .desk-nav").count(), 0);
    await member.expectClean("a member opens the desk");
  });
});
