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

// Small helpers of the page: recent searches, tooltips, single keys, hints
// while you write, quotes, sharing, translations, and what a browser forgets
// when its member signs out.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { DAY, newMember, putPosts } from "./deep-read-kit.js";
import { card, cardControl, eventually, freshMember, unique } from "./kit.js";
import { expectSignedOut, signOut } from "./visitor-kit.js";

after(closeBrowser);

const SEARCH = "#search-query";
const RECENT = "forum-recent-searches:u";

test("recent searches: the last eight, each once, Escape puts them away, and signing out forgets everything", async () => {
  const { person: me, id } = await newMember("searcher");
  await me.run("deep-read-recent", async () => {
    const page = me.page;
    const chips = page.locator(".recent-search-chip");
    const box = page.locator(".recent-searches");
    const search = async (words) => {
      await page.fill(SEARCH, words);
      await page.press(SEARCH, "Enter");
      await page.getByText(say("feed.searchResultsFor", { query: words })).waitFor();
    };
    const open = async () => {
      await page.locator("#main-content").evaluate((main) => main.focus());
      await page.fill(SEARCH, "");
      await page.focus(SEARCH);
      await box.waitFor();
      return chips.allTextContents();
    };
    await page.evaluate(([key, list]) => localStorage.setItem(key, JSON.stringify(list)), [RECENT + id, ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"]]);
    await me.goto("/about");
    assert.deepEqual(await open(), ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"]);
    await search("S3");
    assert.deepEqual(await open(), ["S3", "s1", "s2", "s4", "s5", "s6", "s7", "s8"], "once, and in front");
    await search("brand new");
    assert.deepEqual(await open(), ["brand new", "S3", "s1", "s2", "s4", "s5", "s6", "s7"], "eight, the oldest goes");
    await page.press(SEARCH, "Escape");
    assert.equal(await box.isVisible(), false, "Escape puts the list away");
    await page.fill(SEARCH, "x");
    assert.equal(await box.isVisible(), false, "only under an empty box");
    await open();
    await chips.nth(3).click();
    await page.waitForURL(/\?q=s2$/);
    assert.equal((await open())[0], "s2");
    await page.click(".recent-searches-clear");
    assert.equal(await box.isVisible(), false);
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), RECENT + id), null, "cleared");

    // Whatever was kept for anyone goes on signing out, the first key and the last.
    const kept = [`${RECENT}1`, `${RECENT}${id}`, "forum-seen-replies", `forum-seen-replies:u${id}`, `forum-thread-outline:u${id}`, "forum-share-mastodon", "forum-draft:u1:reply:1"];
    const left = () => page.evaluate((names) => names.filter((name) => localStorage.getItem(name) !== null), kept);
    await page.evaluate((names) => {
      localStorage.clear();
      for (const name of names) localStorage.setItem(name, '["secret"]');
    }, kept);
    assert.deepEqual(await left(), kept);
    await signOut(me);
    await expectSignedOut(me);
    await eventually("nothing is left", async () => (await left()).length === 0);

    // A guest's searches are nobody's.
    await search("guest words");
    await page.locator("#main-content").evaluate((main) => main.focus());
    await page.fill(SEARCH, "");
    await page.focus(SEARCH);
    assert.equal(await box.isVisible(), false, "no list for a guest");
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((name) => name.startsWith("forum-recent-searches"))), []);
    await me.expectClean("searching as a guest");
  });
});

test("tooltips for the keyboard, the date after a week, single keys and their switch", async () => {
  const { person: me, id } = await newMember("keyed");
  await me.run("deep-read-keys", async () => {
    const page = me.page;
    const HOUR = 3600;
    const [post, sixDays, week, eightDays] = await putPosts([0, 6 * DAY + HOUR, 7 * DAY + HOUR, 8 * DAY + HOUR].map((age) => ({ by: id, body: unique("aged"), age })));
    await putPosts([{ by: id, under: post, body: "my own answer" }]);

    await me.goto("/mine");
    const time = (postId) => card(me, postId).locator("time.post-time").first();
    await time(post).waitFor();
    assert.equal(await time(sixDays).textContent(), "6 days ago");
    for (const old of [week, eightDays]) {
      const wanted = await time(old).evaluate((node) => new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(node.dateTime)));
      assert.equal(await time(old).textContent(), wanted, "a date from a week on");
    }

    await me.goto(`/posts/${post}`);
    const badge = page.locator(".replies-list .role-badge-op");
    const tip = page.locator('.forum-tooltip[role="tooltip"]');
    await badge.focus();
    await tip.waitFor();
    assert.equal(await tip.textContent(), say("render.threadAuthorTitle"));
    assert.equal(await badge.getAttribute("aria-describedby"), await tip.getAttribute("id"));
    await page.keyboard.press("Escape");
    assert.equal(await tip.count(), 0, "Escape hides it at once");
    assert.equal(await badge.getAttribute("aria-describedby"), null);
    await badge.evaluate((node) => node.blur());
    await badge.focus();
    await tip.waitFor();
    await badge.evaluate((node) => node.blur());
    await tip.waitFor({ state: "detached" });
    await badge.hover();
    await tip.waitFor();
    await page.mouse.move(2, 2);
    await tip.waitFor({ state: "detached" });

    // In a text box the keys are only letters.
    const reply = page.locator(`#reply-${post}-body`);
    await reply.focus();
    await page.keyboard.type("gh g h / ?");
    assert.equal(await reply.inputValue(), "gh g h / ?");
    const help = page.locator("dialog.shortcut-help[open]");
    assert.equal(await help.count(), 0);
    await reply.fill("");
    const leave = () => page.locator("#main-content").evaluate((main) => main.focus());
    const inSearch = () => page.evaluate(() => globalThis.document.activeElement.id === "search-query");
    await leave();
    await page.keyboard.press("/");
    assert.equal(await inSearch(), true, "/ goes to the search box");
    await leave();
    await page.keyboard.press("?");
    await help.waitFor();
    await help.locator(".shortcut-help-toggle").uncheck();
    await help.locator(".shortcut-help-close").click();
    await help.waitFor({ state: "detached" });
    await me.goto(`/posts/${post}`);
    await reply.waitFor();
    await leave();
    for (const key of ["g", "h", "/", "?"]) await page.keyboard.press(key);
    assert.deepEqual([await inSearch(), await help.count(), new URL(page.url()).pathname], [false, 0, `/posts/${post}`], "switched off");
    await page.evaluate(() => localStorage.setItem("forum-global-keys", "on"));
    await page.keyboard.press("g");
    await page.keyboard.press("h");
    await page.waitForURL((url) => url.pathname === "/");
    await me.expectClean("the keys");
  });
});

test("while you write: another board is offered once, a list of names closes with Escape, a quote covers spoilers", async () => {
  const { person: me, username, id } = await newMember("composing");
  const { person: other, username: otherName, id: theirs } = await newMember("quoted");
  await other.close();
  await me.run("deep-read-writing", async () => {
    const page = me.page;
    await me.goto("/");
    const board = page.locator("#post-create-new-board");
    const body = page.locator("#post-create-new-body");
    const hint = page.locator(".board-hint");
    await board.selectOption("general");
    await body.fill("i found a bug on the login page");
    await hint.locator(".board-hint-move").click();
    assert.equal(await board.inputValue(), "help");
    await hint.getByText(/moved to help/i).waitFor();
    await board.selectOption("general");
    await hint.locator(".board-hint-keep").click();
    assert.equal(await hint.isVisible(), false);
    await body.fill("i found another bug on the login page, what now");
    assert.equal(await hint.isVisible(), false, "no is no, also for the next words");
    assert.equal(await board.inputValue(), "general");
    await body.fill("");

    const [post] = await putPosts([{ by: id, body: `${unique("quotes")} say something` }]);
    const [reply] = await putPosts([{ by: theirs, under: post, body: "before ||the butler|| after" }]);
    await me.goto(`/posts/${post}`);
    const box = page.locator(`#reply-${post}-body`);
    const names = page.locator(".mention-picker:visible .mention-option");
    await box.focus();
    await box.pressSequentially(`hi @${username.slice(0, -1)}`);
    await names.first().waitFor();
    assert.deepEqual(await names.allTextContents(), [`@${username}`]);
    await page.keyboard.press("Escape");
    assert.equal(await names.count(), 0, "Escape closes the names");
    assert.equal(await box.inputValue(), `hi @${username.slice(0, -1)}`, "and leaves what was typed");
    await page.keyboard.type(username.at(-1));
    await names.first().waitFor();
    await page.keyboard.press("Enter");
    assert.equal(await box.inputValue(), `hi @${username} `);

    // The reader opened the spoiler and selected all of it.
    await box.fill("");
    const answer = card(me, reply);
    await answer.locator(".spoiler").first().click();
    await answer.locator(".post-body").first().evaluate((text) => globalThis.getSelection().selectAllChildren(text));
    await (await cardControl(me, reply, '[data-action="quote"]')).evaluate((button) => button.click());
    await eventually("the quote is in the box", async () => (await box.inputValue()) !== "");
    const quote = await box.inputValue();
    assert.ok(quote.startsWith(`> @${otherName}: before `) && quote.includes(" after"), quote);
    assert.doesNotMatch(quote, /butler/, "a spoiler is covered in a quote");
    await box.fill("");
    await me.expectClean("writing");
  });
});

test("sharing a post to your own Mastodon server: only a real server name, and it is remembered", async () => {
  const { person: me } = await freshMember("sharer");
  const { person: other, id: theirs } = await newMember("linker");
  await other.close();
  await me.run("deep-read-share", async () => {
    const page = me.page;
    const [post] = await putPosts([{ by: theirs, body: `the ending: ||she wakes up||` }]);
    await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, "share", { value: undefined, configurable: true }); });
    await me.goto(`/posts/${post}`);
    const share = page.locator(".share-button");
    await share.click();
    assert.equal(await share.getAttribute("aria-expanded"), "true");
    const mastodon = page.locator(".share-link", { hasText: "Mastodon" });
    assert.equal(await mastodon.count(), 0, "no server yet");
    const input = page.locator(".share-mastodon-input");
    for (const wrong of ["localhost", "me@mastodon.social", "mastodon.social/@me", ""]) {
      await input.fill(wrong);
      await input.press("Enter");
      assert.equal(await page.locator(".share-mastodon-error").textContent(), say("share.mastodonInvalid"), `"${wrong}" is no server`);
    }
    assert.equal(await mastodon.count(), 0);
    await input.fill(" https://Mastodon.Social/ ");
    await input.press("Enter");
    const target = async () => new URL(await mastodon.getAttribute("href"));
    await mastodon.waitFor();
    assert.equal((await target()).origin, "https://mastodon.social");
    await me.goto(`/posts/${post}`);
    await share.click();
    const { origin, searchParams } = await target();
    assert.equal(origin, "https://mastodon.social", "remembered");
    assert.ok(searchParams.get("text").endsWith(`/posts/${post}`));
    assert.doesNotMatch(searchParams.get("text"), /wakes up/, "the title covers its spoilers");
    await share.click();
    assert.equal(await page.locator(".share-menu").isVisible(), false);
    await me.expectClean("sharing");
  });
});

test("a post in another language is translated once it's near, and the original is one press away", async () => {
  const { person: me, id } = await newMember("polyglot");
  await me.run("deep-read-translate", async () => {
    const page = me.page;
    const asked = [];
    await page.route(/\/api\/posts\/\d+\/translation\?/, (route) => {
      const url = new URL(route.request().url());
      asked.push([Number(url.pathname.split("/")[3]), url.searchParams.get("from"), url.searchParams.get("to")]);
      return route.fulfill({ json: { translation: { body: "good morning everybody, how are you today?", from: "es", to: "en" } } });
    });
    const original = "buenos días a todos, ¿cómo están ustedes hoy? espero que tengan una semana muy bonita con sus amigos";
    const [spanish, english] = await putPosts([{ by: id, body: original }, { by: id, body: "good morning everybody, i hope you all have a very nice week with your friends" }]);
    await me.goto(`/posts/${spanish}`);
    const toggle = card(me, spanish).locator(".post-translation-toggle");
    await toggle.waitFor();
    const visible = () => card(me, spanish).locator(".post-body:visible").first().textContent();
    assert.equal(await visible(), "good morning everybody, how are you today?");
    assert.equal(await card(me, spanish).locator(".post-translation-label").textContent(), say("autoTranslate.translatedByAi", { language: "Spanish" }));
    assert.equal(await toggle.textContent(), say("render.showOriginal"));
    await toggle.click();
    assert.deepEqual([await visible(), await toggle.textContent()], [original, say("render.showTranslation")]);
    await toggle.click();
    assert.equal(await visible(), "good morning everybody, how are you today?");
    await me.goto(`/posts/${english}`);
    await card(me, english).waitFor();
    await me.settle();
    assert.equal(await page.locator(".post-translation-note").count(), 0, "nothing to translate");
    assert.deepEqual(asked, [[spanish, "es", "en"]], "asked once, for the Spanish one");
    await me.expectClean("translations");
  });
});
