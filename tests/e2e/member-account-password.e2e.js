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

// Changing the password and signing other devices out: each must really shut
// the old way in, on the other browser too.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, trySignIn, whoAmI } from "./account-kit.js";
import { closeBrowser, PASSWORD, Person } from "./browser.js";
import { expectStatus, freshMember, saves } from "./kit.js";

after(closeBrowser);

const NEW_PASSWORD = "seven purple staplers in a row";

test("a member changes their password: the old one stops working everywhere", async () => {
  const { person, username } = await freshMember("pass");
  const laptop = await Person.open(`${username}-laptop`);
  await person.run("password", async () => {
    const page = person.page;
    assert.equal((await trySignIn(laptop, username, PASSWORD)).status, 200);
    assert.equal(await whoAmI(laptop), username);

    await openSettings(person, "security");
    await page.fill("#current-password", "not my password at all");
    await page.fill("#new-password", NEW_PASSWORD);
    const change = () => page.click('form[data-form="password"] button[type=submit]');
    person.allow({ method: "PATCH", path: /^\/api\/me\/password$/, status: 401 });
    assert.equal((await person.write("PATCH", /^\/api\/me\/password$/, change)).status, 401, "a wrong current password");
    await page.locator("#error-message", { hasText: say("errors.passwordIncorrect") }).waitFor();
    assert.equal(await whoAmI(laptop), username, "a refused change signed the other browser out");

    await openSettings(person, "security");
    await page.fill("#current-password", PASSWORD);
    await page.fill("#new-password", NEW_PASSWORD);
    await saves(person, "changing the password", "PATCH", /^\/api\/me\/password$/, change);
    await expectStatus(person, say("profile.passwordChanged"));
    assert.equal(await whoAmI(person), username, "the browser that changed it is signed out");
    assert.equal(await whoAmI(laptop), null, "the other browser is still signed in");

    laptop.allow({ method: "POST", path: /^\/api\/auth\/login$/, status: 401 });
    assert.equal((await trySignIn(laptop, username, PASSWORD)).status, 401, "the old password still signs in");
    assert.equal((await trySignIn(laptop, username, NEW_PASSWORD)).status, 200, "the new password doesn't sign in");
    assert.equal(await whoAmI(laptop), username);
    await laptop.expectClean("signing in with the new password");
  }).finally(() => laptop.close());
});

test("a member signs their other devices out and stays signed in here", async () => {
  const { person, username } = await freshMember("sess");
  const phone = await Person.open(`${username}-phone`);
  const tablet = await Person.open(`${username}-tablet`);
  await person.run("sessions", async () => {
    const page = person.page;
    await openSettings(person, "security");
    await page.locator(".sessions-count", { hasText: say("account.sessionsNone") }).waitFor();
    assert.equal(await page.locator('[data-action="sessions-sign-out-others"]').isVisible(), false, "nothing to sign out yet");
    for (const device of [phone, tablet]) assert.equal((await trySignIn(device, username, PASSWORD)).status, 200);

    await openSettings(person, "security");
    await page.locator(".sessions-count", { hasText: say("account.sessionsCount", { count: "2" }) }).waitFor();
    await saves(person, "signing the others out", "POST", /^\/api\/me\/sessions\/sign-out-others$/, () =>
      page.click('[data-action="sessions-sign-out-others"]'));
    await page.locator(".sessions-count", { hasText: say("account.sessionsDone", { count: "2" }) }).waitFor();
    for (const device of [phone, tablet]) assert.equal(await whoAmI(device), null, "another device is still signed in");
    assert.equal(await whoAmI(person), username, "this browser got signed out too");
    await openSettings(person, "security");
    await page.locator(".sessions-count", { hasText: say("account.sessionsNone") }).waitFor();
    await person.expectClean("the devices panel afterwards");
  }).finally(async () => { await phone.close(); await tablet.close(); });
});

test("without a mail provider the recovery email says so instead of offering a form", async () => {
  const { person } = await freshMember("mail");
  await person.run("recovery-email", async () => {
    await openSettings(person, "security");
    const panel = person.page.locator(".recovery-email-panel");
    await panel.filter({ hasText: say("errors.emailUnavailable") }).waitFor();
    assert.equal(await panel.locator("form, input").count(), 0, "a recovery email form that can't work");
    await person.expectClean("the recovery email panel");
  });
});
