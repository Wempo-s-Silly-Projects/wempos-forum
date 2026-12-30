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

// Deleting an account: it asks first, and afterwards the profile, the posts
// and the sign-in are gone, on every browser, while everyone else's stay.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, seenBy, trySignIn, whoAmI } from "./account-kit.js";
import { closeBrowser, PASSWORD, Person } from "./browser.js";
import { expectStatus, freshMember, postAs, replyAs, saves } from "./kit.js";

after(closeBrowser);

test("a member deletes their account and nothing of it is left", async () => {
  const { person, username } = await freshMember("bye");
  const phone = await Person.open(`${username}-phone`);
  await person.run("account-delete", async () => {
    const page = person.page;
    const threadId = await postAs(person, `my last thread ${username}`);
    let theirThread = 0;
    await seenBy("member_a", "account-delete-other", async (other) => { theirThread = await postAs(other, `a thread that stays ${username}`); });
    const reply = `my last answer ${username}`;
    await replyAs(person, theirThread, reply);
    assert.equal((await trySignIn(phone, username, PASSWORD)).status, 200);

    await openSettings(person, "account");
    const ask = async (password) => {
      await page.fill("#delete-account-password", password);
      await page.click('form[data-form="delete-account"] button[type=submit]');
    };
    await ask(PASSWORD);
    await page.locator("#confirm-title", { hasText: say("profile.deleteAccountTitle") }).waitFor();
    await page.click('[data-action="confirm-cancel"]');
    await page.locator("#confirm-dialog").waitFor({ state: "hidden" });
    assert.equal(await whoAmI(person), username, "cancelling deleted the account");

    person.allow({ method: "POST", path: /^\/api\/me\/delete$/, status: 401 });
    await ask("not my password");
    const wrong = await person.write("POST", /^\/api\/me\/delete$/, () => page.click("#confirm-delete"));
    assert.equal(wrong.status, 401, `deleting with the wrong password: ${wrong.text}`);
    assert.equal(await whoAmI(person), username, "a wrong password deleted the account");

    await openSettings(person, "account");
    await ask(PASSWORD);
    await saves(person, "deleting the account", "POST", /^\/api\/me\/delete$/, () => page.click("#confirm-delete"));
    await expectStatus(person, say("profile.accountDeleted"));
    for (const browser of [person, phone]) assert.equal(await whoAmI(browser), null, "a deleted account is still signed in");

    await seenBy("member_a", "account-delete-after", async (other) => {
      // The page brings this answer along (api/first-screen.js), so it may not be asked for.
      other.allow({ method: "GET", path: new RegExp(`^/api/users/${username}$`), status: 404, maybe: true });
      await other.goto(`/users/${username}`);
      await other.page.locator("#error-message", { hasText: say("errors.memberNotFound") }).waitFor();
      assert.equal(await other.page.locator("[data-action='report-profile']").count(), 0, "the deleted profile still opens");
      await other.goto(`/posts/${theirThread}`);
      await other.page.getByText(`a thread that stays ${username}`).first().waitFor();
      assert.equal(await other.page.getByText(reply).count(), 0, "a deleted member's answer is still there");
      await other.goto("/");
      await other.page.locator("article.post-card").first().waitFor();
      assert.equal(await other.page.locator(`article.post-card[data-post-id="${threadId}"]`).count(), 0, "a deleted member's thread is still there");
      await other.expectClean("the forum without the deleted member");
    });
    phone.allow({ method: "POST", path: /^\/api\/auth\/login$/, status: 401 });
    assert.equal((await trySignIn(phone, username, PASSWORD)).status, 401, "a deleted account still signs in");
  }).finally(() => phone.close());
});
