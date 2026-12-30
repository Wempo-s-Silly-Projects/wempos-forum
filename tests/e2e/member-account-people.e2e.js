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

// Following: the button, the alert about a new thread, the list, and the undo.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { alertRow, expectStatus, freshMember, postAs, saves } from "./kit.js";

after(closeBrowser);

const FOLLOW = '[data-action="toggle-follow"]';

test("a member follows somebody, hears about their new thread, and unfollows", async () => {
  const { person, username } = await freshMember("fan");
  const star = await freshMember("star");
  await person.run("follow", async () => {
    const page = person.page;
    const path = new RegExp(`^/api/users/${star.username}/follow$`);
    await person.goto(`/users/${username}`);
    assert.equal(await page.locator(FOLLOW).count(), 0, "a member may follow themselves");
    await person.goto(`/users/${star.username}`);
    await saves(person, "following", "POST", path, () => page.click(FOLLOW));
    await expectStatus(person, say("follow.followed", { username: star.username }));
    await person.goto(`/users/${star.username}`);
    await page.locator(`${FOLLOW}[aria-pressed="true"]`).waitFor();

    await postAs(star.person, `news for my followers ${star.username}`);
    await person.goto("/notifications");
    await alertRow(person, say("bell.followThread", { username: star.username })).waitFor();
    await person.expectClean("an alert about a followed member's thread");

    await openSettings(person, "people");
    const row = page.locator(".following-row", { hasText: star.username });
    await saves(person, "unfollowing from the list", "DELETE", path, () => row.locator('[data-action="unfollow-user"]').click());
    await expectStatus(person, say("follow.unfollowed", { username: star.username }));
    await openSettings(person, "people");
    await page.locator(".following-panel .empty-state", { hasText: say("follow.empty") }).waitFor();

    await person.goto(`/users/${star.username}`);
    await saves(person, "following again", "POST", path, () => page.click(FOLLOW));
    await saves(person, "unfollowing on the profile", "DELETE", path, () => page.click(FOLLOW));
    await postAs(star.person, `news nobody follows ${star.username}`);
    await person.goto("/notifications");
    await alertRow(person, say("bell.followThread", { username: star.username })).first().waitFor();
    assert.equal(await alertRow(person, say("bell.followThread", { username: star.username })).count(), 1, "an unfollowed member still sends alerts");
    await person.expectClean("alerts after unfollowing");
  }).finally(() => star.person.close());
});
