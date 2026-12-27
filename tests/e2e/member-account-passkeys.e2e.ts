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

// Passkeys, on Chromium's own virtual security key: add one in settings, sign
// in with it, remove it, and find it no longer opens the account.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, whoAmI } from "./account-kit.ts";
import { closeBrowser, PASSWORD } from "./browser.ts";
import { expectStatus, freshMember, saves } from "./kit.ts";

after(closeBrowser);

const ADD = 'form[data-form="passkey-add"]';

test("a member adds a passkey, signs in with it, and removes it", async () => {
  const { person, username } = await freshMember("key");
  await person.run("passkey", async () => {
    const page = person.page;
    const devtools = await person.context.newCDPSession(page);
    await devtools.send("WebAuthn.enable");
    await devtools.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true,
        isUserVerified: true, automaticPresenceSimulation: true,
      },
    });
    await openSettings(person, "twofactor");
    await page.locator(".passkey-list", { hasText: say("security.passkeyNone") }).waitFor();
    await page.fill("#passkey-add-password", "somebody else's guess");
    person.allow({ method: "POST", path: /^\/api\/me\/passkeys\/options$/, status: 401 });
    assert.equal((await person.write("POST", /^\/api\/me\/passkeys\/options$/, () => page.click(`${ADD} button[type=submit]`))).status, 401);

    await openSettings(person, "twofactor");
    await page.fill("#passkey-add-password", PASSWORD);
    await page.fill("#passkey-add-name", "my blue key");
    await saves(person, "adding a passkey", "POST", /^\/api\/me\/passkeys$/, () => page.click(`${ADD} button[type=submit]`));
    await expectStatus(person, say("security.passkeyAdded"));
    await openSettings(person, "twofactor");
    const row = page.locator(".passkey-item", { hasText: "my blue key" });
    await row.waitFor();

    await person.context.clearCookies();
    await person.goto("/signin");
    const signIn = () => page.locator('[data-action="passkey-sign-in"]').first().click();
    await saves(person, "signing in with a passkey", "POST", /^\/api\/auth\/passkey$/, signIn);
    assert.equal(await whoAmI(person), username, "the passkey signed nobody in");

    await openSettings(person, "twofactor");
    await saves(person, "removing a passkey", "DELETE", /^\/api\/me\/passkeys\/\d+$/, () => row.locator('[data-action="passkey-remove"]').click());
    await expectStatus(person, say("security.passkeyRemoved"));
    await openSettings(person, "twofactor");
    await page.locator(".passkey-list", { hasText: say("security.passkeyNone") }).waitFor();

    await person.context.clearCookies();
    await person.goto("/signin");
    person.allow({ method: "POST", path: /^\/api\/auth\/passkey$/, status: 401 });
    assert.equal((await person.write("POST", /^\/api\/auth\/passkey$/, signIn)).status, 401, "a removed passkey still signs in");
    assert.equal(await whoAmI(person), null);
  });
});
