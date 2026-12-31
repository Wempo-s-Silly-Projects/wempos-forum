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

// Getting in and staying in, closely: which codes, passwords, links and
// sessions still work, which don't anymore, and what a change ends elsewhere.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { after, test } from "node:test";
import { authenticatorCode, openSettings, say, trySignIn, userId, whoAmI } from "./account-kit.js";
import { closeBrowser, PASSWORD, Person } from "./browser.js";
import { allFine, does, HOUR, nowSeconds, reads, secondBrowser, turnedDown } from "./deep-members-kit.js";
import { eventually, expectStatus, freshMember } from "./kit.js";
import { turnOnTwoSteps } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const security = (person) => reads(person, "/api/me/security");
const passkeysOf = async (id) => (await changeRows(["SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?", id]))[0].rows[0].n;
const addPasskey = (id) => changeRows(["INSERT INTO passkeys (user_id, credential_id, public_key, name, created_at) VALUES (?, ?, 'key', 'my key', ?)",
  id, randomBytes(16).toString("hex"), nowSeconds()]);

// A link the way a mail carries it: the forum only keeps its hash.
async function mailedLink(id, purpose, { email = null, expiresIn = HOUR } = {}) {
  const token = randomBytes(24).toString("hex");
  const now = nowSeconds();
  await changeRows(["DELETE FROM email_tokens WHERE user_id = ? AND purpose = ?", id, purpose],
    ["INSERT INTO email_tokens (token_hash, user_id, purpose, email, consent_version, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      sha256(token), id, purpose, email, purpose === "verify" ? "2026-12-20" : null, now - 2 * HOUR, now + expiresIn]);
  return token;
}

test("two-step sign-in only goes off with a real code, and codes work once", async () => {
  const { person, username } = await freshMember("codes");
  await person.run("codes", async () => {
    const page = person.page;
    await turnedDown(person, "setting up with a wrong password", "POST", "/api/me/totp/setup", { currentPassword: "not my password" }, 401, "your current password isn't right.");
    const secret = await turnOnTwoSteps(person);
    // Not one of the codes the forum takes right now.
    const now = [-2, -1, 0, 1, 2].map((ahead) => authenticatorCode(secret, ahead));
    const wrong = ["111111", "222222", "333333", "444444", "555555", "666666"].find((code) => !now.includes(code));
    const nothing = "that code isn't right, so nothing was changed.";
    await openSettings(person, "twofactor");
    await page.fill("#totp-disable-code", wrong);
    person.allow({ method: "POST", path: /^\/api\/me\/totp\/disable$/, status: 401 });
    const answer = await person.write("POST", /^\/api\/me\/totp\/disable$/, () => page.click('form[data-form="totp-disable"] button[type=submit]'));
    assert.equal(answer.status, 401, "a made-up code switched two-step sign-in off");
    await page.locator("#error-message", { hasText: nothing }).waitFor();
    await openSettings(person, "twofactor");
    await page.locator('[data-totp-panel="on"]').waitFor();
    assert.equal((await security(person)).totpEnabled, true);

    const generate = (code) => does(person, "POST", "/api/me/totp/backups/generate", { currentPassword: PASSWORD, code });
    const used = authenticatorCode(secret);
    const { codes: first } = await generate(used);
    await turnedDown(person, "the same code twice", "POST", "/api/me/totp/backups/generate", { currentPassword: PASSWORD, code: used }, 401, nothing);
    const { codes: second } = await generate(first[0]);
    assert.equal(second.length, 10);
    assert.equal((await security(person)).backupCodesLeft, 10, "old backup codes still count");
    await turnedDown(person, "a backup code from the old list", "POST", "/api/me/totp/disable", { code: first[1] }, 401, nothing);

    const left = page.locator(".backup-codes-left");
    const id = await userId(person, username);
    for (const [count, level] of [[4, "ok"], [3, "low"], [0, "none"]]) {
      await changeRows(["DELETE FROM totp_backup_codes WHERE user_id = ?1 AND code_hash NOT IN (SELECT code_hash FROM totp_backup_codes WHERE user_id = ?1 ORDER BY code_hash LIMIT ?2)", id, count]);
      await openSettings(person, "twofactor");
      await left.waitFor();
      assert.equal(await left.getAttribute("data-level"), level, `${count} codes left`);
      if (level === "low") assert.ok((await left.innerText()).includes(say("account.backupLow")));
      if (level === "none") assert.equal(await left.innerText(), say("account.backupNone"));
    }

    // The recovery address takes a code to remove as well.
    await changeRows(["INSERT INTO account_emails (user_id, email, consent_version, verified_at, created_at) VALUES (?, ?, 'x', ?, ?)", id, "me@example.com", nowSeconds(), nowSeconds()]);
    await turnedDown(person, "removing the address with a made-up code", "DELETE", "/api/me/email", { currentPassword: PASSWORD, code: wrong }, 401, nothing);
    await turnedDown(person, "removing the address without a code", "DELETE", "/api/me/email", { currentPassword: PASSWORD }, 400, "type the 6-digit code");
    assert.equal((await reads(person, "/api/me/email")).email, "me@example.com");
    await allFine(person, "wrong codes");
  });
});

test("a new password or signing out elsewhere ends other sessions and passkeys, and a session that ran out is over", async () => {
  const { person, username } = await freshMember("elsewhere");
  await person.run("other-sessions", async () => {
    const id = await userId(person, username);
    const other = await secondBrowser(username);
    try {
      assert.equal((await security(person)).otherSessions, 1);
      await changeRows(["INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, 'x', ?, ?)",
        sha256(randomBytes(8)), id, nowSeconds() - 2 * HOUR, nowSeconds() - HOUR]);
      assert.equal((await security(person)).otherSessions, 1, "a session that ran out still counts");

      await addPasskey(id);
      // Any sign-in on the forum sweeps run-out sessions away, so do it here: then there's one left to count.
      await changeRows(["DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?", id, nowSeconds()]);
      assert.equal((await does(person, "POST", "/api/me/sessions/sign-out-others")).signedOut, 1);
      assert.equal(await whoAmI(other), null, "the other browser is still signed in");
      assert.equal(await whoAmI(person), username);
      assert.equal(await passkeysOf(id), 0, "a passkey still opens the account");

      assert.equal((await trySignIn(other, username, PASSWORD)).status, 200);
      assert.equal(await whoAmI(other), username);
      await addPasskey(id);
      const newer = "a brand new secret 42";
      await turnedDown(person, "a new password without the old one", "PATCH", "/api/me/password", { currentPassword: "wrong wrong wrong", newPassword: newer }, 401, "your current password isn't right.");
      assert.equal(await passkeysOf(id), 1, "a refused change took the passkey");
      await does(person, "PATCH", "/api/me/password", { currentPassword: PASSWORD, newPassword: newer });
      assert.equal(await passkeysOf(id), 0, "a passkey outlives the old password");
      assert.equal(await whoAmI(other), null, "the old password's session goes on");
      assert.equal(await whoAmI(person), username);

      await turnedDown(person, "deleting the account with a wrong password", "POST", "/api/me/delete", { currentPassword: PASSWORD }, 401, "your current password isn't right.");
      assert.equal((await reads(person, `/api/users/${username}`)).username, username);

      await changeRows(["UPDATE sessions SET expires_at = ? WHERE user_id = ?", nowSeconds() - 5, id]);
      assert.equal(await whoAmI(person), null, "a session goes on after it ran out");
      await person.goto("/notifications");
      await person.page.getByText(say("notificationsPage.signInPrompt")).waitFor();
      await allFine(person, "a session that ran out");
    } finally {
      await other.close();
    }
  });
});

test("reset links work once and in time, and end every session", async () => {
  const { person, username } = await freshMember("reset");
  await person.run("reset-link", async () => {
    const id = await userId(person, username);
    const guest = await Person.open(`${username}-guest`);
    try {
      const page = guest.page;
      const newer = "forgot the old one 77";
      const open = async (token) => {
        await guest.goto("/tags");
        await guest.goto(`/signin#reset=${token}`);
        await page.fill("#reset-password", newer);
        return await guest.write("POST", /^\/api\/auth\/password\/reset$/, () => page.click('form[data-form="password-reset"] button[type=submit]'));
      };
      const refusal = "that link expired or was already used. ask for a new one.";
      const late = await mailedLink(id, "reset", { expiresIn: -5 });
      guest.allow({ method: "POST", path: /\/password\/reset$/, status: 400 });
      assert.equal((await open(late)).status, 400, "a link that ran out still sets a password");
      await page.locator("#error-message", { hasText: refusal }).waitFor();
      assert.equal(await whoAmI(person), username);

      const good = await mailedLink(id, "reset");
      assert.equal((await open(good)).status, 200);
      await expectStatus(guest, say("auth.resetDone"));
      await page.locator("#signin-username").waitFor();
      assert.equal(await whoAmI(person), null, "whoever was signed in stays in");
      guest.allow({ method: "POST", path: /\/password\/reset$/, status: 400 });
      assert.equal((await open(good)).status, 400, "a link works twice");
      await turnedDown(guest, "the old password", "POST", "/api/auth/login", { username, password: PASSWORD }, 401);
      await does(guest, "POST", "/api/auth/login", { username, password: newer });
      assert.equal(await whoAmI(guest), username);
    } finally {
      await guest.close();
    }
  });
});

test("the link that confirms a recovery address works once and in time, and the old address hears about a new one", async () => {
  const { person, username } = await freshMember("mail");
  await person.run("confirm-link", async () => {
    const page = person.page;
    const id = await userId(person, username);
    const address = (name) => `${name}.${username}@example.com`.toLowerCase();
    // This forum has no mail provider: a letter it tries to send leaves only its number behind.
    const letters = async () => Number((await changeRows(["SELECT seq FROM sqlite_sequence WHERE name = 'email_sends'"]))[0].rows[0]?.seq ?? 0);
    const mine = async () => await reads(person, "/api/me/email");
    const open = async (token) => {
      await person.goto("/tags");
      return await person.write("POST", /^\/api\/auth\/email\/verify$/, () => person.goto(`/signin#verify=${token}`));
    };
    const late = await mailedLink(id, "verify", { email: address("late"), expiresIn: -5 });
    assert.equal((await mine()).pending, null, "an address waits for a link that ran out");
    person.allow({ method: "POST", path: /\/email\/verify$/, status: 400 });
    assert.equal((await open(late)).status, 400, "a link that ran out still confirms");
    await page.locator("#error-message", { hasText: "that link expired or was already used. ask for a new one." }).waitFor();
    assert.equal((await mine()).email, null);

    const first = await mailedLink(id, "verify", { email: address("one") });
    assert.equal((await mine()).pending.email, address("one"));
    const before = await letters();
    assert.equal((await open(first)).status, 200);
    await expectStatus(person, say("recoveryEmail.verified"));
    assert.deepEqual([(await mine()).email, (await mine()).pending], [address("one"), null]);
    assert.equal(await letters(), before, "a first address has nobody else to tell");
    await turnedDown(person, "the same link again", "POST", "/api/auth/email/verify", { token: first }, 400);

    await does(person, "POST", "/api/auth/email/verify", { token: await mailedLink(id, "verify", { email: address("one") }) });
    assert.equal(await letters(), before, "the same address again is nothing to write about");
    await does(person, "POST", "/api/auth/email/verify", { token: await mailedLink(id, "verify", { email: address("two") }) });
    assert.equal((await mine()).email, address("two"));
    await eventually("the old address isn't told", async () => await letters() === before + 1);
  });
});
