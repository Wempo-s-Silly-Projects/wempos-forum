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

// Links that let somebody in: a member's invite, and the ones from a
// password-reset or email-confirmation mail.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, PASSWORD, Person } from "./browser.ts";
import { alertRow, expectStatus, freshMember, refused, unique } from "./kit.ts";
import {
  expectRefusal, expectSignedInAs, expectSignedOut, fillSignUp, mailLink, onForumDatabase, submitSignIn, submitSignUp, userId, visiting,
} from "./visitor-kit.ts";

after(closeBrowser);
const LINK_USED = /^that link expired or was already used\. ask for a new one\.$/;

test("an invite link credits the member who sent it", async () => {
  const { person: host, username: inviter } = await freshMember("host");
  await host.run("invite-host", async () => {
    await host.goto("/?settings=people");
    const link = await host.page.locator("#invite-link").inputValue();
    assert.ok(link.endsWith(`/join?ref=${inviter}`), link);
    const guest = await Person.open("visitor-invited");
    await guest.run("invite-guest", async () => {
      const username = unique("guest");
      await guest.goto(new URL(link).pathname + new URL(link).search);
      await guest.page.locator(".join-panel a.sso-entry-button").click();
      await guest.page.waitForURL(/\/signin/);
      await fillSignUp(guest, { username });
      const claimed = guest.page.waitForResponse((r) => new URL(r.url()).pathname === "/api/me/invite");
      assert.equal((await submitSignUp(guest)).status, 201, "signing up from an invite");
      assert.equal((await claimed).status(), 200, "the invite was credited");
      await expectSignedInAs(guest, username);
      await guest.page.locator(".newcomer-invited", { hasText: `@${inviter}` }).waitFor();
      await guest.expectClean("signing up from an invite link");
      await host.goto("/notifications");
      await alertRow(host, username).first().waitFor();
      await host.expectClean("the inviter's notification");
    });
  });
});

test("a password-reset link works once and signs every device out", async () => {
  const { person: member, username } = await freshMember("reset");
  await member.run("reset-member", async () => {
    const link = mailLink(await userId(member, username), "reset", null);
    const fresh = "a brand new password 77";
    const visitor = await Person.open("visitor-reset");
    await visitor.run("reset-visitor", async () => {
      const { page } = visitor;
      const save = () => page.locator('form[data-form="password-reset"] button[type=submit]').click();
      const RESET = /^\/api\/auth\/password\/reset$/;
      await visitor.goto(link);
      await page.fill("#reset-password", fresh);
      const saved = await visitor.write("POST", RESET, save);
      assert.equal(saved.status, 200, saved.text);
      await expectStatus(visitor, "password changed! sign in with your new one.");
      await visitor.expectClean("resetting a password");
      visitor.allow({ method: "POST", path: /^\/api\/auth\/login$/, status: 401 });
      assert.equal((await submitSignIn(visitor, username, PASSWORD)).status, 401, "the old password is dead");
      assert.equal((await submitSignIn(visitor, username, fresh)).status, 200, "the new password works");
      await expectSignedInAs(visitor, username);
      await visitor.expectClean("signing in with the new password");
    });
    await member.goto("/tags");
    await expectSignedOut(member);
    await member.expectClean("the other device after a reset");
    await member.goto(link);
    await member.page.fill("#reset-password", "yet another password 78");
    member.allow({ method: "POST", path: /^\/api\/auth\/password\/reset$/, status: 400 });
    const again = await member.write("POST", /^\/api\/auth\/password\/reset$/, () => member.page.locator('form[data-form="password-reset"] button[type=submit]').click());
    await expectRefusal(member, again, 400, LINK_USED, "a used reset link");
  });
});

test("an email-confirmation link saves the recovery email, once", async () => {
  const { person, username } = await freshMember("verify");
  await person.run("verify-email", async () => {
    const id = await userId(person, username);
    const email = `${username}@example.test`;
    const link = mailLink(id, "verify", email);
    const VERIFY = /^\/api\/auth\/email\/verify$/;
    const opened = await person.write("POST", VERIFY, () => person.goto(link));
    assert.equal(opened.status, 200, opened.text);
    await expectStatus(person, "your recovery email is confirmed! :3");
    await person.expectClean("confirming an email");
    const stored = onForumDatabase((db) => db.prepare("SELECT email FROM account_emails WHERE user_id = ?").get(id)) as { email?: string } | undefined;
    assert.equal(stored?.email, email, "the address is saved");
    await person.goto("/tags");
    person.allow({ method: "POST", path: VERIFY, status: 400 });
    const again = await person.write("POST", VERIFY, () => person.goto(link));
    await expectRefusal(person, again, 400, LINK_USED, "a used confirmation link");
  });
});

visiting("with no mail set up, no reset mail is offered or sent", async (person) => {
  const { page } = person;
  await person.goto("/signin");
  await page.locator("#signin-username").waitFor();
  assert.equal(await page.getByText("forgot your password?").filter({ visible: true }).count(), 0, "no link that can't work");
  await person.expectClean("the sign-in page");
  await refused(person, "a reset mail", "POST", "/api/auth/password/forgot", { identity: "member_a" }, 503);
});
