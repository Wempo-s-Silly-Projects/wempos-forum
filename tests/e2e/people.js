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

// The people every check starts from, made the way people make them: the
// owner through first-time setup, everyone else through the sign-up form.
import assert from "node:assert/strict";
import { MODULES, MODULE_OFF } from "../../api/core/modules.js";
import { totpAt } from "../../api/core/totp.js";
import { PASSWORD, Person, SETUP_SECRET } from "./browser.js";

export const OWNER = "wempo_owner";

async function fillFacts(person, prefix) {
  const page = person.page;
  await page.selectOption(`#${prefix}-birth-month`, { index: 1 });
  await page.selectOption(`#${prefix}-birth-year`, "1990");
}

export async function setupOwner(person) {
  await person.goto("/setup");
  const page = person.page;
  await page.fill("#setup-owner-name", "Kermit");
  await page.fill("#setup-owner-contact", "hello@frog-pond.example");
  await page.fill("#setup-username", OWNER);
  await page.fill("#setup-password", PASSWORD);
  await page.fill("#setup-key", SETUP_SECRET);
  const answer = await person.write("POST", /^\/api\/setup$/, () => page.click('button:has-text("create owner")'));
  assert.equal(answer.status, 201, "first-time setup");
  // The owner made through setup is asked once for country and age group.
  await page.locator("#facts-country").waitFor();
  await page.selectOption("#facts-country", { label: "Canada" });
  await fillFacts(person, "signup");
  const facts = await person.write("POST", /^\/api\/me\/facts$/, () => page.locator("form:has(#facts-country) button[type=submit], form:has(#facts-country) button:has-text('save')").first().click());
  assert.equal(facts.status, 200, "member facts");
  await person.expectClean("first-time setup");
}

export async function signUp(person, username) {
  await person.goto("/signin");
  const page = person.page;
  await page.fill("#signup-username", username);
  await page.fill("#signup-password", PASSWORD);
  await fillFacts(person, "signup");
  await page.selectOption("#signup-consent-country", { label: "Canada" });
  for (const box of await page.locator("form:has(#signup-username) input[type=checkbox]:visible").all()) await box.check();
  const answer = await person.write("POST", /^\/api\/auth\/register$/, () => page.click('form:has(#signup-username) button:has-text("sign up")'));
  assert.equal(answer.status, 201, `sign-up of ${username}: ${answer.text}`);
  await person.expectClean(`sign-up of ${username}`);
}

export async function signIn(person, username) {
  await person.goto("/signin");
  const page = person.page;
  await page.fill("#signin-username", username);
  await page.fill("#signin-password", PASSWORD);
  const answer = await person.write("POST", /^\/api\/auth\/login$/, () => page.click('form:has(#signin-username) button:has-text("sign in")'));
  assert.equal(answer.status, 200, `sign-in of ${username}: ${answer.text}`);
  await person.expectClean(`sign-in of ${username}`);
}

// A direct call from the person's own page, with their cookies and CSRF
// token. Only for setting up the world; every checked action goes through
// the real buttons.
export async function callAs(person, method, path, body = {}) {
  // The call needs the forum's own origin, so a blank page opens it first.
  if (person.page.url() === "about:blank") await person.goto("/about");
  return person.page.evaluate(async ({ method, path, body }) => {
    // The page's own fetch (the Worker typings describe another one).
    const browserFetch = fetch;
    const session = await (await browserFetch("/api/session", { credentials: "same-origin" })).json();
    const init = {
      method, credentials: "same-origin",
      headers: { "content-type": "application/json", "x-csrf-token": session.csrfToken ?? "" },
    };
    if (method !== "GET") init.body = JSON.stringify(body);
    const response = await browserFetch(path, init);
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { method, path, body });
}

// Staff tools only open for staff with two-factor sign-in. Setting it up
// through the settings page is a spec of its own (member-account-twofactor).
export async function turnOnTwoSteps(person) {
  const setup = await callAs(person, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD });
  assert.equal(setup.status, 200, `two-factor setup: ${JSON.stringify(setup)}`);
  const { secret } = setup.data;
  const confirmed = await callAs(person, "POST", "/api/me/totp/confirm", { code: await totpAt(secret, Math.floor(Date.now() / 1000)) });
  assert.equal(confirmed.status, 200, `two-factor confirm: ${JSON.stringify(confirmed)}`);
  return secret;
}

const ADMIN = "admin_c";
export const MEMBERS = ["member_a", "member_b", ADMIN];

// The world every spec starts from: the owner, two members and an admin,
// each saved as a signed-in browser state, and one post.
export async function buildWorld() {
  const owner = await Person.open("owner");
  await setupOwner(owner);
  await turnOnTwoSteps(owner);
  await owner.saveState("owner");
  for (const name of MEMBERS) {
    const person = await Person.open(name);
    await signUp(person, name);
    if (name === ADMIN) await turnOnTwoSteps(person);
    await person.saveState(name);
    await person.close();
  }
  const found = await callAs(owner, "GET", `/api/users/${ADMIN}`);
  const id = Number((found.data)?.user?.id ?? (found.data)?.id);
  assert.ok(id > 0, `look up admin_c: ${JSON.stringify(found)}`);
  const promoted = await callAs(owner, "POST", `/api/admin/users/${id}/promote`, {});
  assert.equal(promoted.status, 200, `promote admin_c: ${JSON.stringify(promoted)}`);
  // One post for everybody: many specs look for "a post" on the front page, and
  // which specs ran before them on this machine must not matter.
  const welcome = await callAs(owner, "POST", "/api/posts", { body: "welcome to the forum" });
  assert.equal(welcome.status, 201, `the welcome post: ${JSON.stringify(welcome)}`);
  await owner.close();
}

// Features that ship switched off. The ones left out change what everybody
// may do (approval queues, limits for new members) or call Workers AI, which
// the check has no line to; solo specs turn those on for themselves.
const KEEP_OFF = new Set(["wemposclaude", "wempogpt", "clef-sorter", "must-approve-users", "approve-post-count", "newuser-limits"]);

// The owner's switches for every optional feature, between the two phases.
export async function switchExtras(enabled) {
  const owner = await Person.open("owner-extras", "owner");
  try {
    await owner.goto("/about");
    for (const { id } of MODULES.filter((entry) => entry.default === MODULE_OFF && !KEEP_OFF.has(entry.id))) {
      const saved = await callAs(owner, "PUT", "/api/admin/modules", { id, enabled });
      assert.equal(saved.status, 200, `switching ${id}: ${JSON.stringify(saved)}`);
    }
  } finally {
    await owner.close();
  }
}
