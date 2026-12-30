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

// What a post's text and pictures do, sharing one, and the tools for an AI in
// the browser.
/* global MouseEvent, document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { BASE_URL, Person, closeBrowser } from "./browser.js";
import { DAY, newMember, now, putPosts } from "./deep-read-kit.js";
import { card, cardControl, eventually, unique, uniquePicture } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const older = (id) => changeRows(["UPDATE users SET created_at = ? WHERE id = ?", now() - 30 * DAY, id]);
// Links out open nothing here; what would have opened is kept.
const catchOpened = (page) => page.addInitScript(() => {
  globalThis.opened = [];
  globalThis.open = (address) => { globalThis.opened.push(address); return null; };
});

test("a lone video link is a player that starts where the link says, and other links stay links", async () => {
  const { person: me, id } = await newMember("watcher");
  await me.run("deep-app-players", async () => {
    const page = me.page;
    await older(id);
    await page.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<p>a video</p>" }));
    const video = "dQw4w9WgXcQ";
    const lines = [
      [`https://www.youtube.com/watch?v=${video}&t=1m30s`, 90], [`https://youtu.be/${video}?t=1h2m3s`, 3723], [`https://www.youtube.com/shorts/${video}`, 0],
      [`https://m.youtube.com/live/${video}?start=42`, 42], [`https://www.youtube.com/embed/${video}?t=nonsense`, 0],
    ];
    const plain = ["https://other.example/movie.mp4", "https://www.youtube.com/watch?v=short", `look: https://youtu.be/${video}`, `https://not-youtube.com/watch?v=${video}`];
    const [post] = await putPosts([{ by: id, body: [...lines.map(([link]) => link), ...plain].join("\n\n") }]);
    await me.goto(`/posts/${post}`);
    const players = card(me, post).locator(".embed");
    await eventually("five players", async () => (await players.count()) === lines.length);
    for (const [index, [link, start]] of lines.entries()) {
      const player = players.nth(index);
      assert.equal(await player.locator("a.embed-original").getAttribute("href"), `https://www.youtube.com/watch?v=${video}${start ? `&t=${start}` : ""}`, link);
      await player.locator(".embed-youtube-play").click();
      assert.equal(await player.locator("iframe").getAttribute("src"), `https://www.youtube-nocookie.com/embed/${video}${start ? `?start=${start}` : ""}`, link);
    }
    assert.match(await card(me, post).innerText(), /https:\/\/other\.example\/movie\.mp4/);
    assert.equal(await card(me, post).locator("video, audio").count(), 0, "another site's file isn't played");
    await me.expectClean("the players");
  });
});

test("links from a new member are only text, staff's and an older member's work", async () => {
  const { person: me, id } = await newMember("linker");
  const owner = await Person.open("linking-owner", "owner");
  await me.run("deep-app-plain-links", async () => {
    const body = "[my shop](https://shop.example/x) and [https://shop.example/y](https://shop.example/y) and [rules](/rules)";
    const [{ rows }] = await changeRows(["SELECT id FROM users WHERE username = 'wempo_owner'"]);
    const [mine, theirs] = await putPosts([{ by: id, body }, { by: rows[0].id, body }]);
    const links = async (post) => {
      await me.goto(`/posts/${post}`);
      await card(me, post).locator(".post-body").first().waitFor();
      const text = card(me, post).locator(".post-body").first();
      return [await text.locator("a").evaluateAll((all) => all.map((link) => link.getAttribute("href"))), await text.locator(".plain-link").allTextContents()];
    };
    assert.deepEqual(await links(mine), [["/rules"], ["my shop (https://shop.example/x)", "https://shop.example/y"]]);
    assert.deepEqual(await links(theirs), [["https://shop.example/x", "https://shop.example/y", "/rules"], []], "staff's links always work");
    await changeRows(["UPDATE users SET created_at = ? WHERE id = ?", now() - 8 * DAY, id]);
    assert.deepEqual(await links(mine), [["https://shop.example/x", "https://shop.example/y", "/rules"], []], "after a week they work");
    await me.expectClean("the links");
  }).finally(() => owner.close());
});

test("a link with look-alike letters asks first for every way to open it, and an honest name just opens", async () => {
  const { person: me, id } = await newMember("careful");
  await me.run("deep-app-look-alikes", async () => {
    const page = me.page;
    await older(id);
    await catchOpened(page);
    const [post] = await putPosts([{ by: id, body: "[one](https://аррӏе.com/) [two](https://пример.рф/) [three](https://münchen.de/) [four](https://раypal.com/) [five](https://中国.cn/)" }]);
    await me.goto(`/posts/${post}`);
    const link = (name) => card(me, post).getByRole("link", { name, exact: true });
    const warning = page.locator(".link-warning");
    const opened = () => page.evaluate(() => globalThis.opened.splice(0));
    const press = (name, type, button) => link(name).evaluate((node, [kind, which]) => {
      const event = new MouseEvent(kind, { bubbles: true, cancelable: true, button: which });
      node.dispatchEvent(event);
      return event.defaultPrevented;
    }, [type, button]);
    for (const name of ["one", "four"]) {
      for (const [type, button] of [["click", 0], ["auxclick", 1]]) {
        assert.equal(await press(name, type, button), true, `${name} ${type}`);
        await warning.waitFor();
        await warning.locator(".link-warning-back").click();
        assert.equal(await warning.count(), 0);
        assert.equal(await link(name).evaluate((node) => node === document.activeElement), true, "back on the link");
        assert.deepEqual(await opened(), []);
      }
      assert.equal(await press(name, "auxclick", 2), false, "the browser's own menu is fine");
    }
    for (const [name, host] of [["two", "xn--e1afmkfd.xn--p1ai"], ["three", "xn--mnchen-3ya.de"], ["five", "xn--fiqs8s.cn"]]) {
      await press(name, "click", 0);
      const found = [];
      await eventually(`${name} opens`, async () => { found.push(...await opened()); return found.length > 0; });
      assert.deepEqual(found, [`https://${host}/`]);
      assert.equal(await warning.count(), 0, `${name} is honest`);
    }
    await me.expectClean("the look-alikes");
  });
});

test("pictures big: End and Home, the counter, the size starts over, and one alone has nothing to walk to", async () => {
  const { person: me, id } = await newMember("viewer");
  await me.run("deep-app-lightbox", async () => {
    const page = me.page;
    const [three, one] = await putPosts([{ by: id, body: unique("three") }, { by: id, body: unique("one") }]);
    const picture = (post) => {
      const name = crypto.randomUUID();
      return [["INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status) VALUES (?, ?, ?, ?, 'image/png', 'v1', 'approved')", name, post, id, now()],
        ["INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, unhex(?))", name, uniquePicture().buffer.toString("hex")]];
    };
    await changeRows(...[three, three, three, one].flatMap(picture));
    const dialog = page.locator("#attachment-lightbox[open]");
    const counter = dialog.locator(".lightbox-counter");
    const steps = dialog.locator(".lightbox-step");
    const at = (index) => say("lightbox.counter", { index, total: 3 });
    const shown = async () => [await counter.textContent(), await steps.nth(0).isDisabled(), await steps.nth(1).isDisabled()];
    await me.goto(`/posts/${three}`);
    const pictures = card(me, three).locator(".attachment-expand");
    await pictures.first().click();
    await dialog.waitFor();
    assert.deepEqual(await shown(), [at(1), true, false]);
    for (const [key, wanted] of [["End", [at(3), false, true]], ["ArrowRight", [at(3), false, true]], ["ArrowLeft", [at(2), false, false]], ["Home", [at(1), true, false]], ["ArrowRight", [at(2), false, false]]]) {
      await page.keyboard.press(key);
      assert.deepEqual(await shown(), wanted, key);
    }
    const size = dialog.locator(".lightbox-size");
    await size.click();
    assert.equal(await size.getAttribute("aria-pressed"), "true");
    // Tiny at its own size, and every button still in sight.
    await steps.nth(0).click();
    assert.deepEqual(await shown(), [at(1), true, false], "back one, at its own size");
    await size.click();
    await steps.nth(1).click();
    assert.deepEqual(await shown(), [at(2), false, false], "on one, at its own size");
    await size.click();
    await page.keyboard.press("ArrowRight");
    assert.deepEqual([await size.getAttribute("aria-pressed"), await counter.textContent()], ["false", at(3)], "the next one fits the window again");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await eventually("back at the one you saw last", () => pictures.nth(2).evaluate((node) => node === document.activeElement));

    await me.goto(`/posts/${one}`);
    await card(me, one).locator(".attachment-expand").click();
    await dialog.waitFor();
    assert.deepEqual([await counter.isVisible(), await steps.nth(0).isVisible(), await steps.nth(1).isVisible()], [false, false, false]);
    await page.keyboard.press("End");
    await dialog.locator(".lightbox-close").click();
    await dialog.waitFor({ state: "detached" });
    await me.expectClean("the pictures");
  });
});

test("sharing: the first line with its spoilers covered, never a reply, and not for staff; a quote card has your own words", async () => {
  const { person: me, id } = await newMember("sharer");
  const { person: other, username: otherName, id: theirs } = await newMember("sharer");
  await other.close();
  await me.run("deep-app-share", async () => {
    const page = me.page;
    const tag = unique("ending");
    const [post] = await putPosts([{ by: theirs, body: `\n${tag} is ||a dream||\n\nand a second line` }]);
    const [reply] = await putPosts([{ by: theirs, under: post, body: `> @someone: their words\n> more of theirs\n**my** own ||secret|| words\n\nsecond line` }]);
    const [long, onlyQuote] = await putPosts([{ by: theirs, under: post, body: "é".repeat(501) }, { by: theirs, under: post, body: "> only a quote" }]);
    await page.addInitScript(() => {
      globalThis.shared = [];
      globalThis.refusal = null;
      Object.defineProperty(Navigator.prototype, "share", { configurable: true, value: async (what) => {
        globalThis.shared.push(what);
        if (globalThis.refusal) throw new DOMException("no", globalThis.refusal);
      } });
    });
    await me.goto(`/posts/${post}`);
    const share = page.locator(".share-button");
    await share.waitFor();
    assert.equal(await share.count(), 1, "only the post, not its replies");
    const menu = page.locator(".share-menu");
    await share.click();
    const [{ title, url }] = await page.evaluate(() => globalThis.shared);
    assert.equal(url, `${BASE_URL}/posts/${post}`);
    assert.ok(title.startsWith(`${tag} is `) && !/dream|second/.test(title), title);
    for (const [name, isOpen] of [["AbortError", false], ["NotAllowedError", true]]) {
      await page.evaluate((what) => { globalThis.refusal = what; }, name);
      await share.click();
      await eventually(`${name}: the menu`, async () => (await menu.isVisible()) === isOpen);
    }
    const links = await menu.locator(".share-link").evaluateAll((all) => all.map(({ textContent, href, rel }) => ({ name: textContent, href, rel })));
    assert.deepEqual(links.map(({ name }) => name), ["X", "Bluesky", "Reddit"].map((service) => say("share.on", { service })));
    const asked = (index, key) => new URL(links[index].href).searchParams.get(key);
    assert.deepEqual([asked(0, "text"), asked(0, "url"), asked(1, "text"), asked(2, "title"), asked(2, "url")], [title, url, `${title} ${url}`, title, url]);
    assert.ok(links.every(({ rel }) => rel === "noopener noreferrer"));

    const dialog = page.locator(".quote-card-dialog[open]");
    const makeCard = async (target) => {
      const button = await cardControl(me, target, ".quote-card-action");
      assert.equal(await button.getAttribute("aria-label"), say("quotecard.actionLabel", { name: otherName }));
      await button.click();
      await dialog.waitFor();
      await eventually("the card is drawn", async () => (await dialog.locator("img").getAttribute("src"))?.startsWith("data:image/png"));
      return { button, words: await dialog.locator("img").getAttribute("alt") };
    };
    const { words } = await makeCard(reply);
    assert.match(words, /^my own .+ words\nsecond line$/);
    assert.doesNotMatch(words, /secret|theirs|\*/);
    const first = await dialog.locator("img").getAttribute("src");
    await dialog.locator(".quote-card-theme").click();
    await eventually("a light one", async () => (await dialog.locator("img").getAttribute("src")) !== first);
    assert.equal(await dialog.locator(".quote-card-theme").getAttribute("aria-pressed"), "true");
    const [file] = await Promise.all([page.waitForEvent("download"), dialog.locator(".quote-card-download").click()]);
    assert.equal(file.suggestedFilename(), `quote-${otherName}.png`);
    await dialog.locator(".quote-card-close").click();
    await eventually("the keyboard goes back to the menu's button", () => card(me, reply).locator(".post-more-toggle").evaluate((node) => node === document.activeElement));
    const whole = await makeCard(post);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await eventually("the keyboard goes back to the button", () => whole.button.evaluate((node) => node === document.activeElement));
    assert.equal((await makeCard(long)).words, `${"é".repeat(499)}…`);
    await dialog.locator(".quote-card-close").click();
    assert.equal((await makeCard(onlyQuote)).words, "> only a quote", "nothing of their own, so all of it");
    await dialog.locator(".quote-card-close").click();
    await me.expectClean("sharing");

    const owner = await Person.open("sharing-owner", "owner");
    await owner.run("deep-app-share-staff", async () => {
      const [own] = await putPosts([{ by: (await changeRows(["SELECT id FROM users WHERE username = 'wempo_owner'"]))[0].rows[0].id, body: unique("own") }]);
      await owner.goto(`/posts/${post}`);
      await card(owner, reply).waitFor();
      assert.equal(await owner.page.locator(".share-button, .quote-card-action").count(), 0, "staff see more than others, so nothing to pass on");
      await owner.goto(`/posts/${own}`);
      await card(owner, own).locator(".quote-card-action").waitFor({ state: "attached" });
      assert.equal(await owner.page.locator(".share-button").count(), 0);
      await owner.expectClean("staff");
    });
    assert.ok(id > 0);
  });
});

test("the tools for an AI in the browser: ten posts, twenty at most, spoilers covered, and only real places", async () => {
  const { person: me, username, id } = await newMember("helper");
  await me.run("deep-app-webmcp", async () => {
    const page = me.page;
    const tag = unique("tool");
    await putPosts(Array.from({ length: 24 }, (_, index) => ({ by: id, body: `${tag} ${index} ||hush|| ${"word ".repeat(80)}`, age: 100 - index })));
    await page.addInitScript(() => {
      globalThis.tools = new Map();
      Object.defineProperty(Navigator.prototype, "modelContext", { configurable: true, value: { registerTool: (tool) => { globalThis.tools.set(tool.name, tool); } } });
    });
    await me.goto("/");
    const names = () => page.evaluate(() => [...globalThis.tools.keys()]);
    await eventually("four tools", async () => (await names()).join() === "search_posts,recent_posts,open_post,open_board");
    const use = async (name, args) => {
      const [{ text }] = await page.evaluate(async ([tool, given]) => (await globalThis.tools.get(tool).execute(given)).content, [name, args]);
      return text.startsWith("[") ? JSON.parse(text) : text;
    };
    for (const [limit, count] of [[undefined, 10], [3, 3], [0, 1], [500, 20], ["many", 10]]) assert.equal((await use("search_posts", { query: tag, limit })).length, count, `limit ${limit}`);
    const [{ url, author, board, excerpt }] = await use("search_posts", { query: tag });
    assert.match(url, new RegExp(`^${BASE_URL}/posts/\\d+$`));
    assert.deepEqual([author, board], [username, "general"]);
    assert.ok(excerpt.length <= 285 && excerpt.startsWith(tag) && !excerpt.includes("hush"), excerpt);
    assert.equal((await use("recent_posts", { limit: 2 })).length, 2);
    const many = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, body: "hi", board: "general", author: null, createdAt: "2026-01-01T00:00:00Z" }));
    await page.route(/\/api\/search\?q=many$/, (route) => route.fulfill({ json: { posts: many } }));
    const found = await use("search_posts", { query: "many", limit: 30 });
    assert.deepEqual([found.length, found[0].author, found[0].replyCount], [20, null, 0], "twenty, however many the forum sends");
    assert.equal(await use("search_posts", { query: "  " }), "query must be 1-100 characters.");
    assert.equal(await use("search_posts", { query: "x".repeat(101) }), "query must be 1-100 characters.");
    assert.equal(await use("open_post", { id: -1 }), "id must be a positive integer.");
    assert.equal(await use("open_board", { board: "../admin" }), "Unknown board slug.");
    assert.equal(page.url(), `${BASE_URL}/`);
    await page.evaluate(() => { globalThis.tools.get("open_board").execute({ board: "help" }); });
    await page.waitForURL(`${BASE_URL}/c/help`);
    await me.expectClean("the tools");
  });
});
