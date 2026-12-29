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

// Things only accounts older than this year still meet: the upgrade to
// Accounts v2, the question for facts sign-up now asks, and the age check
// that follows when somebody answers they're too young. Nobody can make
// such an account any more, so the check ages a fresh one in the throwaway
// forum's own database file. It runs alone, so nothing else is writing there.
import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { openSettings, say, trySignIn, whoAmI } from "./account-kit.ts";
import { closeBrowser, PASSWORD, Person } from "./browser.ts";
import { expectStatus, freshMember, postAs, refused, saves } from "./kit.ts";

after(closeBrowser);

const NEW_PASSWORD = "eleven polite geese at noon";

function ageAccount(username: string, ...statements: string[]): void {
  const forumDir = dirname(process.env.E2E_STATE_DIR ?? "");
  assert.match(forumDir, /wempos-e2e-/, "only a throwaway forum may be changed by hand");
  let changed = 0;
  for (const file of globSync(join(forumDir, "v3", "d1", "**", "*.sqlite"))) {
    const db = new DatabaseSync(file, { timeout: 5000 });
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'member_facts'").get()) continue;
      for (const sql of statements) changed += Number(db.prepare(sql).run(username).changes);
    } finally {
      db.close();
    }
  }
  assert.ok(changed >= statements.length, `ageing ${username} changed ${changed} rows`);
}

test("a member with an old account upgrades it and gets a fresh password", async () => {
  const { person, username } = await freshMember("oldie");
  const phone = await Person.open(`${username}-phone`);
  await person.run("accounts-v2", async () => {
    const page = person.page;
    assert.equal((await trySignIn(phone, username, PASSWORD)).status, 200);
    ageAccount(username, "UPDATE users SET account_version = 1, accounts_v2_at = NULL WHERE username = ?");
    const form = page.locator('form[data-form="accounts-v2-upgrade"]');
    await person.goto("/");
    await page.locator(".accounts-v2-banner").waitFor();
    await openSettings(person, "account");
    await page.fill("#accounts-v2-current", "not my password at all");
    await page.fill("#accounts-v2-new", NEW_PASSWORD);
    const upgrade = () => form.locator("button[type=submit]").click();
    person.allow({ method: "POST", path: /^\/api\/me\/accounts-v2\/upgrade$/, status: 401 });
    assert.equal((await person.write("POST", /^\/api\/me\/accounts-v2\/upgrade$/, upgrade)).status, 401, "a wrong current password");
    assert.equal(await whoAmI(phone), username);

    await page.fill("#accounts-v2-current", PASSWORD);
    await page.fill("#accounts-v2-new", NEW_PASSWORD);
    await saves(person, "upgrading the account", "POST", /^\/api\/me\/accounts-v2\/upgrade$/, upgrade);
    await expectStatus(person, say("accountsV2.upgraded"));
    await openSettings(person, "account");
    await page.locator(".accounts-v2-panel", { hasText: say("accountsV2.panelDone") }).waitFor();
    assert.equal(await page.locator(".accounts-v2-banner").count(), 0, "the upgrade banner is still there");
    assert.equal(await whoAmI(person), username, "the browser that upgraded is signed out");
    assert.equal(await whoAmI(phone), null, "the other browser is still signed in");
    phone.allow({ method: "POST", path: /^\/api\/auth\/login$/, status: 401 });
    assert.equal((await trySignIn(phone, username, PASSWORD)).status, 401, "the old password still signs in");
    assert.equal((await trySignIn(phone, username, NEW_PASSWORD)).status, 200, "the new password doesn't sign in");
  }).finally(() => phone.close());
});

test("a member whose facts are missing is asked once, and can post after answering", async () => {
  const { person, username } = await freshMember("facts");
  await person.run("member-facts", async () => {
    const page = person.page;
    ageAccount(username,
      "DELETE FROM member_facts WHERE user_id = (SELECT id FROM users WHERE username = ?)",
      "DELETE FROM signup_consents WHERE user_id = (SELECT id FROM users WHERE username = ?)");
    await person.goto("/");
    const prompt = page.locator(".member-facts-prompt");
    await prompt.waitFor();
    await refused(person, "posting before answering", "POST", "/api/posts", { body: "too early" }, 403);
    await page.selectOption("#facts-country", "US");
    await page.locator("#facts-region").selectOption("ME");
    await prompt.locator('select[id$="birth-month"]').selectOption({ index: 1 });
    await prompt.locator('select[id$="birth-year"]').selectOption("1990");
    await saves(person, "answering the facts", "POST", /^\/api\/me\/facts$/, () => prompt.locator("button[type=submit]").click());
    await prompt.waitFor({ state: "detached" });
    await person.goto("/");
    await page.locator("article.post-card").first().waitFor();
    assert.equal(await prompt.count(), 0, "the question is asked again");
    await postAs(person, `now I may post ${username}`);
    await person.expectClean("the forum after answering");
  });
});

test("somebody who answers that they're too young can't post until the owner has checked", async () => {
  const { person, username } = await freshMember("young");
  const owner = await Person.open("owner-age-check", "owner");
  await person.run("age-hold", async () => {
    const page = person.page;
    ageAccount(username,
      "DELETE FROM member_facts WHERE user_id = (SELECT id FROM users WHERE username = ?)",
      "DELETE FROM signup_consents WHERE user_id = (SELECT id FROM users WHERE username = ?)");
    await person.goto("/");
    const prompt = page.locator(".member-facts-prompt");
    await page.selectOption("#facts-country", "US");
    await page.locator("#facts-region").selectOption("ME");
    await prompt.locator('select[id$="birth-month"]').selectOption({ index: 1 });
    await prompt.locator('select[id$="birth-year"]').selectOption(String(new Date().getFullYear() - 9));
    await saves(person, "answering too young", "POST", /^\/api\/me\/facts$/, () => prompt.locator("button[type=submit]").click());
    await person.goto("/");
    await prompt.getByText(say("errors.ageHold")).waitFor();
    await refused(person, "posting while the age is unchecked", "POST", "/api/posts", { body: "let me in" }, 403);
    await person.expectClean("a locked account can still read");

    const form = owner.page.locator('form[data-form="admin-age-hold"]');
    await owner.goto(`/users/${username}`);
    await form.locator("select").selectOption("13-15");
    await saves(owner, "unlocking after a check", "POST", /^\/api\/admin\/users\/[0-9]+\/age-hold$/, () => form.locator("button[type=submit]").click());
    await expectStatus(owner, say("admin.msg.ageHoldCleared"));
    await form.waitFor({ state: "detached" });
    await person.goto("/");
    await page.locator("article.post-card").first().waitFor();
    assert.equal(await prompt.count(), 0, "the lock note is still there");
    await postAs(person, `checked and welcome ${username}`);
    await person.expectClean("the forum after the check");
  }).finally(() => owner.close());
});
