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

// Hiding a profile. Staff decide for the whole forum whether members may, so
// this runs by itself and puts the setting back.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, seenBy, userId } from "./account-kit.ts";
import { closeBrowser } from "./browser.ts";
import { freshMember, refused, saves } from "./kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

const allowHiding = (value: boolean): Promise<void> => seenBy("owner", "hide-profile-setting", async (owner) => {
  const saved = await callAs(owner, "PUT", "/api/admin/settings", { key: "allow_users_to_hide_profile", value });
  assert.equal(saved.status, 200, JSON.stringify(saved));
});

test("a member hides their profile from everyone but staff, and shows it again", async () => {
  const { person, username } = await freshMember("hide");
  await person.run("hide-profile", async () => {
    const page = person.page;
    const panel = page.locator(".hide-profile-panel");
    const box = panel.locator("input");
    const bio = `only for my friends ${username}`;
    assert.equal((await callAs(person, "PATCH", "/api/me", { bio })).status, 200);
    await openSettings(person, "account");
    assert.equal(await panel.count(), 0, "the switch shows while staff don't allow hiding");
    await allowHiding(true);
    try {
      const id = await userId(person, username);
      await openSettings(person, "account");
      await box.and(page.locator(":enabled")).waitFor();
      assert.equal(await box.isChecked(), false);
      await saves(person, "hiding the profile", "PUT", /^\/api\/me\/hide-profile$/, () => box.check());
      await openSettings(person, "account");
      await box.and(page.locator(":enabled")).waitFor();
      assert.equal(await box.isChecked(), true, "the profile isn't hidden after a reload");
      for (const who of ["member_a", null]) {
        await seenBy(who, "hide-profile-closed", async (other) => {
          await other.goto(`/users/${username}`);
          await other.page.getByText(say("profile.hiddenBody")).waitFor();
          assert.equal(await other.page.getByText(bio).count(), 0, "a hidden bio shows");
          assert.ok(!JSON.stringify((await callAs(other, "GET", `/api/users/${username}`)).data).includes(bio), "a hidden bio is sent");
          await other.expectClean("a hidden profile");
          await refused(other, "the wall of a hidden profile", "GET", `/api/users/${id}/wall`, {}, 403);
        });
      }
      await seenBy("admin_c", "hide-profile-staff", async (admin) => {
        await admin.goto(`/users/${username}`);
        await admin.page.getByText(bio).first().waitFor();
        await admin.expectClean("staff reading a hidden profile");
      });
      await saves(person, "showing the profile again", "PUT", /^\/api\/me\/hide-profile$/, () => box.uncheck());
      await seenBy("member_a", "hide-profile-open", async (other) => {
        await other.goto(`/users/${username}`);
        await other.page.getByText(bio).first().waitFor();
        await other.expectClean("a profile that's open again");
      });
    } finally {
      await allowHiding(false);
    }
  });
});
