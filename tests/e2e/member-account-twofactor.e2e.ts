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

// Two-factor sign-in from set-up to switch-off, with a real authenticator's
// arithmetic. Every wrong or spent code must be refused.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { authenticatorCode, openSettings, say, trySignIn, whoAmI } from "./account-kit.ts";
import { closeBrowser, PASSWORD, Person, type Answer } from "./browser.ts";
import { expectStatus, freshMember, saves } from "./kit.ts";

after(closeBrowser);

const submit = (form: string): string => `form[data-form="${form}"] button[type=submit]`;

// The second step of sign-in: a code from the app or a backup code.
async function secondStep(person: Person, code: string): Promise<Answer> {
  await person.page.fill("#signin-totp-code", code);
  return await person.write("POST", /^\/api\/auth\/totp$/, () => person.page.click(submit("signin-totp")));
}

test("a member turns two-factor on, signs in with it and a backup code, and turns it off", async () => {
  const { person, username } = await freshMember("totp");
  const phone = await Person.open(`${username}-phone`);
  await person.run("two-factor", async () => {
    const page = person.page;
    const start = async () => {
      await openSettings(person, "twofactor");
      await page.fill("#totp-setup-password", PASSWORD);
      return await saves(person, "starting two-factor", "POST", /^\/api\/me\/totp\/setup$/, () => page.click(submit("totp-setup")));
    };
    await openSettings(person, "twofactor");
    await page.fill("#totp-setup-password", "somebody else's guess");
    person.allow({ method: "POST", path: /^\/api\/me\/totp\/setup$/, status: 401 });
    assert.equal((await person.write("POST", /^\/api\/me\/totp\/setup$/, () => page.click(submit("totp-setup")))).status, 401);
    const { secret } = (await start()).json() as { secret: string };
    await page.locator('[data-totp-panel="off"] svg').first().waitFor();

    const right = authenticatorCode(secret);
    const wrong = String((Number(right) + 1) % 1_000_000).padStart(6, "0");
    await page.fill("#totp-confirm-code", wrong);
    person.allow({ method: "POST", path: /^\/api\/me\/totp\/confirm$/, status: 401 });
    assert.equal((await person.write("POST", /^\/api\/me\/totp\/confirm$/, () => page.click(submit("totp-confirm")))).status, 401, "a wrong code");
    await page.fill("#totp-confirm-code", authenticatorCode(secret));
    assert.equal((await person.write("POST", /^\/api\/me\/totp\/confirm$/, () => page.click(submit("totp-confirm")))).status, 200);
    await expectStatus(person, say("twofa.nowOn"));
    await person.expectClean("turning two-factor on");
    await openSettings(person, "twofactor");
    await page.locator('[data-totp-panel="on"]').waitFor();

    await page.click('[data-action="backup-generate-ask"]');
    await page.fill("#totp-backups-password", PASSWORD);
    await page.fill("#totp-backups-code", authenticatorCode(secret));
    await saves(person, "making backup codes", "POST", /^\/api\/me\/totp\/backups\/generate$/, () => page.click(submit("totp-backups-generate")));
    const backups = (await page.locator("pre.backup-codes").innerText()).trim().split(/\s+/);
    assert.equal(new Set(backups).size, 10, `ten different backup codes: ${backups.length}`);
    await page.locator(".backup-codes-actions button").click();
    await openSettings(person, "twofactor");
    await page.locator(".backup-codes-left", { hasText: say("account.backupLeft", { count: "10" }) }).waitFor();

    // The password alone opens nothing; the app's next code does.
    assert.equal((await trySignIn(phone, username, PASSWORD)).status, 200);
    assert.equal(await whoAmI(phone), null, "the password alone signed a two-factor member in");
    phone.allow({ method: "POST", path: /^\/api\/auth\/totp$/, status: 401 });
    assert.equal((await secondStep(phone, wrong)).status, 401, "a wrong second step");
    const next = authenticatorCode(secret, 1);
    assert.equal((await secondStep(phone, next)).status, 200, "the app's code");
    assert.equal(await whoAmI(phone), username);

    // A spent code is spent, from the app or from the backup list.
    for (const [spent, first] of [[next, false], [backups[0] as string, true]] as const) {
      await phone.context.clearCookies();
      if (first) {
        assert.equal((await trySignIn(phone, username, PASSWORD)).status, 200);
        assert.equal((await secondStep(phone, spent)).status, 200, "a backup code signs in once");
        assert.equal(await whoAmI(phone), username);
        await phone.context.clearCookies();
      }
      assert.equal((await trySignIn(phone, username, PASSWORD)).status, 200);
      phone.allow({ method: "POST", path: /^\/api\/auth\/totp$/, status: 401 });
      assert.equal((await secondStep(phone, spent)).status, 401, "a spent code works again");
      assert.equal(await whoAmI(phone), null);
    }
    await openSettings(person, "twofactor");
    await page.locator(".backup-codes-left", { hasText: say("account.backupLeft", { count: "9" }) }).waitFor();

    await page.fill("#totp-disable-code", backups[1] as string);
    await saves(person, "turning two-factor off", "POST", /^\/api\/me\/totp\/disable$/, () => page.click(submit("totp-disable")));
    await expectStatus(person, say("twofa.nowOff"));
    await openSettings(person, "twofactor");
    await page.locator('[data-totp-panel="off"]').waitFor();
    await phone.context.clearCookies();
    assert.equal((await trySignIn(phone, username, PASSWORD)).status, 200);
    assert.equal(await whoAmI(phone), username, "two-factor is off but sign-in still wants a code");
  }).finally(() => phone.close());
});
