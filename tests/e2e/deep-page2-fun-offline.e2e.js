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

// The extras and what's there without a line, drawn on their own with the
// forum's answers played: confetti, the star, the tour, the toy, the sketch,
// getting started, saved posts, waiting replies and who's online.
/* global document, AudioBufferSourceNode */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { answerOf, aPost, focusIsOn } from "./deep-page1-kit.js";
import { draw, isSaid, lists, onAPlayedPage, press, pretendUser, says, sentOf } from "./deep-page2-kit.js";
import { eventually } from "./kit.js";
import { ROOT } from "./server.js";

after(closeBrowser);

const main = (page) => page.locator("#main-content");
const ME = { id: 9, username: "fun_one", role: "member" };
const goesAway = (locator, what) => eventually(what, async () => await locator.count() === 0);
/** Tells the whole page something, the way another part of it would. */
const tells = (page, ...words) => page.evaluate(async (all) => (await import("/js/core/bus.js")).emit(...all), words);

test("a badge line: a star, confetti only for a higher badge, and nothing that moves for who asked for less", async () => {
  await onAPlayedPage("page2-badge", () => undefined, async (page) => {
    const canvas = page.locator(".fun-confetti-canvas");
    const show = (badge) => page.evaluate(async (key) => {
      const line = Object.assign(document.createElement("p"), { className: "profile-next-badge", textContent: "20 to go" });
      line.dataset.funBadge = key;
      document.querySelector("#main-content").replaceChildren(line);
      await (await import("/js/fun/effects.js")).runEffects(document);
    }, badge);
    const seen = () => page.evaluate(() => localStorage.getItem("forum-fun-badge-seen:9"));
    await pretendUser(page, ME);
    await show("profile.badgeNew");
    await show("profile.badgeStandard");
    assert.equal(await seen(), "profile.badgeStandard");
    assert.equal(await canvas.count(), 0, "no confetti for who asked for less motion");
    assert.equal(await main(page).locator(".fun-badge-card .fun-badge-art svg").count(), 1);
    assert.equal(await page.locator('link[href="/fun.css"]').count(), 1, "one stylesheet, however often");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await show("profile.badgeStandard");
    assert.equal(await canvas.count(), 0, "the same badge is no news");
    await show("profile.badgeNew");
    assert.equal(await canvas.count(), 0, "a lower one isn't either");
    await show("profile.badgeBig");
    assert.equal(await canvas.count(), 1);
    await goesAway(canvas, "the confetti is swept up");
    const starWidth = () => main(page).locator(".fun-badge-art svg path").first().evaluate((node) => node.getBoundingClientRect().width);
    await eventually("the star grows until it can be seen", async () => await starWidth() > 5);
    await page.evaluate(async () => (await import("/js/fun/index.js")).default.onSignOut());
    assert.equal(await seen(), null, "signing out forgets whose badge it was");
    await page.evaluate(async () => (await import("/js/fun/switches.js")).flip("motion", false));
    await show("profile.badgeBig");
    assert.equal(await main(page).locator(".fun-badge-art").count(), 0, "switched off");

    const welcome = () => page.evaluate(async () => {
      const intro = Object.assign(document.createElement("section"), { className: "personal-intro" });
      intro.append(Object.assign(document.createElement("h1"), { textContent: "hi fish" }));
      document.querySelector("#main-content").replaceChildren(intro);
      await (await import("/js/fun/effects.js")).runEffects(document);
    });
    const title = main(page).locator("h1");
    await welcome();
    await says(title.locator(".fun-hero-wave"), "hi fish");
    assert.equal(await title.getAttribute("aria-label"), "hi fish", "read out in one piece");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcome();
    assert.equal(await title.locator("*").count(), 0, "the line just stands there");
  });
});

test("the switches and getting started: one switch at a time, steps with their marks, and done when all are", async () => {
  let steps = [{ id: "bio", done: true }, { id: "avatar", done: false }, { id: "from_the_future", done: false }];
  await onAPlayedPage("page2-switches", ({ path }) => (path === "/api/me/tutorial" ? steps && { steps } || [500, {}] : undefined), async (page) => {
    await draw(page, "fun/settings", "switchPanel");
    const boxes = main(page).locator(".fun-extras-switch");
    const on = () => page.evaluate(async () => Object.values((await import("/js/fun/switches.js")).readSwitches()));
    assert.deepEqual(await on(), Array(6).fill(true));
    await boxes.nth(3).uncheck();
    await boxes.nth(5).uncheck();
    assert.deepEqual(await on(), [true, true, true, false, true, false], "the others stay as they were");
    await draw(page, "fun/settings", "switchPanel");
    assert.deepEqual(await boxes.evaluateAll((all) => all.map(({ checked }) => checked)), [true, true, true, false, true, false]);
    await says(main(page).locator(".fun-extras-reduced"), say("fun.reducedMotion"));
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await draw(page, "fun/settings", "switchPanel");
    assert.equal(await main(page).locator(".fun-extras-reduced").count(), 0);

    const tutorial = () => page.evaluate(async () => {
      const box = document.querySelector("#main-content");
      box.replaceChildren();
      await (await import("/js/fun/settings.js")).addTutorial(box);
    });
    await tutorial();
    const list = main(page).locator(".tutorial");
    await lists(list.locator("li"), [`✓ ${say("tutorial.step.bio")}`, `○ ${say("tutorial.step.avatar")}`], "the steps");
    await lists(list.locator("> p"), [say("tutorial.progress", { count: 1, total: 2 })], "how far");
    steps = steps.slice(0, 2).map(({ id }) => ({ id, done: true }));
    await tutorial();
    await lists(list.locator("> p"), [say("tutorial.progress", { count: 2, total: 2 }), say("tutorial.allDone")], "all of it");
    steps = null;
    await tutorial();
    assert.equal(await main(page).locator(".tutorial-panel").count(), 0, "no list, no panel");
  });
});

test("the tour, the toy and the sketch: every stop, every way out, and a picture only of something drawn", async () => {
  await onAPlayedPage("page2-toys", () => undefined, async (page) => {
    await draw(page, "fun/tour", "tourButton");
    const bubble = page.locator(".driver-popover");
    const stop = bubble.locator(".driver-popover-description");
    await main(page).locator(".newcomer-tour").click();
    for (const [index, key] of ["newcomer.tourNav", "newcomer.tourSearch", "newcomer.tourTheme"].entries()) {
      await says(stop, say(key));
      await bubble.locator(".driver-popover-next-btn").click();
      if (index === 2) await goesAway(bubble, "after the last one");
    }
    await main(page).locator(".newcomer-tour").click();
    await stop.waitFor();
    await page.keyboard.press("Escape");
    await goesAway(bubble, "Escape ends it");
    assert.equal(await answerOf(page, "/js/fun/tour.js", "escaped", "<b>\"a\" & 'b'</b>"), "&lt;b&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/b&gt;");

    await page.emulateMedia({ reducedMotion: "no-preference" });
    const toy = page.locator(".fun-toy");
    const close = toy.locator(".fun-toy-close");
    for (const leave of [() => page.keyboard.press("Escape"), () => close.click()]) {
      await answerOf(page, "/js/fun/toy.js", "openToy");
      assert.ok(await focusIsOn(close), "the keyboard is on the way out");
      await page.keyboard.press("a");
      assert.equal(await toy.count(), 1, "any other key leaves it");
      await leave();
      await goesAway(toy, "closed");
    }
    const secret = async () => {
      for (const key of ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"]) await page.keyboard.press(key);
    };
    await page.evaluate(() => document.querySelector("#main-content").replaceChildren(document.createElement("textarea")));
    await main(page).locator("textarea").focus();
    await secret();
    await page.evaluate(async () => {
      await import("/js/fun/toy.js");
      await new Promise((done) => { setTimeout(done); });
    });
    assert.equal(await toy.count(), 0, "keys in a text are only text");
    await main(page).locator("textarea").blur();
    await secret();
    await toy.waitFor();
    await page.keyboard.press("Escape");
    await goesAway(toy, "closed");

    // A sound for a new notification, only while that's switched on.
    await page.evaluate(async () => {
      const { isOn, flip } = await import("/js/fun/switches.js");
      const { emit } = await import("/js/core/bus.js");
      const { zzfx } = await import("/js/vendor/zzfx.js");
      globalThis.heard = [];
      AudioBufferSourceNode.prototype.start = () => globalThis.heard.push(isOn("sounds"));
      zzfx();
      globalThis.heard.length = 0;
      flip("sounds", false);
      emit("unread", "notifications", 1);
      emit("unread", "notifications", 2);
      await new Promise((done) => { setTimeout(done); });
      flip("sounds", true);
      emit("unread", "elsewhere", 9);
      emit("unread", "notifications", 3);
      emit("unread", "notifications", 4);
    });
    await eventually("one sound", () => page.evaluate(() => globalThis.heard.length > 0));
    assert.deepEqual(await page.evaluate(() => globalThis.heard), [true], "not while it's off, not for a count that went elsewhere, and not twice in a row");

    await page.evaluate(async () => {
      globalThis.drawn = [];
      const { sketchButton } = await import("/js/fun/sketch.js");
      document.querySelector("#main-content").replaceChildren(sketchButton((file) => globalThis.drawn.push([file.name, file.type])));
    });
    const board = page.locator("dialog.fun-sketch");
    await press(main(page), say("fun.sketchButton"));
    await board.waitFor();
    const { x, y } = await board.locator("canvas").boundingBox();
    const line = async () => {
      await page.mouse.move(x + 40, y + 40);
      await page.mouse.down();
      await page.mouse.move(x + 120, y + 90, { steps: 5 });
      await page.mouse.up();
    };
    await line();
    await press(board, say("fun.sketchClear"));
    await press(board, say("fun.sketchAttach"));
    assert.equal(await board.count(), 1, "nothing on it, nothing to attach");
    await line();
    await press(board, say("fun.sketchAttach"));
    await goesAway(board, "attached");
    assert.deepEqual(await page.evaluate(() => globalThis.drawn), [["sketch.png", "image/png"]]);
    await press(main(page), say("fun.sketchButton"));
    await press(board, say("common.cancel"));
    await goesAway(board, "put away");
  });
});

/** Saves two posts and two waiting replies in this browser, as member 9. */
// Numbers no real post has, however much the other tests write: 7000901 is drawn again from the real forum.
const saveSome = (page) => page.evaluate(async ([post, other]) => {
  const store = await import("/js/core/offline-store.js");
  await (await import("/js/offline/sync.js")).follow(9);
  await store.setOwner(9);
  await store.saveThread(post, Date.now() - 1000);
  await store.saveThread(other);
  const { queueReply } = await import("/js/core/outbox.js");
  const first = await queueReply({ key: "k1", threadId: 7000901, targetId: 7000901, body: "it waits" }, 1000);
  await store.outboxStore().set("k2", { ...first, key: "k2", body: "it was refused", state: "failed", error: "closed now", createdAt: 2000 });
}, [
  aPost({ id: 7000901, body: "## a **fish** and ||a secret||\nmore of it", replies: [aPost({ id: 7000902, body: "a saved answer", author: { id: 72, username: "loud_one", role: "member" } })] }),
  aPost({ id: 7000903, body: "\n  \nplain one", replies: [], author: { id: 72, username: "loud_one", role: "member" } }),
]);
const savedIds = (page) => page.evaluate(async () => (await (await import("/js/core/offline-store.js")).savedThreads()).map(({ id, post }) => `${id}:${post.replies.length}`).sort());

test("the page without a line: a saved post with its answers, what waits and why not, and the list for the rest", async () => {
  await onAPlayedPage("page2-offline", () => undefined, async (page) => {
    await saveSome(page);
    const offline = await readFile(join(ROOT, "public", "offline.html"), "utf8");
    // The service worker does this on a real forum.
    for (const address of ["**/posts/7000901", "**/posts/7000999", "**/saved"]) await page.route(address, (route) => route.fulfill({ contentType: "text/html", body: offline }));
    const at = (path) => page.goto(new URL(path, page.url()).href);
    await at("/posts/7000901");
    const cards = page.locator("#main .post-card");
    await eventually("the post, its answer and what waits", async () => await cards.count() === 4);
    assert.match(await cards.nth(0).textContent(), /^drawn_author.*## a \*\*fish\*\* and (?!.*secret).*more of it$/s);
    assert.match(await cards.nth(1).textContent(), /a saved answer$/);
    const waits = page.locator(".pending-reply");
    await lists(waits.locator(".pending-reply-body"), ["it waits", "it was refused"], "the waiting ones");
    await lists(waits.locator(".pending-reply-status"), [say("offline.waitingToSend"), say("offline.sendFailed", { reason: "closed now" })], "why");
    assert.equal(await waits.locator("button").count(), 1);
    await press(waits, say("offline.discard"));
    await lists(waits.locator(".pending-reply-body"), ["it waits"], "one thrown away");
    await at("/posts/7000901");
    await lists(waits.locator(".pending-reply-body"), ["it waits"], "and it stays away");

    const notes = page.locator("#main .offline-note");
    await at("/posts/7000999");
    await lists(notes, [say("offline.notSaved"), say("offline.savedListIntro")], "a post that isn't saved");
    await lists(page.locator(".saved-threads a"), ["plain one", "a **fish** and ▒▒▒"], "the saved ones, newest first");
    assert.deepEqual(await page.locator(".saved-threads a").evaluateAll((all) => all.map((one) => one.getAttribute("href"))), ["/posts/7000903", "/posts/7000901"]);
    await at("/saved");
    await lists(notes, [say("offline.savedListIntro")], "any other page");
  });
});

test("with the line back: replies go out, what may not be read goes away, and signing out clears all of it", async () => {
  let refuses = false;
  await onAPlayedPage("page2-back", ({ path }) => {
    if (path === "/api/posts/still-visible") return { threads: [{ id: 7000901, visible: true, replies: [7000902] }, { id: 7000903, visible: true, replies: [] }] };
    if (path === "/api/posts/7000901/replies") return refuses ? [403, { error: "too late" }] : { id: 7000950 };
    // Whoever is here has to stay here: a guest's visit clears the copies.
    if (path === "/api/session") return { user: ME, csrfToken: "played" };
    return path.startsWith("/api/me/") || path === "/api/presence" ? {} : undefined;
  }, async (page, asked, person) => {
    await person.goto("/about");
    const sync = (name, ...words) => answerOf(page, "/js/offline/sync.js", name, ...words);
    const sent = () => sentOf(asked).filter(([address]) => address === "POST /api/posts/7000901/replies").map(([, body]) => body.body);
    const mark = (id) => page.evaluate(async (post) => {
      const { state } = await import("/js/core/state.js");
      state.page = post ? { name: "post", id: post } : { name: "about" };
      const box = Object.assign(document.createElement("div"), { id: "old-look" });
      document.querySelector("#main-content").replaceChildren(box);
      if (post) await (await import("/js/offline/sync.js")).fillWaiting(box, post);
    }, id);
    await page.route("**/api/posts/still-visible", (route) => route.abort(), { times: 1 });
    await saveSome(page);
    await eventually("the first look is over", async () => { await sync("catchUp"); return true; });
    await mark(7000901);
    const waits = main(page).locator(".pending-reply-body");
    await page.evaluate(async () => {
      const { queueReply } = await import("/js/core/outbox.js");
      await queueReply({ key: "k3", threadId: 7000901, targetId: 7000901, body: "one more" });
    });
    await sync("catchUp");
    assert.ok(sent().includes("one more"));
    await isSaid(page, say("offline.repliesSent"));
    await goesAway(page.locator("#old-look"), "the post is drawn again with it");

    refuses = true;
    await mark(7000901);
    await page.evaluate(async () => (await import("/js/core/outbox.js")).queueReply({ key: "k4", threadId: 7000901, targetId: 7000901, body: "comes too late" }));
    await sync("catchUp");
    await lists(waits, ["it was refused", "comes too late"], "refused ones stay on the page");
    await says(main(page).locator(".pending-reply-status").last(), say("offline.sendFailed", { reason: "too late" }));

    assert.deepEqual(await savedIds(page), ["7000901:1", "7000903:0"]);
    await tells(page, "blocked", 72);
    await eventually("nothing of somebody you blocked", async () => (await savedIds(page)).join() === "7000901:0");

    const drawInstead = (route, user = ME, message = "Failed to fetch") => page.evaluate(async ([where, who, words]) => {
      const { drawInstead: instead } = await import("/js/offline/sync.js");
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
      return instead({ main: document.querySelector("#main-content"), route: where, user: who, error: new TypeError(words), signal: new AbortController().signal });
    }, [route, user, message]);
    for (const [route, user] of [[{ name: "about" }, ME], [{ name: "home" }, null]]) assert.equal(await drawInstead(route, user), false);
    assert.equal(await drawInstead({ name: "home" }), true);
    await lists(main(page).locator(".saved-threads a"), ["a **fish** and ▒▒▒"], "home without a line");
    assert.equal(await drawInstead({ name: "post", id: 7000901 }), true);
    await says(main(page).locator("h1").first(), say("post.conversationTitle"));
    await page.evaluate(async () => (await import("/js/offline/index.js")).default.onSignOut());
    assert.deepEqual(await savedIds(page), []);
    assert.equal(await page.evaluate(async () => (await (await import("/js/core/offline-store.js")).outboxStore().all()).length), 0);
  });
});

test("who's online: the staff first, twelve names at most, gone when nobody can say, and the old chat's leftovers", async () => {
  let online = Array.from({ length: 13 }, (_, index) => ({ username: `here_${index}`, role: "member" }));
  online.splice(5, 0, { username: "boss_one", role: "owner" }, { username: "", role: "member" });
  let fails = false;
  await onAPlayedPage("page2-online", ({ path }) => {
    if (path !== "/api/presence") return undefined;
    return fails ? [500, {}] : { online };
  }, async (page, asked, person) => {
    // Without the live connection the page asks for itself.
    await page.routeWebSocket("**/api/live", (socket) => socket.close());
    await person.goto("/about");
    const card = page.locator(".who-online");
    const watch = (user) => page.evaluate(async (who) => (await import("/js/online/who-online.js")).watchRoster(who, () => null), user);
    await watch(ME);
    await lists(card.locator(".who-online-group-heading"), [say("online.staff", { count: 1 }), say("online.members", { count: 13 })], "the groups");
    await lists(card.locator(".who-online-name"), ["boss_one", ...online.filter(({ username }) => username.startsWith("here")).slice(0, 11).map(({ username }) => username)], "the names");
    await says(card.locator(".who-online-more"), say("online.more", { count: 2 }));
    assert.equal(await card.locator("a").first().getAttribute("href"), "/users/boss_one");
    await eventually("asking says you're here", () => sentOf(asked).some(([address, body]) => address === "POST /api/presence" && body.roster === true));
    online = [];
    await watch({ id: 10 });
    await says(card.locator(".who-online-count"), "0");
    assert.equal(await card.locator(".who-online-group, .who-online-more").count(), 0);
    fails = true;
    await watch({ id: 11 });
    await eventually("no card without an answer", async () => !await card.isVisible());
    await page.evaluate(async () => {
      for (const key of ["forum-chat-pins:9", "forum-chat-mutes:9", "forum-other"]) localStorage.setItem(key, "1");
      (await import("/js/online/index.js")).default.onSignOut();
    });
    assert.deepEqual(await page.evaluate(() => ["forum-chat-pins:9", "forum-chat-mutes:9", "forum-other"].map((key) => localStorage.getItem(key))), [null, null, "1"]);

    // With the live connection its greeting brings the names, and later news too.
    const live = [];
    await page.routeWebSocket("**/api/live", (socket) => {
      live.push(socket);
      socket.send(JSON.stringify({ t: "hello", online: [{ username: "live_one", role: "member" }] }));
    });
    await person.goto("/about");
    await lists(card.locator(".who-online-name"), ["live_one"], "the greeting");
    live.at(-1).send(JSON.stringify({ t: "roster", online: [{ username: "live_one", role: "member" }, { username: "live_two", role: "member" }] }));
    await lists(card.locator(".who-online-name"), ["live_one", "live_two"], "somebody came");
  });
});
