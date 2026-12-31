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

// The lists and the smaller pages: which tab you're on, what a search keeps,
// what a form already knows, where the keyboard goes, and what the buttons
// around a post leave out.
/* global document, scrollY */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { newMember, putPosts } from "./deep-read-kit.js";
import { answerOf, focusIsOn, onAPage } from "./deep-page1-kit.js";
import { card, cardControl, eventually, expectStatus, unique } from "./kit.js";
import { signOut } from "./visitor-kit.js";

after(closeBrowser);

const texts = (locator) => locator.evaluateAll((all) => all.map((node) => node.textContent));

test("where you are: the board's tab, and a search's time and order", async () => {
  const { person: me } = await newMember("places");
  await me.run("page1-places", async () => {
    const { page } = me;
    for (const [path, address] of [["/c/help", "/c/help"], ["/", "/"]]) {
      await me.goto(path);
      const chosen = page.locator('.feed-tab[aria-selected="true"]');
      await chosen.waitFor();
      assert.deepEqual(await chosen.evaluateAll((all) => all.map((node) => node.getAttribute("href"))), [address], "one tab is the one you're on");
    }
    await me.goto("/?q=some+words&since=week&sort=new");
    const current = page.locator('.search-filter[aria-current="page"]');
    await current.first().waitFor();
    assert.deepEqual(await texts(current), [say("search.sinceWeek"), say("search.sortNew")]);
    assert.deepEqual(await page.locator(".search-filter-group").first().locator("a").evaluateAll((all) => all.map((node) => node.getAttribute("href"))), [
      "/?q=some+words&sort=new", "/?q=some+words&since=week&sort=new", "/?q=some+words&since=month&sort=new", "/?q=some+words&since=year&sort=new",
    ], "another time keeps the order");
    await me.expectClean("searching");
  });
});

test("following a thread says which way it went, and the thread itself has no link to itself among its buttons", async () => {
  const [me, writer] = [await newMember("follower"), await newMember("followed")];
  const [post] = await putPosts([{ by: writer.id, body: unique("a thread to follow") }]);
  await writer.person.close();
  await me.person.run("page1-follow", async () => {
    const { page } = me.person;
    await me.person.goto(`/posts/${post}`);
    for (const [words, pressed] of [["feed.subscribed", "true"], ["feed.unsubscribed", "false"]]) {
      const button = await cardControl(me.person, post, '[data-action="toggle-subscribe"]');
      await button.click();
      await expectStatus(me.person, say(words));
      await eventually("the button knows", async () => await card(me.person, post).locator('[data-action="toggle-subscribe"]').first().getAttribute("aria-pressed") === pressed);
    }
    assert.deepEqual(await card(me.person, post).locator(".post-actions a:not(.share-link)").evaluateAll((all) => all.map((node) => node.getAttribute("href"))), [], "you're already there");
    const saved = await cardControl(me.person, post, '[data-action="toggle-bookmark"]');
    await saved.click();
    await expectStatus(me.person, say("feed.bookmarkSaved"));
    await page.reload();
    assert.equal(await (await cardControl(me.person, post, '[data-action="toggle-bookmark"]')).getAttribute("aria-pressed"), "true");
  });
});

test("the legal pages are each their own, and asking for something to come down starts with the post you came from", async () => {
  await onAPage("page1-legal", async (page, me) => {
    const asked = [];
    page.on("request", (request) => { if (/\/api\/(legal|rules)/.test(request.url())) asked.push(new URL(request.url()).pathname); });
    const heads = [];
    for (const path of ["terms", "privacy", "copyright"]) {
      await me.goto(`/${path}`);
      await page.locator("#main-content h2").first().waitFor();
      heads.push(await page.locator("#main-content h2").first().textContent());
    }
    assert.deepEqual(heads, [say("pages.termsTitle"), say("pages.privacyTitle"), say("pages.copyrightTitle")]);
    assert.equal(new Set(asked).size, asked.length, "each page asks for its own text");
    await me.goto("/take-it-down?post=12");
    const where = page.locator('textarea[name="locations"]');
    await where.waitFor();
    assert.equal(await where.inputValue(), `${new URL(page.url()).origin}/posts/12`);
    assert.deepEqual(await page.locator('input[name="actingFor"]').evaluateAll((all) => all.map((node) => [node.value, node.checked])), [["self", false], ["behalf", false]], "nothing is answered for you");
    await me.goto("/take-it-down?post=1.5");
    assert.equal(await where.inputValue(), "");
    const rules = (reply) => page.evaluate(async (answer) => (await import("/js/read/text-views.js")).rulesPage(answer, (text) => [Object.assign(document.createElement("p"), { textContent: text })])
      .map((node) => node.textContent), reply);
    const [, body, updated] = await rules({ rules: "be nice", updatedAt: "2026-01-02T03:04:05.000Z" });
    assert.equal(body, "be nice");
    assert.match(updated ?? "", /2026/, "when the rules last changed");
    assert.equal((await rules({ rules: "be nice", updatedAt: null })).length, 2);
    assert.deepEqual((await rules({ rules: "", updatedAt: "2026-01-02T03:04:05.000Z" })).slice(1), [say("pages.rulesEmpty")]);
  });
});

test("small parts of a page: tags already on a post, boards to move to, back to the top, a quote's card, languages", () => onAPage("page1-small", async (page) => {
  assert.deepEqual(await page.evaluate(async () => {
    const { tagEditor, tagChips } = await import("/js/read/tags.js");
    const all = [{ id: 1, slug: "one", label: "one" }, { id: 2, slug: "two", label: "two" }, { id: 3, slug: "Not A Slug", label: "three" }];
    const form = tagEditor(9, all, [2]);
    return [[...form.querySelectorAll("input")].map((box) => [box.value, box.checked]), [...tagChips(all).querySelectorAll("a")].map((node) => node.getAttribute("href")), tagEditor(9, [], [])];
  }), [[["1", false], ["2", true]], ["/tag/one", "/tag/two"], null], "the boxes of the tags it has are ticked");

  assert.deepEqual(await page.evaluate(async () => {
    const { staffForms } = await import("/js/read/thread-staff.js");
    const [slow, move] = staffForms({ id: 9, board: "help", slowModeSeconds: 300 });
    return [slow.querySelector("select").value, [...move.querySelectorAll("option")].map((node) => node.value)];
  }), ["300", ["general", "game-dev", "showcase", "suggestions", "vertexia-general", "vertexia-off-topic", "vertexia-showcases", "vertexia-trading"]], "not the board it's already on");

  await page.evaluate(async () => {
    const { feedEnd } = await import("/js/read/post-list.js");
    const root = document.querySelector("main");
    root.replaceChildren(Object.assign(document.createElement("h2"), { textContent: "the top" }), Object.assign(document.createElement("div"), { style: "height: 3000px" }));
    root.append(feedEnd(root));
  });
  await page.locator(".feed-end-top").click();
  await eventually("back at the top", () => focusIsOn(page.locator("main h2")));
  await eventually("and it can be seen", () => page.locator("main h2").evaluate((node) => node.getBoundingClientRect().top >= 0 && scrollY < 400));

  const quotable = (post, viewer) => answerOf(page, "/js/read/quote-button.js", "canQuote", post, viewer);
  const author = { id: 7, username: "somebody" };
  const looker = { id: 8, role: "member" };
  for (const [post, viewer, wanted] of [
    [{ author, body: "words" }, looker, true], [{ author, body: "[gif:01234567-89ab-cdef-0123-456789abcdef]" }, looker, false], [{ author, body: "  " }, looker, false],
    [{ author, body: "words", visibility: "private" }, looker, false], [{ author, body: "words" }, { id: 9, role: "owner" }, false], [{ author, body: "words" }, { id: 7, role: "admin" }, true],
    [{ author, body: "look [gif:01234567-89ab-cdef-0123-456789abcdef]" }, null, true],
  ]) assert.equal(await quotable(post, viewer), wanted, JSON.stringify([post.body, viewer]));

  await page.evaluate(async () => {
    const opener = Object.assign(document.createElement("button"), { id: "opener", textContent: "quote" });
    document.querySelector("main").replaceChildren(opener);
    const { openQuoteCard } = await import("/js/read/quote-card.js");
    await openQuoteCard({ body: "> theirs\n\nmy **own** words ||a secret||", username: "somebody", displayName: "Some Body", avatarUrl: null }, opener);
  });
  const picture = page.locator(".quote-card-dialog");
  await picture.waitFor();
  const alt = await picture.locator("img").getAttribute("alt");
  assert.ok(alt.startsWith("my own words") && !alt.includes("secret") && !alt.includes("theirs"), alt);
  await picture.locator(".quote-card-close").click();
  await picture.waitFor({ state: "detached" });
  assert.equal(await focusIsOn(page.locator("#opener")), true, "closing gives the keyboard back");

  const targets = (host) => answerOf(page, "/js/read/share.js", "shareTargets", "https://forum.example/posts/1", "a title", host);
  assert.deepEqual((await targets("")).map(([name]) => name), ["X", "Bluesky", "Reddit"], "no Mastodon without a server of yours");
  assert.deepEqual((await targets("social.example")).at(-1), ["Mastodon", "https://social.example/share?text=a+title+https%3A%2F%2Fforum.example%2Fposts%2F1"]);
  for (const [typed, wanted] of [["https://Social.Example/", "social.example"], ["not a host", ""], ["social.example:0", ""], ["a.example/path", ""]]) assert.equal(await answerOf(page, "/js/read/share.js", "mastodonHost", typed), wanted, typed);
  assert.deepEqual(await answerOf(page, "/js/read/search-address.js", "highlightParts", "Old boats, old kites", "OLD"), [
    { text: "Old", hit: true }, { text: " boats, ", hit: false }, { text: "old", hit: true }, { text: " kites", hit: false },
  ], "every hit is marked and no word is lost");

  for (const [tag, wanted] of [["no", "nb"], ["iw", "he"], ["fil", "tl"], ["pt-BR", "pt"], ["zh-TW", "zh-Hant"], ["zh-CN", "zh-Hans"]]) {
    assert.equal(await answerOf(page, "/js/read/on-device.js", "deviceLanguage", tag), wanted, tag);
  }
  assert.deepEqual(await answerOf(page, "/js/read/on-device.js", "modelsBetween", "de", "fr", { "de-en": 1, "en-fr": 1 }), ["de-en", "en-fr"], "by way of English");
  assert.equal(await answerOf(page, "/js/read/on-device.js", "modelsBetween", "de", "fr", { "de-en": 1 }), null);
}));

test("what comes from elsewhere: a library's own look is on the page, a drawing hides its text until you ask, a pasted list keeps its numbers", async () => {
  const { person: me, id } = await newMember("drawer");
  const [post] = await putPosts([{ by: id, body: "a drawing\n\n```mermaid\ngraph TD\n  A[one] --> B[two]\n```" }]);
  await me.run("page1-elsewhere", async () => {
    const { page } = me;
    await me.goto(`/posts/${post}`);
    const figure = page.locator(".post-mermaid");
    await figure.waitFor();
    const [source, toggle] = [page.locator(".post-body pre, pre.post-codeblock, pre").first(), figure.locator(".mermaid-source-toggle")];
    await source.waitFor({ state: "hidden" });
    await toggle.click();
    await source.waitFor();
    assert.match(await source.textContent(), /graph TD/);
    await toggle.click();
    await source.waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(async () => {
      const { vendorStylesheet } = await import("/js/core/vendor.js");
      const late = new Promise((done) => { setTimeout(done, 5000, "never came"); });
      await Promise.race([vendorStylesheet("plyr.css"), late]);
      return [...document.styleSheets].some(({ href }) => href?.endsWith("/plyr.css"));
    }), true, "a player would have no look");
    const pasted = (html) => answerOf(page, "/js/write/rich-paste.js", "toMarkdown", html);
    assert.equal(await pasted('<ol start="4"><li>four</li><li>five</li></ol>'), "4. four\n5. five");
    assert.equal(await pasted("<ol><li>one</li><li>two</li></ol><ul><li>dot</li></ul>"), "1. one\n2. two\n\n- dot");
  });
});

test("the writing box: the same picture can be picked again, one answer isn't a poll, and signing out forgets your emoji", async () => {
  const { person: me } = await newMember("again");
  await me.run("page1-again", async () => {
    const { page } = me;
    await me.goto("/");
    const form = page.locator('form[data-form="post-create"]');
    const input = form.locator('input[type="file"]');
    const file = { name: "same.png", mimeType: "image/png", buffer: Buffer.from("not a real picture, only a name") };
    const chips = form.locator(".composer-file");
    await input.setInputFiles([file, { ...file, name: "other.png" }]);
    await eventually("two pictures", async () => await chips.count() === 2);
    await chips.first().locator("button").click();
    await eventually("only the one you took off is gone", async () => await chips.count() === 1);
    assert.match(await chips.first().textContent(), /^other\.png/);
    await chips.first().locator("button").click();
    await chips.first().waitFor({ state: "detached" });
    for (let turn = 1; turn <= 2; turn += 1) {
      await input.setInputFiles(file);
      await chips.first().waitFor();
      assert.equal(await input.evaluate((node) => node.files.length), 0, "a browser says nothing when the same file is picked twice, unless the box was emptied");
      await chips.first().locator("button").click();
      await chips.first().waitFor({ state: "detached" });
    }
    await form.locator('[data-action="open-poll-dialog"]').click();
    const poll = page.locator("#poll-dialog");
    await poll.waitFor();
    await poll.locator("#poll-question").fill("which one?");
    await poll.locator("#poll-option-1").fill("the only one");
    await poll.locator("#poll-option-2").fill("   ");
    await poll.locator("button[type=submit]").click();
    await eventually("it says what is missing", async () => (await me.errorLine()) === say("composer.pollInvalid"));
    assert.equal(await poll.isVisible(), true);
    await poll.locator("#poll-option-2").fill("another");
    await poll.locator("button[type=submit]").click();
    await poll.waitFor({ state: "hidden" });
    await expectStatus(me, say("composer.pollAttached"));

    await page.evaluate(() => {
      for (const name of ["emoji-picker.recent", "emoji-picker.tone", "forum-gallery-recents:5", "forum-recent-searches:u5"]) localStorage.setItem(name, "[1]");
      localStorage.setItem("forum-theme", "dark");
    });
    await signOut(me);
    assert.deepEqual(await page.evaluate(() => ["emoji-picker.recent", "emoji-picker.tone", "forum-gallery-recents:5", "forum-recent-searches:u5", "forum-theme"].map((name) => localStorage.getItem(name))),
      [null, null, null, null, "dark"], "the next one on this device doesn't see what you used");
  });
});
