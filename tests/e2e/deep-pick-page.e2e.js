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
// Parts of pages drawn on their own, with the forum's answers played: what
// they say when something fails, what comes next in a list, what they
// remember, and what they ask the forum for.
/* global document, Notification */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { answerOf, aPost, onAPage, showCard, switchOn } from "./deep-page1-kit.js";
import { draw, drawPage, lastSent, lists, onAPlayedPage, press, pretendUser, says, sentOf, useSettings } from "./deep-page2-kit.js";
import { eventually } from "./kit.js";

after(closeBrowser);

const main = (page) => page.locator("#main-content");
const MEMBER = { id: 9, username: "picked_one", role: "member", totpEnabled: false };
const OWNER = { ...MEMBER, role: "admin", totpEnabled: true };
const later = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();

test("a switch, a key and a reminder the forum refused: it says so, and it's back the way it was", async () => {
  let refuses = true;
  await onAPlayedPage("pick-refused", ({ method, path }) => {
    if (path === "/api/me/fediverse") return method === "PUT" ? [500, {}] : { allowed: true, optOut: true };
    if (path === "/api/me/hide-profile") return method === "PUT" ? [500, {}] : { hidden: false, allowed: true };
    if (path === "/api/api-keys") return method === "POST" ? [409, { error: "that's enough keys for now" }] : { keys: [], scopes: ["read"], max: 5 };
    if (path === "/api/webhooks") return method === "POST" ? [400, { error: "that address isn't any good" }] : { webhooks: [], events: ["post.created"], max: 3 };
    if (path.startsWith("/api/bookmark-reminders?posts=")) return { reminders: {} };
    if (path.startsWith("/api/bookmark-reminders?post=")) return refuses ? [500, {}] : { at: Date.now() + 3_600_000 };
    return undefined;
  }, async (page, asked) => {
    await switchOn(page, "fediverse", "user-api-keys", "webhooks", "bookmark-reminders");
    await draw(page, "members/privacy", "fediversePanel");
    const box = main(page).locator(".fediverse-panel input");
    const said = main(page).locator(".fediverse-panel [role=status]");
    assert.equal(await box.isChecked(), false);
    await box.click();
    await says(said, say("outside.me.failed"));
    assert.deepEqual([await box.isChecked(), await box.isDisabled()], [false, false], "the box shows what's really so");

    await useSettings(page, { allow_users_to_hide_profile: true });
    await draw(page, "members/privacy", "hideProfilePanel");
    const hide = main(page).locator(".hide-profile-panel input");
    await eventually("the forum said you may", () => hide.isEnabled());
    await hide.click();
    await says(main(page).locator(".hide-profile-panel [role=status]"), say("hideProfile.saveError"));
    assert.deepEqual([await hide.isChecked(), await hide.isDisabled()], [false, false], "you aren't hidden");

    await draw(page, "members/security", "apiKeysPanel");
    const keys = main(page).locator(".api-keys-panel");
    await keys.locator("input.api-keys-name").fill("my script");
    await keys.locator("button[type=submit]").click();
    await says(keys.locator(".api-keys-status"), "that's enough keys for now");

    await draw(page, "members/security", "webhooksPanel");
    await main(page).locator("input[type=url]").fill("https://hook.example/x");
    await main(page).locator("form input[type=checkbox]").first().check();
    await main(page).locator("form button[type=submit]").click();
    await says(main(page).locator(".api-keys-status"), "that address isn't any good");

    await pretendUser(page, MEMBER);
    await showCard(page, aPost({ viewerBookmarked: true }), { viewer: MEMBER });
    await page.evaluate(async () => (await import("/js/read/card-extras.js")).attachToCards([...document.querySelectorAll("article.post-card")]));
    const picker = page.locator("select.bookmark-reminder");
    await picker.selectOption("tomorrow");
    await says(page.locator(".bookmark-reminder-status"), say("bookmarkReminder.failed"));
    assert.deepEqual([await picker.isDisabled(), await picker.inputValue()], [false, ""], "you can pick it again");
    refuses = false;
    await picker.selectOption("tomorrow");
    await page.locator(".bookmark-reminder option[value=clear]").waitFor({ state: "attached" });
    assert.equal(sentOf(asked).filter(([what]) => what.startsWith("PUT /api/bookmark-reminders")).length, 2);
  });
});

test("the removal desk: pictures start ticked, twenty more on request, and the older list asks if you're sure", async () => {
  const request = (id, more = {}) => ({
    id, status: "open", overdue: false, submittedAt: later(-1), dueAt: later(47), missing: [], actingFor: "self", locations: `the picture of request ${id}`,
    posts: [], pictures: [], copies: [], ...more,
  });
  const loose = { key: "k1", places: [{ kind: "message" }] };
  let answer = ({ path }) => {
    if (path === "/api/admin/take-it-down") return { owner: false, alerts: {}, next: 20, requests: [request(1, { pictures: [loose] })] };
    return path === "/api/admin/take-it-down?skip=20" ? { owner: false, alerts: {}, next: null, requests: [request(2)] } : undefined;
  };
  await onAPlayedPage("pick-removal", (call) => (call.path.startsWith("/api/admin/") ? answer(call) : undefined), async (page, asked) => {
    await pretendUser(page, OWNER);
    await drawPage(page, "read/take-it-down", "take-it-down", { user: OWNER });
    const desk = page.locator(".take-it-down-owner");
    assert.equal(await desk.locator('[data-focus-key="1:picture:k1"]').isChecked(), true, "a reported picture goes unless you say no");
    const texts = desk.locator(".take-it-down-requests .take-it-down-text");
    await lists(texts, ["the picture of request 1"]);
    await press(desk, say("longPost.showMore"));
    await lists(texts, ["the picture of request 1", "the picture of request 2"], "both pages");
    assert.equal(await desk.getByRole("button", { name: say("longPost.showMore"), exact: true }).count(), 0, "that was all");

    answer = ({ method }) => (method === "GET" ? { requests: [request(3)], holds: [] } : {});
    await drawPage(page, "read/take-it-down", "take-it-down", { user: OWNER });
    const decline = page.locator(".take-it-down-requests button").nth(1);
    await says(decline, say("takeItDown.decline"));
    const before = sentOf(asked).length;
    await decline.click();
    await says(decline, say("takeItDown.confirm"));
    assert.equal(sentOf(asked).length, before, "one press decides nothing");
    await decline.click();
    await eventually("the second one does", () => lastSent(asked)?.[0] === "POST /api/admin/take-it-down/3/decline");
  });
});

test("small lists and lines: the tips, who runs the forum, the tutorial's end, and a parent's link without its key", () => onAPlayedPage("pick-lines", () => undefined, async (page) => {
  await page.evaluate(async (user) => {
    const slot = document.createElement("div");
    document.querySelector("#main-content").replaceChildren(slot);
    (await import("/js/members/newcomer.js")).fillNewcomer(slot, user);
  }, { ...MEMBER, joinedAt: later(-24 * 60), onboarding: {} });
  await lists(main(page).locator(".newcomer-card li"), ["newcomer.tipSpoilers", "newcomer.tipShortcut", "newcomer.tipPostKeys"].map((key) => say(key)), "the tips");

  const stats = { topics: 1, topicsWeek: 0, replies: 0, repliesWeek: 0, members: 3 };
  await draw(page, "read/text-views", "aboutPage", { name: "a forum", description: "", stats, staff: [{ username: "boss", role: "owner" }, { username: "helper", role: "admin" }] });
  await lists(main(page).locator(".about-staff-role"), [say("profile.roleOwner"), say("profile.roleAdmin")], "who is what");

  const ends = main(page).locator(".tutorial > p", { hasText: say("tutorial.allDone") });
  await draw(page, "fun/settings", "tutorialList", { steps: [{ id: "bio", done: true }, { id: "post", done: false }] });
  await says(main(page).locator(".tutorial > p").first(), say("tutorial.progress", { count: 1, total: 2 }));
  assert.equal(await ends.count(), 0, "one of two isn't all");
  await draw(page, "fun/settings", "tutorialList", { steps: [{ id: "bio", done: true }, { id: "post", done: true }] });
  assert.equal(await ends.count(), 1);

  await drawPage(page, "members/kids", "kids-consent");
  await says(main(page).locator("p").first(), say("kids.linkMissing"));
}));

test("getting the owner's account back: spaces around a pasted key don't count", () => onAPlayedPage("pick-recover", ({ path }) => (
  path === "/api/auth/owner-recovery" ? { username: "picked_owner" } : undefined), async (page, asked) => {
  await page.evaluate(() => { document.querySelector("#main-content").replaceChildren(); });
  await drawPage(page, "members/ownership", "recover-owner");
  await page.fill("#recovery-key", "  the-long-key \t");
  await page.fill("#recovery-username", " picked_owner ");
  await page.fill("#recovery-password", " a password with spaces ");
  await page.locator('form[data-form="owner-recovery"] button[type=submit]').click();
  await eventually("the key is sent", () => sentOf(asked).length === 1);
  assert.deepEqual(lastSent(asked), ["POST /api/auth/owner-recovery", { key: "the-long-key", username: "picked_owner", password: " a password with spaces " }]);
}));

test("somebody else was quicker in the waiting rooms: the list shows how it is now", async () => {
  const entry = (id, username) => ({ id, username, version: "v1", preview: `words of ${username}`, createdAt: later(-5) });
  let queue = { pending: [entry(1, "first_one"), entry(2, "second_one")], rejected: [] };
  await onAPlayedPage("pick-waiting", ({ method, path }) => {
    if (!/^\/api\/admin\/(member|post)-approvals/.test(path)) return undefined;
    if (method === "GET") return queue;
    queue = { ...queue, pending: queue.pending.slice(1) };
    return [409, { error: "somebody was quicker" }];
  }, async (page) => {
    for (const [part, name] of [["approvals", "member-approvals"], ["heldPosts", "post-approvals"]]) {
      queue = { pending: [entry(1, "first_one"), entry(2, "second_one")], rejected: [] };
      await draw(page, "desk/people-pages", part, queue);
      const names = page.locator(`.${name}-pending strong`);
      await lists(names, ["first_one", "second_one"]);
      await page.locator(`.${name}-pending button`).first().click();
      await lists(names, ["second_one"], "the one that's gone");
      await says(page.locator(`.${name}-status`), "somebody was quicker");
    }
  });
});

test("the filter above the replies takes the answers to a hidden reply along, and only those", () => onAPage("pick-filter", async (page) => {
  await page.evaluate(async (posts) => {
    const [{ postCard }, { threadTools }] = await Promise.all([import("/js/read/post-card.js"), import("/js/read/thread-tools.js")]);
    const list = document.createElement("div");
    const below = () => Object.assign(document.createElement("div"), { className: "sub-replies", textContent: "answers" });
    const cards = posts.map((post) => postCard(post, {}));
    list.append(...cards.flatMap((card) => [card, below()]));
    document.querySelector("#main-content").replaceChildren(threadTools(list, posts, cards[0], { signal: new AbortController().signal }), list);
  }, ["red apples", "green pears", "red plums"].map((body, at) => aPost({ id: 951 + at, body })));
  await page.locator(".reply-filter-input").fill("red");
  const out = () => page.locator(".sub-replies").evaluateAll((all) => all.map((node) => node.hasAttribute("data-filtered-out")));
  await says(page.locator(".reply-filter-status"), say("replyFilter.matches.other", { count: 2, total: 3 }));
  assert.deepEqual(await out(), [false, true, false]);
  await page.locator(".reply-filter-clear").click();
  assert.deepEqual(await out(), [false, false, false]);
}));

test("what this browser remembers: a search once whatever its capitals, and the eight pictures you used last", async () => {
  const id = (at) => `00000000-0000-4000-8000-00000000000${at}`;
  const url = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
  const gifs = Array.from({ length: 10 }, (_, at) => ({ id: id(at), url, useCount: at }));
  await onAPlayedPage("pick-remembers", ({ path }) => (path === "/api/gifs" ? { gifs } : undefined), async (page) => {
    await pretendUser(page, MEMBER);
    const found = await page.evaluate(async () => {
      const { recentSearches, rememberSearch } = await import("/js/read/recent-searches.js");
      for (const words of ["Cats", "dogs", " cats "]) rememberSearch(words);
      return recentSearches();
    });
    assert.deepEqual(found, ["cats", "dogs"]);
    await page.evaluate((ids) => localStorage.setItem("forum-gallery-recents:u9", JSON.stringify(ids)), gifs.slice(0, 8).map((gif) => gif.id));
    const opens = () => page.evaluate(async () => (await import("/js/write/gallery.js")).ACTIONS["open-gif-picker"]({ form: document.createElement("form") }));
    await opens();
    const shown = page.locator("#gif-recents .gif-grid-item");
    assert.deepEqual(await shown.evaluateAll((all) => all.map(({ dataset }) => dataset.gifId)), gifs.slice(0, 8).map((gif) => gif.id));
    assert.equal(await page.locator("#gif-grid .gif-grid-item").count(), 2, "and the rest below");
  });
});

test("writing: one editor however often you press edit, the words stay picked, no preview button for a guest", () => onAPlayedPage("pick-writing", () => undefined, async (page) => {
  await switchOn(page, "link-previews");
  const link = aPost({ author: { ...MEMBER }, body: "[https://elsewhere.example/page](https://elsewhere.example/page)" });
  const offers = async (as = null) => {
    await showCard(page, link, { viewer: as });
    await page.locator('.post-card p.post-body > a[href^="https:"]').waitFor();
    await page.evaluate(async () => (await (await import("/js/write/index.js")).default.afterPage(document.querySelector("#main-content"))));
    return page.locator(".link-preview-show").count();
  };
  assert.equal(await offers(), 0, "a guest can't have the forum fetch pages");
  await pretendUser(page, MEMBER);
  assert.equal(await offers(MEMBER), 1);
  await page.locator('[data-action="edit-post"]').evaluate(async (button) => {
    const { ACTIONS } = await import("/js/write/edit.js");
    await ACTIONS["edit-post"](button);
    await ACTIONS["edit-post"](button);
  });
  assert.equal(await page.locator('form[data-form="post-edit"]').count(), 1);
  const picked = await page.evaluate(async () => {
    const { FORMATS, format } = await import("/js/write/format.js");
    const field = Object.assign(document.createElement("textarea"), { value: "one two three" });
    document.querySelector("#main-content").replaceChildren(field);
    field.focus();
    const now = () => [field.value, field.value.slice(field.selectionStart, field.selectionEnd)];
    field.setSelectionRange(4, 7);
    format(field, FORMATS.find(({ kind }) => kind === "bold"));
    const bold = now();
    format(field, FORMATS.find(({ kind }) => kind === "codeBlock"));
    return [bold, now()];
  });
  assert.deepEqual(picked, [["one **two** three", "two"], ["one **\n```\ntwo\n```\n** three", "two"]]);
}));

test("a draft the staff share goes to the board you typed", () => onAPlayedPage("pick-shared", ({ method, path }) => {
  if (!path.startsWith("/api/shared-drafts")) return undefined;
  return method === "GET" ? { drafts: [{ id: 4, author: "helper", board: "general", body: "old words", updatedAt: later(-1) }], max: 20 } : {};
}, async (page, asked) => {
  await page.evaluate(async () => {
    const box = document.createElement("div");
    document.querySelector("#main-content").replaceChildren(box);
    await (await import("/js/write/shared-drafts.js")).fillSharedDrafts(box);
  });
  const form = page.locator(".shared-draft .shared-draft-form");
  await form.locator(".shared-draft-body").fill("new words");
  await form.locator(".shared-draft-board").fill(" help ");
  await form.locator("button[type=submit]").click();
  await says(page.locator(".shared-drafts-status"), say("sidebarLinks.saved"));
  assert.deepEqual(lastSent(asked), ["PUT /api/shared-drafts/4", { body: "new words", board: "help" }]);
}));

test("which version this is: number and commit in the footer, asked once a minute; dark drawings on a dark page", () => {
  let asks = 0;
  return onAPlayedPage("pick-version", ({ path }) => {
    if (path !== "/api/version") return undefined;
    asks += 1;
    return { version: "7.8.9", commit: "abc1234" };
  }, async (page) => {
    // A copy of the file that hasn't asked yet: the page's own one would load itself again over a newer version.
    const watches = () => page.evaluate(async () => (await import("/js/core/build.js?copy")).watchBuild());
    await watches();
    await says(page.locator("#version-tag"), "v7.8 · abc1234");
    assert.equal(asks, 1);
    await watches();
    assert.equal(asks, 1, "one answer is good for a minute");
    const theme = async (dark) => (await answerOf(page, "/js/text/rich.js", "mermaidSettings", dark)).theme;
    assert.deepEqual([await theme(true), await theme(false)], ["dark", "default"]);
  });
});

test("links in the menus show without another click, and a member's colours don't follow you to the next page", () => onAPlayedPage("pick-menus", ({ path }) => (
  path === "/api/sidebar-links" ? { community: [{ id: 1, label: "a place inside", href: "/rules" }], mine: [] } : undefined), async (page) => {
  await switchOn(page, "custom-sidebar-sections");
  await page.evaluate(async () => {
    const { drawNav } = await import("/js/core/nav.js");
    await (await import("/js/core/menu-links.js")).loadMenuLinks("somebody", drawNav);
  });
  await page.locator("#nav-browse-panel .nav-group-links a").first().waitFor({ state: "attached" });
  const colours = () => main(page).evaluate(({ style }) => ["--profile-accent", "--banner-color"].map((name) => style.getPropertyValue(name)));
  await main(page).evaluate((node) => { for (const name of ["--profile-accent", "--banner-color"]) node.style.setProperty(name, "red"); });
  assert.deepEqual(await colours(), ["red", "red"]);
  await page.evaluate(async () => (await import("/js/core/router.js")).navigate("/rules"));
  await page.waitForURL("**/rules");
  await eventually("the next page has its own colours", async () => (await colours()).join("") === "");
}));

test("the line about what was answered has the words without their marks, and times are in the language you read in", () => onAPage("pick-words", async (page) => {
  const parent = { id: 3, body: "**loud** and [a place](https://elsewhere.example/x)\n\nthen `code` and ||the butler||" };
  const plain = `loud and a place then code and ${"\u2592".repeat(3)}`;
  await showCard(page, aPost({ parent }));
  assert.equal(await main(page).locator(".parent-context").textContent(), say("render.inReplyTo", { body: plain }));
  await page.evaluate(async () => (await import("/js/core/i18n.js")).setLocale("de"));
  await page.waitForFunction(() => document.documentElement.lang === "de");
  const now = Date.now();
  const words = [["slowTime", 300], ["timeAgo", now - 2 * 3_600_000, { now }], ["shortTimeAgo", now - 3 * 86_400_000, { now }]];
  const said = await Promise.all(words.map(([name, ...more]) => answerOf(page, "/js/core/time.js", name, ...more)));
  assert.deepEqual(said, ["5 Minuten", "vor 2 Stunden", "vor 3 Tagen"]);
}));

/** Makes the page think its tab went to the background, or came back. */
const hideTab = (page, hidden) => page.evaluate((gone) => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => gone });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);

test("a tab that comes back: what it asks now and then is asked again, and a lost live line is picked up", () => onAPage("pick-background", async (page) => {
  await page.evaluate(async () => {
    const [{ startPoll }, { createLive }] = await Promise.all([import("/js/core/poll.js"), import("/js/core/live.js")]);
    globalThis.asks = 0;
    globalThis.lines = [];
    globalThis.stopsPicking = startPoll({ key: "pick", every: 100, apply: () => {}, load: async () => { globalThis.asks += 1; } });
    Math.random = () => 0; // the next try comes as soon as it may
    const live = createLive({ enabled: () => true, open: () => {
      const line = { readyState: 1, send: () => {}, close: () => {} };
      globalThis.lines.push(line);
      return line;
    } });
    document.addEventListener("visibilitychange", live.visibility);
    live.follow("somebody");
  });
  await eventually("it asks", () => page.evaluate(() => globalThis.asks > 1 && globalThis.lines.length === 1));
  await hideTab(page, true);
  // Gone while the tab is away: the next try comes, and leaves it for later.
  await page.evaluate(() => {
    globalThis.lines[0].onclose();
    globalThis.tried = false;
    setTimeout(() => { globalThis.tried = true; }, 900);
  });
  await page.waitForFunction(() => globalThis.tried);
  const before = await page.evaluate(() => [globalThis.asks, globalThis.lines.length]);
  assert.equal(before[1], 1, "a hidden tab doesn't connect");
  await hideTab(page, false);
  await eventually("both are back", () => page.evaluate(([asks]) => globalThis.asks > asks && globalThis.lines.length === 2, before));
  await page.evaluate(() => globalThis.stopsPicking.stop?.());
}));

test("a post that isn't public any more leaves this browser, and signing out never hangs on a phone's notifications", () => onAPage("pick-leaves", async (page) => {
  const kept = await page.evaluate(async (post) => {
    const { saveThread, savedThreads, setOwner } = await import("/js/core/offline-store.js");
    await setOwner(77);
    await saveThread(post);
    const before = (await savedThreads()).map(({ id }) => id);
    await saveThread({ ...post, visibility: "hidden" });
    return [before, (await savedThreads()).map(({ id }) => id)];
  }, aPost({ id: 960 }));
  assert.deepEqual(kept, [[960], []]);
  await page.clock.install();
  await page.evaluate(async () => {
    Object.defineProperty(Notification, "permission", { configurable: true, get: () => "granted" });
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {
      getRegistration: async () => ({ pushManager: { getSubscription: () => { globalThis.isWaiting = true; return new Promise(() => {}); } } }),
    } });
    const { forgetDevice } = await import("/js/members/push-device.js");
    forgetDevice().then(() => { globalThis.isOut = true; });
  });
  await eventually("it asks the browser", () => page.evaluate(() => globalThis.isWaiting === true));
  await page.clock.fastForward(3500);
  await eventually("it gives up after three seconds", () => page.evaluate(() => globalThis.isOut === true));
}));

test("the offline part didn't come in the first time: the next try asks for it again", () => onAPage("pick-offline-again", async (page, person) => {
  let isGone = true;
  await page.route("**/js/offline/sync.js*", (route) => (isGone ? route.abort() : route.fallback()));
  await page.goto(page.url(), { waitUntil: "domcontentloaded" });
  const follows = () => page.evaluate(async () => {
    const { default: offline } = await import("/js/offline/index.js");
    return offline.onSession(null).then(() => "in", () => "out");
  });
  assert.equal(await follows(), "out");
  isGone = false;
  await eventually("it comes in now", async () => (await follows()) === "in");
  // The page said in its console that it couldn't have it, and that's right.
  person.problems.splice(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
}));

test("a script that hangs in its box is stopped, and told apart from a box that never came", () => onAPlayedPage("pick-hangs", () => undefined, async (page) => {
  const frame = '<!doctype html><script>const pipe = new MessageChannel(); parent.postMessage({ type: "ready" }, "*", [pipe.port2]);</script>';
  await page.route("**/polytoria-sandbox", (route) => route.fulfill({ contentType: "text/html", body: frame }));
  await page.clock.install();
  await page.evaluate(async () => {
    const { loadEngine, runScript } = await import("/js/text/polytoria-run.js");
    await loadEngine(async () => "");
    runScript("while true do end", { signal: new AbortController().signal, line: () => {}, onStart: () => { globalThis.isRunning = true; } })
      .then(({ result }) => { globalThis.ended = result; });
  });
  await eventually("it runs", () => page.evaluate(() => globalThis.isRunning === true));
  await page.clock.fastForward(8500);
  await eventually("it's stopped", () => page.evaluate(() => Boolean(globalThis.ended)));
  assert.equal(await page.evaluate(() => globalThis.ended), "timedOut");
}));
