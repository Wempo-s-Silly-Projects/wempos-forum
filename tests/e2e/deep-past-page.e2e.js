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

// Bugs pages once had: new replies that got lost while the line was bad,
// translations that couldn't be tried again, words that ran off the screen,
// and small things that stayed behind or went missing.
/* global document, getComputedStyle */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { BASE_URL, closeBrowser } from "./browser.js";
import { answerOf, showText, switchOn } from "./deep-page1-kit.js";
import { draw, drawPage, isRefused, isSaid, onAPlayedPage, pretendUser, says } from "./deep-page2-kit.js";
import { newMember, putPosts } from "./deep-read-kit.js";
import { answering, card, eventually, unique, uniquePicture } from "./kit.js";

after(closeBrowser);

const main = (page) => page.locator("#main-content");

test("new replies: one that didn't come in is asked for again, later, and none that came meanwhile is lost", async () => {
  const { person: me, id } = await newMember("pastlive");
  await me.run("past-live-replies", async () => {
    const { page } = me;
    const [post] = await putPosts([{ by: id, body: unique("live") }]);
    const [first] = await putPosts([{ by: id, body: "the first one", under: post }]);
    let forum;
    await page.routeWebSocket(/\/api\/live$/, (socket) => {
      forum = socket;
      socket.send(JSON.stringify({ t: "hello", gap: false }));
    });
    // Everybody waits a different while, up to 5 seconds. Not here.
    await page.addInitScript(() => { Math.random = () => 0; });
    await page.clock.install();
    let answers = null;
    let asked = 0;
    await page.route((url) => url.pathname === `/api/posts/${post}/replies`, async (route) => {
      if (!answers) return route.fallback();
      asked += 1;
      return answers(route);
    });
    await me.goto(`/posts/${post}`);
    await card(me, first).waitFor();
    await eventually("the page is on the live line", () => forum);
    const { replies: [real] } = await page.evaluate(async (path) => (await fetch(path)).json(), `/api/posts/${post}/replies`);
    const replies = [real];
    const wrote = (body) => {
      replies.push({ ...real, id: replies.at(-1).id + 1_000_000, body });
      return { t: "reply", id: replies.at(-1).id, parent: post, root: post, n: 1 };
    };
    const tells = (message) => forum.send(JSON.stringify(message));
    const shown = (words) => main(page).locator(".post-card", { hasText: words }).first();
    const fine = (route) => route.fulfill({ json: { replies: [...replies], nextBefore: null } });
    const fails = (route) => { answers = fine; return route.fulfill({ status: 400, json: { error: "not now" } }); };
    me.allow({ method: "GET", path: new RegExp(`^/api/posts/${post}/replies$`), status: 400 });

    const untold = () => {
      wrote("came without a word");
      return { t: "hello", gap: true };
    };
    for (const [what, happens] of [["one that was announced", () => wrote("came while it was bad")], ["everything since the line was gone", untold]]) {
      answers = fails;
      asked = 0;
      tells(happens());
      await eventually(`${what} is asked for`, () => answers === fine);
      await page.clock.runFor(3000);
      await page.evaluate(() => fetch("/api/version"));
      assert.equal(asked, 1, `${what}: a forum in trouble gets a moment`);
      await page.clock.runFor(3000);
      await shown(replies.at(-1).body).waitFor();
    }

    // Two at once: the second is told while the first is still being read.
    let goOn;
    const held = new Promise((done) => { goOn = done; });
    asked = 0;
    const early = wrote("the slow one");
    const then = [...replies];
    answers = async (route) => { answers = fine; await held; return route.fulfill({ json: { replies: then, nextBefore: null } }); };
    tells(early);
    await eventually("the slow one is asked for", () => asked === 1);
    tells(wrote("right after it"));
    await page.clock.runFor(1000);
    goOn();
    await shown("the slow one").waitFor();
    await shown("right after it").waitFor();
  });
});

test("the live line: a slow or a second hello means something may be missed, and whoever wants it soonest wins", async () => {
  await onAPlayedPage("past-live-line", () => undefined, async (page) => {
    const gaps = await page.evaluate(async () => {
      const { createLive } = await import("/js/core/live.js");
      const [real, sockets, heard] = [Date.now, [], []];
      let time = real();
      Date.now = () => time;
      try {
        const live = createLive({ enabled: () => true, open: () => { sockets.push({ readyState: 1, send() {}, close() {} }); return sockets.at(-1); } });
        const hello = () => sockets.at(-1).onmessage({ data: '{"t":"hello","gap":false}' });
        live.on("hello", ({ gap }) => heard.push(gap));
        live.follow("guest");
        hello();
        live.leave();
        live.back();
        hello();
        live.follow("member:1");
        time += 10_000;
        hello();
        live.leave();
        return heard;
      } finally {
        Date.now = real;
      }
    });
    assert.deepEqual(gaps, [false, true, true]);
    assert.equal(await page.evaluate(async () => {
      const { soonest } = await import("/js/read/live-replies.js");
      return new Promise((done) => {
        const ask = soonest(() => done("soon"));
        ask(60_000);
        ask(0);
        setTimeout(done, 5000, "late");
      });
    }), "soon");
  });
});

test("a translation: one that failed is asked again, the original makes room and says its language, and off stays off", async () => {
  let answer = [400, { error: "not now" }];
  let isKept = false;
  await onAPlayedPage("past-translation", ({ path }) => {
    if (path.startsWith("/api/posts/7/translation?")) return answer;
    if (path === "/api/me/auto-translate") return isKept ? {} : [400, { error: "no" }];
    return undefined;
  }, async (page, asked) => {
    const FILE = "/js/read/translate.js";
    await page.evaluate(async (file) => {
      const text = Object.assign(document.createElement("p"), { id: "original", textContent: "buenos dias a todos" });
      document.querySelector("#main-content").replaceChildren(text);
      const render = (body) => [Object.assign(document.createElement("p"), { id: "translated", textContent: body })];
      (await import(file)).translatable({ post: { id: 7, body: text.textContent }, blocks: [text], from: "es", to: "en", render });
    }, FILE);
    const again = () => page.evaluate(async () => { (await import("/js/core/bus.js")).emit("auto-translate", true); });
    const [original, translated, toggle] = ["#original", "#translated", ".post-translation-toggle"].map((where) => main(page).locator(where));
    await eventually("it's asked for", () => asked.length === 1);
    await page.evaluate(() => fetch("/api/version"));
    assert.deepEqual([await original.isVisible(), await translated.count()], [true, 0]);
    answer = { translation: { body: "good morning everybody", from: "es", to: "en" } };
    await again();
    await translated.waitFor();
    assert.equal(asked.length, 2, "asked again after a no");
    assert.deepEqual([await original.isVisible(), await translated.getAttribute("lang")], [false, "en"], "one text at a time");
    await toggle.click();
    assert.deepEqual([await original.isVisible(), await translated.isVisible()], [true, false]);
    await toggle.click();
    assert.deepEqual([await original.isVisible(), await translated.isVisible()], [false, true]);
    await main(page).locator(".post-translation-off").click();
    const note = main(page).locator('[data-auto-translate="off"]');
    await note.waitFor();
    assert.deepEqual([await original.isVisible(), await translated.count()], [true, 0]);
    assert.ok((await note.textContent()).includes(say("autoTranslate.offNote", { language: "Spanish" })));
    await note.locator("button").click();
    await translated.waitFor();
    assert.equal(asked.length, 2, "it was still known");

    await pretendUser(page, { id: 9, username: "self_one", role: "member" });
    await draw(page, "read/translate", "translateSetting");
    const box = main(page).locator("input");
    const status = main(page).locator('[role="status"]');
    assert.equal(await box.isChecked(), true);
    await box.uncheck();
    await says(status, say("autoTranslate.saveError"));
    isKept = true;
    await box.check();
    await says(status, "");
    await answerOf(page, FILE, "followAccount", { autoTranslate: false });
    assert.equal(await answerOf(page, FILE, "translationOn"), false);
    await answerOf(page, FILE, "followAccount", { autoTranslate: true });
    assert.equal(await answerOf(page, FILE, "translationOn"), true, "the account's yes beats this browser's no");
  });
});

/** Puts nested elements on the page: ["tag", { attributes }, ...children or text]. */
const puts = (page, ...parts) => page.evaluate((all) => {
  const make = (part) => {
    if (typeof part === "string") return part;
    const [tag, attributes, ...children] = part;
    const made = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
    made.append(...children.map(make));
    return made;
  };
  document.querySelector("#main-content").replaceChildren(...all.map(make));
}, parts);
const styleOf = (page, selector, ...names) => main(page).locator(selector).first().evaluate((node, wanted) => {
  const style = getComputedStyle(node);
  return wanted.map((name) => style.getPropertyValue(name));
}, names);

test("on a phone: long words break, wide tables slide, and what's pressed can be told", async () => {
  await onAPlayedPage("past-looks-phone", () => undefined, async (page) => {
    const LONG = "w".repeat(300);
    await puts(page,
      ["ul", { class: "desk-cases-events" }, ["li", {}, LONG]],
      ["ul", { class: "api-keys-list" }, ["li", {}, LONG]],
      ["div", { class: "table-box" }, ["table", { class: "leaderboard-table" }, ["tbody", {}, ["tr", {}, ...Array.from({ length: 9 }, (_, n) => ["td", {}, `column_number_${n}`])]]]],
      ["div", { class: "form-actions" }, ["input", { class: "api-keys-name" }], ["button", {}, "make"]],
      ["details", { class: "post-timers" }, ["summary", {}, "timers"]],
      ["nav", { class: "desk-nav" }, ["ul", { class: "desk-nav-list" }, ["li", {}, ["a", { class: "desk-nav-link", href: "#a" }, "one"]], ["li", {}, ["a", { class: "desk-nav-link desk-nav-active", href: "#b" }, "two"]]]],
    );
    const width = await main(page).evaluate((node) => node.clientWidth);
    for (const list of [".desk-cases-events", ".api-keys-list"]) {
      const wide = await main(page).locator(list).evaluate((node) => node.scrollWidth);
      assert.ok(wide <= width, `${list} is ${wide} px on ${width}`);
    }
    assert.deepEqual(await styleOf(page, ".api-keys-list", "list-style-type", "padding-inline-start"), ["none", "0px"]);
    const table = await main(page).locator(".leaderboard-table").evaluate((node) => [node.offsetWidth, node.scrollWidth]);
    assert.ok(table[0] <= width && table[1] > table[0], `the table slides in itself: ${table} on ${width}`);
    const [name, make] = await Promise.all([".api-keys-name", ".form-actions button"].map((where) => main(page).locator(where).boundingBox()));
    assert.ok(make.y >= name.y + name.height, "the key's name has a line of its own");
    assert.notDeepEqual(await styleOf(page, ".post-timers", "padding-top", "padding-left"), ["0px", "0px"]);
    const [here, there] = [await styleOf(page, ".desk-nav-active", "background-color", "color"), await styleOf(page, ".desk-nav-link", "background-color", "color")];
    assert.notEqual(here[0], there[0], "where you are looks different");
    assert.equal(here[1], "rgb(255, 255, 255)");
    assert.equal((await styleOf(page, ".desk-nav-active", "border-top-color"))[0], here[0], "white words on a filled button");
  }, { size: { width: 390, height: 800 } });
});

test("right to left: code, addresses and mixed lists keep their own way, and the arrows aren't turned twice", async () => {
  await onAPlayedPage("past-looks-rtl", () => undefined, async (page) => {
    await page.evaluate(() => { document.documentElement.dir = "rtl"; });
    await puts(page,
      ["p", {}, ["samp", {}, "a + b"]], ["div", { class: "md-list-item" }, "one"],
      ["input", { type: "email", placeholder: " ", value: "a@example.org" }], ["input", { type: "password", placeholder: " ", value: "x" }],
      ["dialog", { class: "attachment-lightbox", open: "" }, ["button", { class: "lightbox-step lightbox-previous" }, "<"], ["button", { class: "lightbox-step lightbox-next" }, ">"]],
      ["div", { class: "profile-identity", style: "" }, ["p", { class: "profile-status" }, "a status"]],
    );
    assert.deepEqual(await styleOf(page, "samp", "direction", "unicode-bidi"), ["ltr", "isolate"]);
    assert.deepEqual(await styleOf(page, ".md-list-item", "unicode-bidi"), ["plaintext"]);
    for (const type of ["email", "password"]) assert.deepEqual(await styleOf(page, `input[type=${type}]`, "direction"), ["ltr"], type);
    for (const step of [".lightbox-previous", ".lightbox-next"]) assert.deepEqual(await styleOf(page, step, "scale", "transform"), ["none", "none"], step);
    assert.deepEqual(await styleOf(page, ".profile-status", "flex-grow", "flex-basis"), ["1", "224px"], "a status has room next to the picture");
  });
});

test("a world: its view lets go when you leave, and one that's too slow or too big says which", async () => {
  await onAPlayedPage("past-world", ({ path }) => (path === "/api/attachments/5" ? { any: "bytes" } : undefined), async (page) => {
    const plays = (path, body) => page.route((url) => url.pathname === path, (route) => route.fulfill({ contentType: "text/javascript", body }));
    await plays("/js/vendor/three/three.module.js", "export default {};");
    await plays("/polytoria/world/viewer.js", "export const createViewer = (three, box) => { box.append('drawn'); return { drawn: 1, select() {}, dispose() { globalThis.letGo = (globalThis.letGo ?? 0) + 1; } }; };");
    await plays("/polytoria/world/explorer.js", "export const createExplorer = () => ({ select() {} });");
    await plays("/polytoria/world/parse-worker.js", "onmessage = () => postMessage({ ok: true, world: { root: { children: [] } } });");
    await draw(page, "text/poly-world-card", "worldCard", { url: "/api/attachments/5" });
    await main(page).locator(".embed-world-load").click();
    await main(page).locator(".embed-world-view", { hasText: "drawn" }).waitFor();
    assert.equal(await page.evaluate(() => globalThis.letGo), undefined);
    await main(page).evaluate((node) => { node.replaceChildren(); });
    await eventually("the graphics card is let go", () => page.evaluate(() => globalThis.letGo === 1));

    for (const [name, words] of [["TimeoutError", "embed.worldTooSlow"], ["TooBigError", "embed.worldTooBig"], ["Error", "embed.worldFailed"]]) {
      await page.evaluate(async (kind) => {
        const { worldCard } = await import("/js/text/poly-world-card.js");
        const breaks = async () => ({ openWorld: async () => { throw Object.assign(new Error("no"), { name: kind }); } });
        document.querySelector("#main-content").replaceChildren(worldCard({ url: "/api/attachments/5" }, breaks));
      }, name);
      await main(page).locator(".embed-world-load").click();
      await says(main(page).locator(".embed-error"), say(words), name);
    }
  });
});

test("a post you left before it was ready stays off the page you're on now", async () => {
  await onAPlayedPage("past-left-post", ({ path }) => {
    if (path === "/api/posts/7") return { id: 7, body: "too late", board: "general", parent: null, author: { id: 3, username: "somebody" }, replies: [], createdAt: "2026-01-01T00:00:00Z", visibility: "public" };
    return undefined;
  }, async (page, asked) => {
    let goOn;
    const held = new Promise((done) => { goOn = done; });
    await page.route((url) => url.pathname === "/js/read/thread-staff.js", async (route) => { await held; await route.fallback(); });
    await page.evaluate(async () => {
      const { PAGES } = await import("/js/read/post.js");
      const main = document.querySelector("#main-content");
      main.replaceChildren("another page");
      globalThis.left = new AbortController();
      const user = { id: 5, username: "helper", role: "admin" };
      globalThis.opening = PAGES.post({ main, route: { name: "post", id: 7 }, user, signal: globalThis.left.signal, navigate() {} }).catch(() => {});
    });
    await eventually("the post is asked for", () => asked.some(({ path }) => path === "/api/posts/7"));
    await page.evaluate(() => fetch("/api/version"));
    await page.evaluate(() => { globalThis.left.abort(); });
    goOn();
    await page.evaluate(() => globalThis.opening);
    assert.equal(await main(page).textContent(), "another page");
  });
});

test("small things: a $ inside code ends no math, a reply's marks aren't in its preview, a level that didn't save goes back, a tag nobody made is an empty page", async () => {
  let level = [400, { error: "no" }];
  await onAPlayedPage("past-small", ({ method, path }) => {
    if (path === "/api/board-watch") return method === "GET" ? { levels: { help: "watch" } } : level;
    if (path === "/api/banner") return { banner: { postId: 77, excerpt: "read this" } };
    if (path.startsWith("/api/tags/nobodymadethis")) return [404, { error: "not found" }];
    return undefined;
  }, async (page) => {
    const math = await answerOf(page, "/js/text/math.js", "splitMath", "so $x + `a$b` + y$ is");
    assert.deepEqual(math.map((part) => part.raw ?? part), ["so ", "$x + `a$b` + y$", " is"]);
    await showText(page, "so $1 or `a$b` it is");
    assert.equal(await page.locator("#card .math-inline").count(), 0);
    assert.equal(await answerOf(page, "/js/shared/markdown-core.js", "plainWords", "**loud** and `code` and ||secret|| [there](https://a.example/x)"), "loud and code and ▒▒▒ there");

    await switchOn(page, "category-notification-levels", "hashtags");
    await drawPage(page, "read/feed", "category", { route: { name: "category", board: "help" }, user: { id: 5, username: "looker", role: "member" } });
    const watch = page.locator(".board-watch-select");
    await eventually("what you chose before is chosen", async () => await watch.isEnabled() && await watch.inputValue() === "watch");
    await watch.selectOption("mute");
    await says(page.locator(".board-watch-status"), say("boardWatch.failed"));
    await eventually("it goes back", async () => await watch.isEnabled() && await watch.inputValue() === "watch");
    level = {};
    await watch.selectOption("mute");
    await says(page.locator(".board-watch-status"), say("boardWatch.saved"));

    await drawPage(page, "read/lists", "tag", { route: { name: "tag", slug: "nobodymadethis" } });
    await main(page).getByRole("heading", { name: "#nobodymadethis" }).waitFor();

    // A Polytoria script has Lua's colours, and what runs it looks like a button.
    await showText(page, "```polytoria\nlocal count = 1\n```");
    await page.locator("#card pre .token.keyword", { hasText: "local" }).waitFor();
    assert.ok(await page.locator("#card .polytoria-run").evaluate((run) => {
      const other = Object.assign(document.createElement("button"), { className: "button button-secondary", textContent: "x" });
      run.after(other);
      const look = (button) => { const { backgroundColor, borderTopColor, color } = getComputedStyle(button); return [backgroundColor, borderTopColor, color].join(); };
      return look(run) === look(other);
    }));

    // A post can be up before the forum says which one is in the banner.
    await switchOn(page, "banner");
    assert.deepEqual(await page.evaluate(async () => {
      const { loadBanner, paintBannerButton } = await import("/js/core/shell.js");
      const buttons = ["77", "78"].map((postId) => Object.assign(document.createElement("button"), { id: `on-${postId}` }));
      buttons.forEach((button, index) => { button.dataset.postId = ["77", "78"][index]; paintBannerButton(button); });
      document.querySelector("#main-content").replaceChildren(...buttons);
      await loadBanner();
      return buttons.map((button) => [button.textContent, button.dataset.action]);
    }), [[say("banner.remove"), "banner-clear"], [say("banner.make"), "banner-set"]]);
  });
});

test("writing: a folder says it's made and gone, a poll's window is empty the next time, a picture says it needs a line", async () => {
  const { person: me, id } = await newMember("pastwrites");
  await me.run("past-writing", async () => {
    const { page } = me;
    const [post, other] = await putPosts([{ by: id, body: unique("a post to answer") }, { by: id, body: "nothing like it" }]);
    await page.goto(`${BASE_URL}/`);
    for (const saved of [post, other]) await page.evaluate(async (path) => {
      const { csrfToken } = await (await fetch("/api/session")).json();
      await fetch(path, { method: "PUT", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken }, body: "{}" });
    }, `/api/posts/${saved}/bookmark`);
    await me.goto("/bookmarks");
    const search = page.locator("#saved-search-input");
    // What stands before a text in a card touches its first word.
    await search.fill("nothing");
    await card(me, post).waitFor({ state: "hidden" });
    assert.equal(await card(me, other).isVisible(), true, "found by its first word");
    await search.fill("");
    await card(me, post).waitFor();
    await answering(me, [unique("reading")], () => page.click('[data-action="folder-create"]'));
    await page.waitForURL(/folder=\d+$/);
    await isSaid(page, say("folders.created"));
    await answering(me, [true], () => page.click('[data-action="folder-delete"]'));
    await page.waitForURL(/\/bookmarks$/);
    await isSaid(page, say("folders.deleted"));

    await me.goto("/");
    const open = page.locator('form[data-form="post-create"] [data-action="open-poll-dialog"]').first();
    await open.click();
    await page.locator("#poll-dialog[open]").waitFor();
    for (const [where, words] of [["question", "tea?"], ["option-1", "yes"], ["option-2", "no"]]) await page.fill(`#poll-${where}`, words);
    await page.click('#poll-dialog [data-action="confirm-poll-dialog"]');
    await isSaid(page, say("composer.pollAttached"));
    await open.click();
    await page.locator("#poll-dialog[open]").waitFor();
    assert.deepEqual([await page.inputValue("#poll-question"), await page.inputValue("#poll-option-1")], ["", ""], "the next poll starts empty");
    await page.keyboard.press("Escape");

    await me.goto(`/posts/${post}`);
    const form = page.locator(`form[data-form="reply"][data-post-id="${post}"]`);
    await form.locator("textarea").fill("with a picture");
    await form.locator('input[type="file"]').first().setInputFiles(uniquePicture());
    await form.locator(".composer-file, .attachment-preview, .composer-files li").first().waitFor();
    await me.context.setOffline(true);
    await form.locator('button[type="submit"]').click();
    await isRefused(page, say("offline.picturesNeedSignal"));
    assert.equal(await form.locator("textarea").inputValue(), "with a picture", "it's all still there");
    await me.context.setOffline(false);
    await form.locator("textarea").fill("");

    // What this browser kept for the member goes with them.
    await page.evaluate(async () => {
      const { device } = await import("/js/core/storage.js");
      device.set("community-emoji.v1", JSON.stringify({ at: Date.now(), emoji: [{ name: "pastonly", url: "/api/emoji/i/9?v=1" }] }));
    });
    const front = page.waitForURL(`${BASE_URL}/`);
    await page.locator('[data-action="logout"]').first().evaluate((button) => button.click());
    await front;
    await page.locator("#main-content .post-list, #main-content .empty-state").first().waitFor();
    assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage }).includes("pastonly")), false, "the emoji of whoever was here");
  });
});

test("the line can go before you press Send for the first time: the reply still waits", async () => {
  const { person: me, id } = await newMember("pastnoline");
  await me.run("past-first-send", async () => {
    const { page } = me;
    const [post] = await putPosts([{ by: id, body: unique("in a tunnel") }]);
    const parts = [];
    page.on("request", (request) => { parts.push(new URL(request.url()).pathname); });
    await me.goto(`/posts/${post}`);
    await eventually("what sends a reply comes in by itself", () => parts.includes("/js/write/send.js"));
  });
});
