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

// How the forum looks and reads in this browser: every choice must change the
// page, still be there after a reload, and go away with the reset button.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say } from "./account-kit.ts";
import { closeBrowser, Person } from "./browser.ts";

after(closeBrowser);

type Look = Record<string, string>;
const look = (person: Person): Promise<Look> => person.page.locator("html").evaluate((html) =>
  ({ ...(html as unknown as { dataset: Record<string, string> }).dataset }));

test("a member changes every appearance choice, keeps them after a reload, and resets them", async () => {
  const person = await Person.open("look-local", "member_b");
  await person.run("appearance", async () => {
    const page = person.page;
    await openSettings(person, "appearance");
    const before = await look(person);
    await page.locator('input[data-action-pref="corners"]').check();
    await page.selectOption(".text-size-pref select", "larger");
    await page.selectOption(".line-spacing-pref select", "spacious");
    await page.selectOption("#font-pref", "standard");
    const contrasts = await page.locator(".contrast-pref option").evaluateAll((options) =>
      options.map((option) => (option as unknown as { value: string }).value));
    const contrast = contrasts.find((value) => value !== "auto") as string;
    await page.selectOption(".contrast-pref select", contrast);
    await page.locator(".link-underline-pref input").check();
    await page.locator(".easy-reading-pref input").check();
    const chosen = await look(person);
    const wanted: Look = { corners: "square", textSize: "larger", lineSpacing: "spacious", font: "standard", contrast };
    for (const [name, value] of Object.entries(wanted)) assert.equal(chosen[name], value, `${name} right away`);
    assert.notEqual(chosen.linkUnderline, before.linkUnderline, "underlined links right away");

    await person.goto("/about");
    const elsewhere = await look(person);
    for (const name of [...Object.keys(wanted), "linkUnderline"]) assert.equal(elsewhere[name], chosen[name], `${name} on another page`);
    await openSettings(person, "appearance");
    assert.equal(await page.locator('input[data-action-pref="corners"]').isChecked(), true);
    assert.equal(await page.inputValue(".text-size-pref select"), "larger");
    assert.equal(await page.locator(".easy-reading-pref input").isChecked(), true);

    await page.click(".appearance-reset button");
    await page.locator(".appearance-reset-status", { hasText: say("feed.appearanceResetDone") }).waitFor();
    await openSettings(person, "appearance");
    const after = await look(person);
    for (const name of [...Object.keys(wanted), "linkUnderline"]) assert.equal(after[name] ?? "", before[name] ?? "", `${name} after the reset`);
    assert.equal(await page.locator(".easy-reading-pref input").isChecked(), false);
    await person.expectClean("the appearance choices");
  });
});

test("the light and dark button switches the page and stays switched", async () => {
  const person = await Person.open("theme-local", "member_b");
  await person.run("theme", async () => {
    await person.goto("/about");
    const first = (await look(person)).theme;
    await person.page.click("#theme-toggle");
    const second = (await look(person)).theme;
    assert.deepEqual([first, second].sort(), ["dark", "light"]);
    await person.goto("/");
    assert.equal((await look(person)).theme, second, "after moving to another page");
    await person.page.click("#theme-toggle");
    await person.goto("/about");
    assert.equal((await look(person)).theme, first, "after switching back");
    await person.expectClean("switching light and dark");
  });
});

test("every settings tab opens with its panels, and the filter finds one from any tab", async () => {
  const person = await Person.open("tabs", "member_b");
  await person.run("settings-tabs", async () => {
    const page = person.page;
    await openSettings(person, "profile");
    for (const tab of ["account", "security", "twofactor", "appearance", "fun", "notifications", "people", "moderation", "profile"]) {
      await page.click(`#settings-tab-${tab}`);
      const pane = page.locator(`#settings-pane-${tab}`);
      await pane.waitFor();
      assert.ok(await pane.locator("section.panel").count() > 0, `the ${tab} tab is empty`);
      assert.equal(new URL(page.url()).searchParams.get("settings"), tab);
      await person.settle();
      await person.expectClean(`the ${tab} tab`);
    }
    await page.locator('input[type="search"]:visible, .settings-filter input').last().fill(say("notifPrefs.title"));
    await page.locator(".notification-prefs-panel").waitFor();
    assert.equal(await page.locator(".following-panel").isVisible(), false, "the filter hides nothing");
    await person.expectClean("filtering the settings");
  });
});
