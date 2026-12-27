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

// A profile's colours and header style: picked, typed, and as others see them.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, seenBy } from "./account-kit.ts";
import { closeBrowser, type Person } from "./browser.ts";
import { freshMember, saves } from "./kit.ts";

after(closeBrowser);

const accent = (hex: string): string => `[data-action="set-profile-accent"][data-accent="${hex}"]`;

// What the profile page paints with: the member's own colour.
const paintedAccent = (person: Person): Promise<string> =>
  person.page.locator("main").evaluate((main) => {
    const node = main as unknown as { style: { getPropertyValue(name: string): string } };
    return node.style.getPropertyValue("--profile-accent").trim();
  });

test("a member picks a profile colour and a header style, and others see them", async () => {
  const { person, username } = await freshMember("look");
  await person.run("profile-colours", async () => {
    const page = person.page;
    await openSettings(person, "profile");
    await saves(person, "picking a colour", "PATCH", /^\/api\/me$/, () => page.click(accent("#3f8a63")));
    await page.locator(`${accent("#3f8a63")}[aria-pressed="true"]`).waitFor();
    await saves(person, "picking a header style", "PUT", /^\/api\/me\/profile-header$/, () =>
      page.selectOption("#profile2-header-style", "dots"));

    await openSettings(person, "profile");
    await page.locator(`${accent("#3f8a63")}[aria-pressed="true"]`).waitFor();
    assert.equal(await page.inputValue("#profile2-header-style"), "dots", "the header style after a reload");
    await seenBy("member_a", "profile-colours-seen", async (other) => {
      await other.goto(`/users/${username}`);
      await other.page.locator(".profile-header-dots").first().waitFor();
      assert.equal((await paintedAccent(other)).toLowerCase(), "#3f8a63");
      await other.expectClean("a profile with its own colours");
    });

    await saves(person, "back to the default colour", "PATCH", /^\/api\/me$/, () => page.click(accent("")));
    await page.locator(`${accent("")}[aria-pressed="true"]`).waitFor();
    await saves(person, "back to a plain header", "PUT", /^\/api\/me\/profile-header$/, () =>
      page.selectOption("#profile2-header-style", ""));
    await person.goto(`/users/${username}`);
    await page.locator("h1", { hasText: username }).first().waitFor();
    assert.equal(await page.locator(".profile-header-pattern").count(), 0, "the removed header style still shows");
    assert.equal(await paintedAccent(person), "", "the removed colour still paints the profile");
    await person.expectClean("a profile back to its defaults");
  });
});

test("a member types their own colour, is warned when it's hard to read, and takes the suggested one", async () => {
  const { person, username } = await freshMember("hue");
  await person.run("profile-own-colour", async () => {
    const page = person.page;
    await openSettings(person, "profile");
    const field = page.locator(".accent-color-input");
    const fix = page.locator(".profile2-contrast-fix:visible");
    const type = async (colour: string) => {
      await field.fill(colour);
      await field.press("Tab");
    };
    await saves(person, "typing a pale colour", "PATCH", /^\/api\/me$/, () => type("#fff2a8"));
    await fix.waitFor();
    const suggested = await fix.getAttribute("data-colour") ?? "";
    assert.match(suggested, /^#[0-9a-f]{6}$/i);
    assert.notEqual(suggested.toLowerCase(), "#fff2a8");
    await saves(person, "taking the suggested colour", "PATCH", /^\/api\/me$/, () => fix.click());
    await seenBy("member_a", "profile-own-colour-seen", async (other) => {
      await other.goto(`/users/${username}`);
      await other.page.locator("h1", { hasText: username }).first().waitFor();
      assert.equal((await paintedAccent(other)).toLowerCase(), suggested.toLowerCase());
      await other.expectClean("a profile in its own colour");
    });
  });
});
