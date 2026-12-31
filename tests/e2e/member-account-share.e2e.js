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

// Being seen online, the invite link, and the download of everything you wrote.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { openSettings, seenBy } from "./account-kit.js";
import { closeBrowser, Person } from "./browser.js";
import { alertRow, freshMember, postAs, replyAs, saves, unique } from "./kit.js";
import { callAs, signUp } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("a friend joins through the invite link and the inviter hears about it", async () => {
  const { person, username } = await freshMember("host");
  await person.run("invite", async () => {
    const page = person.page;
    await openSettings(person, "people");
    const link = await page.inputValue("#invite-link");
    assert.equal(new URL(link).pathname + new URL(link).search, `/join?ref=${username}`);
    await person.context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.click(".invite-copy");
    const copied = await page.evaluate(() =>
      globalThis.navigator.clipboard.readText());
    assert.equal(copied, link, "the copied link");

    const friendName = unique("pal");
    const friend = await Person.open(friendName);
    await friend.run("invite-friend", async () => {
      await friend.goto(`/join?ref=${username}`);
      await signUp(friend, friendName);
      await friend.settle();
    });
    await person.goto("/notifications");
    await alertRow(person, friendName).waitFor();
    await person.expectClean("the alert about a friend who joined");
  });
});

test("a member downloads their data and finds their own words in it, nobody else's", async () => {
  const { person, username } = await freshMember("data");
  await person.run("data-download", async () => {
    const mine = `my very own words ${username}`;
    const thread = await postAs(person, mine);
    await replyAs(person, thread, `and my answer ${username}`);
    let theirs = "";
    await seenBy("member_a", "data-download-other", async (other) => {
      theirs = `somebody else's words ${unique("alien")}`;
      await postAs(other, theirs);
    });
    await openSettings(person, "account");
    const [download] = await Promise.all([
      person.page.waitForEvent("download"),
      person.page.click('[data-action="download-my-data"]'),
    ]);
    assert.equal(download.suggestedFilename(), "wempos-forum-data.zip");
    // The archive isn't compressed, so its files can be read as they lie.
    const zip = readFileSync(await download.path()).toString("utf8");
    for (const file of ["data.json", "profile.json", "posts.json", "replies.json"]) assert.ok(zip.includes(file), `${file} is missing`);
    assert.ok(zip.includes(mine), "the member's own thread is missing");
    assert.ok(zip.includes(`and my answer ${username}`), "the member's own reply is missing");
    assert.ok(!zip.includes(theirs), "somebody else's post is in the download");
    assert.doesNotMatch(zip, /password_?(hash|salt)|token_?hash/i, "sign-in secrets are in the download");
    await person.settle();
    await person.expectClean("downloading the data");
  });
});

test("an invisible member isn't on the online list, and comes back when they choose", async () => {
  const { person, username } = await freshMember("ghost");
  await person.run("invisible", async () => {
    const page = person.page;
    const listed = async () => {
      let found = false;
      await seenBy(null, "invisible-seen", async (visitor) => {
        const online = await callAs(visitor, "GET", "/api/presence");
        assert.equal(online.status, 200);
        found = JSON.stringify(online.data).includes(username);
      });
      return found;
    };
    const press = (hidden) => page.locator(`[data-action="presence-invisible"][data-invisible="${hidden}"]`);
    await openSettings(person, "people");
    await press("0").and(page.locator('[aria-pressed="true"]')).waitFor();
    // Visitors share one list for two minutes, and another spec may have asked
    // for it before this member came. Start a new one.
    await changeRows(["UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1"]);
    assert.equal(await listed(), true, "a member who is here isn't listed as online");
    await saves(person, "going invisible", "POST", /^\/api\/presence$/, () => press("1").click());
    assert.equal(await listed(), false, "an invisible member is listed as online");
    await openSettings(person, "people");
    await press("1").and(page.locator('[aria-pressed="true"]')).waitFor();
    await saves(person, "being seen again", "POST", /^\/api\/presence$/, () => press("0").click());
    assert.equal(await listed(), true, "a visible member isn't listed as online");
    await person.expectClean("the online list");
  });
});
