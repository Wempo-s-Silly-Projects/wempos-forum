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

// The sign-up form asks for a U.S. state only when the country is the U.S.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";

after(closeBrowser);

test("the state question follows the country", async () => {
  const person = await Person.open("signup-country");
  await person.run("signup-state", async () => {
    const { page } = person;
    await person.goto("/signin");
    const state = page.locator("#signup-region");
    const pick = async (country: string, asked: boolean) => {
      await page.selectOption("#signup-consent-country", country);
      assert.equal(await state.isVisible(), asked, `${country}: state question ${asked ? "shows" : "is gone"}`);
      assert.equal(await state.evaluate((field) => (field as unknown as { required: boolean }).required), asked, `${country}: required`);
    };
    await pick("CA", false);
    await pick("US", true);
    await page.selectOption("#signup-region", { index: 1 });
    await pick("DE", false);
    assert.equal(await state.inputValue(), "", "a state picked before doesn't stay behind");
    await person.expectClean("picking countries");
  });
});
