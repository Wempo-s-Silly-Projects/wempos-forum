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

// The two forms for somebody who isn't signed in: asking for a picture to be
// taken down, and a banned member asking to be let back in.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser, PASSWORD, Person, type Answer } from "./browser.ts";
import { expectStatus, freshMember, openMissingPost, postAs, unique } from "./kit.ts";
import { callAs } from "./people.ts";
import { expectRefusal, expectSignedOut, submitSignIn, userId, visiting, WRONG_PASSWORD } from "./visitor-kit.ts";

after(closeBrowser);

const requestItem = (owner: Person, words: string) => owner.page.locator(".take-it-down-owner .take-it-down-item", { hasText: words });

async function sendRequest(person: Person, words: string): Promise<number> {
  const { page } = person;
  const form = page.locator('form[data-form="take-it-down"]');
  await form.locator('textarea[name="details"]').fill(words);
  await form.locator('input[name="actingFor"][value="self"]').check();
  await form.locator('input[name="goodFaith"]').check();
  await form.locator('input[name="signature"]').fill("Someone Real");
  await form.locator('input[name="contact"]').fill("someone@example.test");
  const sent = await person.write("POST", /^\/api\/take-it-down$/, () => form.locator("button[type=submit], button").last().click());
  assert.equal(sent.status, 201, sent.text);
  const { id } = sent.json() as { id: number };
  await page.locator(".take-it-down-receipt", { hasText: `your request is number ${id}.` }).waitFor();
  await person.expectClean("sending a take-it-down request");
  return id;
}

test("a take-it-down request reaches the owner, who removes the post", async () => {
  const words = unique("please");
  const { person: author } = await freshMember("tid");
  const postId = await postAs(author, `${words} a post with somebody in it`);
  await author.close();
  const visitor = await Person.open("visitor-tid");
  let id = 0;
  await visitor.run("take-it-down-request", async () => {
    const { page } = visitor;
    await visitor.goto(`/take-it-down?post=${postId}`);
    const where = page.locator('textarea[name="locations"]');
    assert.match(await where.inputValue(), new RegExp(`/posts/${postId}\\b`), "the post's link is filled in");
    assert.equal(await page.locator(".take-it-down-owner").count(), 0, "a visitor sees no requests");
    id = await sendRequest(visitor, words);
  });
  const owner = await Person.open("owner-tid", "owner");
  await owner.run("take-it-down-decision", async () => {
    await owner.goto("/notifications");
    await owner.page.getByText("new take it down request").first().waitFor();
    await owner.goto("/take-it-down");
    const item = requestItem(owner, words);
    await item.waitFor();
    assert.match(await item.innerText(), new RegExp(`#${id} · open`));
    assert.match(await item.innerText(), /Someone Real.*someone@example\.test/s);
    await item.locator("input").fill(String(postId));
    const remove = item.getByRole("button", { name: "remove", exact: true });
    await remove.click();
    const done = await owner.write("POST", new RegExp(`^/api/admin/take-it-down/${id}/remove$`), () =>
      item.getByRole("button", { name: "sure? click again" }).click());
    assert.equal(done.status, 200, done.text);
    await item.getByText(`#${id} · removed`).waitFor();
    await item.getByText("1 posts hidden").waitFor();
    await owner.expectClean("removing a post on request");
  });
  const later = await Person.open("visitor-tid-later");
  await later.run("take-it-down-gone", async () => {
    await openMissingPost(later, postId);
    await later.expectClean("the removed post");
  });
});

test("the owner turns a take-it-down request down", async () => {
  const words = unique("mistaken");
  const visitor = await Person.open("visitor-tid-no");
  let id = 0;
  await visitor.run("take-it-down-mistake", async () => {
    await visitor.goto("/take-it-down");
    const form = visitor.page.locator('form[data-form="take-it-down"]');
    let sent = 0;
    visitor.page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/take-it-down")) sent += 1; });
    await form.locator("button").last().click();
    assert.equal(sent, 0, "an empty form isn't sent");
    await form.locator('textarea[name="locations"]').fill("the picture in the general board");
    id = await sendRequest(visitor, words);
  });
  const owner = await Person.open("owner-tid-no", "owner");
  await owner.run("take-it-down-decline", async () => {
    await owner.goto("/take-it-down");
    const item = requestItem(owner, words);
    await item.getByRole("button", { name: "decline", exact: true }).click();
    const done = await owner.write("POST", new RegExp(`^/api/admin/take-it-down/${id}/decline$`), () =>
      item.getByRole("button", { name: "sure? click again" }).click());
    assert.equal(done.status, 200, done.text);
    await item.getByText(`#${id} · declined`).waitFor();
    await owner.page.reload();
    await item.getByText(`#${id} · declined`).waitFor();
    assert.equal(await item.getByRole("button").count(), 0, "a decided request has no more buttons");
    await owner.expectClean("declining a request");
  });
});

// A banned member is a visitor: no session, only this form.
async function ban(username: string, reason: string): Promise<void> {
  const owner = await Person.open("owner-banning", "owner");
  const id = await userId(owner, username);
  const banned = await callAs(owner, "POST", `/api/admin/users/${id}/bans`, { reason });
  assert.equal(banned.status, 201, JSON.stringify(banned));
  await owner.close();
}

// What a banned member reads: why, and until when.
async function expectBanScreen(person: Person, reason: string): Promise<void> {
  const { page } = person;
  await page.locator(".banned-screen h1", { hasText: "you're banned!" }).waitFor();
  await page.locator(".banned-reason", { hasText: reason }).waitFor();
  await page.locator(".banned-countdown", { hasText: "no reactivation time set" }).waitFor();
}

test("a banned member who signs in sees why, with a way to appeal", async () => {
  const { person, username } = await freshMember("banned");
  const reason = unique("because");
  await person.run("ban-screen", async () => {
    await ban(username, reason);
    await person.context.clearCookies();
    await person.goto("/signin");
    person.allow({ method: "POST", path: /^\/api\/auth\/login$/, status: 403 });
    assert.equal((await submitSignIn(person, username, PASSWORD)).status, 403, "a banned member signing in");
    await expectSignedOut(person);
    await expectBanScreen(person, reason);
    await person.page.locator('form[data-form="ban-appeal"]').waitFor();
  });
});

test("the ban screen's appeal form works once, with the right password", async () => {
  const { person, username } = await freshMember("appeal");
  const reason = unique("because");
  const plea = unique("sorry");
  await person.run("ban-appeal", async () => {
    await ban(username, reason);
    await person.context.clearCookies();
    const { page } = person;
    // Wempo Accounts isn't part of the check, so this stands in for its half
    // of the sign-in: the forum's own words for a banned member's ticket.
    await page.route("**/api/auth/sso/redeem", (route) => route.fulfill({
      status: 403, contentType: "application/json",
      body: JSON.stringify({ error: "this account is banned right now.", code: "account_banned", banned: true, reason, expiresAt: null }),
    }));
    const arrive = async (): Promise<void> => {
      await page.evaluate(() => sessionStorage.setItem("wempo-sso-started", String(Date.now())));
      person.allow({ method: "POST", path: /^\/api\/auth\/sso\/redeem$/, status: 403 });
      await page.goto(`${BASE_URL}/?wt=${"cd".repeat(32)}`, { waitUntil: "domcontentloaded" });
      await expectBanScreen(person, reason);
    };
    const appeal = async (password: string): Promise<Answer> => {
      await page.fill("#ban-appeal-username", username);
      await page.fill("#ban-appeal-password", password);
      await page.fill("#ban-appeal-body", plea);
      const [answer] = await Promise.all([
        page.waitForResponse((r) => new URL(r.url()).pathname === "/api/appeals"),
        page.locator('form[data-form="ban-appeal"] button[type=submit]').click(),
      ]);
      const text = await answer.text();
      return { status: answer.status(), ok: answer.ok(), text, json: () => JSON.parse(text) as unknown };
    };
    await arrive();
    person.allow({ method: "POST", path: /^\/api\/appeals$/, status: 401 });
    const wrong = await appeal(WRONG_PASSWORD);
    await page.locator("#error-message", { hasText: "password isn't right" }).waitFor();
    await expectRefusal(person, wrong, 401, /password isn't right/, "an appeal with the wrong password");
    const sent = await appeal(PASSWORD);
    assert.equal(sent.status, 201, sent.text);
    await expectStatus(person, "appeal sent! an admin will look at it.");
    await page.getByText("got your appeal! you can close this page now.").waitFor();
    await person.expectClean("appealing a ban");
    await arrive();
    person.allow({ method: "POST", path: /^\/api\/appeals$/, status: 409 });
    assert.equal((await appeal(PASSWORD)).status, 409, "a second appeal");
  });
  const admin = await Person.open("admin-reading-appeals", "admin_c");
  await admin.run("appeal-arrived", async () => {
    const { status, data } = await callAs(admin, "GET", "/api/admin/appeals");
    assert.equal(status, 200);
    assert.equal(JSON.stringify(data).split(plea).length - 1, 1, "staff got the appeal exactly once");
  });
});

visiting("somebody who isn't banned can't appeal", async (person) => {
  await person.goto("/tags");
  person.allow({ method: "POST", path: /^\/api\/appeals$/, status: 404 });
  const answer = await callAs(person, "POST", "/api/appeals", { username: "member_a", password: PASSWORD, body: "let me in" });
  assert.ok(answer.status >= 400 && answer.status < 500, JSON.stringify(answer));
});
