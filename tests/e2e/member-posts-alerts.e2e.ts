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

// Alerts: when somebody replies, quotes, mentions or starts a post, the right
// OTHER member hears about it once, can open it, and it's read afterwards.
// Nobody is told about their own posts, and a muted post stays quiet.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, type Person } from "./browser.ts";
import { alertRow, card, cardControl, expectStatus, freshMember, postAs, postInBrowser, replyAs, replyInThread, saves, unique } from "./kit.ts";

after(closeBrowser);

const bell = (person: Person, unread: number) => person.page.locator(
  `#notification-bell[aria-label="${unread ? `notifications, ${unread} unread` : "notifications"}"]`);

async function openAlerts(person: Person, unread: number): Promise<void> {
  await person.goto("/notifications");
  await bell(person, unread).waitFor();
}

test("a reply, a quote and a mention each reach the right member once, and opening marks them read", async () => {
  const { person: author, username: authorName } = await freshMember("al_author");
  const { person: fan, username: fanName } = await freshMember("al_fan");
  const { person: third, username: thirdName } = await freshMember("al_third");
  const threadId = await postAs(author, `${unique("alert")} tell me things`);
  const thirdReply = `${unique("third")} something worth quoting`;
  const thirdReplyId = await replyAs(third, threadId, thirdReply);
  await fan.run("alerts-fan", async () => {
    await fan.goto(`/posts/${threadId}`);
    // Quote the third member's reply through the button on it.
    await (await cardControl(fan, thirdReplyId, '[data-action="quote"]')).click();
    const box = fan.page.locator(`#reply-${threadId}-body`);
    assert.ok((await box.inputValue()).startsWith(`> @${thirdName}: ${thirdReply}`), "the quote names who said it and what");
    await box.press("Control+End");
    await box.pressSequentially("agreed!");
    await saves(fan, "quoting a reply", "POST", new RegExp(`^/api/posts/${threadId}/replies$`), () =>
      fan.page.locator(`form[data-form="reply"][data-post-id="${threadId}"] button[type=submit]`).click());
    await openAlerts(fan, 0);
    assert.equal(await fan.page.locator(".notification-item").count(), 0, "nobody hears about their own reply");
    await fan.expectClean("my own alerts stay empty");
    // And a mention in a new post, typed by hand.
    await postInBrowser(fan, `${unique("hey")} hello @${authorName} look here`);
    await fan.expectClean("mentioning a member");
  });

  await author.run("alerts-author", async () => {
    // Three alerts: two replies (one row for the post) and the mention.
    await openAlerts(author, 3);
    const page = author.page;
    assert.equal(await page.locator(".notification-item.notification-unread").count(), 2, "one row for the two replies, one for the mention");
    const mention = alertRow(author, `You were mentioned by ${fanName}`);
    assert.equal(await mention.count(), 1);
    await saves(author, "opening the mention", "POST", /^\/api\/me\/notifications\/\d+\/read$/, () => mention.click());
    await page.waitForURL(/\/posts\/\d+$/);
    await page.locator("article.post-card").first().getByText(`hello @${authorName} look here`).waitFor();
    await openAlerts(author, 2);
    assert.equal(await page.locator(".notification-item.notification-unread").count(), 1, "the mention is read now, the replies aren't");

    const group = alertRow(author, "2 new replies on your post");
    await group.waitFor();
    await saves(author, "opening the grouped replies", "POST", new RegExp(`^/api/me/notifications/read-thread/${threadId}$`), () => group.click());
    await page.waitForURL(new RegExp(`/posts/${threadId}$`));
    await card(author, thirdReplyId).getByText(thirdReply).waitFor();
    await openAlerts(author, 0);
    assert.equal(await page.locator(".notification-unread").count(), 0, "everything is read after a reload");
    await author.expectClean("all alerts read");
  });

  await third.run("alerts-quoted", async () => {
    await openAlerts(third, 1);
    await alertRow(third, `You were mentioned by ${fanName}`).waitFor();
    await saves(third, "marking all read", "POST", /^\/api\/me\/notifications\/read-all$/, () =>
      third.page.click('[data-action="mark-notifications-read"]'));
    await expectStatus(third, "all caught up! everything's marked read.");
    await openAlerts(third, 0);
    assert.equal(await third.page.locator(".notification-unread").count(), 0);
    await third.page.locator(".notification-item").first().waitFor();
    await third.expectClean("alerts marked read");
  });
});

test("one reply opens as one alert; a reply to a reply tells the reply's writer", async () => {
  const { person: author } = await freshMember("al_one");
  const { person: replier } = await freshMember("al_two");
  const threadId = await postAs(author, `${unique("alert")} one reply please`);
  const body = `${unique("only")} the only reply`;
  let replyId = 0;
  await replier.goto(`/posts/${threadId}`);
  replyId = await replyInThread(replier, threadId, body);
  await replier.expectClean("replying");
  await author.run("alerts-single", async () => {
    await openAlerts(author, 1);
    const row = alertRow(author, `new reply on your post: ${body}`);
    await saves(author, "opening a single alert", "POST", /^\/api\/me\/notifications\/\d+\/read$/, () => row.click());
    await author.page.waitForURL(new RegExp(`/posts/${threadId}$`));
    await bell(author, 0).waitFor();
    // Answer the reply itself, not the post.
    await card(author, replyId).locator('[data-action="reply-to"]').click();
    const answer = `${unique("sub")} thanks for that`;
    await author.page.fill(`#reply-${replyId}-body`, answer);
    await saves(author, "answering a reply", "POST", new RegExp(`^/api/posts/${replyId}/replies$`), () =>
      author.page.locator(`[data-reply-composer-for="${replyId}"] button[type=submit]`).click());
    await replier.run("alerts-subreply", async () => {
      await openAlerts(replier, 1);
      await alertRow(replier, answer).waitFor();
      await replier.expectClean("the reply's writer hears about the answer");
    });
  });
});
