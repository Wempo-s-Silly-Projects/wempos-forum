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

// A profile's wall, closely: who may write and read, how long a note may be,
// which pinned note comes first, and what the reply button does to a draft.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say, userId } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { allFine, does, nowSeconds, reads, turnedDown } from "./deep-members-kit.js";
import { eventually, freshMember, saves } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("the reply button keeps what was typed, notes stop at 280 characters, and pins sort newest first", async () => {
  const { person, username } = await freshMember("draft");
  const friend = await freshMember("friend");
  await person.run("wall-draft", async () => {
    const page = person.page;
    const me = await userId(person, username);
    const ids = [];
    await friend.person.run("wall-friend", async () => {
      for (const words of ["one", "two", "three"]) ids.push((await does(friend.person, "POST", `/api/users/${me}/wall`, { body: `note ${words}` }, 201)).wallPost.id);
      const long = "x".repeat(279) + "yz";
      const kept = await does(friend.person, "POST", `/api/users/${me}/wall`, { body: long }, 201);
      assert.equal(kept.wallPost.body, long.slice(0, 280));
      await turnedDown(friend.person, "an empty note", "POST", `/api/users/${me}/wall`, { body: "  \n " }, 400, "write something first!");
    });
    await does(person, "POST", `/api/users/${me}/wall`, { body: "a note to myself" }, 201);

    await person.goto(`/users/${username}`);
    const note = (text) => page.locator(".wall-post", { hasText: text });
    await note("note one").waitFor();
    assert.equal(await page.locator(".wall-post").count(), 5);
    assert.equal(await note("a note to myself").locator(".wall-reply").count(), 0, "a reply button on your own note");
    const box = page.locator('form[data-form="wall-post"] textarea');
    assert.equal(await box.getAttribute("maxlength"), "280");
    await box.fill("thanks a lot");
    await note("note one").locator(".wall-reply").click();
    assert.equal(await box.inputValue(), `@${friend.username} thanks a lot`, "the reply button ate the draft");
    assert.ok(await box.evaluate((field) => field === field.ownerDocument.activeElement), "the box isn't ready to type in");
    await note("note two").locator(".wall-reply").click();
    assert.equal(await box.inputValue(), `@${friend.username} thanks a lot`, "the same name twice");

    await saves(person, "pinning the newer note", "POST", new RegExp(`/wall/${ids[1]}/pin$`), () => note("note two").locator('[data-action="wall-pin"]').click());
    await note("note two").and(page.locator(".wall-post-pinned")).waitFor();
    // The newer note was pinned a while ago; now the older one gets pinned too.
    await changeRows(["UPDATE wall_posts SET pinned_at = ? WHERE id = ?", nowSeconds() - 600, ids[1]]);
    await saves(person, "pinning the older note", "POST", new RegExp(`/wall/${ids[0]}/pin$`), () => note("note one").locator('[data-action="wall-pin"]').click());
    await note("note one").and(page.locator(".wall-post-pinned")).waitFor();
    const { wall } = await reads(person, `/api/users/${me}/wall`);
    assert.deepEqual(wall.map(({ body }) => body.slice(0, 10)), ["note one", "note two", "a note to ", "xxxxxxxxxx", "note three"]);
    await eventually("the page shows another order", async () =>
      (await page.locator(".wall-post-body").allInnerTexts()).slice(0, 2).join() === "note one,note two");
    await allFine(person, "a wall with two pins");
  });
});

test("a block keeps two members off each other's walls, and out of each other's sight on everybody else's", async () => {
  const { person, username } = await freshMember("owner");
  const one = await freshMember("blocker");
  const two = await freshMember("blocked");
  await person.run("wall-blocks", async () => {
    try {
      const wallId = await userId(person, username);
      const [oneId, twoId] = [await userId(one.person, one.username), await userId(two.person, two.username)];
      for (const who of [one, two]) await does(who.person, "POST", `/api/users/${wallId}/wall`, { body: `hi from ${who.username}` }, 201);
      await does(one.person, "POST", `/api/users/${twoId}/block`);
      const writers = async (who) => (await reads(who, `/api/users/${wallId}/wall`)).wall.map(({ author }) => author.username);
      assert.deepEqual(await writers(person), [two.username, one.username], "the owner of the wall misses a note");
      assert.deepEqual(await writers(one.person), [one.username], "the one who blocked still reads them");
      assert.deepEqual(await writers(two.person), [two.username], "the blocked one still reads them");
      for (const [who, wall] of [[one, twoId], [two, oneId]]) {
        await turnedDown(who.person, "writing on a blocked member's wall", "POST", `/api/users/${wall}/wall`, { body: "let me in" }, 403, "wall posts aren't available between you two.");
        await turnedDown(who.person, "reading a blocked member's wall", "GET", `/api/users/${wall}/wall`, {}, 403, "that wall isn't available.");
      }
      for (const [who, other] of [[one, two], [two, one]]) {
        await who.person.goto(`/users/${other.username}`);
        await who.person.page.getByText(say("profile.unavailableBody")).waitFor();
        assert.equal(await who.person.page.locator(".profile-wall, .profile-bio").count(), 0);
        await allFine(who.person, "the profile of somebody apart");
      }
      await does(one.person, "DELETE", `/api/users/${twoId}/block`);
      assert.deepEqual(await writers(one.person), [two.username, one.username], "still apart after unblocking");
      await allFine(person, "walls and blocks");
    } finally {
      await one.person.close();
      await two.person.close();
    }
  });
});
