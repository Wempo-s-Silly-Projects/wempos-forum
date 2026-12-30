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
// SPDX-FileCopyrightText: 2026 ItsWempo

// Somebody got into the owner's account and is giving the forum away: the
// server's recovery key takes back the offer and every way in, and works once.
// On a forum of its own, because that needs a key.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { totpAt } from "../../api/core/totp.js";
import { startForum } from "./server.js";
import { BASE_URL, PASSWORD, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

const OWNER = "e2eowner";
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

const codeNow = (secret) => totpAt(secret, Math.floor(Date.now() / 1000));

/** Turns two-step sign-in on; answers the backup codes, which work whatever the time. */
async function twoSteps(person) {
  const { codes } = await person.expectStatus(200, "POST", "/api/me/totp/backups/generate", { currentPassword: PASSWORD });
  const { secret } = await person.expectStatus(200, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD });
  await person.expectStatus(200, "POST", "/api/me/totp/confirm", { code: await codeNow(secret) });
  return codes;
}

const roleOf = async (person) => (await person.get("/api/session")).user?.role ?? null;

async function recoverInBrowser(person, key, password) {
  await person.page.goto(`${BASE_URL}/recover-owner`);
  await person.page.fill("#recovery-key", key);
  await person.page.fill("#recovery-username", OWNER);
  await person.page.fill("#recovery-password", password);
  await person.page.locator('form[data-form="owner-recovery"] [type=submit]').click();
}
const says = (person, words) => person.page.getByText(words).first().waitFor({ timeout: 15_000 });

test("the recovery key takes back an open offer and every way in, once", async () => {
  await ownerIsSetUp();
  const [thief, friend, rescuer] = [await visitor(), await visitor(), await visitor()];
  await thief.expectStatus(200, "POST", "/api/auth/login", { username: OWNER, password: PASSWORD });
  await thief.expectStatus(200, "POST", "/api/me/facts", { country: "CA", age: { birthYear: 1990, birthMonth: 5 } });
  await signUp(friend, "a_false_friend");
  const [codes, friendCodes] = [await twoSteps(thief), await twoSteps(friend)];
  const { user } = await friend.get("/api/session");
  await thief.expectStatus(200, "POST", `/api/admin/users/${user.id}/promote`, {});
  await thief.expectStatus(201, "POST", "/api/ownership/offer", { username: "a_false_friend", currentPassword: PASSWORD, code: codes.pop() });
  const waiting = await friend.expectStatus(200, "GET", "/api/ownership");
  assert.equal(waiting.offer.from.username, OWNER);

  await recoverInBrowser(rescuer, "f".repeat(recoveryKey.length), NEW_PASSWORD);
  await says(rescuer, "that recovery key isn't right.");
  assert.equal(await roleOf(thief), "owner", "a wrong key changes nothing");

  await recoverInBrowser(rescuer, recoveryKey, NEW_PASSWORD);
  await says(rescuer, `${OWNER} owns this forum again`);
  assert.deepEqual(await friend.expectStatus(200, "GET", "/api/ownership"), { offer: null }, "the offer is still open");
  await friend.expectStatus(404, "POST", "/api/ownership/accept", { currentPassword: PASSWORD, code: friendCodes.pop() });
  assert.deepEqual([await roleOf(thief), await roleOf(friend)], [null, "admin"], "the stolen session is out, and the offer gave nothing");
  await thief.expectStatus(401, "POST", "/api/auth/login", { username: OWNER, password: PASSWORD });

  // The same key again: nothing happens, and it says so.
  await recoverInBrowser(rescuer, recoveryKey, "some other long password 44");
  await says(rescuer, "that recovery key was already used");
  const back = await visitor();
  const signedIn = await back.expectStatus(200, "POST", "/api/auth/login", { username: OWNER, password: NEW_PASSWORD });
  assert.equal(signedIn.user.username, OWNER, "no second step is asked: the old one went too");
  assert.equal(await roleOf(back), "owner");
  const refused = await back.expectStatus(403, "GET", "/api/admin/actions");
  assert.match(refused.error, /two-factor/, "the owner has to turn the second step on again");
  for (const person of [thief, friend, rescuer, back]) await person.close();
});
