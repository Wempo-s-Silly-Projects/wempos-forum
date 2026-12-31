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

// Members among each other, drawn on their own with the forum's answers played:
// following and blocking, a whole profile, the wall, the small card under a
// name, notifications, what a mod decided, and the front page's extra cards.
/* global document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { focusIsOn, showCard, aPost, switchOn } from "./deep-page1-kit.js";
import { draw, drawPage, fills, isRefused, isSaid, lastSent, lists, onAPlayedPage, press, pretendUser, says, sentOf, textsOf } from "./deep-page2-kit.js";
import { eventually } from "./kit.js";

after(closeBrowser);

const main = (page) => page.locator("#main-content");
const ME = { id: 9, username: "near_one", role: "member" };
const WHEN = "2026-04-05T12:00:00.000Z";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const goesAway = (locator, what) => eventually(what, async () => await locator.count() === 0);

test("following and blocking: the button says what the forum answers, and lists say why they're empty", async () => {
  let follows = false;
  let fails = false;
  const address = "/api/users/far%20one/follow";
  await onAPlayedPage("page2-follow", ({ method, path }) => {
    if (fails) return [500, {}];
    if (path === address) { if (method !== "GET") follows = method === "POST"; return { following: follows }; }
    if (path === "/api/me/following") return { following: [{ username: "far one" }] };
    if (path === "/api/me/blocks") return { blocks: [{ id: 5, username: "loud_one", ownDirection: true }, { id: 6, username: "shy_one", ownDirection: false }] };
    return path.endsWith("/block") ? {} : undefined;
  }, async (page, asked) => {
    await draw(page, "members/people", "followButton", "far one");
    const button = main(page).locator(".follow-toggle");
    const state = async () => `${await button.getAttribute("aria-pressed")} ${await button.textContent()} ${await button.isEnabled()}`;
    await eventually("not followed", async () => await state() === `false ${say("follow.follow")} true`);
    for (const [now, words, method, said] of [[true, "follow.following", "POST", "follow.followed"], [false, "follow.follow", "DELETE", "follow.unfollowed"]]) {
      await button.click();
      await isSaid(page, say(said, { username: "far one" }));
      await eventually("the answer", async () => await state() === `${now} ${say(words)} true`);
      assert.equal(lastSent(asked)[0], `${method} ${address}`);
    }
    await draw(page, "members/people", "followingPanel");
    const follow = main(page).locator(".following-panel");
    await says(follow.locator(".following-name"), "@far one");
    assert.equal(await follow.locator("a").getAttribute("href"), "/users/far%20one");
    await press(follow, say("follow.unfollow"));
    await isSaid(page, say("follow.unfollowed", { username: "far one" }));

    await page.evaluate(async () => {
      globalThis.blocked = [];
      (await import("/js/core/bus.js")).on("blocked", (id) => globalThis.blocked.push(id));
    });
    await draw(page, "members/people", "blocksPanel");
    const rows = main(page).locator(".blocked-row");
    await lists(rows.locator(".blocked-name"), ["@loud_one", "@shy_one"], "the blocks");
    assert.equal(await rows.nth(1).locator("button").count(), 0, "somebody else's block can't be taken off");
    await says(rows.nth(1).locator(".muted"), say("blocks.blockedByThem"));
    await rows.nth(0).locator("button").click();
    const question = page.locator("#confirm-dialog[open]");
    await says(question.locator("#confirm-title"), say("blocks.unblockTitle", { username: "loud_one" }));
    await question.locator("#confirm-delete").click();
    await isSaid(page, say("blocks.unblocked", { username: "loud_one" }));
    assert.equal(lastSent(asked)[0], "DELETE /api/users/5/block");

    await page.evaluate(() => {
      const button = Object.assign(document.createElement("button"), { textContent: "block" });
      Object.assign(button.dataset, { action: "block-user", profileId: "7", username: "rude_one" });
      document.querySelector("#main-content").replaceChildren(button);
    });
    await press(main(page), "block");
    await says(question.locator("#confirm-title"), say("profile.blockTitle", { name: "rude_one" }));
    await question.locator("#confirm-block").click();
    await isSaid(page, say("profile.blocked", { name: "rude_one" }));
    assert.equal(lastSent(asked)[0], "POST /api/users/7/block");
    assert.deepEqual(await page.evaluate(() => globalThis.blocked), [7], "the rest of the page hears of it");

    fails = true;
    for (const [name, key] of [["followingPanel", "follow.loadError"], ["blocksPanel", "blocks.loadError"]]) {
      await draw(page, "members/people", name);
      await says(main(page).locator(".empty-state"), say(key));
    }
    await draw(page, "members/people", "followButton", "far one");
    await goesAway(button, "no button without an answer");
  });
});

const aProfile = (more = {}) => ({ id: 20, username: "far_one", role: "member", joinedAt: "2024-02-03T12:00:00Z", postsCount: 15, repliesCount: 5, ...more });

test("a profile: badges, status, pins, the ban line, links and what a guest, a member and the owner may do", async () => {
  let profile = aProfile();
  let hasSummary = true;
  const threads = [{ id: 31, body: "||hush|| a first post", createdAt: WHEN }, { id: 32, body: " ", createdAt: WHEN }, { id: 33, body: "long ".repeat(40), createdAt: WHEN }];
  await onAPlayedPage("page2-profile", ({ method, path }) => {
    if (path === "/api/users/far_one") return profile;
    if (path === "/api/users/20/threads") return { threads };
    if (path === "/api/users/20/wall") return { wall: [] };
    if (path === "/api/users/far_one/follow") return { following: false };
    if (path.startsWith("/api/user-summary/")) {
      return { available: hasSummary, stats: { posts: 3, replies: 2, likesGiven: 1 }, topPosts: [{ id: 41, rootId: 41, body: "top post", createdAt: WHEN, likes: 4 }], topReplies: [{ id: 43, rootId: 41, body: "top reply", createdAt: WHEN }], topBoards: [{ board: "general", count: 6 }] };
    }
    return path === "/api/me/profile-pin" && method !== "GET" ? {} : undefined;
  }, async (page, asked) => {
    const show = (more, user = null) => {
      profile = aProfile(more);
      return drawPage(page, "members/profile", "profile", { user, route: { username: "far_one" } });
    };
    const own = { ...ME, id: 20, username: "far_one" };
    await switchOn(page, "user-summary");
    for (const [more, title, words] of [[{ unavailable: true }, say("profile.unavailableTitle"), say("profile.unavailableBody")], [{ hidden: true }, "far_one", say("profile.hiddenBody")]]) {
      await show(more);
      await says(main(page).locator("h1"), title);
      await says(main(page).locator(".empty-state"), words);
    }
    await show({ status: { emoji: "🐟", text: "swimming" }, pronouns: "they/them", earlyV2: true, flair: "fish", role: "admin", bannerColor: "#336699", bio: "about a fish", customCss: "x" });
    const top = main(page).locator(".profile-heading");
    await says(top.locator("h1"), "far_onethey/them");
    await lists(top.locator(".profile-flair-row > *"), [say("profile.roleAdmin"), say("render.earlyV2"), "fish", say("profile.badgeStandard")], "what stands under the name");
    await lists(top.locator(".profile-status span"), ["🐟", "swimming"], "the status");
    assert.equal(await main(page).locator(".profile-banner").evaluate((node) => node.hidden), false, "a colour alone is a banner too");
    assert.equal(await main(page).evaluate((node) => node.style.getPropertyValue("--banner-color")), "#336699");
    await says(main(page).locator(".profile-bio"), "about a fish");
    await says(top.locator(".profile-joined"), say("profile.joined", { date: "February 3, 2024" }));
    assert.equal(await top.locator(".profile-next-badge, form, [data-action]").count(), 0, "a guest gets no buttons");
    const sheet = page.locator('link[href="/api/users/20/profile.css"]');
    assert.equal(await sheet.count(), 1);

    await show({ banned: true, banReason: "ads", pinnedThread: threads[0] });
    assert.equal(await sheet.count(), 0, "their own look goes when you leave");
    assert.equal(await main(page).locator(".profile-banner").evaluate((node) => node.hidden), true);
    await lists(top.locator(".profile-flair-row > *"), [say("profile.badgeStandard")], "twenty posts and replies");
    await says(main(page).locator(".profile-banned-banner"), `${say("profile.banned")} ${say("profile.banReason", { reason: "ads" })}`);
    const summary = main(page).locator(".user-summary");
    await lists(summary.locator("dt"), ["posts", "replies", "likesGiven"].map((name) => say(`userSummary.${name}`)), "without a number the forum keeps");
    assert.deepEqual(await summary.locator("a").evaluateAll((all) => all.map((one) => one.getAttribute("href"))), ["/posts/41", "/posts/41#reply-43", "/c/general"]);
    await says(summary.locator(".user-summary-likes"), say("userSummary.likeCount", { count: 4 }));
    const recent = main(page).locator(".recent-thread");
    await lists(recent.locator("a"), ["▒▒▒ a first post", say("profile.threadUntitled"), `${"long ".repeat(24)}…`], "the last posts");
    await says(main(page).locator(".profile-wall .empty-state"), say("wall.emptyGuest"));

    await show({ postsCount: 19, repliesCount: 0, pinnedThread: threads[0] }, { ...own, avatarStatus: "pending" });
    await says(top.locator(".profile-next-badge span"), say("profile.nextBadge", { badge: say("profile.badgeStandard"), done: 19, goal: 20 }));
    assert.deepEqual(await top.locator(".profile-next-badge-bar").evaluate((bar) => [bar.value, bar.max]), [19, 20], "the bar is nearly full");
    await says(top.locator(".avatar-pending-badge"), say("profile.avatarAwaitingReview"));
    await says(main(page).locator(".profile-wall .empty-state"), say("wall.emptyViewer"));
    await eventually("the pinned one can't be pinned twice", async () => await recent.count() === 3 && await recent.locator("[data-action=profile-pin]").count() === 2);
    await recent.nth(1).locator("[data-action=profile-pin]").click();
    await eventually("pinned", () => lastSent(asked)?.[0] === "PUT /api/me/profile-pin");
    assert.deepEqual(lastSent(asked)[1], { postId: 32 });
    await show({ postsCount: 20, repliesCount: 0, pinnedThread: threads[0] }, own);
    await says(top.locator(".profile-next-badge span"), say("profile.nextBadge", { badge: say("profile.badgeBig"), done: 20, goal: 100 }));
    assert.equal(await top.locator(".avatar-pending-badge").count(), 0);
    await main(page).locator(".pinned-thread-unpin").click();
    await eventually("not pinned any more", () => lastSent(asked)[0] === "DELETE /api/me/profile-pin");
    threads.length = 0;
    hasSummary = false;
    await show({ postsCount: 10_000 }, own);
    await says(main(page).locator(".recent-threads .empty-state"), say("profile.threadsEmpty"));
    await eventually("no numbers to show, only the place for the year's look back", async () =>
      await main(page).locator(".user-summary, .user-summary-slot:not(:empty)").count() === 0 && await main(page).locator(".user-summary-slot").count() === 1);
    await says(top.locator(".profile-next-badge"), say("profile.topBadge"));

    await show({}, ME);
    assert.deepEqual(await top.locator("[data-action]").evaluateAll((all) => all.map(({ dataset }) => dataset.action)), ["block-user", "toggle-follow", "report-profile"]);
    assert.equal(await top.locator("form").count(), 0);
    const forms = () => top.locator("form").evaluateAll((all) => all.map(({ dataset }) => dataset.form));
    const OWNER = { id: 1, username: "wempo_owner", role: "owner" };
    await show({ ageHold: true }, OWNER);
    assert.deepEqual(await forms(), ["admin-age-hold", "admin-promote", "admin-erase"]);
    assert.deepEqual(await top.locator("#profile-age-hold-group option").evaluateAll((all) => all.map(({ value, text }) => [value, value ? text : ""])),
      [["", ""], ["13-15", "13-15"], ["16-17", "16-17"], ["18+", "18+"]], "what you pick is what is sent");
    await show({ role: "admin" }, OWNER);
    assert.deepEqual(await forms(), ["admin-demote", "admin-erase"]);
    await show({ role: "owner" }, OWNER);
    assert.deepEqual(await forms(), [], "an owner can't be taken down here");
    for (const [style, kind] of [["dots", "profile-header-dots"], ["wavy", null]]) {
      await show({ profileHeader: style });
      assert.equal(await top.evaluate((node) => [...node.classList].find((name) => /^profile-header-(?!pattern)/.test(name)) ?? null), kind);
    }
    assert.deepEqual(await page.evaluate(async () => {
      const { isCakeday } = await import("/js/members/profile-top.js");
      return [["2024-02-29", "2026-03-01"], ["2024-02-29", "2026-02-28"], ["2026-03-01", "2026-03-01"], ["2025-03-01", "2026-03-01"], [undefined, "2026-03-01"]].map(([joined, now]) => isCakeday(joined, new Date(`${now}T12:00:00Z`)));
    }), [true, false, false, true, false]);
  });
});

test("the wall and the links elsewhere: who may pin, who may answer, and which handles are links", async () => {
  const note = (id, author, more = {}) => ({ id, author, body: `note ${id}`, createdAt: WHEN, pinnedAt: null, ...more });
  let wall = [note(1, { id: 1, username: "wempo_owner", role: "owner" }, { pinnedAt: WHEN }), note(2, { id: 9, username: "near_one", role: "member" })];
  await onAPlayedPage("page2-wall", ({ method, path }) => {
    if (path === "/api/users/20/wall") return method === "GET" ? { wall } : {};
    return path.startsWith("/api/wall/") ? {} : undefined;
  }, async (page, asked) => {
    const show = (viewer) => draw(page, "members/wall", "wallPanel", { id: 20 }, viewer);
    const notes = main(page).locator(".wall-post");
    const box = main(page).locator("#\\32 0-wall-body");
    await show(ME);
    await lists(notes.locator(".wall-post-author"), ["wempo_owner", "near_one"], "who wrote");
    assert.deepEqual(await textsOf(notes.locator(".role-badge, .post-pinned")), [say("wall.roleOwner"), say("wall.pinned")]);
    assert.deepEqual([await notes.nth(0).locator("button").count(), await notes.nth(1).locator("button").count()], [1, 0], "an answer for somebody else, no pins");
    await box.fill("hello there");
    for (let turn = 0; turn < 2; turn += 1) {
      await notes.nth(0).locator(".wall-reply").click();
      assert.equal(await box.inputValue(), "@wempo_owner hello there", "the name comes once");
      assert.ok(await focusIsOn(box));
    }
    await press(main(page), say("wall.postButton"));
    await isSaid(page, say("wall.posted"));
    assert.deepEqual(lastSent(asked), ["POST /api/users/20/wall", { body: "@wempo_owner hello there" }]);
    for (const [index, method, said] of [[0, "DELETE", "wall.unpinnedMsg"], [1, "POST", "wall.pinnedMsg"]]) {
      await show({ id: 20, username: "far_one" });
      await notes.nth(1).waitFor();
      assert.deepEqual(await notes.locator("[data-wall-post-id]").evaluateAll((all) => all.map((one) => one.getAttribute("aria-label"))), [say("wall.unpinAria"), say("wall.pinAria")]);
      await notes.nth(index).locator("[data-wall-post-id]").click();
      await isSaid(page, say(said));
      assert.equal(lastSent(asked)[0], `${method} /api/wall/${index + 1}/pin`);
    }
    wall = [];
    for (const [viewer, words] of [[ME, "wall.emptyViewer"], [null, "wall.emptyGuest"]]) {
      await show(viewer);
      await says(main(page).locator(".wall-list"), say(words));
    }
    assert.equal(await main(page).locator("form").count(), 0, "a guest can't write");

    const socials = { github: "octo-fish", discord: "fish#1", x: "not a handle!", cashapp: "fishy" };
    await draw(page, "members/socials", "socialsBox", { role: "member", socials, polytoriaUsername: "blocky" }, true);
    const list = main(page).locator(".socials-details");
    assert.equal(await list.evaluate((node) => node.open), true, "open on your own profile");
    await says(list.locator("summary"), say("profileEditor.links.other", { count: 5 }));
    assert.deepEqual(await list.locator(".social-handle").evaluateAll((all) => all.map((one) => [one.textContent, one.getAttribute("href")])), [
      ["not a handle!", null], ["octo-fish", "https://github.com/octo-fish"], ["fish#1", null], ["fishy", "https://cash.app/$fishy"], ["blocky", "https://polytoria.com/u/blocky"],
    ]);
    await draw(page, "members/socials", "socialsBox", { role: "member", isNew: true, socials }, false);
    assert.equal(await list.evaluate((node) => node.open), false);
    assert.equal(await list.locator("a").count(), 0, "a new member's handles are only text");
    assert.deepEqual(await page.evaluate(async () => { const { cleanHandle } = await import("/js/members/socials.js"); return [cleanHandle("cashapp", " $fishy "), cleanHandle("github", " $fishy ")]; }), ["fishy", "$fishy"]);
  });
});

test("the small card under a name: opened, closed in every way, private and gone", async () => {
  const people = {
    drawn_author: { username: "drawn_author", role: "admin", bio: "draws", joinedAt: "2024-02-03T12:00:00Z", postCount: 2 },
    secret_one: { username: "secret_one", minimal: true, reason: "private" }, gone_one: { username: "gone_one", minimal: true, reason: "banned" },
  };
  await onAPlayedPage("page2-card", ({ path }) => {
    const name = /^\/api\/user-card\/(\w+)$/.exec(path)?.[1];
    return name && (people[name] ?? [500, {}]);
  }, async (page, asked) => {
    await switchOn(page, "user-card");
    const show = (username) => showCard(page, aPost({ author: { id: 71, username, role: "member" } }));
    const card = page.locator(".user-card");
    const name = main(page).locator(".post-author .author-name");
    await show("drawn_author");
    await name.click();
    await says(card.locator(".user-card-name"), "@drawn_author");
    await lists(card.locator(".user-card-facts span"), [say("profile.joined", { date: "February 3, 2024" }), say("userCard.posts.other", { count: 2 })], "facts");
    await says(card.locator(".user-card-bio"), "draws");
    await says(card.locator(".role-badge"), say("render.roleAdmin"));
    await name.click();
    await goesAway(card, "the same name again closes it");
    assert.ok(await focusIsOn(name));
    await name.click();
    await card.locator(".user-card-close").waitFor();
    await page.keyboard.press("Escape");
    await goesAway(card, "Escape");
    assert.ok(await focusIsOn(name));
    await name.click();
    await card.locator(".user-card-close").click();
    await goesAway(card, "its own button");
    await name.click();
    await card.locator(".user-card-bio").click();
    assert.equal(await card.count(), 1, "a click inside leaves it");
    await main(page).locator(".post-body").click();
    await goesAway(card, "a click beside it");
    assert.equal(asked.filter(({ path }) => path.startsWith("/api/user-card")).length, 1, "asked once in a minute");
    for (const [who, words] of [["secret_one", "userCard.private"], ["gone_one", "userCard.unavailable"]]) {
      await show(who);
      await name.click();
      await says(card.locator(".user-card-note"), say(words));
      assert.equal(await card.locator(".user-card-facts, .role-badge, .user-card-actions").count(), 0);
      await page.keyboard.press("Escape");
    }
    await show("broken_one");
    await name.click();
    await says(card.locator(".user-card-status"), say("userCard.error"));
    people.broken_one = { ...people.drawn_author, username: "broken_one" };
    await page.keyboard.press("Escape");
    await name.click();
    await says(card.locator(".user-card-name"), "@broken_one", "a mistake isn't kept");
    await page.keyboard.press("Escape");
    people.drawn_author = { username: "drawn_author", minimal: true, reason: "private" };
    await page.clock.setFixedTime(Date.now() + 61_000);
    await show("drawn_author");
    await name.click();
    await says(card.locator(".user-card-note"), say("userCard.private"), "after a minute it's asked again");
    await page.keyboard.press("Escape");
    people.WemposClaude = { ...people.drawn_author, username: "WemposClaude", role: "member", minimal: false };
    await show("WemposClaude");
    await name.click();
    await says(card.locator(".user-card-name"), "@WemposClaude");
    assert.equal(await card.locator(".user-card-names > *").count(), 2, "a helper is marked as one");
  });
});

test("notifications: days, groups, unread only, and what each row and button does", async () => {
  const [today, yesterday, before] = ["2026-04-05T09:00:00Z", "2026-04-04T09:00:00Z", "2026-03-20T09:00:00Z"];
  const notifications = [
    { id: 1, targetPostId: 51, label: null, postPreview: "one ||secret", createdAt: today, read: true }, { id: 2, targetPostId: 51, label: null, postPreview: "two", createdAt: today, read: false },
    { id: 3, targetPostId: 52, label: "solved:answer", createdAt: yesterday, read: true }, { id: 4, targetPostId: null, label: "welcome: hi fish ", createdAt: before, read: true },
    { id: 5, targetPostId: 53, label: "move:board:general", createdAt: before, read: true }, { id: 6, targetPostId: 54, label: "from the future", createdAt: before, read: false },
  ];
  await onAPlayedPage("page2-bell", ({ method, path }) => {
    if (path === "/api/me/notifications") return { notifications };
    return path.startsWith("/api/me/notifications/") && method === "POST" ? {} : undefined;
  }, async (page, asked, person) => {
    person.allow({ method: "GET", path: /^\/api\/posts\//, status: 404 });
    await page.clock.setFixedTime(new Date(WHEN));
    const show = () => drawPage(page, "members/notifications", "notifications", { user: ME });
    await show();
    const rows = main(page).locator(".notification-item");
    const words = async () => (await rows.evaluateAll((all) => all.filter((row) => !row.hidden).map((row) => [...row.childNodes].filter((node) => node.nodeName === "#text").map((node) => node.textContent).join("").trim())));
    const day = (name) => say(`bell.day${name}`);
    assert.deepEqual(await words(), [say("bell.threadGroupPreview.other", { count: 2, preview: "one…" }), say("solved.notification"), "hi fish", say("moveBoard.notification", { board: say("boards.generalLabel") }), "from the future"]);
    await lists(main(page).locator(".notification-day"), [day("Today"), day("Yesterday"), day("Earlier")], "the days");
    assert.deepEqual(await rows.evaluateAll((all) => all.map((row) => row.classList.contains("notification-unread"))), [true, false, false, false, true], "a group with something unread is unread");
    assert.deepEqual(await rows.evaluateAll((all) => all.map((row) => row.querySelector(".visually-hidden")?.textContent.trim() ?? "")), [say("bell.unreadTag"), "", "", "", say("bell.unreadTag")], "read out too");
    const only = main(page).locator(".notifications-unread-only input");
    await only.check();
    assert.equal((await words()).length, 2);
    assert.deepEqual(await main(page).locator(".notification-day").evaluateAll((all) => all.filter((one) => !one.hidden).map((one) => one.dataset.day)), ["today", "earlier"]);
    await only.uncheck();
    assert.equal((await words()).length, 5);

    await page.evaluate(async () => (await import("/js/core/nav.js")).setUnread(2));
    await press(main(page), say("bell.markAllRead"));
    await isSaid(page, say("notificationsPage.allRead"));
    assert.equal(lastSent(asked)[0], "POST /api/me/notifications/read-all");
    assert.equal(await page.evaluate(async () => (await import("/js/core/state.js")).state.unread), 0, "the bell knows");
    await show();
    await rows.nth(2).click();
    await eventually("read", () => lastSent(asked)[0] === "POST /api/me/notifications/4/read");
    await goesAway(rows, "drawn again");
    assert.equal(new URL(page.url()).pathname, "/about", "there's no post behind it");
    await show();
    await rows.nth(1).click();
    await page.waitForURL("**/posts/52");
    assert.equal(lastSent(asked)[0], "POST /api/me/notifications/3/read");
    await show();
    await rows.nth(0).click();
    await page.waitForURL("**/posts/51");
    assert.equal(lastSent(asked)[0], "POST /api/me/notifications/read-thread/51");

    for (const one of notifications) one.read = true;
    await show();
    await only.check();
    await says(main(page).locator(".notifications-unread-empty"), say("bell.noUnread"));
    notifications.length = 0;
    await show();
    await says(main(page).locator(".empty-state"), say("bell.empty"));
    await drawPage(page, "members/notifications", "notifications");
    await says(main(page).locator(".muted"), say("notificationsPage.signInPrompt"));
  });
});

test("what a mod decided: the warning first, read in its own way, an appeal, and the history", async () => {
  const one = (id, more = {}) => ({ id, outcome: "removal", status: "active", createdAt: WHEN, infractions: [{ reason: "spam", snapshot: "buy it" }, { reason: "spam" }], effects: [], appeal: null, ...more });
  let answer = { cases: [one("R1", { effects: [{ skipped: "not_restorable" }] }), one("W1", { outcome: "warning", moderatorNote: "be nice" })], blockingWarning: "W1", notices: ["R1"] };
  await onAPlayedPage("page2-notices", ({ method, path }) => {
    if (path === "/api/me/cases" && method === "GET") return answer;
    return path.startsWith("/api/me/cases/") ? {} : undefined;
  }, async (page, asked) => {
    await pretendUser(page, ME);
    await page.evaluate(async () => (await import("/js/members/mod-notices.js")).showNotices());
    const notices = page.locator(".mod-notice");
    await lists(notices.locator("h2"), [say("modnotice.warningTitle"), say("modnotice.removalTitle")], "the warning is first");
    assert.deepEqual(await textsOf(notices.nth(0).locator("> p:not(.muted)")), [say("modnotice.warningBody"), say("modnotice.reasons", { list: say("modnotice.reason.spam") }), say("modnotice.note", { note: "be nice" })]);
    assert.ok((await textsOf(notices.nth(1).locator("> p.muted"))).includes(say("modnotice.notRestorable")));
    await says(notices.nth(1).locator("blockquote"), "buy it");
    await notices.nth(0).evaluate((node) => { node.id = "before-it-was-read"; });
    await press(notices.nth(0), say("modnotice.understand"));
    await eventually("read", () => lastSent(asked)?.[0] === "POST /api/me/cases/W1/acknowledge");
    await goesAway(page.locator("#before-it-was-read"), "drawn again");
    await notices.nth(1).locator("textarea").fill(" it was mine ");
    answer = { ...answer, blockingWarning: null, cases: [one("R1", { appeal: { status: "pending" } })] };
    await press(notices.nth(1), say("modnotice.appeal"));
    await isSaid(page, say("modnotice.appealSent"));
    assert.deepEqual(lastSent(asked), ["POST /api/me/cases/R1/appeal", { body: "it was mine" }]);
    await eventually("it waits now", async () => (await textsOf(notices.locator("> p.muted"))).includes(say("modnotice.appealPending")));
    assert.equal(await notices.locator("form").count(), 0);
    await page.evaluate(async () => {
      localStorage.setItem("forum-newcomer-dismissed:u9", "{}");
      await (await import("/js/members/index.js")).default.onSignOut();
    });
    assert.equal(await notices.count(), 0, "signing out takes them along");
    assert.equal(await page.evaluate(() => localStorage.getItem("forum-newcomer-dismissed:u9")), null);
    await page.evaluate(async () => (await import("/js/members/mod-notices.js")).showNotices());
    answer = { cases: [], notices: [] };
    await press(notices, say("modnotice.gotIt"));
    await goesAway(notices, "all read");
    const looks = () => asked.filter(({ method, path }) => method === "GET" && path === "/api/me/cases").length;
    const before = looks();
    await page.evaluate(async () => {
      const { onSession } = (await import("/js/members/index.js")).default;
      for (let time = 0; time < 3; time += 1) await onSession({ id: 9 });
    });
    assert.equal(looks(), before + 1, "looked at once a visit");
    assert.equal(lastSent(asked)[0], "POST /api/me/cases/R1/seen");

    answer = { cases: [one("A1"), one("A2", { status: "overturned" }), one("A3", { outcome: "ban" }), one("A4", { appeal: { status: "approved" } }), one("A5", { appeal: { status: "denied" } })] };
    await draw(page, "members/mod-notices", "historyPanel");
    const rows = main(page).locator(".mod-history-item");
    await rows.first().waitFor();
    assert.deepEqual(await rows.evaluateAll((all) => all.map((row) => row.querySelectorAll("form").length)), [1, 0, 0, 0, 0], "only a running one that isn't a ban, once");
    assert.ok((await textsOf(rows.nth(1).locator("p.muted"))).includes(say("modnotice.status.overturned")));
    for (const [index, words] of [[3, "appeals.approved"], [4, "appeals.denied"]]) assert.ok((await textsOf(rows.nth(index).locator("p.muted"))).includes(say(words)));
    await rows.nth(0).locator("textarea").fill("please");
    await press(rows.nth(0), say("modnotice.appeal"));
    await eventually("the form makes way", async () => await rows.locator("form").count() === 0 && (await textsOf(rows.nth(0).locator("p.muted"))).includes(say("modnotice.appealSent")));
    answer = { cases: [] };
    await draw(page, "members/mod-notices", "historyPanel");
    await says(main(page).locator(".empty-state"), say("modnotice.historyEmpty"));
  });
});

test("the front page's cards for somebody new, one a day, and the gallery", async () => {
  let items = [{ id: 61, body: "my **castle**", image: { id: "p1", version: "a b", mime: "image/png" }, authorName: "builder" }, { id: 62, body: "dancing", image: { id: "p2", version: "1", mime: "image/gif" } }];
  const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");
  await onAPlayedPage("page2-newcomer", ({ path }) => (path === "/api/traditions/showcase" ? items && { items } || [500, {}] : undefined), async (page) => {
    const user = (days, onboarding = {}, more = {}) => ({ id: 9, username: "near_one", joinedAt: new Date(Date.now() - days * 86_400_000 - 3_600_000).toISOString(), onboarding: { postCount: 0, profileDefault: true, needsRecoveryEmail: true, ...onboarding }, ...more });
    const card = main(page).locator(".newcomer-card");
    const show = (who, away = {}) => page.evaluate(async ([person, put]) => {
      localStorage.setItem(`forum-newcomer-dismissed:u${person.id}`, JSON.stringify(put));
      const slot = document.createElement("div");
      document.querySelector("#main-content").replaceChildren(slot);
      (await import("/js/members/newcomer.js")).fillNewcomer(slot, person);
    }, [who, away]);
    const shown = async () => (await card.count() ? card.getAttribute("data-card") : null);
    const TIPS = "tips-2026-11-21";
    for (const [who, wanted] of [
      [user(0), "welcome"], [user(1), "onboard-recovery"], [user(1, { needsRecoveryEmail: false }), "onboard-say-hi"], [user(3), "onboard-profile"], [user(3, { profileDefault: false }), TIPS],
      [user(5), "onboard-stuck"], [user(5, { postCount: 2 }), TIPS], [user(8), "onboard-things"], [user(9), TIPS],
    ]) {
      await show(who);
      assert.equal(await shown(), wanted);
    }
    await show(user(0, { startHereId: 77 }, { invitedBy: "old_friend" }));
    assert.deepEqual(await card.locator(".newcomer-links a").evaluateAll((all) => all.map((one) => one.getAttribute("href"))), ["/posts/77", "/c/showcase", "/rules"]);
    await says(card.locator(".newcomer-invited"), say("invite.invitedBy", { name: "old_friend" }));
    assert.equal(await card.locator(".newcomer-off-hint").count(), 1, "the first one says where to turn them off");
    await press(card, say("newcomer.hideWelcome"));
    await says(main(page).locator(".newcomer-done"), say("newcomer.allSet"), "one a day");
    await show(user(3), { welcome: Date.now() - 3 * 86_400_000 });
    assert.equal(await card.locator(".newcomer-off-hint").count(), 0);
    await show(user(3), { "onboarding-off": 1 });
    assert.equal(await shown(), TIPS, "switched off, the tips still come once");
    await show(user(20), { [TIPS]: 1 });
    assert.equal(await shown(), null);

    const gallery = (reduced) => page.evaluate(async () => {
      const box = document.querySelector("#main-content");
      box.replaceChildren();
      await (await import("/js/members/showcase.js")).fillGallery(box);
    }, reduced);
    await page.route("**/api/attachments/**", (route) => route.fulfill({ contentType: "image/gif", body: gif }));
    await gallery();
    const tiles = main(page).locator(".gallery-tile");
    await lists(tiles.locator(".gallery-caption"), ["my **castle**", "dancing"], "the gallery");
    assert.equal(await tiles.nth(0).locator("img").getAttribute("src"), "/api/attachments/p1?v=a%20b");
    await lists(main(page).locator(".gallery-author"), ["builder"], "by whom");
    await eventually("a dancing picture stands still for who asked for less motion", async () => await tiles.nth(1).locator("canvas").count() === 1);
    assert.equal(await tiles.nth(0).locator("canvas").count(), 0);
    items = [];
    await gallery();
    await says(main(page).locator(".empty-state"), say("traditions.galleryEmpty"));
    items = null;
    await gallery();
    await says(main(page).locator(".empty-state"), say("traditions.galleryLoadFailed"));
  });
});

test("editing your profile: what's sent, handles that make no sense, colours nobody can read, and your own CSS", async () => {
  let approved = false;
  await onAPlayedPage("page2-editor", ({ method, path }) => {
    if (path === "/api/me/css" && method === "POST") return { approved };
    return method !== "GET" && path.startsWith("/api/me") ? {} : undefined;
  }, async (page, asked) => {
    const profile = { bio: "old bio", socials: { github: "octo", x: "fishy" }, pronouns: "they/them", profileAccent: "#3F8A63", profileHeader: "dots", customCssRaw: "a{}", status: { emoji: "🐟", text: "hi" } };
    const show = () => draw(page, "members/profile-editor", "editorPanel", profile);
    const box = main(page).locator(".profile-editor-panel");
    await show();
    assert.deepEqual(await box.locator(".accent-swatch[aria-pressed=true]").evaluateAll((all) => all.map(({ dataset }) => dataset.accent)), ["#3f8a63"]);
    assert.equal(await box.locator("#profile2-header-style").inputValue(), "dots");
    assert.equal(await box.locator(".social-payment-note").evaluate((note) => note.previousElementSibling.querySelector("input").name), "venmo");
    await fills(box, { "#profile-social-github": "", "#profile-social-cashapp": "$fishy", "#profile-bio": "new bio", "#profile-banner-color": "#33AABB", "#profile-flair": " fish " });
    await press(box, say("profileEditor.save"));
    await isSaid(page, say("profile.updated"));
    const [address, body] = lastSent(asked);
    assert.equal(address, "PATCH /api/me");
    assert.deepEqual([body.bio, body.bannerColor, body.flair, body.socials.github, body.socials.x, body.socials.cashapp], ["new bio", "#33aabb", "fish", null, "fishy", "fishy"]);
    assert.equal(sentOf(asked).length, 1, "the same pronouns aren't sent again");
    await show();
    await box.locator("#profile-pronouns").fill("");
    await box.locator("#profile-social-x").evaluate((input) => { input.removeAttribute("pattern"); });
    await box.locator("#profile-social-x").fill("not a handle!");
    await press(box, say("profileEditor.save"));
    await isRefused(page, say("profile.invalidHandle", { platform: "X" }));
    assert.equal(sentOf(asked).length, 1);
    await box.locator("#profile-social-x").fill("fishy");
    await press(box, say("profileEditor.save"));
    await eventually("both are sent", () => sentOf(asked).length === 3);
    assert.deepEqual(sentOf(asked)[1], ["PUT /api/me/pronouns", { pronouns: "" }]);

    await show();
    const [banner, accent] = [box.locator("#profile-banner-color"), box.locator(".accent-color-input")];
    const notes = box.locator(".profile2-contrast-note");
    await eventually("the colours are watched", async () => await notes.count() === 2);
    const noteOf = (index) => notes.nth(index);
    assert.equal(await noteOf(0).evaluate((node) => node.hidden), true, "nothing to say about no colour");
    await banner.fill("#ffff00");
    await eventually("white can't be read on yellow", async () => (await noteOf(0).locator("span").textContent()) === say("profile2.contrastBanner", { ratio: "1.1" }));
    await noteOf(0).locator("button").click();
    await eventually("a darker one that can", async () => await noteOf(0).evaluate((node) => node.hidden) && /^#[0-9a-f]{6}$/.test(await banner.inputValue()) && await banner.inputValue() !== "#ffff00");
    await accent.fill("#1d2836");
    await eventually("dark on dark paper", async () => (await noteOf(1).locator("span").textContent()) === say("profile2.contrastDark", { ratio: "1" }));
    // Back to what it was, or leaving the field saves the dark one at the same moment as the click saves the other.
    await accent.fill("#3f8a63");
    await box.locator('[data-accent="#d05f4c"]').click();
    await eventually("the accent", () => lastSent(asked)[1]?.profileAccent === "#d05f4c");
    await show();
    await box.locator("#profile2-header-style").selectOption("grid");
    await eventually("the header", () => lastSent(asked)[0] === "PUT /api/me/profile-header");
    assert.deepEqual(lastSent(asked)[1], { style: "grid" });

    await show();
    const cash = box.locator("#profile-social-cashapp");
    for (const [typed, fits] of [["$fishy", true], ["fishy", true], ["two words", false], ["$$fishy", false]]) {
      await cash.fill(typed);
      assert.equal(await cash.evaluate((node) => node.checkValidity()), fits, typed);
    }
    const count = sentOf(asked).length;
    await box.locator("#profile-css-input").fill("  ");
    await press(box, say("profileEditor.cssSave"));
    await isRefused(page, say("profile.cssEmpty"));
    assert.equal(sentOf(asked).length, count);
    for (const [now, words] of [[false, "profile.cssSaved"], [true, "profile.cssLive"]]) {
      approved = now;
      await box.locator("#profile-css-input").fill("p{color:red}");
      await press(box, say("profileEditor.cssSave"));
      await isSaid(page, say(words));
      assert.equal(await box.count(), now ? 0 : 1, "drawn again once it's live");
    }
    await show();
    await press(box, say("profileEditor.cssRemove"));
    await isSaid(page, say("profile.cssRemoved"));
    assert.equal(lastSent(asked)[0], "DELETE /api/me/css");

    await draw(page, "members/profile-editor", "picturePanel");
    const before = sentOf(asked).length;
    await main(page).locator("#profile-avatar").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
    await press(main(page), say("profile.uploadPicture"));
    const cutting = page.locator(".profile2-crop-dialog");
    await press(cutting, say("common.cancel"));
    await goesAway(cutting, "not this picture after all");
    await isSaid(page, "");
    assert.equal(await page.locator("#error-message").textContent(), "", "changing your mind is no mistake");
    assert.equal(sentOf(asked).length, before);

    await page.evaluate(() => { Date.prototype.getTimezoneOffset = () => -120; });
    await draw(page, "members/profile-editor", "statusPanel", profile);
    const form = main(page).locator(".profile-status-form");
    assert.deepEqual([await form.locator("#status-emoji").inputValue(), await form.locator("#status-text").inputValue()], ["🐟", "hi"]);
    await form.locator("#status-text").fill(" busy ");
    await form.locator("#status-expiry").selectOption("today");
    await press(form, say("status.save"));
    await eventually("the status", () => lastSent(asked)[0] === "PUT /api/me/status");
    assert.deepEqual(lastSent(asked)[1], { text: "busy", emoji: "🐟", expiry: "today", tzOffset: -120 });
    await draw(page, "members/profile-editor", "statusPanel", {});
    assert.equal(await form.locator(".status-clear").count(), 0);
    await draw(page, "members/profile-editor", "statusPanel", profile);
    await form.locator(".status-clear").click();
    await eventually("no status", () => lastSent(asked)[0] === "DELETE /api/me/status");
  });
});
