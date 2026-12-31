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

// A post with many replies: older ones, hidden ones, who started it, what's
// new since last time, the filter, the jumps and the keyboard.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { Person, closeBrowser } from "./browser.js";
import { asks, cardIds, idsOf, newMember, now, putPosts } from "./deep-read-kit.js";
import { card, eventually, unique } from "./kit.js";
import { changeRows } from "./rows.js";
import { visiting } from "./visitor-kit.js";

after(closeBrowser);

const LIST = ".replies-list";
const SHOW = '[data-action="expand-sub-replies"]';

test("forty replies at a time, hidden ones left out, and a locked post has no reply buttons", async () => {
  const { person: me, id: mine } = await newMember("starter");
  const { person: other, id: theirs } = await newMember("chatty");
  await other.close();
  const admin = await Person.open("admin_c", "admin_c");
  try {
    await me.run("deep-read-replies", async () => {
      const page = me.page;
      const [post] = await putPosts([{ by: mine, body: `${unique("long")} talk` }]);
      const replies = await putPosts(Array.from({ length: 104 }, (_, index) =>
        ({ by: index === 1 ? mine : theirs, under: post, body: `answer ${index}`, hidden: index === 50 })));
      const open = replies.filter((id) => id !== replies[50]);
      const subs = await putPosts([false, true, false].map((hidden, index) => ({ by: index ? theirs : mine, under: open[60], body: `under ${index}`, hidden })));

      const first = await asks(me, "GET", `/api/posts/${post}`);
      assert.deepEqual([idsOf(first.replies), first.repliesNextBefore], [open.slice(-40), open.at(-40)], "the newest forty, oldest first, without the hidden one");
      const older = await asks(me, "GET", `/api/posts/${post}/replies?before=${open.at(-40)}`);
      assert.deepEqual([idsOf(older.replies), older.nextBefore], [open.slice(0, -40), null], "the rest, each once");
      assert.equal(older.replies.find(({ id }) => id === open[60]).subReplyCount, 2, "a hidden one isn't counted");
      assert.deepEqual(idsOf((await asks(me, "GET", `/api/posts/${open[60]}/replies`)).replies), [subs[0], subs[2]]);
      await asks(me, "GET", `/api/posts/${post}/replies?before=0`, {}, 400);
      await asks(me, "GET", `/api/posts/${replies[50]}`, {}, 404);

      const more = page.locator('[data-action="load-older-replies"]');
      const openAll = async () => {
        await me.goto(`/posts/${post}`);
        await more.click();
        await eventually("the next forty", async () => (await cardIds(me, LIST)).length === 80);
        await more.click();
        await more.waitFor({ state: "detached" });
        assert.deepEqual(await cardIds(me, LIST), open, "all of them, in the order they were written");
      };
      await openAll();
      const starters = await page.locator(`${LIST} > article:has(.role-badge-op)`).evaluateAll((cards) => cards.map(({ dataset }) => Number(dataset.postId)));
      assert.deepEqual(starters, [open[1]], "only whoever wrote the post is its author");
      const show = card(me, open[60]).locator(SHOW);
      assert.equal(await show.textContent(), say("post.showReplies.other", { count: 2 }));
      await show.click();
      const group = page.locator(`[data-sub-replies-for="${open[60]}"]`);
      await group.waitFor();
      assert.deepEqual([await show.textContent(), await show.getAttribute("aria-expanded"), await group.locator("article").count()],
        [say("post.hideReplies.other", { count: 2 }), "true", 2]);
      assert.equal(await group.locator(".role-badge-op").count(), 1, "the author's own answer is marked down here, too");
      await show.click();
      await group.waitFor({ state: "hidden" });
      assert.equal(await show.getAttribute("aria-expanded"), "false");
      await page.locator(`${LIST} [data-action="reply-to"], ${LIST} [data-action="quote"]`).first().waitFor({ state: "attached" });

      await asks(admin, "PUT", `/api/admin/threads/${post}/lock`, { reason: "enough" });
      await openAll();
      await page.locator(".thread-lock-note").waitFor();
      assert.equal(await page.locator('[data-action="reply-to"], [data-action="quote"], form[data-form="reply"]').count(), 0, "nothing to answer with, also on the older ones");
      await asks(me, "POST", `/api/posts/${post}/replies`, { body: "one more" }, 423);
      await me.expectClean("a locked post");
    });
  } finally {
    await admin.close();
  }
});

test("at a glance, the filter, the jumps, j and k, and what's new since the last visit", async () => {
  const { person: me, id: mine } = await newMember("regular");
  const { person: other, username: otherName, id: theirs } = await newMember("popular");
  await other.close();
  await me.run("deep-read-tools", async () => {
    const page = me.page;
    const [post] = await putPosts([{ by: theirs, body: `${unique("tools")} what do you drink?` }]);
    const replies = await putPosts([
      { by: theirs, under: post, body: "tea with milk" }, { by: mine, under: post, body: "milk alone" },
      { by: theirs, under: post, body: "tea alone" }, { by: theirs, under: post, body: "nothing, ||tea with milk||" },
    ]);
    const like = (id, user) => ["INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', ?)", id, user, now()];
    await changeRows(like(replies[2], mine));
    const visit = async () => {
      await me.goto(`/posts/${post}`);
      await card(me, replies.at(-1)).waitFor();
    };
    const top = page.locator(".thread-glance-top");

    await visit();
    assert.equal(await page.locator(".thread-glance-fact").textContent(), say("glance.people.other", { count: 2 }));
    assert.equal(await top.count(), 0, "one like is not a top reply yet");
    assert.equal(await page.locator(".new-chip, .catch-up-jump").count(), 0, "nothing is new on a first visit");
    await changeRows(like(replies[2], theirs), like(replies[0], theirs));
    await visit();
    assert.equal(await top.textContent(), say("glance.topReply.other", { name: otherName, count: 2 }));
    assert.equal(await page.locator(".new-chip, .catch-up-jump").count(), 0, "seen them all");
    await top.click();
    await page.locator(`article.post-spotlight[data-post-id="${replies[2]}"]`).waitFor();

    // Every word has to be there; a covered spoiler doesn't give itself away.
    const filter = page.locator(".reply-filter-input");
    const shown = async () => page.locator(`${LIST} > article:not([data-filtered-out])`).evaluateAll((cards) => cards.map(({ dataset }) => Number(dataset.postId)));
    await filter.fill("MILK tea");
    const status = page.locator(".reply-filter-status");
    assert.equal(await status.textContent(), say("replyFilter.matches.one", { count: 1, total: 4 }));
    assert.deepEqual(await shown(), [replies[0]]);
    await filter.fill("alone");
    assert.deepEqual([await status.textContent(), await shown()], [say("replyFilter.matches.other", { count: 2, total: 4 }), [replies[1], replies[2]]]);
    await filter.press("Escape");
    assert.deepEqual([await filter.inputValue(), await shown(), await status.isVisible()], ["", replies, false], "Escape empties it");
    await filter.fill("coffee");
    await page.locator(".reply-filter-clear").click();
    assert.deepEqual(await shown(), replies);

    const here = () => page.evaluate(() => Number(globalThis.document.activeElement.closest("article.post-card")?.dataset.postId ?? 0));
    const press = async (key, where, why) => {
      await page.keyboard.press(key);
      assert.equal(await here(), where, why);
    };
    await card(me, replies[1]).locator(".copy-link-wrap button, .reaction-button").first().focus();
    await press("j", replies[2], "j: the next one");
    await press("k", replies[1], "k: the one before");
    await press("k", replies[0], "and again");
    await press("k", post, "up to the post");
    await press("k", post, "nothing above it");

    // The jumps stay open for a member who opened them.
    const toggle = page.locator(".thread-outline-toggle");
    const isOpen = () => toggle.getAttribute("aria-expanded");
    assert.equal(await isOpen(), "false");
    await toggle.click();
    for (const [name, id] of [["latest-reply-jump", replies[3]], ["my-reply-jump", replies[1]], ["author-reply-jump", replies[0]], ["author-reply-jump", replies[2]], ["first-post-jump", post]]) {
      await page.locator(`.${name}`).click();
      assert.equal(await here(), id, `${name} goes there`);
    }
    assert.equal(await page.locator(".thread-outline-list").count(), 0, "no list of replies for a few");
    await visit();
    assert.equal(await isOpen(), "true", "still open after a reload");
    await toggle.click();

    const later = await putPosts(Array.from({ length: 4 }, (_, index) => ({ by: index ? theirs : mine, under: post, body: `later ${index}` })));
    await visit();
    assert.equal(await isOpen(), "false", "closed stays closed");
    const fresh = page.locator("article.post-new:has(.new-chip)");
    assert.deepEqual(await fresh.evaluateAll((cards) => cards.map(({ dataset }) => Number(dataset.postId))), later, "exactly the ones that came since");
    assert.equal(await page.locator(".catch-up-jump").textContent(), say("catchUp.jump.other", { count: 4 }));
    assert.equal(await page.locator(`.catch-up-divider + article[data-post-id="${later[0]}"]`).count(), 1, "the line is right above the first one");
    await toggle.click();
    assert.equal(await page.locator(".thread-outline-entry").count(), 8, "from eight on, every reply is listed");
    await page.locator(`.thread-outline-entry[data-reply-id="${later[1]}"]`).click();
    assert.equal(await here(), later[1]);
    await visit();
    assert.equal(await fresh.count(), 0, "seen now");

    // A link to one reply lights it up.
    await me.goto("/about");
    await me.goto(`/posts/${post}#reply-${replies[1]}`);
    await page.locator(`article.reply-target[data-post-id="${replies[1]}"]`).waitFor();
    assert.equal(await here(), replies[1]);
    await me.expectClean("the tools above the replies");
  });
});

visiting("a visitor's jumps are closed again next time, and there is nothing to answer with", async (visitor) => {
  const { person: writer, id } = await newMember("quiet");
  await writer.close();
  const [post] = await putPosts([{ by: id, body: `${unique("guests")} read this` }]);
  const replies = await putPosts([1, 2, 3].map((number) => ({ by: id, under: post, body: `number ${number}` })));
  await visitor.goto(`/posts/${post}`);
  await card(visitor, replies[2]).waitFor();
  const toggle = visitor.page.locator(".thread-outline-toggle");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  assert.equal(await visitor.page.locator('.my-reply-jump, [data-action="reply-to"], [data-action="quote"]:not([disabled]), form[data-form="reply"], .bookmark-toggle').count(), 0);
  await visitor.goto(`/posts/${post}`);
  await card(visitor, replies[2]).waitFor();
  assert.equal(await toggle.getAttribute("aria-expanded"), "false", "not kept on a shared computer");
  await eventually("nothing of it is stored", () => visitor.page.evaluate(() => !Object.keys(localStorage).some((key) => key.startsWith("forum-thread-outline"))));
  await visitor.expectClean("a visitor on a post");
});
