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

// Settings kept on the account: what may notify you, and auto-translate.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, seenBy } from "./account-kit.ts";
import { closeBrowser, Person } from "./browser.ts";
import { alertRow, freshMember, postAs, replyAs, saves } from "./kit.ts";
import { callAs, signIn } from "./people.ts";

after(closeBrowser);

test("a member switches reply alerts off, gets none, and switches them back on", async () => {
  const { person, username } = await freshMember("bell");
  await person.run("notification-types", async () => {
    const page = person.page;
    const box = page.locator('.notification-prefs-panel input[data-kind="reply"]');
    const quietThread = await postAs(person, `a quiet thread ${username}`);
    const answer = (thread: number, body: string) => seenBy("member_a", "notification-types-reply", async (other) => {
      await replyAs(other, thread, body);
    });
    await openSettings(person, "notifications");
    assert.equal(await box.isChecked(), true, "reply alerts are on for a new member");
    await saves(person, "switching reply alerts off", "PUT", /^\/api\/me\/notification-prefs$/, () => box.uncheck());
    await page.locator(".notification-prefs-status", { hasText: say("notifPrefs.saved") }).waitFor();
    await openSettings(person, "notifications");
    await page.locator(".notification-prefs-list").waitFor();
    assert.equal(await box.isChecked(), false, "the switch is back on after a reload");
    assert.equal(await page.locator('.notification-prefs-panel input[data-kind="mention"]').isChecked(), true, "another switch changed too");
    await answer(quietThread, "a silent answer");
    await person.goto("/notifications");
    assert.equal(await alertRow(person, "a silent answer").count(), 0, "a switched-off alert came anyway");

    await openSettings(person, "notifications");
    await saves(person, "switching reply alerts on", "PUT", /^\/api\/me\/notification-prefs$/, () => box.check());
    await answer(quietThread, "a loud answer");
    await person.goto("/notifications");
    await alertRow(person, "a loud answer").first().waitFor();
    assert.equal(await person.page.locator(".notifications-panel .notification-item").count(), 1, "one alert for one answer");
    await person.expectClean("the alerts after switching back on");
  });
});

test("the auto-translate switch follows the member to another browser", async () => {
  const { person, username } = await freshMember("lang");
  await person.run("auto-translate", async () => {
    const box = person.page.locator(".auto-translate-panel input");
    await openSettings(person, "appearance");
    assert.equal(await box.isChecked(), true, "auto-translate is on for a new member");
    await saves(person, "switching auto-translate off", "PUT", /^\/api\/me\/auto-translate$/, () => box.uncheck());
    await openSettings(person, "appearance");
    assert.equal(await box.isChecked(), false, "after a reload");
    const phone = await Person.open(`${username}-phone`);
    await phone.run("auto-translate-phone", async () => {
      await signIn(phone, username);
      await openSettings(phone, "appearance");
      const theirs = phone.page.locator(".auto-translate-panel input");
      assert.equal(await theirs.isChecked(), false, "the other browser doesn't know the choice");
      await saves(phone, "switching auto-translate on", "PUT", /^\/api\/me\/auto-translate$/, () => theirs.check());
    });
    const session = await callAs(person, "GET", "/api/session");
    assert.equal((session.data as { user: { autoTranslate?: unknown } }).user.autoTranslate, true);
    await person.expectClean("auto-translate on two browsers");
  });
});
