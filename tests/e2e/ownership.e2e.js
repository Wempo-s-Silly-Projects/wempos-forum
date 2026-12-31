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

// Who owns the forum: the first-setup page fills in once, then handing the
// forum to somebody else, start to finish: an offer taken back, one
// turned down, one accepted, and the old owner back in with the server's
// recovery key. On a forum of its own, because the owner changes.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { totpAt } from "../../api/core/totp.js";
import { ROOT, startForum } from "./server.js";
import { BASE_URL, PASSWORD, closeBrowser, openBrowser, signUp, visitor } from "./visitor.js";

const TEXTS = JSON.parse(readFileSync(join(ROOT, "public", "locales", "en.json"), "utf8"));
const OWNER = "e2eowner";
const HEIR = "heir_to_it";
const NEW_PASSWORD = "a brand new horse battery 43";
const recoveryKey = randomBytes(24).toString("hex");

let forum;
before(async () => {
  forum = await startForum({ OWNER_RECOVERY_KEY: recoveryKey });
  await openBrowser(forum);
});
after(async () => {
  await closeBrowser();
  await forum?.stop();
});

// Every hand-over step asks for a code; a backup code works once, whatever the time.
async function twoSteps(person) {
  const { codes } = await person.expectStatus(200, "POST", "/api/me/totp/backups/generate", { currentPassword: PASSWORD });
  const { secret } = await person.expectStatus(200, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD });
  await person.expectStatus(200, "POST", "/api/me/totp/confirm", { code: await totpAt(secret, Math.floor(Date.now() / 1000)) });
  return codes;
}

const say = async ({ page }, words) => page.locator("#status-message", { hasText: words }).waitFor({ timeout: 15_000 });

async function security(person) {
  await person.page.goto(`${BASE_URL}/?settings=security`);
  await person.page.locator("#new-password").waitFor({ timeout: 15_000 });
  return person.page.locator(".ownership-panel");
}

async function prove(person, form, code) {
  const fields = person.page.locator(`form[data-form="${form}"]`);
  await fields.locator("[name=currentPassword]").fill(PASSWORD);
  await fields.locator("[name=code]").fill(code);
  await fields.locator("[type=submit]").click();
}

const roleOf = async (person) => (await person.get("/api/session")).user?.role ?? null;

async function signIn(person, username, password) {
  await person.page.goto(`${BASE_URL}/signin`);
  const form = person.page.locator('form[data-form="signin"]');
  await form.locator("[name=username]").fill(username);
  await form.locator("[name=password]").fill(password);
  await form.locator("[type=submit]").click();
  await form.waitFor({ state: "detached", timeout: 15_000 });
}

test("the first-setup page makes the owner, and is no use after that", async () => {
  const first = await visitor();
  const { page } = first;
  await page.goto(BASE_URL);
  const setup = page.locator('form[data-form="setup"]');
  await setup.waitFor({ timeout: 15_000 });
  await page.fill("#setup-site-name", "a forum of its own");
  await page.fill("#setup-owner-name", "Kermit");
  await page.fill("#setup-owner-contact", "hello@frog-pond.example");
  await page.fill("#setup-username", OWNER);
  await page.fill("#setup-password", PASSWORD);
  await page.fill("#setup-key", forum.setupSecret);
  await setup.locator("[type=submit]").click();
  await setup.waitFor({ state: "detached", timeout: 15_000 });
  assert.equal(await roleOf(first), "owner");
  await page.goto(`${BASE_URL}/setup`);
  await page.getByText(TEXTS["auth.setupDone"]).waitFor({ timeout: 15_000 });
  assert.equal(await setup.count(), 0, "nobody can set it up twice");
  await first.close();
});

test("the forum changes hands only when both say yes, and the key brings the old owner back", async () => {
  const [owner, heir] = [await visitor(), await visitor()];
  await signIn(owner, OWNER, PASSWORD);
  await signUp(heir, HEIR);
  const ownerCodes = await twoSteps(owner);
  const heirCodes = await twoSteps(heir);
  const { user } = await heir.get("/api/session");
  await owner.expectStatus(200, "POST", `/api/admin/users/${user.id}/promote`, {});

  assert.equal(await (await security(heir)).count(), 0, "an admin without an offer sees nothing about it");
  const offer = async () => {
    await security(owner);
    await owner.page.fill("#ownership-heir", HEIR);
    await prove(owner, "ownership-offer", ownerCodes.pop());
    await say(owner, `offer sent to ${HEIR}`);
  };

  await offer();
  const { offer: { expiresAt } } = await owner.expectStatus(200, "GET", "/api/ownership");
  const hoursLeft = (Date.parse(expiresAt) - Date.now()) / 3_600_000;
  assert.ok(hoursLeft > 167 && hoursLeft < 169, `an offer is open for a week, not ${hoursLeft} hours`);
  await owner.page.locator('[data-action="ownership-cancel"]').click();
  await say(owner, "the offer is gone");
  assert.equal(await (await security(heir)).count(), 0, "an offer that was taken back is gone for the admin");

  await offer();
  await (await security(heir)).getByText(`${OWNER} wants to hand the forum over to you`).waitFor();
  await heir.page.locator('[data-action="ownership-cancel"]').click();
  await say(heir, "the offer is gone");
  assert.deepEqual([await roleOf(owner), await roleOf(heir)], ["owner", "admin"], "saying no changes nothing");

  await offer();
  await security(heir);
  await prove(heir, "ownership-accept", heirCodes.pop());
  await say(heir, "you own this forum now");
  assert.deepEqual([await roleOf(owner), await roleOf(heir)], ["admin", "owner"], "exactly one owner");
  await owner.expectStatus(403, "GET", "/api/admin/actions");

  // The key makes the account it names the only owner, with a new password.
  const lost = await visitor();
  await lost.page.goto(`${BASE_URL}/recover-owner`);
  await lost.page.fill("#recovery-key", recoveryKey);
  await lost.page.fill("#recovery-username", OWNER);
  await lost.page.fill("#recovery-password", NEW_PASSWORD);
  await lost.page.locator('form[data-form="owner-recovery"] [type=submit]').click();
  await say(lost, `${OWNER} owns this forum again`);
  assert.equal(await roleOf(owner), null, "everybody signed in as the old owner is out");
  await signIn(lost, OWNER, NEW_PASSWORD);
  assert.deepEqual([await roleOf(lost), await roleOf(heir)], ["owner", "member"]);
  for (const person of [owner, heir, lost]) await person.close();
});
