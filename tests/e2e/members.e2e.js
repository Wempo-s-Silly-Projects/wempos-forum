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

// The member pages in a real browser: signing up and in, settings, a profile
// and its wall, notifications, two-factor sign-in, and the owner's recovery.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { totpAt } from "../../api/core/totp.js";
import { BASE_URL, PASSWORD, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

const PNG = readFileSync(new URL("files/pic.png", import.meta.url));
const SECRET = /^[A-Z2-7]{16,}$/;
const PHONE = Object.freeze({ width: 390, height: 844 });

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
});
after(closeBrowser);

async function someone(username, options) {
  const person = await visitor(options);
  const troubles = [];
  person.page.on("pageerror", (error) => troubles.push(error.message));
  person.page.on("console", (message) => { if (/Content Security Policy|Refused to/.test(message.text())) troubles.push(message.text()); });
  if (username) await signUp(person, username);
  return { ...person, troubles };
}

async function open({ page }, path, ready) {
  await page.goto(BASE_URL + path);
  await page.locator(ready).first().waitFor({ timeout: 15_000 });
}

const inForm = (name, rest) => `form[data-form=${name}] ${rest}`;
const send = ({ page }, name) => page.locator(inForm(name, "[type=submit]")).click();
const nowIs = async (person) => (await person.get("/api/session")).user?.username ?? null;
const sideways = ({ page }) => page.evaluate(() => {
  const { scrollWidth, clientWidth } = globalThis.document.documentElement;
  return scrollWidth - clientWidth;
});

async function finish(person) {
  assert.deepEqual(person.troubles, []);
  await person.close();
}

async function fillSignIn(person, username, password = PASSWORD) {
  await open(person, "/signin", inForm("signin", "[name=username]"));
  await person.page.fill(inForm("signin", "[name=username]"), username);
  await person.page.fill(inForm("signin", "[name=password]"), password);
  await send(person, "signin");
}

test("signing in works when the sign-up questions can't load", async () => {
  const guest = await someone(null, { serviceWorkers: "block" });
  const { page } = guest;
  await page.route("**/js/members/about-you.js*", (route) => route.abort());
  await open(guest, "/signin", ".panel button:not([type=submit]).button-secondary");
  assert.equal(await page.locator(inForm("signup", "")).count(), 0);
  assert.ok(await page.locator(inForm("signin", "[name=username]")).isVisible());
  await page.unroute("**/js/members/about-you.js*");
  await page.locator(".panel button:not([type=submit]).button-secondary").click();
  await page.locator(inForm("signup", "[name=birthYear]")).waitFor();
  await finish(guest);
});

test("somebody signs up by hand, and only people in the U.S. see the state box", async () => {
  const guest = await someone();
  const { page } = guest;
  await open(guest, "/register", inForm("signup", "[name=username]"));
  await page.fill(inForm("signup", "[name=username]"), "handmade");
  await page.fill(inForm("signup", "[name=password]"), PASSWORD);
  await page.selectOption(inForm("signup", "[name=birthMonth]"), { index: 5 });
  await page.selectOption(inForm("signup", "[name=birthYear]"), "1990");
  const state = page.locator("#signup-region");
  await page.selectOption(inForm("signup", "[name=consentCountry]"), "US");
  await state.waitFor();
  await page.selectOption(inForm("signup", "[name=consentCountry]"), "CA");
  await state.waitFor({ state: "hidden" });
  await page.check(inForm("signup", "[name=agree]"));
  await Promise.all([page.waitForResponse((reply) => reply.url().endsWith("/api/auth/register") && reply.status() === 201), send(guest, "signup")]);
  await page.locator(inForm("signup", "[name=username]")).waitFor({ state: "detached" });
  assert.equal(await nowIs(guest), "handmade");
  await finish(guest);
});

test("a wrong password says so and keeps the name; the right one signs in", async () => {
  const member = await someone("mem_signin");
  await member.expectStatus(204, "POST", "/api/auth/logout", {});
  await fillSignIn(member, "mem_signin", "not the password");
  await member.page.locator("#error-message:not(:empty)").waitFor();
  assert.equal(await member.page.inputValue(inForm("signin", "[name=username]")), "mem_signin");
  await fillSignIn(member, "mem_signin");
  await member.page.locator(inForm("signin", "[name=username]")).waitFor({ state: "detached" });
  assert.equal(await nowIs(member), "mem_signin");
  await finish(member);
});

test("the settings tabs work by mouse, keyboard, link and filter", async () => {
  const member = await someone("mem_tabs", { viewport: PHONE });
  const { page } = member;
  await open(member, "/?settings=security", "#new-password");
  assert.equal(await page.locator("#settings-tab-security").getAttribute("aria-selected"), "true");
  await page.locator("#settings-tab-security").press("Home");
  assert.equal(await page.locator("#settings-tab-profile").getAttribute("aria-selected"), "true");
  assert.equal(await page.locator("#new-password").isVisible(), false);
  for (const tab of ["account", "twofactor", "appearance", "fun", "notifications", "people", "moderation", "profile"]) {
    await page.locator(`#settings-tab-${tab}`).click();
    assert.equal(await page.locator(`#settings-pane-${tab}`).isVisible(), true, tab);
    assert.ok(await sideways(member) <= 0, `${tab} scrolls sideways on a phone`);
  }
  await page.fill("#settings-filter-input", "password");
  await page.locator("#new-password").waitFor();
  const ids = await page.locator("section.panel[id]").evaluateAll((panels) => panels.map(({ id }) => id));
  assert.equal(new Set(ids).size, ids.length, "every panel has a link of its own");
  await finish(member);
});

test("a profile, its picture, its wall and a follow", async () => {
  const [ann, bob] = [await someone("mem_ann"), await someone("mem_bob")];
  await open(ann, "/?settings", inForm("profile-editor", "textarea[name=bio]"));
  await ann.page.fill(inForm("profile-editor", "textarea[name=bio]"), "hi, i'm ann :3");
  await Promise.all([ann.page.waitForResponse((reply) => reply.request().method() === "PATCH" && reply.ok()), send(ann, "profile-editor")]);

  await open(bob, "/users/mem_ann", ".profile-bio");
  assert.match(await bob.page.locator(".profile-bio").innerText(), /hi, i'm ann/);
  await bob.page.locator("[data-action=toggle-follow]").click();
  await bob.page.locator("[data-action=toggle-follow][aria-pressed=true]").waitFor();
  await bob.page.fill(inForm("wall-post", "textarea"), "hello <b>wall</b>");
  await send(bob, "wall-post");
  await bob.page.locator(".wall-post-body").waitFor();
  assert.match(await bob.page.locator(".wall-post-body").innerText(), /<b>wall<\/b>/, "typed tags stay text");

  await open(ann, "/users/mem_ann", "[data-action=wall-pin]");
  await ann.page.locator("[data-action=wall-pin]").click();
  await ann.page.locator("[data-action=wall-unpin]").waitFor();
  await finish(ann);
  await finish(bob);
});

test("a profile picture goes up", async () => {
  const member = await someone("mem_picture");
  await open(member, "/?settings", inForm("avatar", "input[type=file]"));
  await member.page.locator(inForm("avatar", "input[type=file]")).setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
  await Promise.all([member.page.waitForResponse((reply) => /avatar/.test(reply.url()) && reply.request().method() !== "GET" && reply.ok()), send(member, "avatar")]);
  await finish(member);
});

test("a mention arrives, and can be marked read", async () => {
  const [ann, bob] = [await someone("mem_named"), await someone("mem_namer")];
  const { id } = await ann.expectStatus(201, "POST", "/api/posts", { body: "a post about cats", category: "general" });
  await bob.expectStatus(201, "POST", "/api/posts", { body: "nice one @mem_named", parentId: id });
  await open(ann, "/notifications", "[data-action=mark-notifications-read]");
  assert.match(await ann.page.locator("#main-content").innerText(), /mem_namer/);
  await Promise.all([ann.page.waitForResponse((reply) => reply.request().method() !== "GET" && reply.ok()),
    ann.page.locator("[data-action=mark-notifications-read]").first().click()]);
  assert.equal((await ann.get("/api/me/notifications")).notifications.every(({ read }) => read), true);
  await finish(ann);
  await finish(bob);
});

test("two-factor sign-in goes on, and asks for a code next time", async () => {
  const member = await someone("mem_codes");
  const { page } = member;
  await open(member, "/?settings=twofactor", "#totp-setup-password");
  await page.fill("#totp-setup-password", PASSWORD);
  await send(member, "totp-setup");
  await page.locator(inForm("totp-confirm", "[name=code]")).waitFor();
  const secret = (await page.locator("[data-totp-panel] input").evaluateAll((fields) => fields.map(({ value }) => value))).find((value) => SECRET.test(value));
  const codeAt = (offset) => totpAt(secret, Math.floor(Date.now() / 1000) + offset);
  await page.fill(inForm("totp-confirm", "[name=code]"), await codeAt(0));
  await send(member, "totp-confirm");
  await page.locator("[data-action=backup-generate-ask]").waitFor();

  const guest = await someone();
  await fillSignIn(guest, "mem_codes");
  await guest.page.locator(inForm("signin-totp", "[name=code]")).waitFor();
  assert.equal(await nowIs(guest), null, "the password alone doesn't sign in");
  // A code works once, so this is the next one.
  await guest.page.fill(inForm("signin-totp", "[name=code]"), await codeAt(30));
  await send(guest, "signin-totp");
  await guest.page.locator(inForm("signin-totp", "[name=code]")).waitFor({ state: "detached" });
  assert.equal(await nowIs(guest), "mem_codes");
  await finish(member);
  await finish(guest);
});

test("the owner is asked for two-factor sign-in before a hand-over, and nobody else sees it", async () => {
  const owner = await someone();
  await fillSignIn(owner, "e2eowner");
  await owner.page.locator(inForm("signin", "[name=username]")).waitFor({ state: "detached" });
  await open(owner, "/?settings=security", ".ownership-panel .ownership-two-step a");
  await finish(owner);
  const member = await someone("mem_plain");
  await open(member, "/?settings=security", "#new-password");
  assert.equal(await member.page.locator(".ownership-panel").count(), 0);
  await finish(member);
});

test("the recovery page says no without a key on the server, and never keeps what was typed", async () => {
  const guest = await someone();
  const { page } = guest;
  await open(guest, "/recover-owner", "#recovery-key");
  const key = "k".repeat(40);
  await page.fill("#recovery-key", key);
  await page.fill("#recovery-username", "e2eowner");
  await page.fill("#recovery-password", PASSWORD);
  await Promise.all([page.waitForResponse((reply) => reply.url().endsWith("/api/auth/owner-recovery") && reply.status() === 404), send(guest, "owner-recovery")]);
  await page.locator("#error-message:not(:empty)").waitFor();
  assert.equal(page.url().includes(key), false);
  const kept = await page.evaluate(() => JSON.stringify([{ ...globalThis.localStorage }, { ...globalThis.sessionStorage }]));
  assert.equal(kept.includes(key), false);
  await finish(guest);
});

test("kid pages stay closed while kid accounts are off", async () => {
  const guest = await someone();
  for (const path of ["/kids/consent", "/kids/setup"]) {
    await open(guest, path, "#main-content :is(h1, h2)");
    assert.equal(await guest.page.locator("#main-content form").count(), 0, path);
  }
  await finish(guest);
});

test("a kid isn't offered a recovery email, and can still take one away", async () => {
  const member = await someone("mem_kidmail");
  const panel = member.page.locator(".recovery-email-panel");
  // The server says who can't add one; tests/kids.test.js has it say so for a real kid account.
  const answer = { available: true, canAdd: true, twoFactor: false, email: null, verifiedAt: null, consentVersion: null, pending: null };
  const show = async (more, ready) => {
    await member.page.unroute("**/api/me/email");
    await member.page.route("**/api/me/email", (route) => route.fulfill({ json: { ...answer, ...more } }));
    await Promise.all([member.page.waitForResponse("**/api/me/email"), open(member, "/?settings=security", "#new-password")]);
    await panel.locator(ready).waitFor({ state: ready === "h2" ? "detached" : "visible" });
  };
  await show({}, "#recovery-email-address");
  await show({ canAdd: false }, "h2");
  assert.equal(await panel.count(), 0);
  await show({ canAdd: false, email: "kiddo@example.test" }, "#recovery-email-remove-password");
  assert.equal(await panel.locator("#recovery-email-address").count(), 0);
  await finish(member);
});
