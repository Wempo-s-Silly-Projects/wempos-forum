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

// Two rules staff can set for the whole forum: how many different characters a
// password needs, and whether members may hide their profile. They run alone.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say, seenBy, userId } from "./account-kit.js";
import { closeBrowser, PASSWORD, Person } from "./browser.js";
import { allFine, does, reads, turnedDown } from "./deep-members-kit.js";
import { freshMember, unique } from "./kit.js";
import { expectRefusal, fillSignUp, submitSignUp, withSettings } from "./visitor-kit.js";

after(closeBrowser);

test("a password needs enough different characters, and a hidden profile is in no list", async () => {
  const { person, username } = await freshMember("hider");
  await person.run("forum-rules", async () => {
    const id = await userId(person, username);
    const hide = "/api/me/hide-profile";
    await turnedDown(person, "hiding where nobody may", "PUT", hide, { hidden: true }, 403, "isn't turned on here");
    await does(person, "PUT", hide, { hidden: false });
    const reserved = unique("chief");
    await withSettings({ password_unique_characters: 6, allow_users_to_hide_profile: true, reserved_usernames: `${reserved}*` }, async () => {
      const visitor = await Person.open("visitor-same-letters");
      await visitor.run("same-letters", async () => {
        await visitor.goto("/register");
        const join = (name) => ({ username: name, password: PASSWORD, region: "", age: { birthYear: 1990, birthMonth: 5 }, consent: { country: "CA", agree: true } });
        // The * stands for nothing, too.
        for (const name of [reserved, `${reserved}_2`]) await turnedDown(visitor, name, "POST", "/api/auth/register", join(name), 400, "isn't allowed");
        await fillSignUp(visitor, { username: unique("same"), password: "abcdeabcdeabcde" });
        visitor.allow({ method: "POST", path: /^\/api\/auth\/register$/, status: 400 });
        await expectRefusal(visitor, await submitSignUp(visitor), 400, /^your password needs at least 6 different characters here\.$/, "five different letters");
        await visitor.page.fill("#signup-password", "abcdefabcdefabc");
        assert.equal((await submitSignUp(visitor)).status, 201, "six different letters");
      });
      await turnedDown(person, "changing to five different letters", "PATCH", "/api/me/password",
        { currentPassword: PASSWORD, newPassword: "aabbccddeeaabbccdd" }, 400, "at least 6 different characters");

      await does(person, "PUT", "/api/me/hide-profile", { hidden: true });
      const listed = async (who, more = "") => (await reads(who, `/api/user-directory?name=${username}${more}`)).members.length;
      assert.equal(await listed(person), 1, "the member can't find themselves");
      const own = await reads(person, `/api/users/${username}`);
      assert.deepEqual([own.hidden, own.username], [undefined, username], "their own profile is hidden from them");
      for (const who of ["member_a", null]) {
        await seenBy(who, "hidden-in-lists", async (other) => {
          await other.goto("/about");
          assert.equal(await listed(other), 0, "a hidden profile is in the directory");
          const card = await reads(other, `/api/user-card/${username}`);
          assert.deepEqual([card.minimal, card.reason, card.postCount], [true, "private", undefined]);
          assert.equal((await reads(other, `/api/user-summary/${username}`)).available, false);
          assert.deepEqual((await reads(other, `/api/users/${id}/threads`)).threads, []);
          await other.goto(`/users/${username}`);
          await other.page.getByText(say("profile.hiddenBody")).waitFor();
          await allFine(other, "a hidden profile");
        });
      }
      await seenBy("admin_c", "hidden-for-staff", async (admin) => {
        await admin.goto("/about");
        assert.equal(await listed(admin), 1);
        await allFine(admin, "a hidden member in the directory");
      });
      await does(person, "PUT", "/api/me/hide-profile", { hidden: false });
      await seenBy("member_a", "in-lists-again", async (other) => { await other.goto("/about"); assert.equal(await listed(other, "&order=joined"), 1); });
    });
    await allFine(person, "the forum's rules");
  });
});
