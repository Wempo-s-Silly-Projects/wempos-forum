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

// Joining and signing in: the sign-up form with everything it must turn
// down, the sign-in form with right and wrong passwords, and signing out.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, PASSWORD, Person } from "./browser.ts";
import { unique } from "./kit.ts";
import {
  expectRefusal, expectSignedInAs, expectSignedOut, fillSignUp, SIGN_UP_FORM, signOut, submitSignIn, submitSignUp, WRONG_PASSWORD,
} from "./visitor-kit.ts";

after(closeBrowser);
const REGISTER = /^\/api\/auth\/register$/;
const LOGIN = /^\/api\/auth\/login$/;

test("sign up, sign out, wrong password, sign in again", async () => {
  const username = unique("join");
  const person = await Person.open("visitor-joiner");
  await person.run("join-and-return", async () => {
    const { page } = person;
    await person.goto("/tags");
    await page.locator('#account-actions a[href="/signin"]').click();
    await fillSignUp(person, { username });
    const made = await submitSignUp(person);
    assert.equal(made.status, 201, `signing up: ${made.text}`);
    await expectSignedInAs(person, username);
    await page.locator("#post-create-new-body").waitFor();
    await person.expectClean("signing up");
    await page.reload();
    await expectSignedInAs(person, username);
    await person.settle();
    await person.expectClean("a reload after signing up");

    await signOut(person);
    await expectSignedOut(person);
    await person.goto("/tags");
    await expectSignedOut(person);
    await person.expectClean("signing out");

    await person.goto("/signin");
    person.allow({ method: "POST", path: LOGIN, status: 401 });
    await expectRefusal(person, await submitSignIn(person, username, WRONG_PASSWORD), 401, /^that username or password isn't right\.$/, "a wrong password");
    await expectSignedOut(person);
    person.allow({ method: "POST", path: LOGIN, status: 401 });
    await expectRefusal(person, await submitSignIn(person, unique("ghost"), PASSWORD), 401, /^that username or password isn't right\.$/, "a name nobody has");

    const back = await submitSignIn(person, username.toUpperCase(), PASSWORD);
    assert.equal(back.status, 200, `signing in: ${back.text}`);
    await expectSignedInAs(person, username);
    await person.expectClean("signing in");
    await person.goto(`/users/${username}`);
    await page.locator("h1", { hasText: username }).first().waitFor();
    await person.expectClean("the new member's own profile");
  });
});

test("the sign-up form turns down a taken name, a short password and a missing tick", async () => {
  const person = await Person.open("visitor-refused");
  await person.run("sign-up-refusals", async () => {
    const { page } = person;
    await person.goto("/signin");
    await fillSignUp(person, { username: "member_a" });
    person.allow({ method: "POST", path: REGISTER, status: 409 });
    await expectRefusal(person, await submitSignUp(person), 409, /already taken/, "a taken name");
    await expectSignedOut(person);

    let sent = 0;
    page.on("request", (request) => { if (REGISTER.test(new URL(request.url()).pathname)) sent += 1; });
    const invalid = (id: string) => page.locator(id).evaluate((field) => !(field as unknown as { validity: { valid: boolean } }).validity.valid);
    await page.fill("#signup-username", unique("short"));
    await page.fill("#signup-password", "");
    await page.locator("#signup-password").pressSequentially("tiny1");
    await page.locator(`${SIGN_UP_FORM} button[type=submit]`).click();
    assert.ok(await invalid("#signup-password"), "a short password is marked wrong");
    await page.fill("#signup-password", PASSWORD);
    await page.uncheck("#signup-consent-agree");
    await page.locator(`${SIGN_UP_FORM} button[type=submit]`).click();
    assert.ok(await invalid("#signup-consent-agree"), "a missing tick is marked wrong");
    assert.equal(sent, 0, "the form stays put until it is filled in right");
    await page.check("#signup-consent-agree");
    const made = await submitSignUp(person);
    assert.equal(made.status, 201, `the same form, put right: ${made.text}`);
    await page.locator("#account-actions .nav-account").waitFor();
    await person.expectClean("signing up after the refusals");
  });
});

test("somebody too young is told no, and stays told after a reload", async () => {
  const person = await Person.open("visitor-young");
  await person.run("sign-up-too-young", async () => {
    const { page } = person;
    await person.goto("/signin");
    const username = unique("young");
    await fillSignUp(person, { username, birthYear: String(new Date().getUTCFullYear() - 8) });
    person.allow({ method: "POST", path: REGISTER, status: 403 });
    const answer = await submitSignUp(person);
    assert.equal(answer.status, 403, answer.text);
    await page.locator(".signup-held").waitFor();
    assert.deepEqual(person.problems, [], "nothing else went wrong");
    await page.reload();
    await person.settle();
    await page.locator(".signup-held").waitFor();
    assert.equal(await page.locator("#signup-username").count(), 0, "no second go with another birthday");
    await expectSignedOut(person);
    await person.expectClean("the sign-up page while on hold");
    person.allow({ method: "GET", path: /^\/api\/users\//, status: 404 });
    await person.goto(`/users/${username}`);
    await page.getByText("couldn't find that member.").first().waitFor();
  });
});
