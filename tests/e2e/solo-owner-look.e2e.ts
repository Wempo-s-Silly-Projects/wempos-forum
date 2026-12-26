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

// How the forum looks and reads, set by the owner for everybody: branding,
// the rules page and the Saturday Fools switch. Alone, because every page of
// every visitor changes while it runs.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser, Person } from "./browser.ts";
import { unique } from "./kit.ts";
import { cleanUp, deskPage, ownerAtDesk, seeStatus } from "./owner-kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

test("the owner renames the forum; a visitor sees the name, tagline and footer until they're emptied again", async () => {
  const owner = await ownerAtDesk("owner-branding");
  const visitor = await Person.open("visitor-branding");
  const PATH = /^\/api\/admin\/branding$/;
  const [name, tagline, footer] = [unique("Club"), unique("come on in"), unique("run by friends")];
  const save = async (values: readonly [string, string, string]) => {
    const page = owner.page;
    await deskPage(owner, "branding", "branding");
    await page.fill("#branding-name", values[0]);
    await page.fill("#branding-tagline", values[1]);
    await page.fill("#branding-footer", values[2]);
    const saved = await owner.write("POST", PATH, () => page.click('form[data-form="branding-save"] button[type=submit]'));
    assert.equal(saved.status, 200, saved.text);
    await seeStatus(owner, "branding saved!");
    await deskPage(owner, "branding", "branding");
    assert.equal(await page.inputValue("#branding-name"), values[0]);
    assert.equal(await page.inputValue("#branding-footer"), values[2]);
    await owner.expectClean("saving the branding");
  };
  try {
    await owner.run("owner-branding", async () => {
      await save([name, tagline, footer]);
      await visitor.goto("/rules");
      await visitor.page.locator(".site-footer").getByText(footer).waitFor();
      assert.ok((await visitor.page.title()).includes(name), `the tab carries the new name: ${await visitor.page.title()}`);
      await visitor.goto("/");
      assert.ok((await visitor.page.locator("h1").allTextContents()).some((text) => text.includes(name) && text.includes(tagline)), "the front page says it");
      await visitor.expectClean("reading a renamed forum");
      await save(["", "", ""]);
      await visitor.goto("/rules");
      await visitor.page.locator(".site-footer").getByText("made by ItsWempo.").waitFor();
      assert.ok((await visitor.page.title()).includes("Wempo's Forum"), await visitor.page.title());
      await visitor.expectClean("the forum's own name is back");
    });
  } finally {
    await visitor.close();
    await owner.close();
    await cleanUp(async (owner) => {
      await callAs(owner, "POST", "/api/admin/branding", { name: "", tagline: "", footer: "" });
    });
  }
});

test("the owner writes the rules; visitors read them, and the editor opens with what's there", async () => {
  const owner = await ownerAtDesk("owner-rules");
  const visitor = await Person.open("visitor-rules");
  const before = ((await callAs(owner, "GET", "/api/rules")).data as { rules?: string }).rules ?? "";
  const rule = unique("be kind to everybody");
  const page = owner.page;
  const save = async (rules: string) => {
    await page.fill("#rules-input", rules);
    const saved = await owner.write("POST", /^\/api\/rules$/, () => page.click('[data-action="save-forum-rules"]'));
    assert.equal(saved.status, 200, saved.text);
    // Saving lands on the rules page, on the forum's own host.
    await page.waitForURL(`${BASE_URL}/rules`);
    await owner.settle();
    await owner.expectClean("saving the rules");
  };
  try {
    await owner.run("owner-rules", async () => {
      await deskPage(owner, "rules", "rules");
      assert.equal(await page.inputValue("#rules-input"), before);
      await save(`${rule}\n\n- no spam`);
      await visitor.goto("/rules");
      await visitor.page.getByText(rule).waitFor();
      await visitor.page.locator("li", { hasText: "no spam" }).waitFor();
      await visitor.expectClean("reading the rules");
      await deskPage(owner, "rules", "rules");
      assert.equal(await page.inputValue("#rules-input"), `${rule}\n\n- no spam`, "the editor opens with the saved rules");
      await save("");
      await visitor.goto("/rules");
      await visitor.page.getByText("the rules haven't been written yet.").waitFor();
      await visitor.expectClean("no rules yet");
    });
  } finally {
    await visitor.close();
    await owner.close();
    await cleanUp(async (owner) => {
      await callAs(owner, "POST", "/api/rules", { rules: before });
    });
  }
});

test("saving the rules says so", async () => {
  const owner = await ownerAtDesk("owner-rules-note");
  await owner.run("owner-rules-note", async () => {
    await deskPage(owner, "rules", "rules");
    await owner.write("POST", /^\/api\/rules$/, () => owner.page.click('[data-action="save-forum-rules"]'));
    await seeStatus(owner, "rules saved!");
    await owner.expectClean("saving the rules unchanged");
  });
});

test("the owner's Saturday Fools switch keeps what it's set to", async () => {
  // The joke itself is off here (SATURDAY_FOOLS isn't set), so the switch is
  // all there is to see.
  const owner = await ownerAtDesk("owner-fools");
  const page = owner.page;
  const box = page.locator("#fools-forced-off");
  const setTo = async (off: boolean) => {
    await deskPage(owner, "branding", "branding");
    assert.equal(await box.isChecked(), !off, "it starts the other way round");
    await box.setChecked(off);
    const saved = await owner.write("POST", /^\/api\/admin\/saturday-fools$/, () => page.click('form[data-form="saturday-fools-save"] button[type=submit]'));
    assert.equal(saved.status, 200, saved.text);
    await seeStatus(owner, "saturday fools setting saved:3");
    await deskPage(owner, "branding", "branding");
    assert.equal(await box.isChecked(), off, "still there after a reload");
    await owner.expectClean("saving the Saturday Fools switch");
  };
  try {
    await owner.run("owner-fools", async () => {
      await setTo(true);
      await setTo(false);
    });
  } finally {
    await owner.close();
    await cleanUp(async (owner) => {
      await callAs(owner, "POST", "/api/admin/saturday-fools", { forcedOff: false });
    });
  }
});
