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

// A post card, looked at piece by piece: who wrote it, its numbers, its
// buttons, its menu, its poll and its little replies.
/* global document, getComputedStyle */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { newMember } from "./deep-read-kit.js";
import { aPost, answerOf, canBeReached, focusIsOn, onAPage, showCard, styleOf } from "./deep-page1-kit.js";
import { card, eventually, freshMember, postAs, replyAs } from "./kit.js";

after(closeBrowser);

const texts = (locator) => locator.allTextContents();
const LOOKER = { id: 5, username: "the_looker", role: "member" };

test("the name on a post: chips for you, new members, staff and robots, the owner's crown, and an account that's gone", async () => {
  await onAPage("page1-names", async (page) => {
    const drawn = page.locator("article.post-card");
    const chipsOf = async (author, viewer = LOOKER) => {
      await showCard(page, aPost({ author }), { viewer });
      return [await texts(drawn.locator(".role-badge")), await drawn.locator(".avatar-crowned").count()];
    };
    const member = { id: 71, username: "drawn_author", role: "member" };
    assert.deepEqual(await chipsOf(member), [[], 0]);
    assert.deepEqual(await chipsOf({ ...member, isNew: false }), [[], 0]);
    assert.deepEqual(await chipsOf({ ...member, isNew: true }), [[say("render.newMember")], 0]);
    assert.deepEqual(await chipsOf({ ...member, id: LOOKER.id }), [[say("render.you")], 0]);
    assert.deepEqual(await chipsOf({ ...member, role: "admin" }), [[say("render.roleAdmin")], 0]);
    assert.deepEqual(await chipsOf({ ...member, role: "owner" }), [[say("render.roleOwner")], 1]);
    assert.deepEqual(await chipsOf({ ...member, username: "WempoGPT" }), [[say("render.roleAi")], 0]);
    assert.deepEqual(await chipsOf({ ...member, id: LOOKER.id }, null), [[], 0], "a guest is nobody's you");
    assert.equal(await drawn.locator(".author-name").getAttribute("href"), "/users/drawn_author");

    await showCard(page, aPost({ author: null }), { viewer: LOOKER });
    assert.equal(await drawn.locator(".author-name").textContent(), say("render.removedAccount"));
    assert.equal(await drawn.locator("a.author-name").count(), 0);
  });
});

test("a card's numbers, marks and buttons are the ones that belong to it", async () => {
  await onAPage("page1-card", async (page) => {
    const drawn = page.locator("article.post-card");
    const action = (name) => drawn.locator(`[data-action="${name}"]`);
    const reply = (at) => ({ authorUsername: `helper_${at}`, snippet: `answer ${at} ||psst||`, createdAt: "2026-01-02T03:04:05.000Z", avatarUrl: null });
    await showCard(page, aPost({
      likeCount: 3, dislikeCount: 2, replyCount: 4, viewCount: 12, viewerReaction: "like", viewerBookmarked: true, subscribed: false, viewerMuted: true,
      editedAt: "2026-01-03T00:00:00.000Z", pinnedAt: "2026-01-03T00:00:00.000Z", locked: true, latestReplies: [1, 2, 3, 4].map(reply),
    }), { viewer: LOOKER });
    const [like, dislike] = [drawn.locator('[data-value="like"]'), drawn.locator('[data-value="dislike"]')];
    assert.deepEqual([await like.textContent(), await like.getAttribute("aria-label"), await like.getAttribute("aria-pressed"), await like.isDisabled()],
      ["3", `${say("render.like")} (3)`, "true", false]);
    assert.deepEqual([await dislike.textContent(), await dislike.getAttribute("aria-pressed")], ["2", "false"]);
    assert.match(await drawn.locator(".view-count").textContent(), /12$/);
    assert.match(await drawn.locator(".reply-count").textContent(), /4$/);
    assert.equal(await drawn.locator(".post-edited").textContent(), say("render.edited"));
    assert.equal(await drawn.locator(".post-pinned, .post-locked").count(), 2);
    assert.deepEqual(await texts(drawn.locator(".preview-author")), ["helper_1", "helper_2", "helper_3"], "three replies are shown, the first three");
    assert.doesNotMatch(await drawn.locator(".preview-replies").textContent(), /psst/, "a preview tells what a spoiler hides");
    assert.deepEqual(await drawn.locator(".bookmark-toggle, .subscribe-toggle, .thread-mute-toggle").evaluateAll((all) => all.map((node) => [node.ariaLabel || node.textContent, node.ariaChecked])),
      [[say("render.unsavePost"), "true"], [say("render.subscribe"), "false"], [say("render.unmuteThread"), "true"]]);
    assert.equal(await action("reply-to").count() + await action("quote").count() + await action("edit-post").count() + await action("thread-pin").count(), 0);

    await showCard(page, aPost({ likeCount: 0, viewCount: 0 }), {});
    assert.deepEqual([await like.textContent(), await like.isDisabled(), await drawn.locator(".reply-count").count()], ["0", true, 0]);
    assert.equal(await drawn.locator(".bookmark-toggle, [data-action='report'], .post-edited, .preview-replies").count(), 0, "a guest is offered what only a member can do");

    const parent = { id: 900, body: "the first ||secret|| one" };
    await showCard(page, aPost({ parent, publicLevel: 1, subReplyCount: 2 }), { viewer: LOOKER, threadId: 900 });
    assert.equal(await drawn.getAttribute("id"), "reply-901");
    assert.equal(await drawn.locator(".parent-context").getAttribute("href"), "/posts/900");
    assert.doesNotMatch(await drawn.locator(".parent-context").textContent(), /secret/);
    assert.deepEqual([await action("reply-to").count(), await action("quote").isDisabled(), await action("expand-sub-replies").textContent()], [1, false, say("render.showReplies.other", { count: 2 })]);
    await showCard(page, aPost({ parent, publicLevel: 2 }), { viewer: LOOKER });
    assert.equal(await action("reply-to").count(), 0, "a reply to a reply takes no third one below it");

    await showCard(page, aPost({ author: { id: 5, username: "the_looker", role: "member" }, board: "suggestions", suggestionStatus: "declined" }), { viewer: LOOKER });
    assert.deepEqual([await action("edit-post").count(), await action("delete-post").getAttribute("data-delete-scope"), await action("report").count()], [1, "thread", 1]);
    assert.equal(await drawn.locator(".suggestion-badge").textContent(), say("render.declined"));
    await showCard(page, aPost({ board: "suggestions", pinnedAt: "2026-01-03T00:00:00.000Z" }), { viewer: { id: 1, username: "staff_person", role: "admin" } });
    assert.deepEqual([await action("thread-unpin").count(), await action("thread-lock").count(), await action("suggestion-status").count()], [1, 1, 2]);
  });
});

test("numbers warm up at the steps the owner chose", async () => {
  await onAPage("page1-heat", async (page) => {
    const drawn = page.locator("article.post-card");
    const heat = async (viewCount) => {
      await showCard(page, aPost({ viewCount }), {}, { topic_views_heat_low: 10, topic_views_heat_medium: 20, topic_views_heat_high: 30 });
      return /heat-\w+/.exec(await drawn.locator(".view-count").getAttribute("class"))?.[0] ?? null;
    };
    assert.deepEqual([await heat(9), await heat(10), await heat(20), await heat(30)], [null, "heat-low", "heat-medium", "heat-high"]);
  });
});

test("the ... menu: one open at a time, in front of the page, names next to the icons, and it goes when you do", async () => {
  const { person: me } = await freshMember("menus");
  await me.run("page1-menu", async () => {
    const page = me.page;
    const first = await postAs(me, "a post with a menu");
    const reply = await replyAs(me, first, "and a reply with one");
    await me.goto(`/posts/${first}`);
    const [top, below] = [card(me, first), card(me, reply)];
    await top.waitFor();
    await below.waitFor();
    const [menuOf, toggleOf] = [(from) => from.locator(".post-more-menu").first(), (from) => from.locator(".post-more-toggle").first()];
    const replies = [below];
    if (await toggleOf(top).count()) replies.unshift(top);
    await toggleOf(below).click();
    await menuOf(below).waitFor();
    const items = menuOf(below).locator("button[role^='menuitem']");
    assert.equal(await focusIsOn(items.first()), true, "opening the menu doesn't go into it");
    await eventually("something lies over the menu", () => canBeReached(items.last()));
    assert.notEqual(await items.first().evaluate((node) => getComputedStyle(node, "::after").content), "none", "an icon in the menu has no name beside it");
    await page.keyboard.press("ArrowUp");
    assert.equal(await focusIsOn(items.last()), true, "up from the first one goes to the last");
    await page.keyboard.press("ArrowDown");
    assert.equal(await focusIsOn(items.first()), true);
    await page.keyboard.press("End");
    await page.keyboard.press("Home");
    assert.equal(await focusIsOn(items.first()), true);
    await page.keyboard.press("Escape");
    await menuOf(below).waitFor({ state: "hidden" });
    assert.deepEqual([await focusIsOn(toggleOf(below)), await toggleOf(below).getAttribute("aria-expanded")], [true, "false"]);
    await page.keyboard.press("ArrowUp");
    assert.equal(await focusIsOn(items.last()), true, "up on the closed menu opens it at the end");
    await page.locator("h1, h2").first().click();
    await menuOf(below).waitFor({ state: "hidden" });
    await me.expectClean("menus closed");
  });
});

test("two menus never stand open together", async () => {
  await onAPage("page1-two-menus", async (page) => {
    await showCard(page, aPost(), { viewer: LOOKER });
    await page.evaluate(async (post) => {
      const { postCard } = await import("/js/read/post-card.js");
      document.querySelector("main").append(postCard(post, { viewer: { id: 5, username: "the_looker", role: "member" } }));
    }, aPost({ id: 902 }));
    const toggles = page.locator(".post-more-toggle");
    await toggles.nth(0).click();
    await toggles.nth(1).evaluate((node) => { node.focus(); });
    await page.keyboard.press("ArrowDown");
    assert.deepEqual(await toggles.evaluateAll((all) => all.map((node) => node.getAttribute("aria-expanded"))), ["false", "true"]);
    assert.equal(await styleOf(page.locator(".post-more-menu").nth(0), "display"), "none");
  });
});

test("a link that couldn't be copied says so, and a reply's link leads to the reply", async () => {
  const { person: me } = await newMember("copylink");
  await me.run("page1-copy", async () => {
    const page = me.page;
    const thread = await postAs(me, "a thread whose links get copied");
    const reply = await replyAs(me, thread, "the reply somebody points at");
    await me.goto(`/posts/${thread}`);
    const below = card(me, reply);
    await below.waitFor();
    await page.evaluate(() => { navigator.clipboard.writeText = (text) => { globalThis.copied = text; return Promise.resolve(); }; });
    const copy = async () => {
      await below.locator(".post-more-toggle").click();
      await below.locator(".copy-link").click();
    };
    await copy();
    await below.locator(".copy-link-status", { hasText: say("render.linkCopied") }).waitFor();
    assert.equal(await page.evaluate(() => globalThis.copied), `${new URL(page.url()).origin}/posts/${thread}#reply-${reply}`);
    await below.locator(".copy-link-status", { hasText: say("render.linkCopied") }).waitFor({ state: "hidden" });
    await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("no")); document.execCommand = () => false; });
    await copy();
    await below.locator(".copy-link-status", { hasText: say("render.copyLinkFailed") }).waitFor();
    await me.expectClean("a link that wasn't copied");
  });
});

test("a poll: shares, your own vote, when it closes, and who may run it", async () => {
  await onAPage("page1-poll", async (page) => {
    const drawn = page.locator("article.post-card");
    const poll = (more = {}) => ({
      question: "which one?", options: [{ id: 1, label: "tea", count: 2 }, { id: 2, label: "coffee", count: 1 }], totalVotes: 3, viewerOption: 2, closed: false, canManage: false, closesAt: null, ...more,
    });
    await showCard(page, aPost({ poll: poll() }), { viewer: LOOKER });
    assert.deepEqual(await texts(drawn.locator(".poll-percent")), ["67%", "33%"]);
    assert.deepEqual(await drawn.locator(".poll-bar-fill").evaluateAll((all) => all.map((node) => node.style.width)), ["67%", "33%"]);
    assert.deepEqual(await texts(drawn.locator(".poll-count")), ["2", "1"]);
    assert.deepEqual(await texts(drawn.locator(".poll-row-yours .poll-label, .poll-row-yours .poll-yours")), ["coffee", say("polls.yourVote")]);
    assert.deepEqual(await drawn.locator(".poll-vote").evaluateAll((all) => all.map((node) => node.ariaPressed)), ["false", "true"]);
    assert.equal(await drawn.locator('[data-action="poll-unvote"]').count(), 1);
    assert.equal(await drawn.locator(".poll-manage, .poll-deadline, .poll-closes").count(), 0);

    await showCard(page, aPost({ poll: poll({ viewerOption: null, canManage: true }) }), { viewer: LOOKER });
    assert.deepEqual([await drawn.locator('[data-action="poll-close"]').getAttribute("data-closed"), await drawn.locator('[data-action="poll-close"]').textContent()], ["true", say("polls.close")]);
    assert.equal(await drawn.locator('[data-action="poll-unvote"], .poll-row-yours').count(), 0);
    await showCard(page, aPost({ poll: poll({ closed: true, canManage: true }) }), { viewer: LOOKER });
    assert.deepEqual([await drawn.locator('[data-action="poll-close"]').getAttribute("data-closed"), await drawn.locator(".poll-vote, .poll-deadline, [data-action='poll-unvote']").count()], ["false", 0]);
    assert.equal(await drawn.locator(".poll-closed").textContent(), say("polls.closed"));
    await showCard(page, aPost({ poll: poll({ totalVotes: 0, options: [{ id: 1, label: "tea", count: 0 }] }) }), {});
    assert.deepEqual([await texts(drawn.locator(".poll-percent")), await drawn.locator(".poll-vote").count()], [["0%"], 0]);

    const now = Date.parse("2026-05-01T12:00:00Z");
    const closes = (seconds) => answerOf(page, "/js/read/poll-block.js", "closesIn", new Date(now + seconds * 1000).toISOString(), { now, locale: "en-US" });
    assert.deepEqual([await closes(3 * 3600), await closes(2 * 86_400), await closes(90), await closes(20), await closes(-5)], ["in 3 hours", "in 2 days", "in 2 minutes", "in 1 minute", ""]);
  });
});

test("how long ago: every step has its own words", async () => {
  await onAPage("page1-ago", async (page) => {
    const now = Date.parse("2026-05-20T12:00:00Z");
    const ago = (name, seconds) => answerOf(page, "/js/core/time.js", name, new Date(now - seconds * 1000).toISOString(), { now, locale: "en-US" });
    const [minute, hour, day] = [60, 3600, 86_400];
    for (const [seconds, long, short] of [[20, "now", "now"], [-300, "now", "now"], [5 * minute, "5 minutes ago", "5m ago"], [59 * minute, "59 minutes ago", "59m ago"],
      [2 * hour, "2 hours ago", "2h ago"], [day, "yesterday", "yesterday"], [3 * day, "3 days ago", "3d ago"], [10 * day, "May 10, 2026", "last wk."], [21 * day, "Apr 29, 2026", "3w ago"]]) {
      assert.equal(await ago("timeAgo", seconds), long, `${seconds} s, in full`);
      assert.equal(await ago("shortTimeAgo", seconds), short, `${seconds} s, short`);
    }
    const duration = (minutes) => answerOf(page, "/js/core/time.js", "durationText", minutes * 60_000, "en-US");
    assert.deepEqual([await duration(3 * 1440 + 134), await duration(130), await duration(5), await duration(0)], ["3d 2h 14m", "2h 10m", "5m", "0m"]);
    const slow = (seconds) => answerOf(page, "/js/core/time.js", "slowTime", seconds, "en-US");
    assert.deepEqual([await slow(30), await slow(60), await slow(90), await slow(900)], ["30 seconds", "1 minute", "90 seconds", "15 minutes"]);
  });
});
