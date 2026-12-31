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

// The parts every page stands on, looked at closely: what's asked again and
// what isn't, what's kept on the device and what's let go, the questions
// before something is lost, badges, menus, the keyboard, and the small rules
// the server and the page share.
/* global KeyboardEvent, document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { BASE_URL, closeBrowser } from "./browser.js";
import { newMember } from "./deep-read-kit.js";
import { answerOf, focusIsOn, onAPage, played, styleOf } from "./deep-page1-kit.js";
import { eventually, saves } from "./kit.js";
import { OWNER } from "./people.js";

after(closeBrowser);

test("the rules the page and the server share: boards, addresses, languages, reactions, links", () => onAPage("page1-rules", async (page) => {
  const ask = (path, name, ...words) => answerOf(page, `/js/${path}.js`, name, ...words);
  const boards = async (user) => (await ask("core/boards", "boardChoices", user)).map(({ value }) => value);
  assert.deepEqual(await boards({ role: "member" }), ["general", "game-dev", "showcase", "help", "suggestions", "vertexia-general", "vertexia-off-topic", "vertexia-showcases", "vertexia-trading"], "only staff post in the news and in polls");
  for (const role of ["owner", "admin"]) assert.deepEqual((await boards({ role })).slice(5, 7), ["updates", "polls"], role);
  for (const [role, staff] of [["owner", true], ["admin", true], ["member", false]]) assert.equal(await ask("core/state", "isStaff", { role }), staff, role);

  for (const [path, search, wanted] of [
    ["/", "?view=latest", { name: "home", view: "latest" }], ["/c/general", "?view=new", { name: "category", board: "general", view: "new" }],
    ["/c/general", "?view=odd", { name: "category", board: "general" }], ["/c/suggestions", "?view=latest", { name: "category", board: "suggestions" }],
    ["/c/nowhere", "", { name: "not-found" }], ["/posts/12", "", { name: "post", id: 12 }], ["/posts/12x", "", { name: "not-found" }],
    ["/users/some%20one", "", { name: "profile", username: "some one" }], ["/tag/a", "", { name: "not-found" }], ["/tag/ab", "", { name: "tag", slug: "ab" }],
    ["/join", "?ref=no%20good", { name: "join", ref: "" }], ["/", "?settings", { name: "settings" }], ["/", "?q=+hi+", { name: "search", query: "hi" }],
  ]) assert.deepEqual(await ask("shared/routes", "pageAt", path, search), wanted, path + search);

  const signIn = (name) => page.evaluate(async (pageName) => {
    const meta = document.querySelector('meta[name="site-settings"]') ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "site-settings" }));
    meta.content = JSON.stringify({ login_required: true });
    const { guestMustSignIn } = await import("/js/core/site.js");
    const answers = [guestMustSignIn(pageName, null), guestMustSignIn(pageName, { id: 1 })];
    meta.content = "{}";
    return [...answers, guestMustSignIn(pageName, null)];
  }, name);
  for (const name of ["home", "post", "about", "profile", "admin"]) assert.deepEqual(await signIn(name), [true, false, false], `${name} on a members-only forum`);
  for (const name of ["signin", "setup", "join", "terms", "privacy", "copyright", "take-it-down", "kids-consent", "kids-setup", "kids-parent", "recover-owner"]) {
    assert.deepEqual(await signIn(name), [false, false, false], `${name} is open on a members-only forum too`);
  }

  for (const [raw, wanted] of [["//elsewhere.example/x", ""], ["/terms", "/terms"], ["http://plain.example/", ""], ["https://a:b@c.example/", ""], [" https://good.example/rules ", "https://good.example/rules"]]) {
    assert.equal(await ask("shared/legal-url", "safeLegalUrl", raw), wanted, raw);
  }
  for (const [raw, wanted] of [["//elsewhere.example", null], ["/rules", "/rules"], ["https://good.example/a", "https://good.example/a"], ["http://plain.example", null], ["https://x.example/ a", null]]) {
    assert.equal(await ask("core/menu-links", "safeMenuHref", raw), wanted, raw);
  }
  assert.equal(await ask("shared/featured-link", "featuredLinkHost", "https://www.example.com/a"), "example.com", "no www. on a profile");
  assert.equal(await ask("shared/featured-link", "safeFeaturedLink", "https://me:pw@example.com/"), "");
  assert.deepEqual(await page.evaluate(async () => (await import("/js/shared/profile-header.js")).PROFILE_HEADER_STYLES.slice()), ["", "tint", "dots", "stripes", "grid"]);

  assert.deepEqual(await ask("shared/reaction-set", "reactionSet", "👍 👍 🎉"), ["👍", "🎉"], "the same reaction once");
  assert.deepEqual(await ask("shared/reaction-set", "reactionSet", "👍 nope"), ["❤️", "👍", "😆", "😮", "👏", "🎊", "🤗"], "words aren't reactions");
  assert.equal(await ask("shared/reaction-set", "mainReaction", "nope"), "❤️");

  for (const [raw, member, wanted] of [
    ["bookmarks|posted", true, ["latest", "new", "bookmarks", "posted"]], ["bookmarks|new", false, ["new"]], ["", false, ["latest", "new"]],
    ["new|latest|new", true, ["new", "latest"]], ["hot|posted", false, ["latest", "new"]],
  ]) assert.deepEqual(await ask("shared/top-menu", "topMenuItems", raw, member), wanted, raw);
  assert.equal(await ask("shared/top-menu", "homepageView", "posted|new|latest", ""), "new");
  assert.equal(await ask("shared/top-menu", "homepageView", "new", "latest"), "latest");

  for (const [tag, wanted] of [["nb-NO", "no"], ["nn", "no"], ["iw", "he"], ["fil", "tl"], ["pt_BR", "pt"], ["xx", null]]) {
    assert.equal(await ask("shared/translate-languages", "modelLanguage", tag), wanted, tag);
  }
  const prose = async (text) => (await ask("shared/translate-pieces", "piecesOf", text)).filter((piece) => piece.prose).map((piece) => piece.text);
  assert.deepEqual(await prose("- hey @some_one, look at `code` and :owo: on https://a.example/x"), ["hey", ", look at", "and", "on"], "names, code, emoji and links aren't translated");
  assert.deepEqual(await prose("# big\n```\nin code\n```\nsee [the page](https://a.example)"), ["big", "see", "the page"]);
  for (const [code, way] of [["he", "rtl"], ["ar", "rtl"], ["fa", "rtl"], ["ur", "rtl"], ["dv", "rtl"], ["de", "ltr"]]) assert.equal(await ask("core/i18n", "directionOf", code), way, code);
  for (const [tag, wanted] of [["pt-BR", "pt"], ["zh-TW", "zh-Hant"], ["zh", "zh-Hans"], ["no", "nb"], ["iw", "he"], ["sr-Latn-RS", "sr-Latn"], ["sr_RS", "sr"], ["xx", null]]) assert.equal(await ask("core/i18n", "matchLocale", tag), wanted, tag);

  assert.equal(await ask("core/not-found", "wordsInPath", "/c/old-game_jam/results/2024/final/best/of-all.html"), "old game jam results 2024");
  assert.equal(await ask("shared/shortcodes", "shortcodePicture", "colon_three"), "/img/moremoji/owo.svg");
  assert.equal(await ask("shared/shortcodes", "shortcodePicture", "trans_flag"), "/img/twemoji-flags/trans_flag.svg");
  assert.equal(await ask("shared/shortcodes", "shortcodePicture", "nothing_like_it"), null);
  assert.deepEqual(await ask("core/tooltips", "tooltipPlace", { top: 100, bottom: 120, left: 300, width: 20 }, { width: 100, height: 30 }, 1000), { left: 260, top: 64 });
  assert.deepEqual(await ask("core/tooltips", "tooltipPlace", { top: 10, bottom: 30, left: 0, width: 20 }, { width: 100, height: 30 }, 1000), { left: 8, top: 36 }, "no room above: under the badge");
  assert.equal((await ask("core/tooltips", "tooltipPlace", { top: 100, bottom: 120, left: 980, width: 20 }, { width: 100, height: 30 }, 1000)).left, 892, "never past the right edge");
}));

test("asking: a server that stumbles is asked again, a clear no isn't, and a send keeps its own key", () => onAPage("page1-asking", async (page) => {
  const seen = [];
  const answers = { stumble: [500, 503, 200], refuse: [404], send: [500, 201], once: [500] };
  await page.route("**/api/pretend/**", (route) => {
    const request = route.request();
    const name = request.url().split("/").at(-1);
    const status = answers[name].shift() ?? 200;
    seen.push([name, request.headers()["idempotency-key"] ?? null, request.postData()]);
    return route.fulfill({ status, json: status < 400 ? { fine: name } : { error: "raw words", code: "no_such_code", left: 3 } });
  });
  const ask = (path, options) => page.evaluate(async (call) => {
    const { api } = await import("/js/core/api.js");
    return api(call.path, call.options).catch(({ message, status, left }) => ({ message, status, left }));
  }, { path, options });
  assert.deepEqual(await ask("/api/pretend/stumble"), { fine: "stumble" });
  assert.deepEqual(await ask("/api/pretend/refuse"), { message: "raw words", status: 404, left: 3 });
  assert.deepEqual(await ask("/api/pretend/send", { method: "POST", body: { a: 1 }, idempotencyKey: "key-one" }), { fine: "send" });
  assert.equal((await ask("/api/pretend/once", { method: "POST", body: {} })).status, 500);
  assert.deepEqual(seen, [
    ["stumble", null, null], ["stumble", null, null], ["stumble", null, null], ["refuse", null, null],
    ["send", "key-one", '{"a":1}'], ["send", "key-one", '{"a":1}'], ["once", null, "{}"],
  ], "what is safe to send twice is, with the same key, and the rest isn't");
  await page.unroute("**/api/pretend/**");
  await played(page, "/api/pretend/words", () => [409, { error: "raw words", code: "username_taken" }]);
  assert.equal((await ask("/api/pretend/words")).message, say("errors.usernameTaken"), "a known no is said in the reader's words");
  await page.route("**/api/pretend/nothing", (route) => route.fulfill({ status: 204 }));
  assert.equal(await ask("/api/pretend/nothing"), null, "nothing to say isn't a mistake");
  await page.unrouteAll();
}));

test("what the device keeps: everything of one name goes, a stored thing can be thrown away, waiting replies go in order", () => onAPage("page1-kept", async (page) => {
  assert.deepEqual(await page.evaluate(async () => {
    const { device } = await import("/js/core/storage.js");
    for (const key of ["page1:a", "page1:b", "page2:a"]) device.set(key, "1");
    device.removeAll("page1:");
    const left = ["page1:a", "page1:b", "page2:a"].map(device.get);
    device.remove("page2:a");
    return [...left, device.get("page2:a")];
  }), [null, null, "1", null]);
  assert.deepEqual(await page.evaluate(async () => {
    const { openStore } = await import("/js/core/database.js");
    const store = openStore("page1-check", "things");
    await store.set("a", { n: 1 });
    await store.set("b", { n: 2 });
    await store.remove("a");
    const left = [await store.get("a") ?? null, await store.all()];
    await store.clear();
    return [...left, await store.all()];
  }), [null, [{ n: 2 }], []]);
  assert.deepEqual(await page.evaluate(async () => {
    const { on, emit } = await import("/js/core/bus.js");
    const heard = [];
    const stop = on("page1", (word) => heard.push(`one ${word}`));
    on("page1", (word) => heard.push(`two ${word}`));
    emit("page1", "a");
    stop();
    emit("page1", "b");
    return heard;
  }), ["one a", "two a", "two b"], "everyone who listens hears it");
  assert.deepEqual(await page.evaluate(async () => {
    const { createRegistry } = await import("/js/core/pages.js");
    let tries = 0;
    const load = async () => {
      tries += 1;
      if (tries === 1) throw new Error("no signal");
      return { ACTIONS: { press: "done" } };
    };
    const registry = createRegistry([{ modules: [[load, { actions: ["press"] }]] }], { onHookError() {} });
    const first = await registry.find("actions", "press").catch(({ message }) => message);
    return [first, await registry.find("actions", "press"), await registry.find("actions", "press"), tries];
  }), ["no signal", "done", "done", 2], "code that didn't load is asked for again at the next press");

  const offline = await page.evaluate(async () => {
    const memory = () => {
      const all = new Map();
      return {
        get: async (key) => all.get(key), all: async () => [...all.values()], set: async (key, value) => { all.set(key, value); },
        remove: async (key) => { all.delete(key); }, clear: async () => { all.clear(); },
      };
    };
    const kept = await import("/js/core/offline-store.js");
    const box = await import("/js/core/outbox.js");
    kept.useStores({ threads: memory(), outbox: memory() });
    await kept.setOwner(5);
    const thread = (id, author, replies = []) => ({ id, author: { id: author }, replies: replies.map(([reply, by]) => ({ id: reply, author: { id: by } })) });
    await kept.saveThread(thread(1, 7));
    await kept.saveThread(thread(2, 8, [[21, 7], [22, 9]]));
    await kept.saveThread({ ...thread(3, 8), visibility: "private" });
    const half = thread(4, 8, [[41, 9], [42, 9]]);
    half.replies[0].visibility = "private";
    await kept.saveThread(half);
    await kept.forgetAuthor(7);
    const left = (await kept.savedThreads()).map(({ id, post }) => [id, post.replies.map((reply) => reply.id)]).sort(([a], [b]) => a - b);
    const now = Date.now();
    await box.queueReply({ threadId: 2, targetId: 2, body: "second", key: "a" }, now + 20);
    await box.queueReply({ threadId: 2, targetId: 2, body: "first", key: "b" }, now + 10);
    await box.queueReply({ threadId: 3, targetId: 3, body: "elsewhere", key: "c" }, now + 30);
    const waiting = (await box.waitingReplies(2)).map(({ body }) => body);
    const went = [];
    const sent = (await box.sendWaiting(async ({ body }) => {
      went.push(body);
      if (body === "second") throw Object.assign(new Error("locked"), { status: 403 });
    })).map(({ body }) => body);
    const after = (await box.waitingReplies(2)).map(({ body, state, error }) => [body, state, error]);
    await box.queueReply({ threadId: 5, targetId: 5, body: "no signal", key: "d" }, now + 40);
    await box.queueReply({ threadId: 5, targetId: 5, body: "after it", key: "e" }, now + 50);
    const tried = [];
    await box.sendWaiting(async ({ body }) => {
      tried.push(body);
      throw new TypeError("Failed to fetch");
    });
    const still = (await box.waitingReplies(5)).map(({ body, state }) => [body, state]);
    return { left, waiting, went, sent, after, tried, still };
  });
  assert.deepEqual(offline, {
    left: [[2, [22]], [4, [42]]], waiting: ["first", "second"], went: ["first", "second", "elsewhere"], sent: ["first", "elsewhere"], after: [["second", "failed", "locked"]],
    tried: ["no signal"], still: [["no signal", "waiting"], ["after it", "waiting"]],
  }, "somebody you block goes from the saved copies, and what waits goes out oldest first");
}));

test("pictures before they go: three, of a sane size, with the board they were meant for", () => onAPage("page1-files", async (page) => {
  assert.deepEqual(await page.evaluate(async () => {
    const { addPictures, uploadBody } = await import("/js/core/composer-files.js");
    const picture = (name, type = "image/png") => new File(["x"], name, { type });
    const four = addPictures([], ["a", "b", "c", "d"].map((name) => picture(name)));
    const withOne = addPictures([picture("z")], [picture("a"), picture("b")], 1);
    const form = uploadBody({ body: "words", board: "help", files: [picture("a.png")], gifs: [4, 5] });
    return {
      four: [four.files.length, four.notices.length], withOne: [withOne.files.length, withOne.notices.length], wrong: addPictures([], [picture("a.txt", "text/plain")]).files.length,
      form: form instanceof FormData && [...form].map(([name, value]) => [name, value instanceof File ? value.name : value]),
      plain: [uploadBody({ body: "words", board: "help" }), uploadBody({ body: "words" })],
    };
  }), {
    four: [3, 1], withOne: [2, 1], wrong: 0, form: [["body", "words"], ["board", "help"], ["images", "a.png"], ["gifIds", "4"], ["gifIds", "5"]],
    plain: [{ body: "words", board: "help" }, { body: "words" }],
  });
  assert.deepEqual(await page.evaluate(async () => {
    const { prepareImageUpload } = await import("/js/core/upload-prep.js");
    const canvas = Object.assign(document.createElement("canvas"), { width: 8, height: 8 });
    canvas.getContext("2d");
    const blob = await new Promise((done) => { canvas.toBlob(done, "image/png"); });
    let wish;
    const shrink = async (file, options) => {
      wish = { side: options.maxWidthOrHeight, mb: options.maxSizeMB, exif: options.preserveExif };
      return file;
    };
    const ready = await prepareImageUpload(new File([blob], "me.png"), { shrink, isAnimated: async () => false, placeIn: async () => null });
    const small = { ...wish };
    wish = null;
    const gif = new File(["GIF89a and then some"], "moves.gif");
    const kept = await prepareImageUpload(gif, { shrink, isAnimated: async () => false, placeIn: async () => null });
    return { wish: small, name: ready.name, type: ready.type, gifAsItWas: kept === gif && wish === null };
  }), { wish: { side: 2560, mb: 2, exif: false }, name: "me.png", type: "image/png", gifAsItWas: true }, "a photo is made smaller and loses where it was taken");
}));

test("the page's own parts: a line that says what went wrong, words typed before the page was ready, emoji, a question, a badge", () => onAPage("page1-parts", async (page) => {
  assert.equal(await page.locator(".stale-build-banner").count(), 0, "the newest version doesn't ask for a reload");
  const lines = (words, isError) => page.evaluate(async (call) => {
    (await import("/js/core/dom.js")).setMessage(call.words, call.isError);
    return ["#status-message", "#error-message"].map((id) => document.querySelector(id).textContent);
  }, { words, isError });
  assert.deepEqual(await lines("it went wrong", true), ["", "it went wrong"]);
  assert.deepEqual(await lines("it went well", false), ["it went well", ""]);
  await lines("", false);

  assert.deepEqual(await page.evaluate(async () => {
    const { keepFirstScreen } = await import("/js/core/first-screen.js?a-second-one");
    const input = (id, value = "") => Object.assign(document.createElement("input"), { id, defaultValue: value });
    const root = document.createElement("div");
    const painted = Object.assign(document.createElement("div"), { className: "first-screen" });
    painted.append(input("typed"), input("known"));
    root.append(painted);
    document.querySelector("main").append(root);
    painted.querySelector("#typed").value = "early words";
    painted.querySelector("#known").value = "mine";
    painted.querySelector("#typed").focus();
    painted.querySelector("#typed").setSelectionRange(2, 5);
    const kept = keepFirstScreen(root);
    root.append(input("typed"), input("known", "filled in by the page"));
    const field = root.querySelector("#typed");
    const answer = [kept, root.querySelectorAll(".first-screen").length, field.value, document.activeElement === field, field.selectionStart, field.selectionEnd, root.querySelector("#known").value];
    root.remove();
    return answer;
  }), [true, 0, "early words", true, 2, 5, "filled in by the page"], "what you typed before the page was ready is still there");

  await page.route("**/api/emoji", (route) => route.fulfill({ json: { emoji: [{ name: "page_one", url: "/api/emoji/i/1?v=a" }, { name: "Bad Name", url: "/api/emoji/i/2?v=a" }, { name: "odd_place", url: "https://elsewhere.example/x.png" }] } }));
  await page.route("**/api/emoji/i/1?v=a", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' }));
  assert.deepEqual(await page.evaluate(async () => {
    const emoji = await import("/js/core/emoji.js");
    emoji.forgetCustomEmoji();
    await emoji.loadCustomEmoji({ force: true });
    const box = Object.assign(document.createElement("div"), { className: "post-body" });
    const code = Object.assign(document.createElement("code"), { textContent: ":page_one:" });
    const block = Object.assign(document.createElement("pre"), { textContent: ":page_one:" });
    box.append("hi :page_one: and :odd_place: at 10:30:45 ", code, block);
    const root = document.createElement("div");
    root.append(box);
    document.querySelector("main").append(root);
    emoji.upgradeEmoji(root);
    const answer = [emoji.customEmojiList().map(({ name }) => name), box.textContent, [...box.querySelectorAll("img")].map((node) => node.alt), code.querySelectorAll("img").length + block.querySelectorAll("img").length];
    root.remove();
    emoji.forgetCustomEmoji();
    return answer;
  }), [["page_one"], "hi  and :odd_place: at 10:30:45 :page_one::page_one:", [":page_one:"], 0], "own emoji show, also not in code, and what isn't one stays as typed");
  await page.unrouteAll();

  const icon = page.locator('link[rel="icon"]').first();
  const plain = await icon.getAttribute("href");
  const unread = (count, hidden) => page.evaluate(async (call) => {
    Object.defineProperty(document, "hidden", { configurable: true, value: call.hidden });
    const { setCountsInTab } = await import("/js/core/tabs.js");
    setCountsInTab(true);
    const { setUnread } = await import("/js/core/nav.js");
    setUnread(call.count);
  }, { count, hidden });
  await unread(3, true);
  await eventually("a tab in the background wears the number", async () => (await icon.getAttribute("href")).startsWith("data:image/png"));
  assert.match(await page.title(), /^\(3\) /);
  await unread(3, false);
  await eventually("and takes it off when you look at it", async () => (await icon.getAttribute("href")) === plain);
  await unread(120, true);
  assert.match(await page.title(), /^\(99\+\) /);
  await unread(0, false);
  assert.doesNotMatch(await page.title(), /^\(/);

  const question = (kind) => page.evaluate(async (what) => {
    const { askFirst } = await import("/js/core/dialogs.js");
    globalThis.answered = 0;
    askFirst("sure?", "it's gone after this", what, () => new Promise((done) => {
      globalThis.answered += 1;
      globalThis.finish = done;
    }));
  }, kind);
  const dialog = page.locator("#confirm-dialog");
  const yes = { delete: dialog.locator("#confirm-delete"), block: dialog.locator("#confirm-block") };
  for (const [kind, shown, hidden] of [["block", yes.block, yes.delete], ["delete", yes.delete, yes.block], ["unblock", yes.delete, yes.block]]) {
    await question(kind);
    assert.deepEqual([await shown.isVisible(), await hidden.isVisible(), await shown.textContent()], [true, false, say(`common.${kind}`)], kind);
    assert.deepEqual([await dialog.locator("h2").textContent(), await dialog.locator("p").textContent()], ["sure?", "it's gone after this"]);
    await shown.click();
    await eventually("it was asked", () => page.evaluate(() => globalThis.answered === 1));
    assert.equal(await shown.isDisabled(), true, "it can't be pressed twice while it works");
    await page.evaluate(() => globalThis.finish());
    await eventually("it can be pressed again", async () => !await shown.isDisabled());
    await dialog.locator('[data-action="confirm-cancel"]').click();
    await dialog.waitFor({ state: "hidden" });
  }

  await page.evaluate(async () => {
    const badge = Object.assign(document.createElement("span"), { className: "role-badge", title: "what this badge means", textContent: "badge" });
    document.querySelector("main").prepend(badge);
    (await import("/js/core/tooltips.js")).prepareTooltips(document);
  });
  const badge = page.locator("main .role-badge").first();
  const tip = page.locator(".forum-tooltip");
  await badge.focus();
  await tip.waitFor();
  assert.deepEqual([await tip.textContent(), await styleOf(tip, "position"), await badge.getAttribute("title")], ["what this badge means", "fixed", null]);
  assert.equal(await tip.evaluate((node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    node.style.pointerEvents = "auto";
    return document.elementFromPoint(left + width / 2, top + height / 2) === node;
  }), true, "the words lie over the page, not under it");
  assert.equal(await badge.getAttribute("aria-describedby"), await tip.getAttribute("id"));
  await page.keyboard.press("Escape");
  await tip.waitFor({ state: "detached" });
}));

test("keys and menus: g h goes home, / picks the search words, Escape gives the button back, the skip link skips", async () => {
  const { person: me } = await newMember("keys");
  await me.run("page1-keys", async () => {
    const { page } = me;
    await me.goto("/rules");
    assert.deepEqual(await page.evaluate(async () => {
      const { createKeyReader } = await import("/js/core/keys.js");
      const read = createKeyReader({ "g h": true, "/": true });
      return [read("g", 0), read("h", 900), read("h", 950), read("g", 2000), read("h", 3001), read("g", 5000), read("/", 5100), read("x", 5200)];
    }), [null, "g h", null, null, null, null, "/", null], "the second key has a second");

    assert.equal(await page.locator("#main-content").evaluate((node) => node.classList.contains("home-page")), false);
    for (const button of await page.locator("#account-actions .icon-button").all()) {
      const [name, title] = [await button.getAttribute("aria-label"), await button.getAttribute("title")];
      assert.ok(name, "a button that is only a picture has a name");
      if (await button.getAttribute("id") !== "notification-bell") assert.equal(title, name, "and says it when you hover");
    }
    const toggle = page.locator(".nav-account .nav-menu-toggle");
    await toggle.click();
    await page.locator("#nav-account-panel").waitFor();
    await page.locator("#nav-account-panel a").first().focus();
    await page.keyboard.press("Escape");
    await page.locator("#nav-account-panel").waitFor({ state: "hidden" });
    assert.equal(await focusIsOn(toggle), true, "Escape puts you back on the button");

    await page.locator("a.skip-link").focus();
    await page.keyboard.press("Enter");
    assert.equal(await focusIsOn(page.locator("#main-content")), true);

    await page.keyboard.press("g");
    await page.keyboard.press("h");
    await page.locator('form[data-form="post-create"]').first().waitFor();
    assert.equal(await page.locator("#main-content").evaluate((node) => node.classList.contains("home-page")), true, "the home feed is laid out as the home feed");
    assert.equal(await page.locator('.mobile-bar a[href="/"]').getAttribute("aria-current"), "page");
    await page.locator("#search-query").fill("old words");
    await page.locator("#main-content").focus();
    await page.keyboard.press("/");
    assert.equal(await page.locator("#search-query").evaluate((node) => node === document.activeElement && node.value.slice(node.selectionStart, node.selectionEnd)), "old words", "typing starts a new search");
    await me.goto("/?settings");
    assert.equal(await page.locator('.mobile-bar a[href="/"]').getAttribute("aria-current"), null, "settings isn't home");

    await page.route("**/api/sidebar-links", (route) => route.fulfill({ json: { community: [
      { id: 1, label: "a place outside", href: "https://outside.example/" }, { id: 2, label: "a place inside", href: "/rules" }, { id: 3, label: "a bad place", href: "//bad.example" },
    ], mine: [{ id: 4, label: "my own place", href: "/tags" }] } }));
    await page.evaluate(async () => {
      const meta = document.querySelector('meta[name="site-modules-on"]') ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "site-modules-on" }));
      meta.content = "custom-sidebar-sections";
      const { drawNav } = await import("/js/core/nav.js");
      await (await import("/js/core/menu-links.js")).loadMenuLinks("somebody", drawNav);
    });
    await page.locator(".nav-browse .nav-menu-toggle").click();
    const links = page.locator("#nav-browse-panel .nav-group-links a");
    assert.deepEqual(await links.evaluateAll((all) => all.map((node) => [node.textContent, node.querySelectorAll(".vicon, svg").length, node.getAttribute("rel")])), [
      ["a place outside", 1, "noopener noreferrer nofollow"], ["a place inside", 0, null], ["my own place", 0, null],
    ], "a link that leaves the forum is marked");
    assert.deepEqual(await page.locator("#nav-browse-panel .nav-group-links .nav-group-label").evaluateAll((all) => all.map((node) => node.textContent)), [say("sidebarLinks.community"), say("sidebarLinks.mine")]);
    await page.keyboard.press("Escape");
    await page.locator("#main-content").focus();
    await page.keyboard.press("?");
    const help = page.locator(".shortcut-help[open]");
    await help.waitFor();
    assert.ok(await help.locator("li").count() >= 8, "every key is named");
    await help.locator(".shortcut-help-close").click();
    await help.waitFor({ state: "detached" });
    await page.unrouteAll();
  });
});

test("coming in: an invitation counts once, a warning you must read first is shown, and only Ctrl or Cmd with Enter sends", async () => {
  await onAPage("page1-invited", async (page) => {
    const door = page.locator(".join-panel a.button");
    await door.waitFor();
    assert.deepEqual([await door.getAttribute("href"), await door.textContent()], ["/signin", say("join.signUp")]);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("forum-invite-ref")), OWNER, "remembered until you're in");
  }, { path: `/join?ref=${OWNER}` });
  const { person: me } = await newMember("invited");
  await me.run("page1-invite-once", async () => {
    const { page } = me;
    let claims = 0;
    page.on("request", (request) => { if (request.url().endsWith("/api/me/invite")) claims += 1; });
    await saves(me, "claiming the invitation", "POST", /^\/api\/me\/invite$/, () => page.goto(`${BASE_URL}/join?ref=${OWNER}`));
    await eventually("on to the feed", () => new URL(page.url()).pathname === "/");
    await page.locator('form[data-form="post-create"]').first().waitFor();
    await me.goto("/rules");
    await me.goto("/tags");
    assert.deepEqual([claims, await page.evaluate(() => sessionStorage.getItem("forum-invite-ref"))], [1, null]);

    await me.goto("/");
    const box = page.locator('form[data-form="post-create"] textarea[name="body"]');
    await box.fill("a post nobody should get");
    assert.deepEqual(await box.evaluate((area) => {
      let sends = 0;
      const real = area.form.requestSubmit;
      area.form.requestSubmit = () => { sends += 1; };
      const press = (more) => {
        area.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...more }));
        return sends;
      };
      const counts = [press({}), press({ ctrlKey: true, shiftKey: true }), press({ ctrlKey: true, altKey: true }), press({ ctrlKey: true, isComposing: true }), press({ ctrlKey: true }), press({ metaKey: true })];
      area.form.requestSubmit = real;
      return counts;
    }), [0, 0, 0, 0, 1, 2]);

    await page.route("**/api/posts", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 403, json: { error: "read it first", code: "warning_unacknowledged" } }) : route.continue()));
    await page.evaluate(async () => {
      globalThis.warned = 0;
      (await import("/js/core/bus.js")).on("warning", () => { globalThis.warned += 1; });
    });
    await page.locator('form[data-form="post-create"] button[type=submit]').click();
    await eventually("the warning is brought up", () => page.evaluate(() => globalThis.warned === 1));
    await page.unrouteAll();
  });
});

test("two tabs share one answer: what one of them heard shows in the other, and nobody asks twice", () => onAPage("page1-share", async (page, person) => {
  const other = await person.context.newPage();
  await other.goto(`${BASE_URL}/about`);
  const start = (tab, first) => tab.evaluate(async (given) => {
    globalThis.heard = [];
    globalThis.asks = 0;
    const { startPoll } = await import("/js/core/poll.js");
    globalThis.poll = startPoll({
      key: "page1", every: 60_000, apply: ({ value }) => globalThis.heard.push(value), ...(given ? { first: given } : {}),
      load: async () => {
        globalThis.asks += 1;
        return "asked";
      },
    });
  }, first);
  const heard = (tab) => tab.evaluate(() => [globalThis.asks, globalThis.heard]);
  await start(other);
  await eventually("the first tab asked", async () => (await heard(other))[0] === 1);
  await start(page, "known here");
  await eventually("and the other hears it", async () => (await heard(other))[1].at(-1) === "known here");
  assert.deepEqual([await heard(other), await heard(page)], [[1, ["asked", "known here"]], [0, []]]);
  await page.evaluate(() => globalThis.poll.stop());
  await start(page);
  await eventually("a new tab gets the answer from the old one", async () => (await heard(page))[1].length === 1);
  assert.deepEqual(await heard(page), [0, ["known here"]]);
  await other.close();
}));

test("Vertexia's subforums: a heading in the menu, one tab, and a row of their own inside", () => onAPage("page1-vertexia", async (page) => {
  const names = ["Vertexia General", "Off-Topic", "Showcases", "Trading talk"];
  const inside = page.locator(".feed-subtabs");
  assert.deepEqual(await inside.locator("a").allTextContents(), names);
  assert.equal(await inside.locator('[aria-selected="true"]').textContent(), "Off-Topic");
  assert.equal(await page.locator('.feed-tabs:not(.feed-subtabs) [aria-selected="true"]').textContent(), "Vertexia");
  await page.locator(".nav-browse > button").click();
  const group = page.getByRole("group", { name: "Vertexia", exact: true }).filter({ visible: true }).filter({ has: page.locator(".nav-menu-item") });
  assert.deepEqual(await group.locator("a").allTextContents(), names);
  await group.getByText("Trading talk").click();
  await page.waitForURL("**/c/vertexia-trading");
  await page.getByRole("heading", { name: "Vertexia: Trading talk" }).waitFor();
  await page.locator(".feed-tab", { hasText: "general chatter" }).click();
  await page.waitForURL("**/c/general");
  await inside.waitFor({ state: "detached" });
}, { path: "/c/vertexia-off-topic" }));
