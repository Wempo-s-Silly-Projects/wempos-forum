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

// A thread's own page: the numbers above it, its jumps and its filter, what's
// new since last time, answers to answers, and older ones on request.
/* global document, innerHeight */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { asks, newMember, putPosts } from "./deep-read-kit.js";
import { focusIsOn } from "./deep-page1-kit.js";
import { card, eventually, saves } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const MINUTE = 60;
const activeCard = (page) => page.evaluate(() => Number(document.activeElement?.closest("article")?.dataset.postId ?? 0));
const inView = (locator) => locator.evaluate((node) => {
  const { top, bottom } = node.getBoundingClientRect();
  return bottom > 0 && top < innerHeight;
});

test("above the replies: who's talking, the reply people liked, and jumps to the newest, your own and the author's", async () => {
  const [me, writer, other] = [await newMember("jumper"), await newMember("starter"), await newMember("talker")];
  const [thread] = await putPosts([{ by: writer.id, body: "where do you all jump to?", age: 100 * MINUTE }]);
  const by = [other.id, writer.id, me.id, other.id, other.id, writer.id, me.id, other.id];
  const replies = await putPosts(by.map((id, at) => ({ by: id, under: thread, age: (90 - at) * MINUTE, body: `reply number ${at + 1}\n\n${"filler words for height\n".repeat(6)}` })));
  await asks(other.person, "PUT", `/api/posts/${replies[1]}/reaction`, { value: "like" });
  await other.person.close();
  await writer.person.close();
  await me.person.run("page1-jumps", async () => {
    const { page } = me.person;
    await me.person.goto(`/posts/${thread}`);
    await card(me.person, replies[7]).waitFor();
    assert.equal(await page.locator(".thread-glance-fact").textContent(), say("glance.people.other", { count: 3 }));
    assert.equal(await page.locator(".thread-glance-top").count(), 0, "one like makes no top reply");
    assert.deepEqual(await page.locator(".replies-list > article").evaluateAll((all) => all.map((node) => Number(node.dataset.postId))), replies, "replies are oldest first");
    assert.deepEqual(await page.locator(".replies-list > article:has(.role-badge-op)").evaluateAll((all) => all.map((node) => Number(node.dataset.postId))), [replies[1], replies[5]]);

    const toggle = page.locator(".thread-outline-toggle");
    const quick = page.locator(".thread-outline-quick");
    assert.deepEqual([await toggle.getAttribute("aria-expanded"), await quick.isVisible()], ["false", false]);
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    assert.deepEqual(await page.locator(".thread-outline-author").allTextContents(), by.map((id) => ({ [me.id]: me.username, [writer.id]: writer.username, [other.id]: other.username })[id]));
    for (const [name, id] of [["latest-reply-jump", replies[7]], ["my-reply-jump", replies[6]], ["author-reply-jump", replies[1]], ["author-reply-jump", replies[5]], ["author-reply-jump", replies[1]], ["first-post-jump", thread]]) {
      await quick.locator(`.${name}`).click();
      assert.equal(await activeCard(page), id, `${name} went to the wrong post`);
      assert.equal(await inView(card(me.person, id)), true, `${name} left the post off the screen`);
    }
    await page.locator(".thread-outline-entry").nth(3).click();
    assert.deepEqual([await activeCard(page), await page.locator('.thread-outline-entry[aria-current="true"]').count()], [replies[3], 1]);

    await page.keyboard.press("j");
    assert.equal(await activeCard(page), replies[4], "J goes to the next one");
    await page.keyboard.press("k");
    await page.keyboard.press("k");
    assert.equal(await activeCard(page), replies[2], "K goes back");
    await me.person.expectClean("jumping around");
  });
});

test("the reply filter finds words, not what a spoiler hides, and the list of replies stays the way you left it", async () => {
  const me = await newMember("filterer");
  const [thread] = await putPosts([{ by: me.id, body: "which fruit was it?", age: 100 * MINUTE }]);
  const replies = await putPosts(Array.from({ length: 8 }, (_, at) => ({ by: me.id, under: thread, age: (90 - at) * MINUTE, body: `reply number ${at + 1}${at === 4 ? " an unusual pineapple ||with a password||" : ""}` })));
  await me.person.run("page1-filter", async () => {
    const { page } = me.person;
    await me.person.goto(`/posts/${thread}`);
    await card(me.person, replies[7]).waitFor();
    const toggle = page.locator(".thread-outline-toggle");
    await toggle.click();
    const input = page.locator(".reply-filter-input");
    const status = page.locator(".reply-filter-status");
    await input.fill("PINEAPPLE unusual");
    assert.deepEqual([await status.textContent(), await page.locator(".replies-list > article:visible").count()], [say("replyFilter.matches.other", { count: 1, total: 8 }).replace("match", "matches"), 1]);
    assert.equal(await card(me.person, replies[4]).isVisible(), true);
    await input.fill("password");
    assert.equal(await page.locator(".replies-list > article:visible").count(), 0, "the filter finds what a spoiler hides");
    await page.locator(".reply-filter-clear").click();
    assert.deepEqual([await input.inputValue(), await focusIsOn(input), await status.isVisible(), await page.locator(".replies-list > article:visible").count()], ["", true, false, 8]);
    await input.fill("pineapple");
    await input.press("Escape");
    assert.equal(await page.locator(".replies-list > article:visible").count(), 8);

    await page.reload();
    await me.person.settle();
    assert.equal(await toggle.getAttribute("aria-expanded"), "true", "the open list was forgotten");
    await toggle.click();
    await page.reload();
    await me.person.settle();
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    await me.person.expectClean("filtering");
  });
});

test("what came since your last visit is marked, once", async () => {
  const [me, writer] = [await newMember("backagain"), await newMember("newswriter")];
  const [thread] = await putPosts([{ by: me.id, body: "come back later", age: 100 * MINUTE }]);
  const early = await putPosts([1, 2, 3].map((at) => ({ by: writer.id, under: thread, age: (90 - at) * MINUTE, body: `early ${at}` })));
  await me.person.run("page1-new", async () => {
    const { page } = me.person;
    await me.person.goto(`/posts/${thread}`);
    await card(me.person, early[2]).waitFor();
    assert.equal(await page.locator(".new-chip, .catch-up-divider").count(), 0, "a first visit has nothing new");
    const late = await putPosts([1, 2].map((at) => ({ by: writer.id, under: thread, age: (50 - at) * MINUTE, body: `late ${at}` })));
    await me.person.goto("/about");
    await me.person.goto(`/posts/${thread}`);
    await card(me.person, late[1]).waitFor();
    assert.deepEqual(await page.locator("article:has(.new-chip)").evaluateAll((all) => all.map((node) => Number(node.dataset.postId))), late);
    assert.equal(Number(await page.locator(".catch-up-divider + article").getAttribute("data-post-id")), late[0]);
    assert.equal(await page.locator(".catch-up-jump").textContent(), say("catchUp.jump.other", { count: 2 }));
    await me.person.goto("/about");
    await me.person.goto(`/posts/${thread}`);
    await card(me.person, late[1]).waitFor();
    assert.equal(await page.locator(".new-chip").count(), 0, "what you've seen is still new");
    await me.person.expectClean("back again");
  });
  await writer.person.close();
});

test("the reply people liked most is named above, and pressing it shows it", async () => {
  const [me, one, two] = [await newMember("topreader"), await newMember("likera"), await newMember("likerb")];
  const [thread] = await putPosts([{ by: me.id, body: "the best answer wins", age: 100 * MINUTE }]);
  const replies = await putPosts([1, 2, 3].map((at) => ({ by: me.id, under: thread, age: (90 - at) * MINUTE, body: `answer ${at}` })));
  for (const { person } of [one, two]) await asks(person, "PUT", `/api/posts/${replies[1]}/reaction`, { value: "like" });
  await one.person.close();
  await two.person.close();
  await me.person.run("page1-top", async () => {
    await me.person.goto(`/posts/${thread}`);
    const top = me.person.page.locator(".thread-glance-top");
    assert.equal(await top.textContent(), say("glance.topReply.other", { name: me.username, count: 2 }));
    await top.click();
    assert.equal(await activeCard(me.person.page), replies[1]);
    assert.match(await card(me.person, replies[1]).getAttribute("class"), /post-spotlight/);
    await me.person.expectClean("the top reply");
  });
});

test("answers to an answer open and close with the right words, and a small reply box comes and goes", async () => {
  const [me, writer] = [await newMember("nester"), await newMember("nested")];
  const [thread] = await putPosts([{ by: writer.id, body: "a thread that goes deeper", age: 100 * MINUTE }]);
  const [first, second] = await putPosts([1, 2].map((at) => ({ by: me.id, under: thread, age: (90 - at) * MINUTE, body: `level one, ${at}` })));
  const below = await putPosts([1, 2].map((at) => ({ by: writer.id, under: first, age: (80 - at) * MINUTE, body: `level two, ${at}` })));
  await writer.person.close();
  await me.person.run("page1-nested", async () => {
    const { page } = me.person;
    await me.person.goto(`/posts/${thread}`);
    const parent = card(me.person, first);
    const more = parent.locator('[data-action="expand-sub-replies"]');
    const group = page.locator(`[data-sub-replies-for="${first}"]`);
    assert.equal(await card(me.person, second).locator('[data-action="expand-sub-replies"]').count(), 0);
    await more.click();
    await card(me.person, below[1]).waitFor();
    assert.deepEqual([await more.textContent(), await more.getAttribute("aria-expanded"), await group.locator("article").count()], [say("post.hideReplies.other", { count: 2 }), "true", 2]);
    assert.equal(await group.locator(".role-badge-op").count(), 2, "the thread's author isn't marked further down");
    await more.click();
    assert.deepEqual([await more.textContent(), await more.getAttribute("aria-expanded"), await group.isVisible()], [say("post.showReplies.other", { count: 2 }), "false", false]);
    await more.click();
    assert.equal(await group.isVisible(), true);

    const box = page.locator(`[data-reply-composer-for="${second}"]`);
    const answer = card(me.person, second).locator('[data-action="reply-to"]');
    await answer.click();
    await box.waitFor();
    await answer.click();
    await box.waitFor({ state: "detached" });
    await answer.click();
    await box.locator("textarea").fill("level two under the second");
    await saves(me.person, "answering an answer", "POST", new RegExp(`^/api/posts/${second}/replies$`), () => box.locator("button[type=submit]").click());
    await me.person.expectClean("deeper down");
  });
});

test("older replies come above, in their order, until there are none; a reply's address lights that reply up", async () => {
  const [me, writer] = [await newMember("older"), await newMember("oldwriter")];
  const [thread] = await putPosts([{ by: writer.id, body: "a very long talk", age: 1000 * MINUTE }]);
  const replies = await putPosts(Array.from({ length: 210 }, (_, at) => ({ by: me.id, under: thread, age: (900 - at) * MINUTE, body: `talk ${at + 1}` })));
  await writer.person.close();
  await me.person.run("page1-older", async () => {
    const { page } = me.person;
    await me.person.goto(`/posts/${thread}`);
    const shown = () => page.locator(".replies-list > article").evaluateAll((all) => all.map((node) => Number(node.dataset.postId)));
    const older = page.locator('[data-action="load-older-replies"]');
    assert.deepEqual(await shown(), replies.slice(-40), "the newest ones come first of all");
    // Forty more a press. The page never holds more than 120: then the newest ones leave.
    for (const from of [130, 90, 50, 10, 0]) {
      await older.click();
      await eventually("older replies", async () => (await shown())[0] === replies[from]);
      const wanted = replies.slice(from, from + 120).slice(0, Math.min(120, 210 - from));
      assert.deepEqual(await shown(), from === 0 ? replies.slice(0, 120) : wanted, "older replies came in the wrong place, or twice");
    }
    assert.equal(await older.count(), 0);
    assert.equal(await page.locator('[data-action="load-newer-replies"]').count(), 1);

    const wanted = replies.at(-10);
    await me.person.goto(`/posts/${thread}#reply-${wanted}`);
    await page.locator(`#reply-${wanted}.reply-target`).waitFor();
    assert.deepEqual([await activeCard(page), await inView(card(me.person, wanted))], [wanted, true]);
    await page.locator(".reply-target").waitFor({ state: "detached" });
    await me.person.expectClean("older replies");
  });
});

test("a locked thread takes no answers and says why there's no box", async () => {
  const [me, writer] = [await newMember("lockedout"), await newMember("lockwriter")];
  const [thread, open] = await putPosts([{ by: writer.id, body: "this one gets locked", age: 100 * MINUTE }, { by: writer.id, body: "this one has nothing below it", age: 99 * MINUTE }]);
  const [reply] = await putPosts([{ by: writer.id, under: thread, age: 90 * MINUTE, body: "the last word" }]);
  await changeRows(["INSERT INTO thread_locks (post_id, locked_by, locked_at) VALUES (?, ?, 1700000000)", thread, writer.id]);
  await writer.person.close();
  await me.person.run("page1-locked", async () => {
    const { page } = me.person;
    await me.person.goto(`/posts/${thread}`);
    await card(me.person, reply).waitFor();
    assert.equal(await page.locator(".thread-lock-note").textContent(), say("threadLock.note"));
    assert.equal(await page.locator('form[data-form="reply"], [data-action="reply-to"], [data-action="quote"]').count(), 0);
    await me.person.goto(`/posts/${open}`);
    assert.equal(await page.locator("main .empty-state").first().textContent(), say("post.noReplies"));
    assert.equal(await page.locator('form[data-form="reply"]').count(), 1);
    assert.equal(await page.locator(".thread-tools, .thread-lock-note, .slow-mode-note").count(), 0);
    await me.person.expectClean("a post with nothing below it");
  });
});
