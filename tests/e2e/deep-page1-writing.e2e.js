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

// The writing box, looked at closely: what each button leaves in the text and
// where the caret is afterwards, the emoji list, shouting, drafts, editing,
// quoting, and what the forum says when something was sent.
/* global document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { now, newMember, putPosts } from "./deep-read-kit.js";
import { aPost, answerOf, focusIsOn, onAPage, showCard } from "./deep-page1-kit.js";
import { answering, card, cardControl, eventually, expectStatus, holds, postAs, replyAs, saves } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const NEW_POST = 'form[data-form="post-create"]';
const boxOf = (page, form = NEW_POST) => page.locator(`${form} textarea[name="body"]`);
const selection = (field) => field.evaluate((node) => node.value.slice(node.selectionStart, node.selectionEnd));
const select = (field, words) => field.evaluate((node, wanted) => {
  node.focus();
  const at = node.value.indexOf(wanted);
  node.setSelectionRange(at, at + wanted.length);
}, words);

test("every formatting button does its own thing, leaves the right words picked, and takes the marks off again", async () => {
  const { person: me } = await newMember("formatter");
  await me.run("page1-format", async () => {
    const { page } = me;
    await me.goto("/");
    const field = boxOf(page);
    const press = (kind) => page.locator(`${NEW_POST} [data-format="${kind}"]`).click();
    for (const [kind, after, picked] of [
      ["bold", "one **two** three", "two"], ["italic", "one *two* three", "two"], ["strike", "one ~~two~~ three", "two"], ["code", "one `two` three", "two"],
      ["link", "one [two](https://) three", "https://"], ["quote", "> one two three", "> one two three"], ["list", "- one two three", "- one two three"],
      ["heading", "# one two three", null], ["spoiler", "one ||two|| three", "two"], ["codeBlock", "one \n```\ntwo\n```\n three", "two"],
    ]) {
      const button = page.locator(`${NEW_POST} [data-format="${kind}"]`);
      if (!await button.count()) continue;
      await field.fill("one two three");
      await select(field, "two");
      await press(kind);
      assert.equal(await field.inputValue(), after, kind);
      if (picked !== null) assert.equal(await selection(field), picked, `${kind}: the wrong words are picked afterwards`);
      if (["bold", "italic", "strike", "code", "spoiler"].includes(kind)) {
        await press(kind);
        assert.equal(await field.inputValue(), "one two three", `${kind}: pressing it again adds more marks`);
        assert.equal(await selection(field), "two");
      }
    }
    await field.fill("one two");
    await select(field, "two");
    await field.press("Control+b");
    assert.equal(await field.inputValue(), "one **two**");
    await field.fill("");
    await press("link");
    assert.deepEqual([await field.inputValue(), await field.evaluate((node) => node.selectionStart)], ["[](https://)", 1]);

    const tools = page.locator(`${NEW_POST} .composer-toolbar > button`);
    await tools.first().focus();
    await page.keyboard.press("End");
    assert.equal(await focusIsOn(tools.last()), true, "End goes to the last button");
    await page.keyboard.press("ArrowRight");
    assert.equal(await focusIsOn(tools.first()), true);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Home");
    assert.equal(await focusIsOn(tools.first()), true);
    assert.equal(await tools.evaluateAll((all) => all.filter((node) => node.tabIndex === 0).length), 1, "Tab stops once in the row of buttons");
    await me.expectClean("formatting");
  });
});

test("shouting is noticed, lowered and brought back, and typing on ends the offer to undo", async () => {
  const { person: me } = await newMember("shouter");
  await me.run("page1-caps", async () => {
    await me.goto("/");
    const field = boxOf(me.page);
    const note = me.page.locator(`${NEW_POST} .caps-guard`);
    await field.fill("SHORT ONE");
    assert.equal(await note.isVisible(), false, "a short word in capitals is no shouting");
    const loud = "HELLO THERE. I THINK i AM LOUD! SEE https://example.com/ABC AND @Some_One";
    await field.fill(loud);
    assert.equal(await note.locator(".caps-guard-text").textContent(), say("capsGuard.notice"));
    assert.equal(await note.locator(".caps-guard-undo").isVisible(), false);
    await note.locator(".caps-guard-fix").click();
    assert.equal(await field.inputValue(), "Hello there. I think I am loud! See https://example.com/ABC and @Some_One");
    assert.deepEqual([await note.locator(".caps-guard-text").textContent(), await focusIsOn(field)], [say("capsGuard.lowered"), true]);
    await note.locator(".caps-guard-undo").click();
    assert.equal(await field.inputValue(), loud);
    await note.locator(".caps-guard-fix").click();
    await field.press("End");
    await field.pressSequentially(" ok");
    assert.equal(await note.isVisible(), false, "undo is still offered for a text you went on writing");
    await field.fill("Mostly SMALL letters here, ONLY A Few are BIG ones");
    assert.equal(await note.isVisible(), false);
    assert.equal(await answerOf(me.page, "/js/write/caps.js", "sentenceCase", "@Some_One IS HERE. YES"), "@Some_One is here. Yes", "a name counts as the start of the sentence");
    await me.expectClean("shouting");
  });
});

test("the emoji list: what you used comes first and once, your tone stays, and it goes away when you do", async () => {
  const { person: me } = await newMember("emojier");
  await me.run("page1-emoji", async () => {
    const { page } = me;
    await me.goto("/");
    const field = boxOf(page);
    const button = page.locator(`${NEW_POST} .composer-tool-emoji`);
    const panel = page.locator(".emoji-picker");
    const open = async () => {
      await button.click();
      await panel.locator(".emoji-picker-item").first().waitFor();
    };
    const find = async (words) => {
      await panel.locator(".emoji-picker-search").fill(words);
      return panel.locator(".emoji-picker-item").evaluateAll((all) => all.map((node) => [node.dataset.slug, node.textContent]));
    };
    await open();
    assert.equal(await focusIsOn(panel.locator(".emoji-picker-search")), true);
    assert.equal(await panel.locator('[data-group="recent"]').count(), 0, "nothing was used yet");
    assert.deepEqual((await find("grinning face big")).map(([slug, char]) => [slug, char]), [["grinning_face_with_big_eyes", "\u{1F603}"]]);
    assert.equal(await panel.locator(".emoji-picker-status").textContent(), say("emojiPicker.resultCount.one", { count: 1 }));
    await panel.locator(".emoji-picker-item").click();
    await panel.waitFor({ state: "detached" });
    assert.equal(await field.inputValue(), "\u{1F603}");
    assert.equal(await button.getAttribute("aria-expanded"), "false");

    await open();
    await panel.locator(".emoji-picker-tone").nth(3).click();
    assert.deepEqual(await find("waving hand"), [["waving_hand", "\u{1F44B}\u{1F3FD}"]]);
    await panel.locator(".emoji-picker-item").click();
    await open();
    assert.deepEqual(await panel.locator(".emoji-picker-tone").evaluateAll((all) => all.map((node) => node.ariaPressed)), ["false", "false", "false", "true", "false", "false"]);
    const recent = () => panel.locator('[data-group="recent"] .emoji-picker-item').evaluateAll((all) => all.map((node) => node.dataset.slug));
    assert.deepEqual(await recent(), ["waving_hand", "grinning_face_with_big_eyes"]);
    await panel.locator('[data-group="recent"] .emoji-picker-item').nth(1).click();
    await open();
    assert.deepEqual(await recent(), ["grinning_face_with_big_eyes", "waving_hand"], "one used again comes first, and only once");
    assert.equal(await field.inputValue(), "\u{1F603}\u{1F44B}\u{1F3FD}\u{1F603}");

    assert.deepEqual(await find("zzz no such thing"), []);
    assert.equal(await panel.locator(".emoji-picker-empty").textContent(), say("emojiPicker.noResults"));
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "detached" });
    assert.equal(await focusIsOn(button), true, "Escape doesn't give the keyboard back");
    await open();
    await page.mouse.click(5, 5);
    await panel.waitFor({ state: "detached" });
    await open();
    await panel.locator(".emoji-picker-search").click();
    assert.equal(await panel.isVisible(), true, "a press inside closes it");
    await button.click();
    await panel.waitFor({ state: "detached" });
    await me.expectClean("the emoji list");
  });
});

test("Tab picks a name, and picking goes round from the last to the first", async () => {
  const { person: me } = await newMember("mentioner");
  const { person: found, username } = await newMember("zztabbed");
  await found.close();
  await me.run("page1-mention", async () => {
    await me.goto("/");
    const field = boxOf(me.page);
    await field.fill("hi ");
    await field.press("End");
    await field.pressSequentially(`@${username.slice(0, -1)}`);
    const names = me.page.locator(".mention-picker .mention-option");
    await names.first().waitFor();
    assert.equal(await names.first().textContent(), `@${username}`);
    assert.equal(await names.first().getAttribute("aria-selected"), "true");
    await field.press("Tab");
    assert.equal(await field.inputValue(), `hi @${username} `);
    assert.equal(await focusIsOn(field), true);
    assert.deepEqual(await me.page.evaluate(async () => {
      const { bestMatches } = await import("/js/write/mentions.js");
      return bestMatches([{ username: "annabel" }, { username: "Ann" }], "ann", new Map([["annabel", 9], ["Ann", 1]]));
    }), ["Ann", "annabel"], "the name you typed in full comes first");
    await me.expectClean("a name picked with Tab");
  });
});

test("editing: the text comes back when you stop, a changed one asks first, and the way in gets the keyboard", async () => {
  const { person: me } = await newMember("editor");
  await me.run("page1-edit", async () => {
    const id = await postAs(me, "# a title\n\nthe first words");
    await me.goto(`/posts/${id}`);
    const mine = card(me, id);
    const [text, editor] = [mine.locator(":scope > .post-body").first(), mine.locator('form[data-form="post-edit"]')];
    const open = async () => {
      await (await cardControl(me, id, '[data-action="edit-post"]')).click();
      await editor.waitFor();
    };
    await open();
    assert.deepEqual([await text.isVisible(), await editor.locator("textarea").inputValue(), await focusIsOn(editor.locator("textarea"))], [false, "# a title\n\nthe first words", true]);
    await editor.locator('[data-action="cancel-edit"]').click();
    await editor.waitFor({ state: "detached" });
    assert.deepEqual([await text.isVisible(), await mine.locator(".post-heading").isVisible()], [true, true], "the text stays gone after cancel");

    await open();
    await editor.locator("textarea").fill("something else");
    await answering(me, [false], () => editor.locator('[data-action="cancel-edit"]').click());
    assert.equal(await editor.locator("textarea").inputValue(), "something else", "no to throwing it away threw it away");
    await answering(me, [true], () => editor.locator('[data-action="cancel-edit"]').click());
    await editor.waitFor({ state: "detached" });

    await open();
    await editor.locator("textarea").fill("the second words");
    await saves(me, "saving an edit", "PATCH", new RegExp(`^/api/posts/${id}$`), () => editor.locator("button[type=submit]").click());
    await expectStatus(me, say("post.editSaved"));
    await mine.locator(".post-body", { hasText: "the second words" }).waitFor();
    assert.equal(await mine.locator(".post-edited").count(), 1);
  });
});

test("a draft comes back with a note; throwing it away asks, and empties the box", async () => {
  const { person: me } = await newMember("drafter");
  await me.run("page1-draft", async () => {
    const { page } = me;
    await me.goto("/");
    await boxOf(page).fill("half a thought");
    await eventually("the draft is kept", () => page.evaluate(async () => {
      const { draftKey, readDraft } = await import("/js/write/draft-store.js");
      const { state } = await import("/js/core/state.js");
      return (await readDraft(draftKey("post-create:new", state.user.id)))?.body === "half a thought";
    }));
    await page.reload();
    await me.settle();
    const notice = page.locator(".draft-notice");
    await notice.waitFor();
    assert.equal(await boxOf(page).inputValue(), "half a thought");
    await answering(me, [false], () => notice.locator(".draft-notice-discard").click());
    assert.deepEqual([await boxOf(page).inputValue(), await notice.isVisible()], ["half a thought", true], "no to throwing it away threw it away");
    await answering(me, [true], () => notice.locator(".draft-notice-discard").click());
    await notice.waitFor({ state: "detached" });
    assert.deepEqual([await boxOf(page).inputValue(), await focusIsOn(boxOf(page))], ["", true]);
    await page.reload();
    await me.settle();
    assert.deepEqual([await boxOf(page).inputValue(), await notice.count()], ["", 0], "a draft thrown away came back");
    assert.equal(await page.evaluate(async () => {
      const { readDraft, saveDraft } = await import("/js/write/draft-store.js");
      const { device } = await import("/js/core/storage.js");
      await saveDraft("forum-draft:two-places", "the newest");
      device.set("forum-draft:two-places", JSON.stringify({ body: "an older one", savedAt: Date.now() - 60_000 }));
      return (await readDraft("forum-draft:two-places")).body;
    }), "the newest", "an older draft won from a newer one");
    await me.expectClean("no draft left");
  });
});

test("a quote starts the reply with who said it: the picked words, or the first 120 signs on one line", async () => {
  const { person: me, username } = await newMember("quoter");
  await me.run("page1-quote", async () => {
    const { page } = me;
    const thread = await postAs(me, "quote what's below");
    const long = `first   line\n${"word ".repeat(40)}`.trim();
    const reply = await replyAs(me, thread, long);
    await me.goto(`/posts/${thread}`);
    const field = page.locator('form[data-form="reply"] textarea');
    const quote = async () => (await cardControl(me, reply, '[data-action="quote"]')).click();
    await quote();
    await holds(field, /^> @/, "quoting puts nothing in the box");
    const oneLine = long.replace(/\s+/g, " ");
    assert.equal(await field.inputValue(), `> @${username}: ${oneLine.slice(0, 120)}\u2026\n`);
    await field.fill("");
    await card(me, reply).locator(".post-body").evaluate((node) => {
      const range = document.createRange();
      range.setStart(node.firstChild, 0);
      range.setEnd(node.firstChild, "first   line".length);
      document.getSelection().removeAllRanges();
      document.getSelection().addRange(range);
    });
    await (await cardControl(me, reply, '[data-action="quote"]')).evaluate((node) => node.click());
    await holds(field, /^> @/, "quoting picked words puts nothing in the box");
    assert.equal(await field.inputValue(), `> @${username}: first line\n`);
    await field.press("End");
    await field.pressSequentially("yes to that");
    await saves(me, "replying", "POST", new RegExp(`^/api/posts/${thread}/replies$`), () => page.locator('form[data-form="reply"] button[type=submit]').click());
    await expectStatus(me, say("composer.replyAdded"));
    assert.equal(await field.inputValue(), "", "the sent reply is still in the box");
    await page.locator(".quote-line", { hasText: "first line" }).waitFor();
    await showCard(page, aPost({ body: "it was ||the butler|| again" }));
    assert.equal(await page.evaluate(async () => {
      document.getSelection().selectAllChildren(document.querySelector(".post-card .post-body"));
      const [{ selectedIn }, { SPOILER_MASK }] = [await import("/js/write/quotes.js"), await import("/js/shared/markdown-core.js")];
      return selectedIn(document.querySelector(".post-card")).replace(SPOILER_MASK, "(covered)");
    }), "it was (covered) again", "quoting gives away what a spoiler hides");
  });
});

test("the box takes 4750 signs, counts them, and a sent post says it's live", async () => {
  const { person: me } = await newMember("counter");
  await me.run("page1-send", async () => {
    const { page } = me;
    await me.goto("/");
    const field = boxOf(page);
    assert.equal(await field.getAttribute("maxlength"), "4750");
    await field.fill("exactly this many");
    assert.match(await page.locator(`${NEW_POST} .form-field`, { has: page.locator('textarea[name="body"]') }).textContent(), /17\s*\/\s*4,?750|4,?733/);
    assert.equal(await page.locator(`${NEW_POST} .composer-shortcut`).isVisible(), true, "nothing says that Ctrl+Enter sends");
    assert.equal(await page.evaluate(async () => {
      const [{ state }, { longestText }] = [await import("/js/core/state.js"), await import("/js/write/limits.js")];
      const me = state.user;
      state.user = { ...me, role: "admin" };
      const longest = longestText();
      state.user = me;
      return longest;
    }), 50_000, "staff may write longer texts");
    await saves(me, "posting", "POST", /^\/api\/posts$/, () => page.locator(`${NEW_POST} button[type=submit]`).click());
    await expectStatus(me, say("composer.postLive"));
    await page.waitForURL(/\/posts\/\d+$/);
    await page.locator("article .post-body", { hasText: "exactly this many" }).waitFor();
  });
});

test("a preview is offered for a line that is only a link, once, and says when there is none", async () => {
  const { person: me, id } = await newMember("previewer");
  await changeRows(["UPDATE users SET created_at = ? WHERE id = ?", now() - 90 * 86_400, id]);
  const [post] = await putPosts([{ by: id, body: "[https://example.com/page](https://example.com/page)\n\n> [quoted](https://example.com/two)", age: 60 }]);
  await me.run("page1-preview", async () => {
    await me.context.route(/\/api\/link-preview\?/, (route) => route.fulfill({ json: { ok: false } }));
    await me.goto(`/posts/${post}`);
    const mine = card(me, post);
    const show = mine.locator(".link-preview-show");
    await show.first().waitFor();
    assert.equal(await show.count(), 1);
    await show.click();
    assert.equal(await mine.locator(".link-preview-unavailable").textContent(), say("safety.previewUnavailable"));
    await me.context.unroute(/\/api\/link-preview\?/);
    await me.context.route(/\/api\/link-preview\?/, (route) => route.fulfill({ json: { ok: true, preview: { url: "https://example.com/page", title: "A page", description: "about pages", siteName: "", host: "example.com" } } }));
    await me.page.reload();
    await me.settle();
    await show.click();
    assert.deepEqual([await mine.locator(".link-preview-title").getAttribute("href"), await mine.locator(".link-preview-site").textContent()], ["https://example.com/page", "example.com"]);
  });
});

test("the picture library: yours first, and the popular order starts with the most used", async () => {
  await onAPage("page1-library", async (page) => {
    const library = [{ id: "a", useCount: 1 }, { id: "b", useCount: 9 }, { id: "c", useCount: 4 }];
    const arrange = async (lately, sort) => {
      const { recent, rest } = await answerOf(page, "/js/write/gallery.js", "arrange", library, lately, sort);
      return [recent.map(({ id }) => id).join(""), rest.map(({ id }) => id).join("")];
    };
    assert.deepEqual([await arrange([], "newest"), await arrange([], "popular"), await arrange(["c", "gone"], "popular")], [["", "abc"], ["", "bca"], ["c", "ba"]]);
  });
});
