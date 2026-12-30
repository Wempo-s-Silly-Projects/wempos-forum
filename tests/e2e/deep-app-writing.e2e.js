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

// The box you write in: the counter, the formats and their keys, names after
// "@", capitals, drafts and pastes.
/* global ClipboardEvent, DataTransfer, document, indexedDB */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { newMember, putPosts } from "./deep-read-kit.js";
import { answering, cardControl, eventually, expectStatus, unique } from "./kit.js";

after(closeBrowser);

const FIELD = "#post-create-new-body";
const DAY_MS = 86_400_000;
const LIMIT = 4750;

// Writes over the box and picks a part of it: "so [good]" picks "good".
async function picks(page, marked) {
  const [start, end] = [marked.indexOf("["), marked.indexOf("]") - 1];
  await page.fill(FIELD, marked.replace("[", "").replace("]", ""));
  await page.locator(FIELD).evaluate((box, [from, to]) => box.setSelectionRange(from, to), [start, end]);
}
// The box with the picked part in brackets again.
const shows = (page) => page.locator(FIELD).evaluate(({ value, selectionStart: from, selectionEnd: to }) => `${value.slice(0, from)}[${value.slice(from, to)}]${value.slice(to)}`);

test("the counter speaks up in the last tenth, and only Ctrl or Cmd with Enter sends", async () => {
  const { person: me } = await newMember("counter");
  await me.run("deep-app-counter", async () => {
    const page = me.page;
    await me.goto("/");
    const counter = page.locator('[data-char-counter="post-create-new-body"]');
    const spoken = page.locator('[data-char-announcer="post-create-new-body"]');
    const left = (remaining) => say("limits.charsLeft", { remaining });
    const state = async (length) => {
      await page.fill(FIELD, "x".repeat(length));
      return [await counter.textContent(), await counter.evaluate((node) => node.classList.contains("char-counter-near")), await spoken.textContent()];
    };
    assert.deepEqual(await state(0), [left("4,750"), false, ""]);
    assert.deepEqual(await state(LIMIT - 476), [left("476"), false, ""]);
    assert.deepEqual(await state(LIMIT - 475), [left("475"), true, left("475")]);
    assert.deepEqual(await state(LIMIT - 400), [left("400"), true, left("475")], "said once, not for every letter");
    assert.deepEqual(await state(LIMIT), [left("0"), true, left("0")]);
    assert.deepEqual(await state(5), [left("4,745"), false, ""]);
    assert.equal(await page.getAttribute(FIELD, "maxlength"), String(LIMIT));

    const sent = [];
    page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/posts")) sent.push(request.postDataJSON().body); });
    const words = unique("sent");
    await page.fill(FIELD, words);
    for (const keys of ["Enter", "Shift+Enter", "Control+Shift+Enter", "Control+Alt+Enter"]) await page.press(FIELD, keys);
    assert.deepEqual([sent, new URL(page.url()).pathname], [[], "/"]);
    await page.fill(FIELD, words);
    await page.press(FIELD, "Meta+Enter");
    await page.waitForURL(/\/posts\/\d+$/);
    await expectStatus(me, say("composer.postLive"));
    assert.deepEqual(sent, [words]);
    await me.expectClean("the counter");
  });
});

test("every formatting button does its own thing, and the arrow keys go round the row", async () => {
  const { person: me } = await newMember("formats");
  await me.run("deep-app-formats", async () => {
    const page = me.page;
    await me.goto("/");
    const press = (kind) => page.locator(`form:has(${FIELD}) [data-format="${kind}"]`).click();
    for (const [kind, before, after, back = null] of [
      ["bold", "so [good]", "so **[good]**", "so [good]"], ["italic", "so [good]", "so *[good]*", "so [good]"],
      ["italic", "so **[good]**", "so ***[good]***"], ["strike", "so [good]", "so ~~[good]~~", "so [good]"],
      ["code", "so [good]", "so `[good]`", "so [good]"], ["spoiler", "so [good]", "so ||[good]||", "so [good]"],
      ["bold", "so []", "so **[]**"], ["link", "see [this]", "see [this]([https://])"], ["link", "see []", "see [[]](https://)"],
      ["quote", "one\nt[wo\nthr]ee\nfour", "one\n[> two\n> three]\nfour"], ["list", "[one\ntwo]", "[- one\n- two]"], ["heading", "ti[]tle\nmore", "[# title]\nmore"],
      ["codeBlock", "see [x = 1] ok", "see \n```\n[x = 1]\n```\n ok"], ["codeBlock", "[x = 1]", "```\n[x = 1]\n```"],
    ]) {
      await picks(page, before);
      await press(kind);
      assert.equal(await shows(page), after, `${kind} on ${JSON.stringify(before)}`);
      if (back === null) continue;
      await press(kind);
      assert.equal(await shows(page), back, `${kind} again takes it off`);
    }
    for (const [keys, before, after] of [["Control+i", "so [good]", "so *[good]*"], ["Meta+k", "see [this]", "see [this]([https://])"], ["Control+Shift+b", "so [good]", "so [good]"]]) {
      await picks(page, before);
      await page.press(FIELD, keys);
      assert.equal(await shows(page), after, keys);
    }

    const row = page.locator(`form:has(${FIELD}) .composer-toolbar > button`);
    const count = await row.count();
    const at = () => row.evaluateAll((buttons) => [buttons.indexOf(document.activeElement), buttons.filter(({ tabIndex }) => tabIndex === 0).length, buttons.indexOf(buttons.find(({ tabIndex }) => tabIndex === 0))]);
    await row.first().focus();
    for (const [key, wanted] of [["ArrowLeft", count - 1], ["ArrowRight", 0], ["ArrowRight", 1], ["End", count - 1], ["ArrowRight", 0], ["ArrowLeft", count - 1], ["Home", 0]]) {
      await page.keyboard.press(key);
      assert.deepEqual(await at(), [wanted, 1, wanted], `${key} goes to button ${wanted}, the only stop for Tab`);
    }

    // The emoji panel: a press elsewhere closes it, Escape gives the keyboard back.
    const emoji = page.locator(`form:has(${FIELD}) .composer-tool-emoji`);
    const panel = page.locator(".emoji-picker");
    await emoji.click();
    await panel.waitFor();
    assert.equal(await emoji.getAttribute("aria-expanded"), "true");
    await page.locator("#main-content h2").first().click();
    assert.deepEqual([await panel.count(), await emoji.getAttribute("aria-expanded")], [0, "false"]);
    await emoji.click();
    await panel.waitFor();
    await page.locator(".emoji-picker-search").press("Escape");
    assert.deepEqual([await panel.count(), await emoji.evaluate((button) => button === document.activeElement)], [0, true]);
    await me.expectClean("the formats");
  });
});

test("names after @: the name itself first, six at most, not inside an address, and the arrows go round", async () => {
  const { person: me } = await newMember("naming");
  await me.run("deep-app-names", async () => {
    const page = me.page;
    const asked = [];
    const people = ["xx_ann", "Zannb", "anna_b", "ann", "annie", "Anna_a", "a_n_n", "hannah", "bob"];
    await page.route("**/api/search?q=*", (route) => {
      asked.push(new URL(route.request().url()).searchParams.get("q"));
      return route.fulfill({ json: { posts: [], users: people.map((username, index) => ({ id: index + 1, username, bio: "" })) } });
    });
    await me.goto("/");
    const names = page.locator(".mention-picker:visible .mention-option");
    const active = () => page.locator('.mention-picker:visible [aria-selected="true"]').allTextContents();
    await page.locator(FIELD).pressSequentially("hi @Ann");
    await names.first().waitFor();
    const list = await names.allTextContents();
    assert.equal(list.length, 6);
    assert.equal(list[0], "@ann", "the name itself first");
    assert.deepEqual(list.slice(1, 4).sort(), ["@Anna_a", "@anna_b", "@annie"], "then the ones that start with it");
    assert.ok(list.slice(4).every((name) => ["@xx_ann", "@Zannb", "@hannah"].includes(name)), list.join());
    assert.deepEqual(asked, ["ann"], "one question for a pause");
    for (const [key, wanted] of [["ArrowUp", 5], ["ArrowDown", 0], ["ArrowDown", 1], ["ArrowUp", 0], ["ArrowDown", 1]]) {
      await page.keyboard.press(key);
      assert.deepEqual(await active(), [list[wanted]], key);
      assert.equal(await page.getAttribute(FIELD, "aria-activedescendant"), `post-create-new-body-mentions-${wanted}`);
    }
    await page.keyboard.press("Tab");
    assert.equal(await page.inputValue(FIELD), `hi ${list[1]} `);
    assert.equal(await page.getAttribute(FIELD, "aria-activedescendant"), null);
    // An address isn't a name, and the next real name is the next question.
    asked.length = 0;
    await page.fill(FIELD, "");
    await page.locator(FIELD).pressSequentially("mail me@ann");
    await page.evaluate(() => new Promise((done) => { setTimeout(done, 400); }));
    await page.locator(FIELD).pressSequentially(" (@an");
    await names.first().waitFor();
    assert.deepEqual(asked, ["an"], "nothing was asked for the address");
    await names.nth(2).click();
    assert.match(await page.inputValue(FIELD), /^mail me@ann \(@\w+ $/);
    await me.expectClean("names");
  });
});

test("capitals: twelve letters of which seven in ten, and links, code and names stay as typed", async () => {
  const { person: me } = await newMember("loud");
  await me.run("deep-app-caps", async () => {
    const page = me.page;
    await me.goto("/");
    const note = page.locator(`form:has(${FIELD}) .caps-guard`);
    for (const [text, isLoud] of [
      ["ABCDEFGHIJK", false], ["ABCDEFGHIJKL", true], ["ABCDEFGHIJKLMNabcdef", true], ["ABCDEFGHIJKLMabcdefg", false],
      ["`ABCDEFGHIJKLMNOP` ok", false], ["1234567890 123456", false], ["你好你好你好你好你好你好你好", false],
    ]) {
      await page.fill(FIELD, text);
      assert.equal(await note.isVisible(), isLoud, text);
    }
    await page.fill(FIELD, "HEY @Some_One LOOK AT `MY CODE`. I SAID https://a.example/BIG! NOW\nPLEASE");
    assert.equal(await note.locator(".caps-guard-text").textContent(), say("capsGuard.notice"));
    await note.locator(".caps-guard-fix").click();
    assert.equal(await page.inputValue(FIELD), "Hey @Some_One look at `MY CODE`. I said https://a.example/BIG! now\nPlease");
    assert.equal(await note.locator(".caps-guard-text").textContent(), say("capsGuard.lowered"));
    assert.deepEqual([await note.locator(".caps-guard-fix").isVisible(), await note.locator(".caps-guard-undo").isVisible()], [false, true]);
    await page.locator(FIELD).pressSequentially("!");
    assert.equal(await note.isVisible(), false, "typing on is a yes");
    await me.expectClean("the capitals");
  });
});

test("drafts: one per place and per member, for a week, and the newest one wins", async () => {
  const { person: me, id } = await newMember("drafter");
  await me.run("deep-app-drafts", async () => {
    const page = me.page;
    const [post, second] = await putPosts([{ by: id, body: unique("first") }, { by: id, body: unique("second") }]);
    const kept = () => page.evaluate(() => new Promise((done) => {
      const opening = indexedDB.open("wempos-forum-drafts");
      opening.onsuccess = () => {
        const reading = opening.result.transaction("drafts").objectStore("drafts").getAllKeys();
        reading.onsuccess = () => { opening.result.close(); done(reading.result.map(String).sort()); };
      };
    }));
    const isKept = (keys) => eventually(() => `kept: ${keys}`, async () => (await kept()).join() === [...keys].sort().join());
    const box = (postId) => page.locator(`#reply-${postId}-body`);
    const notice = page.locator(".draft-notice-text");
    const open = async (path, field) => {
      await me.goto(path);
      await field.waitFor();
    };

    await open("/c/help", page.locator(FIELD));
    await page.fill(FIELD, "about help");
    const key = (name) => `forum-draft:u${id}:${name}`;
    await isKept([key("post-create:new:help")]);
    await open("/c/showcase", page.locator(FIELD));
    assert.deepEqual([await page.inputValue(FIELD), await notice.count()], ["", 0], "another board has its own");
    await open(`/posts/${post}`, box(post));
    assert.equal(await box(post).inputValue(), "");
    await box(post).fill("half a reply");
    await isKept([key("post-create:new:help"), key(`reply:${post}`)]);
    await open(`/posts/${second}`, box(second));
    assert.equal(await box(second).inputValue(), "");
    await open(`/posts/${post}`, box(post));
    await notice.waitFor();
    assert.equal(await box(post).inputValue(), "half a reply");
    assert.match(await notice.textContent(), /^brought back your unsent draft \(saved .+\)\.$/);
    // Only spaces isn't a draft.
    await box(post).fill("   ");
    await isKept([key("post-create:new:help")]);
    await open("/c/help", page.locator(FIELD));
    await notice.waitFor();
    assert.equal(await page.inputValue(FIELD), "about help");
    await answering(me, [false], () => page.click(".draft-notice-discard"));
    assert.equal(await page.inputValue(FIELD), "about help", "no means no");
    await answering(me, [true], () => page.click(".draft-notice-discard"));
    assert.deepEqual([await page.inputValue(FIELD), await notice.count()], ["", 0]);
    await isKept([]);

    // What another tab without the database left behind.
    const leaves = (name, body, ago) => page.evaluate(([place, text, savedAt]) => localStorage.setItem(place, JSON.stringify({ body: text, savedAt })), [name, body, Date.now() - ago]);
    const finds = async (wanted, why) => {
      await open(`/posts/${post}`, box(post));
      if (wanted) await notice.waitFor();
      assert.deepEqual([await box(post).inputValue(), await notice.count()], [wanted, wanted ? 1 : 0], why);
    };
    await leaves(key(`reply:${post}`), "from last week", 8 * DAY_MS);
    await leaves(`forum-draft:reply:${post}`, "somebody's words", 0);
    await leaves(`forum-draft:u${id + 1}:reply:${post}`, "another member's words", 0);
    await finds("", "too old, or not mine");
    await leaves(key(`reply:${post}`), "six days old", 6 * DAY_MS);
    await finds("six days old", "a week is fine");
    await box(post).fill("the newer one");
    await isKept([key(`reply:${post}`)]);
    await leaves(key(`reply:${post}`), "an older one", DAY_MS);
    await finds("the newer one", "the newest wins");
    await leaves(key(`reply:${post}`), "newer still", -5000);
    await finds("newer still", "wherever it is");
    await me.expectClean("the drafts");
  });
});

test("a paste from a web page becomes the forum's own marks, without scripts or odd links", async () => {
  const { person: me, id } = await newMember("paster");
  const { person: other, username: otherName, id: theirs } = await newMember("paster");
  await other.close();
  await me.run("deep-app-paste", async () => {
    const page = me.page;
    await me.goto("/");
    const paste = async (html, text = "the plain words") => {
      await page.fill(FIELD, "");
      await page.locator(FIELD).evaluate((box, [rich, plain]) => {
        const data = new DataTransfer();
        data.setData("text/html", rich);
        data.setData("text/plain", plain);
        box.focus();
        box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      }, [html, text]);
      await eventually(`something came out of ${html}`, async () => (await page.inputValue(FIELD)) !== "");
      return page.inputValue(FIELD);
    };
    assert.equal(await paste("<p>a <b>bold</b>, <i>slanted</i> and <s>gone</s> word</p>"), "a **bold**, *slanted* and ~~gone~~ word");
    assert.equal(await paste('<ol start="4"><li>four</li><li>five</li></ol>'), "4. four\n5. five");
    assert.equal(await paste("<ul><li>one</li><li>two</li></ul>"), "- one\n- two");
    assert.equal(await paste('<a href="https://a.example/x (1)">a site</a> <a href="javascript:alert(1)">trick</a> <a href="//b.example">odd</a> <a href="/rules">rules</a>'),
      "[a site](https://a.example/x%20%281%29) trick odd [rules](/rules)");
    assert.equal(await paste("<p>before</p><script>secret()</script><style>p { color: red }</style><p>behind</p>"), "before\n\nbehind");
    assert.equal(await paste("<p><img src=x onerror=alert(1)></p>"), "the plain words", "nothing left, so the plain side");

    // Quoting without a selection: one line, cut.
    const long = "word ".repeat(40).trim();
    const [post] = await putPosts([{ by: id, body: unique("quoted") }]);
    const [reply] = await putPosts([{ by: theirs, under: post, body: long }]);
    await me.goto(`/posts/${post}`);
    await page.fill(`#reply-${post}-body`, "my words");
    await (await cardControl(me, reply, '[data-action="quote"]')).evaluate((button) => button.click());
    const field = page.locator(`#reply-${post}-body`);
    await eventually("the quote is on top", async () => (await field.inputValue()).startsWith("> "));
    const [quote, ...rest] = (await field.inputValue()).split("\n");
    assert.deepEqual(rest, ["my words"]);
    assert.ok(quote.startsWith(`> @${otherName}: word word`) && quote.endsWith("…"), quote);
    assert.ok(quote.length <= `> @${otherName}: `.length + 121, `${quote.length}`);
    await me.expectClean("pastes");
  });
});
