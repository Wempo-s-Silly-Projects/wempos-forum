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

// Blocking: what disappears for both people, what the server refuses, what
// the blocked member is told, and the undo.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, seenBy, userId } from "./account-kit.ts";
import { closeBrowser } from "./browser.ts";
import { expectStatus, freshMember, postAs, refused, saves } from "./kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

const FOLLOW = '[data-action="toggle-follow"]';

test("blocking hides two members from each other, and unblocking undoes it", async () => {
  const { person, username } = await freshMember("shy");
  const pest = await freshMember("pest");
  const other = pest.person;
  await person.run("block", async () => {
    const page = person.page;
    const pestId = await userId(person, pest.username);
    const shyId = await userId(person, username);
    const shyThread = await postAs(person, `a quiet thread ${username}`);
    const pestThread = await postAs(other, `a loud thread ${pest.username}`);
    const feedRow = (who: typeof person, id: number) => who.page.locator(`article.post-card[data-post-id="${id}"]`);
    await person.goto("/");
    await feedRow(person, pestThread).waitFor();

    await other.goto(`/users/${username}`);
    await saves(other, "following before the block", "POST", /\/follow$/, () => other.page.click(FOLLOW));

    await person.goto(`/users/${pest.username}`);
    await page.click('[data-action="block-user"]');
    await page.locator("#confirm-title", { hasText: say("profile.blockTitle", { name: pest.username }) }).waitFor();
    await saves(person, "blocking", "POST", new RegExp(`^/api/users/${pestId}/block$`), () => page.click("#confirm-block"));
    await expectStatus(person, say("profile.blocked", { name: pest.username }));
    await page.locator("h1", { hasText: say("profile.unavailableTitle") }).waitFor();

    await person.goto("/");
    await feedRow(person, shyThread).waitFor();
    assert.equal(await feedRow(person, pestThread).count(), 0, "a blocked member's thread is still in the feed");
    await person.expectClean("the feed after blocking");

    await other.goto(`/users/${username}`);
    await other.page.locator("h1", { hasText: say("profile.unavailableTitle") }).waitFor();
    await other.goto("/");
    await feedRow(other, pestThread).waitFor();
    assert.equal(await feedRow(other, shyThread).count(), 0, "the member who blocked them is still in their feed");
    await refused(other, "writing on their wall", "POST", `/api/users/${shyId}/wall`, { body: "let me in" }, 403);
    await refused(other, "following them", "POST", `/api/users/${username}/follow`, {}, 404);
    await openSettings(other, "people");
    const theirRow = other.page.locator(".blocked-row", { hasText: username });
    await theirRow.filter({ hasText: say("blocks.blockedByThem") }).waitFor();
    assert.equal(await theirRow.locator("button").count(), 0, "a blocked member may lift the block");
    await other.page.locator(".following-panel .empty-state").waitFor();
    await other.expectClean("the settings of a blocked member");
    await seenBy("member_a", "block-bystander", async (bystander) => {
      await bystander.goto(`/users/${pest.username}`);
      await bystander.page.locator("h1", { hasText: pest.username }).first().waitFor();
      await bystander.expectClean("a profile somebody else blocked");
    });

    await openSettings(person, "people");
    await page.locator(".blocked-row", { hasText: pest.username }).locator('[data-action="unblock-user"]').click();
    await saves(person, "unblocking", "DELETE", new RegExp(`^/api/users/${pestId}/block$`), () => page.click("#confirm-delete"));
    await openSettings(person, "people");
    assert.equal(await page.locator(".blocked-row").count(), 0, "the lifted block is still listed");
    await person.goto("/");
    await feedRow(person, pestThread).waitFor();
    await other.goto(`/users/${username}`);
    await other.page.locator("h1", { hasText: username }).first().waitFor();
    await other.expectClean("a profile after the block is gone");
  }).finally(() => other.close());
});

test("a member blocked while reading a thread can't answer it, and isn't told its writer is banned", async () => {
  const { person, username } = await freshMember("shut");
  const pest = await freshMember("late");
  const threadId = await postAs(person, `a thread that closes for one person ${username}`);
  const pestId = await userId(person, pest.username);
  await pest.person.run("block-reply", async () => {
    const page = pest.person.page;
    await pest.person.goto(`/posts/${threadId}`);
    await page.fill(`#reply-${threadId}-body`, "one more thing");
    const blocked = await callAs(person, "POST", `/api/users/${pestId}/block`);
    assert.equal(blocked.status, 200, JSON.stringify(blocked));
    const answer = await pest.person.write("POST", new RegExp(`^/api/posts/${threadId}/replies$`), () =>
      page.locator(`form[data-form="reply"][data-post-id="${threadId}"] button[type=submit]`).click());
    assert.ok(answer.status >= 400 && answer.status < 500, `a blocked member's reply went up: ${answer.status}`);
    const thread = JSON.stringify((await callAs(person, "GET", `/api/posts/${threadId}`)).data);
    assert.ok(!thread.includes("one more thing"), "the refused reply is in the thread");
    await page.locator("#error-message", { hasText: /\S/ }).waitFor();
    const told = await pest.person.errorLine();
    assert.doesNotMatch(told, /banned/i, "nobody is banned here: the member was blocked");
  }).finally(() => person.close());
});

test("a member who lifts a block is told it's lifted", async () => {
  const { person } = await freshMember("kind");
  const pest = await freshMember("back");
  await pest.person.close();
  await person.run("unblock-told", async () => {
    const pestId = await userId(person, pest.username);
    const blocked = await callAs(person, "POST", `/api/users/${pestId}/block`);
    assert.equal(blocked.status, 200, JSON.stringify(blocked));
    await openSettings(person, "people");
    await person.page.locator(".blocked-row", { hasText: pest.username }).locator('[data-action="unblock-user"]').click();
    await saves(person, "unblocking", "DELETE", new RegExp(`^/api/users/${pestId}/block$`), () => person.page.click("#confirm-delete"));
    assert.equal(await person.page.locator(".blocked-row").count(), 0);
    await expectStatus(person, say("blocks.unblocked", { username: pest.username }));
  });
});
