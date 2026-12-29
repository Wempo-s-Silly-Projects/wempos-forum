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

// The other ways in: two-factor codes, passkeys, and a Wempo Accounts ticket
// nobody asked for. Links that let somebody in are in visitor-links.e2e.ts.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser, PASSWORD } from "./browser.ts";
import { expectStatus, freshMember } from "./kit.ts";
import {
  expectRefusal, expectSignedInAs, expectSignedOut, signOut, submitSignIn, totpCode, visiting,
} from "./visitor-kit.ts";

after(closeBrowser);

test("two-factor sign-in needs the right code", async () => {
  const { person, username } = await freshMember("codes");
  await person.run("two-factor-sign-in", async () => {
    const { page } = person;
    await person.goto("/?settings=twofactor");
    await page.fill("#totp-setup-password", PASSWORD);
    const setup = await person.write("POST", /^\/api\/me\/totp\/setup$/, () => page.locator('form[data-form="totp-setup"] button[type=submit]').click());
    assert.equal(setup.status, 200, setup.text);
    const { secret } = setup.json() as { secret: string };
    await page.fill("#totp-confirm-code", await totpCode(secret, -1));
    const confirmed = await person.write("POST", /^\/api\/me\/totp\/confirm$/, () => page.locator('form[data-form="totp-confirm"] button[type=submit]').click());
    assert.equal(confirmed.status, 200, confirmed.text);
    await page.locator('form[data-form="totp-disable"]').waitFor();
    await person.expectClean("turning two-factor on");
    await signOut(person);
    await expectSignedOut(person);

    await person.goto("/signin");
    const first = await submitSignIn(person, username, PASSWORD);
    assert.equal(first.status, 200, first.text);
    await page.locator("#signin-totp-code").waitFor();
    await expectSignedOut(person);
    await person.expectClean("the password step");
    const submit = () => page.locator('form[data-form="signin-totp"] button[type=submit]').click();
    const right = await totpCode(secret, 1);
    await page.fill("#signin-totp-code", String((Number(right) + 500_000) % 1_000_000).padStart(6, "0"));
    person.allow({ method: "POST", path: /^\/api\/auth\/totp$/, status: 401 });
    const wrong = await person.write("POST", /^\/api\/auth\/totp$/, submit);
    await expectRefusal(person, wrong, 401, /code/, "a wrong code");
    await expectSignedOut(person);

    await person.goto("/signin");
    await submitSignIn(person, username, PASSWORD);
    await page.fill("#signin-totp-code", await totpCode(secret, 1));
    const done = await person.write("POST", /^\/api\/auth\/totp$/, submit);
    assert.equal(done.status, 200, done.text);
    await expectSignedInAs(person, username);
    await person.expectClean("signing in with a code");
  });
});

test("a passkey is added, signs in without a password, and is removed", async () => {
  const { person, username } = await freshMember("passkey");
  await person.run("passkey", async () => {
    const { page } = person;
    // A fingerprint reader made of software, plugged into this one tab.
    const devtools = await person.context.newCDPSession(page);
    await devtools.send("WebAuthn.enable");
    await devtools.send("WebAuthn.addVirtualAuthenticator", { options: {
      protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
    } });
    await person.goto("/?settings=twofactor");
    const add = page.locator('form[data-form="passkey-add"] button[type=submit]');
    await page.fill("#passkey-add-password", "not the right password 1234");
    person.allow({ method: "POST", path: /^\/api\/me\/passkeys\/options$/, status: 401 });
    const denied = await person.write("POST", /^\/api\/me\/passkeys\/options$/, () => add.click());
    await expectRefusal(person, denied, 401, /password isn't right/, "a passkey with the wrong password");

    await page.fill("#passkey-add-password", PASSWORD);
    await page.fill("#passkey-add-name", "my little key");
    const added = await person.write("POST", /^\/api\/me\/passkeys$/, () => add.click());
    assert.equal(added.status, 201, added.text);
    await expectStatus(person, "passkey added!");
    await person.expectClean("adding a passkey");
    await page.reload();
    const item = page.locator(".passkey-item", { hasText: "my little key" });
    await item.waitFor();

    await signOut(person);
    await expectSignedOut(person);
    await person.goto("/signin");
    const signIn = page.locator('button[data-action="passkey-sign-in"]').first();
    const answer = await person.write("POST", /^\/api\/auth\/passkey$/, () => signIn.click());
    assert.equal(answer.status, 200, answer.text);
    await expectSignedInAs(person, username);
    await person.expectClean("signing in with a passkey");

    await person.goto("/?settings=twofactor");
    const gone = await person.write("DELETE", /^\/api\/me\/passkeys\/[^/]+$/, () => item.locator('button[data-action="passkey-remove"]').click());
    assert.ok(gone.ok, gone.text);
    await expectStatus(person, "passkey removed.");
    await page.getByText("no passkeys yet.").waitFor();
    await person.expectClean("removing a passkey");
    await signOut(person);
    await person.goto("/signin");
    person.allow({ method: "POST", path: /^\/api\/auth\/passkey$/, status: 401 });
    const refusedKey = await person.write("POST", /^\/api\/auth\/passkey$/, () => signIn.click());
    assert.equal(refusedKey.status, 401, `a removed passkey: ${refusedKey.text}`);
    await expectSignedOut(person);
  });
});

visiting("a Wempo Accounts ticket only counts for somebody who asked for one", async (person) => {
  const { page } = person;
  const ticket = "ab".repeat(32);
  await person.goto(`/tags?wt=${ticket}`);
  await page.locator("main h2").first().waitFor();
  assert.ok(!page.url().includes("wt="), "the ticket leaves the address bar");
  await expectSignedOut(person);
  await person.expectClean("a planted ticket is ignored");

  await person.goto("/signin");
  const link = page.locator('a[href*="?return="]').first();
  assert.match(await link.getAttribute("href") ?? "", /\/\?return=http/);
  // Leaves the click's mark in this tab without leaving the forum.
  await page.evaluate('document.addEventListener("click", (event) => event.preventDefault(), { capture: true })');
  await link.click();
  person.allow({ method: "POST", path: /^\/api\/auth\/sso\/redeem$/, status: 401 });
  // Not person.goto: this page stops early, and one early read stays open.
  await page.goto(`${BASE_URL}/tags?wt=${ticket}`, { waitUntil: "domcontentloaded" });
  await page.getByText("sign-in didn't work :(").waitFor();
  await page.locator('main a.sso-entry-button[href*="?return="]').waitFor();
  await person.expectClean("a dead ticket");
});
