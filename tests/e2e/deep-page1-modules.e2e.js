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

// The optional modules' own parts on the page: what they draw from an answer
// and what they send. The answers are played here, so the forum's switches stay
// as they are; the server's side of them is in the extras specs.
/* global document, requestAnimationFrame */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { aPost, onAPage, played, showCard, styleOf, switchOn } from "./deep-page1-kit.js";
import { answering, eventually } from "./kit.js";

after(closeBrowser);

const texts = (locator) => locator.evaluateAll((all) => all.map((node) => node.textContent));
/** Draws one of the forum's pages in place, without its module being on for everybody. */
const draw = (page, file, name, route, user = null) => page.evaluate(async (call) => {
  const { PAGES } = await import(call.file);
  const main = document.querySelector("main");
  main.replaceChildren();
  await PAGES[call.name]({ main, route: call.route, user: call.user, signal: new AbortController().signal, navigate() {} });
}, { file, name, route, user });

test("reactions and votes: an old one can't be picked, a second press takes yours back, and a no puts it all back", () => onAPage("page1-votes", async (page, person) => {
  const sent = [];
  await played(page, "/api/post-reactions", (request) => {
    if (request.method() === "GET") return { reactions: { 901: [{ emoji: "👍", count: 2, mine: true }, { emoji: "🦖", count: 1 }] } };
    sent.push([request.method(), request.postDataJSON()]);
    return sent.length === 3 ? [500, { error: "no" }] : {};
  });
  await switchOn(page, "discourse-reactions");
  await showCard(page, aPost(), { viewer: { id: 5, username: "looker", role: "member" } }, { discourse_reactions_enabled_reactions: "👍 🎉", discourse_reactions_reaction_for_like: "👍" });
  await page.evaluate(async () => {
    (await import("/js/core/state.js")).state.user = { id: 5, username: "looker", role: "member" };
    (await import("/js/read/card-extras.js")).attachToCards([...document.querySelectorAll(".post-card")]);
  });
  const row = page.locator(".emoji-reactions > *");
  await row.first().waitFor();
  const shown = () => row.evaluateAll((all) => all.map((node) => [node.tagName, node.textContent, node.getAttribute("aria-pressed")]));
  assert.deepEqual(await shown(), [["BUTTON", "👍 2", "true"], ["BUTTON", "🎉", "false"], ["SPAN", "🦖 1", null]], "one that isn't offered any more is only shown");
  await row.nth(1).click();
  await eventually("moved to the other one", async () => JSON.stringify(await shown()) === JSON.stringify([["BUTTON", "👍 1", "false"], ["BUTTON", "🎉 1", "true"], ["SPAN", "🦖 1", null]]));
  await eventually("sent", () => sent.length === 1);
  // A click does nothing while the last one is still being saved, so it's tried until it counts.
  const clickAfter = (count, index) => async () => {
    if (sent.length === count) await row.nth(index).click();
    return sent.length === count + 1;
  };
  await eventually("taken back", clickAfter(1, 1));
  assert.deepEqual(sent, [["PUT", { emoji: "🎉" }], ["DELETE", null]]);
  assert.deepEqual((await shown())[1], ["BUTTON", "🎉", "false"]);
  person.allow({ method: "PUT", path: /^\/api\/post-reactions$/, status: 500 });
  await eventually("tried again", clickAfter(2, 0));
  await eventually("a no puts it back", async () => (await shown())[0][1] === "👍 1");

  const votes = [];
  let mine = null;
  await played(page, "/api/post-votes", (request) => {
    if (request.method() === "GET") return { scores: { 901: 4 }, mine: {}, votable: [901], own: [], canVote: true };
    votes.push([request.method(), request.postDataJSON()?.direction ?? null]);
    mine = request.method() === "DELETE" ? null : { up: 1, down: -1 }[votes.at(-1)[1]];
    return { score: 4 + (mine ?? 0), mine };
  });
  await switchOn(page, "discourse-post-voting");
  await page.evaluate(async () => {
    const list = document.createElement("div");
    document.querySelector("main").append(list);
    (await import("/js/read/thread-extras.js")).attachToThread(document.querySelector(".post-card"), list);
  });
  const [up, down, score] = [page.locator(".post-vote-up"), page.locator(".post-vote-down"), page.locator(".post-vote-score")];
  const isNow = (number, pressed) => eventually(`the score is ${number}`, async () => JSON.stringify([await score.textContent(), await up.getAttribute("aria-pressed"), await down.getAttribute("aria-pressed")]) === JSON.stringify([number, ...pressed]));
  await isNow("4", ["false", "false"]);
  await up.click();
  await isNow("5", ["true", "false"]);
  await up.click();
  await isNow("4", ["false", "false"]);
  await down.click();
  await isNow("3", ["false", "true"]);
  await up.click();
  await isNow("5", ["true", "false"]);
  assert.deepEqual(votes, [["PUT", "up"], ["DELETE", null], ["PUT", "down"], ["PUT", "up"]]);
  await played(page, "/api/post-votes", () => ({ scores: { 901: 0, 902: 1, 903: 7 }, mine: {}, votable: [901, 902, 903], own: [], canVote: true }));
  await page.evaluate(async (posts) => {
    const { postCard } = await import("/js/read/post-card.js");
    const list = Object.assign(document.createElement("div"), { id: "voted" });
    list.append(...posts.map((post) => postCard(post, {})), Object.assign(document.createElement("p"), { textContent: "the end" }));
    document.querySelector("main").append(list);
    (await import("/js/read/thread-extras.js")).attachToThread(document.querySelector(".post-card"), list);
  }, [902, 903].map((id) => aPost({ id, parent: 901 })));
  const order = () => page.locator("#voted > article").evaluateAll((all) => all.map((node) => node.dataset.postId));
  const sorter = page.locator(".post-votes-sort");
  await sorter.waitFor();
  assert.deepEqual([await order(), await sorter.textContent()], [["902", "903"], say("postVotes.sortByVotes")]);
  await sorter.click();
  assert.deepEqual([await order(), await sorter.textContent(), await sorter.getAttribute("aria-pressed")], [["903", "902"], say("postVotes.sortOldest"), "true"]);
  await sorter.click();
  assert.deepEqual([await order(), await sorter.getAttribute("aria-pressed")], [["902", "903"], "false"]);
  await page.unrouteAll();
}));

test("the lists: who's first, a table that starts at its first page again, and the last period you pressed wins", () => onAPage("page1-leaders", async (page) => {
  const board = (name) => ({ board: { leaderboard: [{ username: `${name}_one`, threads: 3, replies: 1200, score: 9 }, { username: `${name}_two`, threads: 1, replies: 0, score: 2 }] } });
  let release;
  const late = new Promise((done) => { release = done; });
  await played(page, "/api/leaderboard", async (request) => {
    const period = new URL(request.url()).searchParams.get("period");
    if (period === "month") await late;
    return board(period);
  });
  await switchOn(page, "discourse-gamification", "user-directory");
  await draw(page, "/js/read/lists.js", "leaderboard", { name: "leaderboard" });
  assert.deepEqual(await texts(page.locator(".leaderboard-rank")), ["#1", "#2"]);
  assert.deepEqual(await texts(page.locator(".leaderboard-row").first().locator("td")), ["#1", "all_one", "3", "1,200", "0", "9"].slice(0, await page.locator(".leaderboard-row").first().locator("td").count()));
  const [month, year] = [page.locator('.leaderboard-period[data-period="month"]'), page.locator('.leaderboard-period[data-period="year"]')];
  await month.click();
  await year.click();
  await page.locator(".leaderboard-name", { hasText: "year_one" }).waitFor();
  const slow = page.waitForResponse((reply) => reply.url().endsWith("period=month"));
  release();
  await (await slow).finished();
  await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
  assert.deepEqual([await page.locator(".leaderboard-name").first().textContent(), await year.getAttribute("aria-pressed"), await month.getAttribute("aria-pressed")], ["year_one", "true", "false"], "a late answer doesn't take over");

  await played(page, "/api/user-directory", () => ({ members: [{ username: "listed", joinedAt: "2026-01-02T03:04:05.000Z", posts: 4, replies: 5, likesReceived: 6, likesGiven: 7 }], more: true }));
  await draw(page, "/js/read/lists.js", "users", { name: "users", order: "posts", period: "month", page: 3, query: "li" });
  const address = (selector) => page.locator(selector).evaluateAll((all) => all.map((node) => node.getAttribute("href")));
  assert.ok((await address(".user-directory-sort")).every((href) => !href.includes("page=")), "another order starts at the first page");
  assert.deepEqual((await address(".user-directory-sort")).slice(0, 2), ["/users?period=month&name=li", "/users?order=likes_given&period=month&name=li"]);
  assert.ok((await address(".user-directory-period")).every((href) => !href.includes("page=")));
  assert.deepEqual(await address(".user-directory-pager a"), ["/users?order=posts&period=month&page=2&name=li", "/users?order=posts&period=month&page=4&name=li"]);
  assert.deepEqual(await page.locator("th[aria-sort]").evaluateAll((all) => all.map((node) => [node.textContent, node.getAttribute("aria-sort")])), [[say("userSummary.posts"), "descending"]]);

  await played(page, "/api/me/rewind", (request) => ({ year: Number(new URL(request.url()).searchParams.get("year") ?? 2026), years: [2026, 2025], stats: { posts: 1, replies: 2, activeDays: 3 }, topPost: { id: 12, rootId: 10, body: "my best answer ||secret||" } }));
  await page.evaluate(async () => {
    const box = document.createElement("div");
    document.querySelector("main").replaceChildren(box);
    await (await import("/js/read/rewind.js")).showYear(box);
  });
  const best = page.locator(".rewind a");
  assert.equal(await best.getAttribute("href"), "/posts/10#reply-12", "your best answer, not just its thread");
  assert.ok(!(await best.textContent()).includes("secret"));
  await page.locator(".rewind .leaderboard-period", { hasText: "2025" }).click();
  await page.locator('.rewind .leaderboard-period[aria-pressed="true"]', { hasText: "2025" }).waitFor();

  await played(page, "/api/search/full", () => ({ posts: [{ threadId: 3, excerpt: "some words here", author: "writer", createdAt: "2026-01-02T03:04:05.000Z" }], terms: ["words"], nextCursor: null }));
  await draw(page, "/js/read/search.js", "full-search", { name: "full-search", query: "some words", sort: "new" });
  assert.deepEqual(await texts(page.locator('.search-filter[aria-current="page"]')), [say("search.sortNew")]);
  assert.deepEqual(await texts(page.locator(".full-search-result mark")), ["words"]);
  await page.fill("#full-search-query", "other words");
  await page.locator(".full-search-form button[type=submit]").click();
  await eventually("another search keeps the order", () => `${new URL(page.url()).pathname}${new URL(page.url()).search}` === "/search?q=other+words&sort=new");
  await page.unrouteAll();
}));

test("a board's own things: how much of it you hear about, and the line over the whole forum until you wave it away", () => onAPage("page1-board", async (page) => {
  const sent = [];
  await played(page, "/api/board-watch", (request) => {
    if (request.method() === "PUT") sent.push(request.postDataJSON());
    return { levels: { help: "watch" } };
  });
  await switchOn(page, "category-notification-levels");
  await draw(page, "/js/read/feed.js", "category", { name: "category", board: "help" }, { id: 5, username: "looker", role: "member" });
  const watch = page.locator(".board-watch-select");
  await eventually("what you chose before is chosen", async () => !await watch.isDisabled());
  assert.equal(await watch.inputValue(), "watch");
  await watch.selectOption("mute");
  await page.locator(".board-watch-status", { hasText: say("boardWatch.saved") }).waitFor();
  assert.deepEqual(sent, [{ board: "help", level: "mute" }]);

  await played(page, "/api/banner", () => ({ banner: { postId: 77, excerpt: "read this please" } }));
  await switchOn(page, "banner");
  const load = () => page.evaluate(async () => { await (await import("/js/core/shell.js")).loadBanner(); });
  const bar = page.locator(".site-banner");
  await load();
  await bar.waitFor();
  assert.deepEqual([await bar.locator("p").textContent(), await bar.locator("a").getAttribute("href")], ["read this please", "/posts/77"]);
  await load();
  assert.equal(await bar.count(), 1);
  await bar.locator("button").click();
  await bar.waitFor({ state: "detached" });
  await load();
  assert.equal(await bar.count(), 0, "waved away is waved away");
  await page.evaluate(() => localStorage.setItem("wempo:banner-dismissed", "76"));
  await load();
  assert.equal(await bar.count(), 1, "a new one is shown again");
  await page.unrouteAll();
}));

test("while you write: ready answers, a hint that looks as serious as it is, drafts with their writer, and a template you can go back to", () => onAPage("page1-write-extras", async (page, person) => {
  const drawn = (answer, typed) => page.evaluate(async (call) => {
    const { drawReplies } = await import("/js/write/canned-replies.js");
    const picked = [];
    const [search, status, list] = drawReplies(call.answer, (reply) => picked.push(reply.title));
    search.value = call.typed;
    search.dispatchEvent(new Event("input"));
    list.querySelector("button")?.click();
    return [status.textContent, [...list.querySelectorAll("strong")].map((node) => node.textContent), picked];
  }, { answer, typed });
  const replies = [{ title: "hello", body: "welcome in" }, { title: "closing", body: "this one is done" }];
  assert.deepEqual(await drawn({ replies, canManage: false }, "DONE this"), ["", ["closing"], ["closing"]]);
  assert.deepEqual((await drawn({ replies, canManage: false }, "done welcome"))[1], [], "every word has to be in it");
  assert.deepEqual(await drawn({ replies, canManage: true }, "nothing"), [say("cannedReplies.noMatches"), [], []]);
  assert.deepEqual((await drawn({ replies: [], canManage: false }, ""))[0], say("cannedReplies.empty"));
  assert.deepEqual((await drawn({ replies: [], canManage: true }, ""))[0], say("cannedReplies.emptyStaff"));

  let hint = "dont_feed_the_trolls";
  await played(page, "/api/composer-messages", () => ({ message: { id: hint } }));
  const type = () => page.evaluate(async () => {
    const form = document.createElement("form");
    const field = document.createElement("textarea");
    form.append(field);
    document.querySelector("main").replaceChildren(form);
    (await import("/js/write/hints.js")).attachHints(form, field, 9);
    field.dispatchEvent(new Event("input"));
  });
  const message = page.locator(".composer-message");
  await type();
  await message.waitFor();
  const loud = await styleOf(message, "border-left-color") + await styleOf(message, "background-color") + await styleOf(message, "border-top-color");
  assert.equal(await message.locator("p").textContent(), say("composerMessages.dontFeedTheTrolls"));
  hint = "dominating_topic";
  await type();
  await page.locator(".composer-message p", { hasText: say("composerMessages.dominatingTopic") }).waitFor();
  assert.notEqual(await styleOf(message, "border-left-color") + await styleOf(message, "background-color") + await styleOf(message, "border-top-color"), loud, "a warning looks like one");
  await message.locator("button").click();
  await message.waitFor({ state: "detached" });

  const calls = [];
  await played(page, "/api/shared-drafts", () => ({ drafts: [{ id: 4, author: "the_writer", board: "help", body: "half a post", updatedAt: "2026-01-02T03:04:05.000Z" }], max: 20 }));
  await played(page, "/api/shared-drafts/4", (request) => {
    calls.push([request.method(), request.postDataJSON()]);
    return {};
  });
  await page.evaluate(async () => {
    const box = document.createElement("div");
    document.querySelector("main").replaceChildren(box);
    await (await import("/js/write/shared-drafts.js")).fillSharedDrafts(box);
  });
  const draft = page.locator(".shared-draft");
  assert.equal(await draft.locator("p").first().textContent(), "the_writer \u00b7 help");
  await draft.locator("textarea").fill("a whole post");
  await draft.locator("button[type=submit]").click();
  await page.locator(".shared-drafts-status", { hasText: say("sidebarLinks.saved") }).waitFor();
  assert.deepEqual(calls, [["PUT", { body: "a whole post", board: "help" }]]);

  await played(page, "/api/board-templates", () => ({ templates: { help: "what happened:\n" } }));
  await page.evaluate(async () => {
    const form = document.createElement("form");
    form.dataset.board = "help";
    const field = document.createElement("textarea");
    form.append(field);
    document.querySelector("main").replaceChildren(form);
    await (await import("/js/write/templates.js")).attachTemplates(form, field, Promise.resolve());
  });
  assert.equal(await page.locator(".board-template-reset").isVisible(), true);
  const [field, reset] = [page.locator("main textarea"), page.locator(".board-template-reset")];
  assert.equal(await field.inputValue(), "what happened:\n");
  await field.fill("my own words");
  await answering(person, [false], () => reset.click());
  assert.equal(await field.inputValue(), "my own words", "no means no");
  await answering(person, [true], () => reset.click());
  assert.equal(await field.inputValue(), "what happened:\n");
  await page.unrouteAll();
}));
