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

// Optional things that are just for you: a reminder on a saved post, a draft
// that follows you to another device, alerts for a whole board, and unpinning
// a pinned post for yourself.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { callAs } from "./people.ts";
import { alertRow, answering, card, cardControl, eventually, expectStatus, freshMember, postAs, refused, replyInThread, saves, unique } from "./kit.ts";

after(closeBrowser);

test("a reminder on a saved post is kept, changed and cleared; an unsaved post has none", async () => {
  const author = await Person.open("member_a", "member_a");
  const me = await Person.open("member_b", "member_b");
  const postId = await postAs(author, `${unique("remind")} read me later`);
  await author.close();
  await me.run("extras-posts-reminder", async () => {
    const route = /^\/api\/bookmark-reminders$/;
    const picker = () => cardControl(me, postId, "select.bookmark-reminder");
    const line = card(me, postId).locator(".bookmark-reminder-status");
    await me.goto(`/posts/${postId}`);
    await card(me, postId).waitFor();
    assert.equal(await card(me, postId).locator("select.bookmark-reminder").count(), 0, "nothing to be reminded of yet");
    await refused(me, "a reminder on an unsaved post", "PUT", `/api/bookmark-reminders?post=${postId}`,
      { at: Math.floor(Date.now() / 1000) + 86_400 }, 409);
    await saves(me, "saving the post", "PUT", new RegExp(`^/api/posts/${postId}/bookmark$`), async () =>
      (await cardControl(me, postId, ".bookmark-toggle")).click());
    await me.goto(`/posts/${postId}`);
    for (const choice of ["tomorrow", "nextWeek"]) {
      await saves(me, `reminder ${choice}`, "PUT", route, async () => { await (await picker()).selectOption(choice); });
      await line.filter({ hasText: "i'll remind you" }).waitFor();
    }
    await me.goto(`/posts/${postId}`);
    await picker();
    await line.filter({ hasText: "i'll remind you" }).waitFor();
    await saves(me, "clearing the reminder", "DELETE", route, async () => { await (await picker()).selectOption({ label: "no reminder" }); });
    await me.goto(`/posts/${postId}`);
    await picker();
    const kept = await callAs(me, "GET", `/api/bookmark-reminders?posts=${postId}`);
    assert.deepEqual((kept.data as { reminders: unknown }).reminders, {}, "no reminder left");
    await me.expectClean("clearing a reminder");
  });
});

test("a draft follows a member to another device, can be thrown away there, and is gone once sent", async () => {
  const author = await Person.open("member_a", "member_a");
  const threadId = await postAs(author, `${unique("devices")} write slowly`);
  await author.close();
  const laptop = await Person.open("member_b laptop", "member_b");
  const route = new RegExp(`^/api/drafts/reply(%3A|:)${threadId}$`);
  const box = (person: Person) => person.page.locator(`#reply-${threadId}-body`);
  const opens = async (device: string): Promise<Person> => {
    const person = await Person.open(`member_b ${device}`, "member_b");
    await person.goto(`/posts/${threadId}`);
    await box(person).waitFor();
    return person;
  };
  await laptop.run("extras-posts-server-drafts", async () => {
    const words = `${unique("half")} a thought`;
    await laptop.goto(`/posts/${threadId}`);
    await saves(laptop, "keeping a draft", "PUT", route, () => box(laptop).fill(words));
    const phone = await opens("phone");
    await phone.page.locator(".draft-notice").waitFor();
    assert.equal(await box(phone).inputValue(), words, "the draft is on the other device");
    await saves(phone, "throwing the draft away", "DELETE", route, () =>
      answering(phone, [true], () => phone.page.click(".draft-notice-discard")));
    await phone.close();
    const tablet = await opens("tablet");
    assert.equal(await box(tablet).inputValue(), "", "thrown away everywhere");
    const final = `${unique("whole")} thought`;
    await saves(tablet, "keeping a second draft", "PUT", route, () => box(tablet).fill(final));
    await replyInThread(tablet, threadId, final);
    await tablet.expectClean("sending a kept draft");
    await tablet.close();
    const after = await opens("desktop");
    await card(after, threadId).waitFor();
    await after.page.locator(".replies-list article", { hasText: final }).waitFor();
    assert.equal(await box(after).inputValue(), "", "a sent draft doesn't come back");
    await after.expectClean("opening the post after sending");
    await after.close();
  });
});

test("watching a board brings an alert for a new post, and muting it stops them", async () => {
  const { person: me } = await freshMember("watcher");
  const author = await Person.open("member_a", "member_a");
  try {
    await me.run("extras-posts-board-watch", async () => {
      const pick = async (level: string): Promise<void> => {
        await me.goto("/c/game-dev");
        await saves(me, `board ${level}`, "PUT", /^\/api\/board-watch$/, async () => { await me.page.selectOption(".board-watch-select", level); });
        await me.page.locator(".board-watch-status", { hasText: "saved!" }).waitFor();
        await me.goto("/c/game-dev");
        await eventually(`the board is still on ${level}`, async () => (await me.page.locator(".board-watch-select").inputValue()) === level);
      };
      const write = async (): Promise<void> => {
        const made = await callAs(author, "POST", "/api/posts", { body: `${unique("fresh")} news`, board: "game-dev" });
        assert.equal(made.status, 201, `setup board post: ${JSON.stringify(made)}`);
      };
      const alerts = alertRow(me, /new post in/);
      await pick("first");
      await write();
      await me.goto("/notifications");
      await alerts.first().waitFor();
      assert.equal(await alerts.count(), 1, "one alert for one post");
      await me.expectClean("the board alert");
      await pick("mute");
      await write();
      await me.goto("/notifications");
      await alerts.first().waitFor();
      assert.equal(await alerts.count(), 1, "a muted board stays quiet");
      await me.expectClean("after muting the board");
    });
  } finally {
    await author.close();
  }
});

test("a member unpins a pinned post for themselves, and it stays pinned for others", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  const me = await Person.open("member_b", "member_b");
  const other = await Person.open("member_a", "member_a");
  const postId = await postAs(admin, `${unique("pinned")} look here first`);
  const pinned = await callAs(admin, "PUT", `/api/admin/threads/${postId}/pin-options`, { until: null, global: true });
  assert.equal(pinned.status, 200, `setup pin: ${JSON.stringify(pinned)}`);
  try {
    await me.run("extras-posts-pin-clear", async () => {
      const button = '[data-action="pin-clear"]';
      await me.goto("/");
      await saves(me, "unpinning for me", "POST", new RegExp(`^/api/threads/${postId}/pin-clear$`), async () =>
        (await cardControl(me, postId, button)).click());
      await expectStatus(me, "unpinned for you.");
      await me.goto("/");
      await me.page.locator("article.post-card").first().waitFor();
      assert.equal(await card(me, postId).locator(button).count(), 0, "not pinned for me after a reload");
      await me.expectClean("the front page without my pin");
      await other.goto("/");
      await card(other, postId).locator(button).waitFor({ state: "attached" });
      await other.expectClean("the front page with the pin");
    });
  } finally {
    await callAs(admin, "DELETE", `/api/posts/${postId}`);
    await admin.close();
    await other.close();
  }
});
