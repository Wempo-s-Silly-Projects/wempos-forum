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

// More of what the page draws by itself, with the forum's answers played: long
// lists that load in parts, the buttons on a card, the numbers beside them, and
// what somebody may do on a post's own page.
/* global document, innerHeight, location */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { answerOf, aPost, onAPage, showCard, showText, switchOn } from "./deep-page1-kit.js";
import { draw, drawPage, lists, onAPlayedPage, press, pretendUser, says, sentOf, useSettings } from "./deep-page2-kit.js";
import { eventually, freshMember, postAs, replyAs, unique } from "./kit.js";

after(closeBrowser);

const WHEN = "2026-01-02T03:04:05.000Z";
const MEMBER = { id: 9, username: "page_member", role: "member" };
const ADMIN = { ...MEMBER, role: "admin", totpEnabled: true };
const main = (page) => page.locator("#main-content");
const attach = (page) => page.evaluate(async () =>
  (await import("/js/read/card-extras.js")).attachToCards([...document.querySelectorAll("article.post-card")]));

test("a long list of posts marks every solved one, however many the page asks about at a time", async () => {
  const isSolved = (id) => id % 7 === 0;
  const askedFor = [];
  await onAPlayedPage("more-solved", ({ path }) => {
    if (!path.startsWith("/api/solved?")) return undefined;
    const ids = new URLSearchParams(path.split("?")[1]).get("posts").split(",").map(Number);
    askedFor.push(ids.length);
    return { solved: ids.filter(isSolved) };
  }, async (page) => {
    await switchOn(page, "discourse-solved");
    await page.evaluate(async (posts) => document.querySelector("#main-content").replaceChildren((await import("/js/read/post-list.js")).postList(posts)),
      Array.from({ length: 120 }, (_, at) => aPost({ id: 1001 + at })));
    const marked = main(page).locator("article:has(.solved-badge)");
    await eventually(() => `the last ones are marked too, asked for ${askedFor}`, async () => await marked.count() >= 17 && askedFor.length === 3);
    const ids = (await marked.evaluateAll((all) => all.map(({ dataset }) => Number(dataset.postId))));
    assert.deepEqual(ids, Array.from({ length: 120 }, (_, at) => 1001 + at).filter(isSolved), "the solved ones and no others");
    assert.ok(Math.max(...askedFor) <= 50, "never more at a time than the forum answers");
  });
});

test("search in every word: more results goes on where the last ones stopped, until there are none", async () => {
  const pages = { "": [1, "two"], two: [2, "three"], three: [3, null] };
  await onAPlayedPage("more-found", ({ path }) => {
    if (!path.startsWith("/api/search/full?")) return undefined;
    const [number, nextCursor] = pages[new URLSearchParams(path.split("?")[1]).get("cursor") ?? ""];
    return { posts: [{ threadId: number, excerpt: `find number ${number}`, author: "somebody", createdAt: WHEN }], terms: ["find"], nextCursor };
  }, async (page) => {
    await switchOn(page, "search");
    await drawPage(page, "read/search", "full-search", { route: { query: "find", sort: "relevant" } });
    const found = main(page).locator(".full-search-excerpt");
    await lists(found, ["find number 1"]);
    await press(main(page), say("longPost.showMore"));
    await lists(found, ["find number 1", "find number 2"]);
    await press(main(page), say("longPost.showMore"));
    await lists(found, ["find number 1", "find number 2", "find number 3"]);
    assert.equal(await main(page).getByRole("button", { name: say("longPost.showMore") }).count(), 0, "nothing more to show");
  });
});

test("posts from other servers: the answers to one are there to open, even when it's a single one", async () => {
  const outside = (id, more = {}) => ({ id, actor: { name: "Far Away", handle: "far@away.example" }, createdAt: WHEN, apId: `https://away.example/${id}`, text: `outside ${id}`, replies: 0, ...more });
  await onAPlayedPage("more-outside", ({ path }) => {
    if (path === "/api/fediverse/boards/general") return { items: [outside(1, { replies: 1 }), outside(2)] };
    return path === "/api/fediverse/remote-posts/1" ? { replies: [outside(3)] } : undefined;
  }, async (page) => {
    await draw(page, "read/outside", "outsideThreads", "general", null);
    await lists(main(page).locator(".outside-text"), ["outside 1", "outside 2"]);
    const answers = main(page).locator(".outside-answers");
    assert.equal(await answers.count(), 1, "only the one with an answer");
    await answers.locator("summary").click();
    await lists(main(page).locator(".outside-text"), ["outside 1", "outside 3", "outside 2"]);
  });
});

test("wiki posts and reminders: what a card offers fits the post, and what it says fits what you did", async () => {
  let wiki = [901];
  await onAPlayedPage("more-wiki", ({ method, path }) => {
    if (path.startsWith("/api/bookmark-reminders?posts=")) return { reminders: { 902: Date.now() + 3_600_000 } };
    if (path.startsWith("/api/wiki-posts?posts=")) return { wiki, canEdit: [901, 902], canToggle: [901, 902] };
    if (!path.startsWith("/api/wiki-posts?post=")) return undefined;
    const id = Number(path.split("=")[1]);
    wiki = method === "PUT" ? [...wiki, id] : wiki.filter((one) => one !== id);
    return { ok: true };
  }, async (page) => {
    await switchOn(page, "wiki-posts", "bookmark-reminders");
    await pretendUser(page, MEMBER);
    await page.evaluate(async (posts) => document.querySelector("#main-content").replaceChildren((await import("/js/read/post-list.js")).postList(posts)),
      [aPost({ viewerBookmarked: true }), aPost({ id: 902, viewerBookmarked: true })]);
    await attach(page);
    const [one, two] = [901, 902].map((id) => main(page).locator(`article[data-post-id="${id}"]`));
    await says(one.locator(".wiki-toggle"), say("wiki.unmake"));
    await says(two.locator(".wiki-toggle"), say("wiki.make"));
    assert.deepEqual([await one.locator(".wiki-edit").count(), await two.locator(".wiki-edit").count()], [1, 0], "only a wiki has the button to edit it");
    await two.locator(".wiki-toggle").click();
    await says(two.locator(".wiki-status"), say("wiki.saved"));
    await two.locator(".wiki-edit").waitFor();
    await one.locator(".wiki-toggle").click();
    await says(one.locator(".wiki-status"), say("wiki.cleared"));
    assert.equal(await one.locator(".wiki-edit, .wiki-badge").count(), 0);

    const choices = (card) => card.locator(".bookmark-reminder option").evaluateAll((all) => all.map(({ value }) => value));
    await eventually("both have the picker", async () => (await choices(one)).length > 0 && (await choices(two)).length > 0);
    assert.deepEqual([await choices(one), await choices(two)], [["", "later", "tomorrow", "nextWeek"], ["", "later", "tomorrow", "nextWeek", "clear"]], "nothing to take away without a reminder");
  });
});

test("numbers on a page: views, folders, points, emoji and the devices you're signed in on", () => onAPlayedPage("more-numbers", () => undefined, async (page) => {
  await showCard(page, aPost({ viewCount: 0 }));
  assert.match(await page.locator("article .view-count").textContent(), /0$/, "nobody looked yet");
  await showCard(page, aPost({ viewCount: undefined }));
  assert.equal(await page.locator("article .view-count").count(), 0, "a forum that doesn't say, doesn't show");

  const chosen = () => main(page).locator('.saved-folders [aria-current="page"]');
  for (const [open, name] of [[null, say("folders.allSaved")], [2, "recipes"]]) {
    await draw(page, "read/feed-top", "folderRow", [{ id: 1, name: "jokes" }, { id: 2, name: "recipes" }], open);
    await lists(chosen(), [name], "the open folder");
  }

  const leaders = (more) => ({ allTime: { leaderboard: [{ username: "first_one", threads: 2, replies: 3, ...more }] } });
  const heads = main(page).locator("th");
  const plain = ["ux.lbRank", "ux.lbMember", "ux.lbThreads", "feed.repliesTitle"].map((key) => say(key));
  await draw(page, "read/list-views", "leaderboardPage", leaders({}));
  await lists(heads, plain, "without points");
  await switchOn(page, "discourse-gamification");
  await draw(page, "read/list-views", "leaderboardPage", leaders({ score: 0, reactionsReceived: 0 }));
  await lists(heads, [...plain, say("ux.lbReactions"), say("ux.lbScore")], "points that are all zero");
  assert.deepEqual(await main(page).locator(".leaderboard-period").evaluateAll((all) => all.map((one) => one.getAttribute("aria-pressed"))), ["false", "false", "true"], "it starts with all time");

  const rows = async (counts) => (await answerOf(page, "/js/read/card-extras.js", "reactionRows", ["🎉"], counts)).map(({ emoji, frozen, hidden }) => [emoji, frozen, hidden]);
  assert.deepEqual(await rows([{ emoji: "🎉", count: 2 }, { emoji: "🐢", count: 1 }, { emoji: "🦊", count: 0 }]), [["🎉", false, false], ["🐢", true, false]]);
  assert.deepEqual(await rows([{ emoji: "🎉", mine: true }, { emoji: "🐢" }]), [["🎉", false, true], ["🐢", true, true]], "an old emoji stays when the numbers are hidden");

  await draw(page, "members/security", "devicesPanel");
  const others = main(page).locator("[data-action=sessions-sign-out-others]");
  assert.equal(await others.isVisible(), false, "no button before the forum said how many there are");
  for (const [count, words] of [[1, say("account.sessionsCount", { count: 1 })], [0, say("account.sessionsNone")]]) {
    await page.evaluate(async (many) => (await import("/js/members/security.js")).showDevices(document.querySelector(".sessions-panel"), many), count);
    await says(main(page).locator(".sessions-count"), words);
    assert.equal(await others.isVisible(), count > 0, `with ${count} others`);
  }
  await useSettings(page, { min_password_length: 14 });
  await draw(page, "members/security", "passwordPanel");
  assert.equal(await page.locator("#new-password").getAttribute("minlength"), "14", "as long as the owner wants them");
}));

test("words: a tag in capitals goes to the same place, and a spoiler never crosses the lines of a quote", () => onAPage("more-words-page", async (page) => {
  await showText(page, "#General and #Rocks");
  assert.deepEqual(await page.locator("#card a.hashtag").evaluateAll((all) => all.map((one) => [one.getAttribute("href"), one.dataset.kind])), [["/c/general", "board"], ["/tag/rocks", "tag"]]);
  assert.equal(await page.locator("#card a.hashtag").last().textContent(), "#Rocks", "the way it was typed");

  const quote = "> ||one\n> two||";
  await showText(page, quote);
  assert.equal(await page.locator("#card .spoiler").count(), 0);
  assert.match(await page.locator("#card blockquote").textContent(), /\|\|one[^]*two\|\|/);
  assert.equal(await answerOf(page, "/js/shared/markdown-core.js", "maskSpoilers", quote), quote, "a list shows the same words as the post");
  assert.doesNotMatch(await answerOf(page, "/js/shared/markdown-core.js", "maskSpoilers", "> ||one||\n> two"), /one/);
}));

test("the buttons above a text: one stop for the Tab key, arrows for the rest, and the browser keeps its hands off the shortcuts", () => onAPage("more-toolbar", async (page) => {
  await page.evaluate(async () => {
    const field = Object.assign(document.createElement("textarea"), { id: "more-field", value: "some words" });
    document.querySelector("#main-content").replaceChildren((await import("/js/write/toolbar.js")).toolbar(field), field);
    document.addEventListener("keydown", (event) => { field.dataset.kept = String(event.defaultPrevented); });
  });
  const stops = () => page.locator(".composer-toolbar button").evaluateAll((all) => all.flatMap((button, at) => (button.tabIndex === 0 ? [at] : [])));
  assert.deepEqual(await stops(), [0], "the first button");
  await page.locator("#more-field").focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("ArrowRight");
  assert.deepEqual(await stops(), [1]);
  await page.locator("#more-field").selectText();
  await page.keyboard.press("Control+b");
  assert.equal(await page.locator("#more-field").inputValue(), "**some words**");
  assert.equal(await page.locator("#more-field").getAttribute("data-kept"), "true", "the browser doesn't open its bookmarks as well");
}));

test("a post's own page: who gets a box to answer, a reply opened on its own, and staff's times to close it", async () => {
  let opened = {};
  const read = ({ path }) => {
    if (path === "/api/posts/901") return aPost({ replies: [], repliesNextBefore: null, publicLevel: 1, ...opened });
    if (path.startsWith("/api/post-timers?")) return { timers: [] };
    return path.startsWith("/api/posts/901/") ? { tags: [], replies: [], posts: [] } : path === "/api/tags" ? { tags: [] } : undefined;
  };
  await onAPlayedPage("more-post-page", read, async (page, asked) => {
    const show = async (user, more) => {
      opened = more;
      await pretendUser(page, user);
      await drawPage(page, "read/post", "post", { user, route: { id: 901 } });
      await main(page).locator('article[data-post-id="901"]').waitFor();
    };
    const box = page.locator("#reply-901-body");
    for (const [who, user, more, may] of [
      ["a member", MEMBER, {}, true], ["a guest", null, {}, false], ["staff on a hidden post", ADMIN, { visibility: "hidden" }, false],
      ["a member on a locked post", MEMBER, { locked: true }, false], ["staff on a locked post", ADMIN, { locked: true }, true],
      ["a member on a reply", MEMBER, { parent: { id: 900, body: "the post", author: MEMBER } }, false],
    ]) {
      await show(user, more);
      await eventually(`${who} ${may ? "gets" : "doesn't get"} the box`, async () => (await box.count() > 0) === may);
    }
    await page.locator('article[data-post-id="901"] .post-more-toggle').waitFor();

    await switchOn(page, "topic-timers");
    await show(ADMIN, {});
    const when = page.locator(".post-timers input");
    await page.locator(".post-timers summary").click();
    for (const [name, hours] of [["postTimers.inHour", 1], ["postTimers.inDay", 24], ["postTimers.inWeek", 7 * 24]]) {
      await press(page.locator(".post-timers"), say(name));
      const minutes = await when.evaluate((field) => (new Date(field.value).getTime() - Date.now()) / 60_000);
      // A week in which the clocks change is an hour longer or shorter.
      assert.ok(Math.abs(minutes - hours * 60) <= (hours > 1 ? 62 : 2), `${name}: in ${minutes} minutes`);
    }
    assert.deepEqual(sentOf(asked), [], "looking changes nothing");
  });
});

test("the list of replies beside a long talk marks the first one you can see, also on the way back up", async () => {
  const replies = Array.from({ length: 12 }, (_, at) => aPost({ id: 951 + at, body: `reply ${at}\n\nwith\n\nsome\n\nmore\n\nwords`, parent: { id: 901, body: "x", author: MEMBER } }));
  await onAPlayedPage("more-outline", ({ path }) => {
    if (path === "/api/posts/901") return aPost({ replies, repliesNextBefore: null });
    return path.startsWith("/api/posts/901/") ? { tags: [], replies: [], posts: [] } : undefined;
  }, async (page) => {
    await drawPage(page, "read/post", "post", { route: { id: 901 } });
    const marks = () => page.evaluate(() => {
      const top = (id) => document.querySelector(`#main-content article[data-post-id="${id}"]`).getBoundingClientRect();
      const entries = [...document.querySelectorAll(".thread-outline-entry")];
      const seen = entries.filter(({ dataset }) => top(dataset.replyId).bottom > 1 && top(dataset.replyId).top < innerHeight - 1);
      return { seen: seen.map(({ dataset }) => dataset.replyId), marked: entries.filter((one) => one.classList.contains("thread-outline-entry-active")).map(({ dataset }) => dataset.replyId) };
    });
    for (const id of [957, 961, 954]) {
      await page.locator(`#main-content article[data-post-id="${id}"]`).evaluate((card) => card.scrollIntoView({ block: "center", behavior: "instant" }));
      let now;
      await eventually(() => `at reply ${id}: ${JSON.stringify(now)}`, async () => {
        now = await marks();
        return now.seen.length > 1 && now.marked.length === 1 && now.marked[0] === now.seen[0];
      });
    }
  });
});

test("a link to a reply on the page you're on already takes you to it", async () => {
  const { person } = await freshMember("morehash");
  await person.run("more-hash", async () => {
    const post = await postAs(person, unique("a talk"));
    const [first, second] = [await replyAs(person, post, "the first answer"), await replyAs(person, post, "the second answer")];
    await person.goto(`/posts/${post}`);
    await person.page.locator(`#reply-${first}`).waitFor();
    const asked = [];
    person.page.on("request", (request) => { if (new URL(request.url()).pathname === `/api/posts/${post}`) asked.push(request.url()); });
    for (const id of [second, first]) {
      const lit = person.page.locator(`#reply-${id}.reply-target`).waitFor();
      await person.page.locator(`#reply-${id}`).waitFor();
      await person.page.evaluate((reply) => { location.hash = `#reply-${reply}`; }, id);
      await lit;
    }
    assert.deepEqual(asked, [], "the post isn't asked for again just to scroll");
  });
});
