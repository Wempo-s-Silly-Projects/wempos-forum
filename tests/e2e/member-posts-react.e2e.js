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

// Members reading and keeping track: like/dislike and taking it back,
// bookmarks (the saved page and its "load older"), subscribe/unsubscribe,
// muting a thread, and loading older replies on a long thread. Every click
// must save, show the new state after the page refetches, and stay clean.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { callAs } from "./people.js";
import { card, cardControl, expectStatus, freshMember, postAs, replyAs, unique } from "./kit.js";

after(closeBrowser);

// The server's replies page (api/posts-feed.js listReplies, LIMIT 101) and
// saved-posts page (public/js/read/saved.js, 20) sizes.
const REPLIES_PAGE = 100;
const SAVED_PAGE = 20;

test("a member likes, dislikes and takes each back", async () => {
  const author = await Person.open("member_a", "member_a");
  const threadId = await postAs(author, `${unique("react")} a thread to react to`);
  await author.close();
  const me = await Person.open("member_b", "member_b");
  await me.run("member-posts-reactions", async () => {
    await me.goto(`/posts/${threadId}`);
    const button = (value) => card(me, threadId).locator(`button[data-action="reaction"][data-value="${value}"]`);
    const reactionPath = new RegExp(`^/api/posts/${threadId}/reaction$`);
    const steps = [
      // [click, method, like pressed after, dislike pressed after]
      ["like", "PUT", "true", "false"],
      ["like", "DELETE", "false", "false"],
      ["dislike", "PUT", "false", "true"],
      ["like", "PUT", "true", "false"],
      ["like", "DELETE", "false", "false"],
    ];
    for (const [value, method, like, dislike] of steps) {
      const answer = await me.write(method, reactionPath, () => button(value).click());
      assert.ok(answer.ok, `${method} ${value}: ${answer.status} ${answer.text}`);
      await card(me, threadId).locator(`button[data-action="reaction"][data-value="like"][aria-pressed="${like}"]`).waitFor();
      await card(me, threadId).locator(`button[data-action="reaction"][data-value="dislike"][aria-pressed="${dislike}"]`).waitFor();
      assert.match(await button("like").innerText(), new RegExp(like === "true" ? "1" : "0"), `like count after ${method} ${value}`);
      await me.expectClean(`${method} ${value}`);
    }
    // A dislike left standing: the author sees exactly that, after a reload.
    await me.write("PUT", reactionPath, () => button("dislike").click());
    await me.expectClean("disliking again");
    const seen = await Person.open("member_a", "member_a");
    await seen.run("member-posts-reactions-author", async () => {
      await seen.goto(`/posts/${threadId}`);
      await card(seen, threadId).getByRole("button", { name: "dislike (1)", exact: true }).waitFor();
      await card(seen, threadId).getByRole("button", { name: "like (0)", exact: true }).waitFor();
      assert.equal(await card(seen, threadId).locator('[data-action="reaction"][aria-pressed="true"]').count(), 0, "someone else's reaction is not mine");
      await seen.expectClean("the author sees the reaction");
    });
  });
});

test("a member bookmarks, subscribes and mutes a thread, and undoes each", async () => {
  const author = await Person.open("member_a", "member_a");
  const threadId = await postAs(author, `${unique("keep")} a thread to keep track of`);
  await author.close();
  const me = await Person.open("member_b", "member_b");
  await me.run("member-posts-toggles", async () => {
    const page = me.page;
    await me.goto(`/posts/${threadId}`);
    const toggles = [
      // [action, data flag, method on, method off, path tail]
      ["toggle-subscribe", "subscribed", "POST", "DELETE", "subscribe"],
      ["toggle-thread-mute", "muted", "PUT", "DELETE", "mute"],
      ["toggle-bookmark", "bookmarked", "PUT", "DELETE", "bookmark"],
    ];
    for (const [action, flag, on, off, tail] of toggles) {
      for (const want of ["1", "0"]) {
        const control = await cardControl(me, threadId, `[data-action="${action}"]`);
        const method = want === "1" ? on : off;
        assert.equal(await control.getAttribute(`data-${flag}`), want === "1" ? "0" : "1", `${action} starts ${want === "1" ? "off" : "on"}`);
        const answer = await me.write(method, new RegExp(`^/api/posts/${threadId}/${tail}$`), () => control.click());
        assert.ok(answer.ok, `${action} ${method}: ${answer.status} ${answer.text}`);
        await card(me, threadId).locator(`[data-action="${action}"][data-${flag}="${want}"]`).waitFor({ state: "attached" });
        await me.expectClean(`${action} -> ${want}`);
      }
    }

    // Saved again, it shows on the bookmarks page, and comes off from there.
    const save = await cardControl(me, threadId, '[data-action="toggle-bookmark"]');
    const saved = await me.write("PUT", new RegExp(`^/api/posts/${threadId}/bookmark$`), () => save.click());
    assert.ok(saved.ok, `bookmark: ${saved.status} ${saved.text}`);
    await expectStatus(me, "saved!");
    await me.expectClean("bookmarking");
    await me.goto("/bookmarks");
    await card(me, threadId).waitFor();
    const unsave = await cardControl(me, threadId, '[data-action="toggle-bookmark"]');
    const removed = await me.write("DELETE", new RegExp(`^/api/posts/${threadId}/bookmark$`), () => unsave.click());
    assert.ok(removed.ok, `remove bookmark: ${removed.status} ${removed.text}`);
    await expectStatus(me, "removed from your saved posts");
    await card(me, threadId).waitFor({ state: "detached" });
    assert.match(page.url(), /\/bookmarks$/);
    await me.expectClean("removing a bookmark from the saved page");
  });
});

test("a long thread loads older replies", async () => {
  // Fresh members: 101 replies must not crowd anyone else's notifications.
  const { person: starter } = await freshMember("lt");
  const threadId = await postAs(starter, `${unique("long")} a long thread`);
  await starter.close();
  const { person: me } = await freshMember("lr");
  await me.run("member-posts-long-thread", async () => {
    const page = me.page;
    const replies = [];
    const total = REPLIES_PAGE + 1;
    // Setup, ten at a time: which of the ten is saved first is up to the server.
    for (let start = 0; start < total; start += 10) {
      const batch = Array.from({ length: Math.min(10, total - start) }, (_, offset) => start + offset);
      const made = await Promise.all(batch.map((index) =>
        callAs(me, "POST", `/api/posts/${threadId}/replies`, { body: `long reply number ${String(index).padStart(3, "0")}` })));
      for (const [offset, answer] of made.entries()) {
        assert.equal(answer.status, 201, `setup reply ${start + offset}: ${JSON.stringify(answer)}`);
        replies.push({ id: Number(answer.data.id), body: `long reply number ${String(start + offset).padStart(3, "0")}` });
      }
    }
    const oldest = replies.reduce((first, reply) => (reply.id < first.id ? reply : first));
    await me.goto(`/posts/${threadId}`);
    const list = page.locator(`.replies-list[data-replies-for="${threadId}"] > article.post-card`);
    await list.nth(REPLIES_PAGE - 1).waitFor();
    assert.equal(await list.count(), REPLIES_PAGE, "first page of replies");
    assert.equal(await card(me, oldest.id).count(), 0, "the oldest reply waits for load older");
    const older = page.locator('[data-action="load-older-replies"]');
    const loaded = await me.write("GET", new RegExp(`^/api/posts/${threadId}/replies$`), () => older.click());
    assert.equal(loaded.status, 200, `load older replies: ${loaded.text}`);
    await card(me, oldest.id).getByText(oldest.body).waitFor();
    assert.equal(await list.count(), total, "every reply after load older");
    await older.waitFor({ state: "detached" });
    await me.expectClean("loading older replies");
  });
});

test("the saved page loads older saves", async () => {
  const author = await Person.open("member_a", "member_a");
  const threadId = await postAs(author, `${unique("saves")} things to save`);
  // One more save than a page holds.
  const ids = await Promise.all(Array.from({ length: SAVED_PAGE + 1 }, (_, index) =>
    replyAs(author, threadId, `save me number ${index}`)));
  await author.close();
  const { person: me } = await freshMember("saver");
  await me.run("member-posts-saved-page", async () => {
    const page = me.page;
    for (const id of ids) {
      const saved = await callAs(me, "PUT", `/api/posts/${id}/bookmark`);
      assert.ok(saved.status < 300, `setup bookmark ${id}: ${JSON.stringify(saved)}`);
    }
    await me.goto("/bookmarks");
    const cards = page.locator("#main-content article.post-card");
    await cards.nth(SAVED_PAGE - 1).waitFor();
    assert.equal(await cards.count(), SAVED_PAGE, "first page of saved posts");
    const more = page.locator('[data-action="load-more-bookmarks"]');
    const next = await me.write("GET", /^\/api\/me\/bookmarks$/, () => more.click());
    assert.equal(next.status, 200, `load older saves: ${next.text}`);
    await cards.nth(SAVED_PAGE).waitFor();
    assert.equal(await cards.count(), SAVED_PAGE + 1, "every saved post after load older");
    await more.waitFor({ state: "detached" });
    await me.expectClean("loading older saved posts");
  });
});
