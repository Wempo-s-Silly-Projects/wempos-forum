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

// Alerts a member asks for: subscribing to a post, muting one, and following
// another member.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, type Person } from "./browser.ts";
import { alertRow, cardControl, expectStatus, freshMember, postAs, postInBrowser, replyInThread, saves, unique } from "./kit.ts";

after(closeBrowser);

const bell = (person: Person, unread: number) => person.page.locator(
  `#notification-bell[aria-label="${unread ? `notifications, ${unread} unread` : "notifications"}"]`);

async function openAlerts(person: Person, unread: number): Promise<void> {
  await person.goto("/notifications");
  await bell(person, unread).waitFor();
}

test("subscribers hear about replies, and muting a post keeps its own author's bell quiet", async () => {
  const { person: author } = await freshMember("al_mute");
  const { person: listener } = await freshMember("al_sub");
  const { person: talker } = await freshMember("al_talk");
  const threadId = await postAs(author, `${unique("quiet")} a post its author mutes`);
  const press = async (person: Person, action: string, method: string, tail: string, done: string): Promise<void> => {
    await saves(person, `${method} ${tail}`, method, new RegExp(`^/api/posts/${threadId}/${tail}$`), async () =>
      (await cardControl(person, threadId, `[data-action="${action}"]`)).click());
    await expectStatus(person, done);
  };
  try {
    await author.goto(`/posts/${threadId}`);
    await press(author, "toggle-thread-mute", "PUT", "mute", "post muted. you won't get notifications from it.");
    await listener.goto(`/posts/${threadId}`);
    await press(listener, "toggle-subscribe", "POST", "subscribe", "you'll get notifications for replies here!");
    await talker.run("alerts-talker", async () => {
      await talker.goto(`/posts/${threadId}`);
      const first = `${unique("first")} said while muted`;
      await replyInThread(talker, threadId, first);
      await talker.expectClean("replying to a muted post");
      await openAlerts(listener, 1);
      await alertRow(listener, first).waitFor();
      await openAlerts(author, 0);
      assert.equal(await author.page.locator(".notification-item").count(), 0, "a muted post sends its author nothing");

      // Both change their minds: now only the author hears the next one.
      await author.goto(`/posts/${threadId}`);
      await press(author, "toggle-thread-mute", "DELETE", "mute", "post unmuted.");
      await listener.goto(`/posts/${threadId}`);
      await press(listener, "toggle-subscribe", "DELETE", "subscribe", "you unsubscribed from this post.");
      const second = `${unique("second")} said after`;
      await replyInThread(talker, threadId, second);
      await talker.expectClean("replying to an unmuted post");
      await openAlerts(author, 1);
      await alertRow(author, second).waitFor();
      await openAlerts(listener, 1);
      assert.equal(await alertRow(listener, second).count(), 0, "no alert after unsubscribing");
      await author.expectClean("author's alerts");
      await listener.expectClean("subscriber's alerts");
    });
  } finally {
    await author.close();
    await listener.close();
  }
});

test("following a member brings an alert for their next post, and unfollowing stops it", async () => {
  const { person: writer, username: writerName } = await freshMember("al_writer");
  const { person: follower } = await freshMember("al_follow");
  try {
    await follower.run("alerts-follow", async () => {
      const page = follower.page;
      const toggle = page.locator(`[data-action="toggle-follow"][data-username="${writerName}"]`);
      const path = new RegExp(`^/api/users/${writerName}/follow$`);
      await follower.goto(`/users/${writerName}`);
      await saves(follower, "following", "POST", path, () => toggle.click());
      await expectStatus(follower, `you're following @${writerName} now!`);
      await follower.goto(`/users/${writerName}`);
      await page.locator('[data-action="toggle-follow"][aria-pressed="true"]').waitFor();

      const postId = await postInBrowser(writer, `${unique("news")} my followers should hear this`);
      await writer.expectClean("posting to followers");
      await openAlerts(follower, 1);
      await saves(follower, "opening a follow alert", "POST", /^\/api\/me\/notifications\/\d+\/read$/, () =>
        alertRow(follower, `new post from @${writerName}`).click());
      await page.waitForURL(new RegExp(`/posts/${postId}$`));

      await follower.goto(`/users/${writerName}`);
      await page.locator('[data-action="toggle-follow"][aria-pressed="true"]').waitFor();
      await saves(follower, "unfollowing", "DELETE", path, () => toggle.click());
      await postInBrowser(writer, `${unique("news")} nobody follows me now`);
      await writer.expectClean("posting without followers");
      await openAlerts(follower, 0);
      assert.equal(await page.locator(".notification-item").count(), 1, "no alert after unfollowing");
      await follower.expectClean("alerts after unfollowing");
    });
  } finally {
    await writer.close();
  }
});
