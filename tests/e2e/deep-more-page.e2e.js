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

// Small parts of the page: numbers that count up, the share menu's word after a
// copy, consent boxes, an open group of answers that grows, players, and
// a reply that waited while the tab was closed.
/* global document, requestAnimationFrame, HTMLMediaElement, IDBFactory */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { Person, closeBrowser } from "./browser.js";
import { aPost, answerOf, onAPage, showText, switchOn } from "./deep-page1-kit.js";
import { draw, useSettings } from "./deep-page2-kit.js";
import { asks } from "./deep-read-kit.js";
import { card, eventually, freshMember, postAs, replyAs, unique } from "./kit.js";

after(closeBrowser);

test("a score counts up to the very last point, with its thousands apart", () => onAPage("more-count", async (page) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const count = (end, lang) => page.evaluate(async ([number, locale]) => {
    const [{ polish }, i18n] = await Promise.all([import("/js/core/polish.js"), import("/js/core/i18n.js")]);
    if (locale) await i18n.setLocale?.(locale);
    const box = document.createElement("div");
    const cell = document.createElement("b");
    cell.dataset.countUp = String(number);
    box.append(cell);
    document.querySelector("#main-content").replaceChildren(box);
    polish(box);
    return await new Promise((resolve) => {
      let [last, since] = ["", performance.now()];
      const look = () => {
        if (cell.textContent !== last) [last, since] = [cell.textContent, performance.now()];
        if (performance.now() - since > (last ? 600 : 3000)) resolve(last); else requestAnimationFrame(look);
      };
      look();
    });
  }, [end, lang]);
  assert.equal(await count(12_345), "12,345");
  assert.equal(await count(0), "0");
  assert.equal(await count(-1_000), "-1,000");
}));

test("links on a post may be http or https, never with a sign-in in them", () => onAPage("more-link", async (page) => {
  const safe = (link) => answerOf(page, "/js/shared/featured-link.js", "safeFeaturedLink", link);
  for (const [typed, kept] of [
    [" http://old.example.com ", "http://old.example.com/"], ["https://example.com/a?b=c#d", "https://example.com/a?b=c#d"],
    ["https://me@example.com/", ""], ["https://:pw@example.com/", ""], ["ftp://example.com/", ""], ["javascript:alert(1)", ""], ["example.com", ""], ["", ""],
  ]) assert.equal(await safe(typed), kept, typed);
}));

test("where one box says yes to both, both texts are a click away", () => onAPage("more-consent", async (page) => {
  await useSettings(page, { tos_url: "https://example.com/terms", privacy_policy_url: "https://example.com/privacy" });
  const row = page.locator(".consent-row", { hasText: say("consent.agreeCombined") });
  await page.evaluate(async () => { (await import("/js/core/router.js")).navigate("/register"); });
  await page.locator("#signup-consent-country").selectOption("CA");
  await row.waitFor();
  assert.deepEqual(await row.locator("a").evaluateAll((all) => all.map((one) => [one.textContent, one.href, one.target])), [
    [say("consent.readTerms"), "https://example.com/terms", "_blank"], [say("consent.readPolicy"), "https://example.com/privacy", "_blank"],
  ]);
}));

test("copying a link says whether it worked, and the word goes away again", () => onAPage("more-copy", async (page) => {
  const words = async (works) => {
    await page.evaluate(async (ok) => {
      Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { if (!ok) throw new Error("no"); } }, configurable: true });
      document.execCommand = () => ok;
    }, works);
    await page.locator(".share-copy").click();
    await page.locator(".share-status", { hasText: say(works ? "render.linkCopied" : "render.copyLinkFailed") }).waitFor();
    await eventually("the word stays", async () => await page.locator(".share-status").textContent() === "");
  };
  await page.evaluate(() => Object.defineProperty(navigator, "share", { value: undefined, configurable: true }));
  await draw(page, "read/share", "shareButton", aPost({ body: "share me" }), null);
  await page.locator(".share-button").click();
  await words(false);
  await words(true);
}));

test("an open group of answers grows, its button keeps saying it's open, and 'nothing here' goes away", async () => {
  const [{ person: writer }, { person: reader }] = [await freshMember("grower"), await freshMember("watcher")];
  await reader.run("more-group", async () => {
    const root = await postAs(writer, unique("a post with a group"));
    const parent = await replyAs(writer, root, "the parent");
    await replyAs(writer, parent, "answer one");
    await reader.goto(`/posts/${root}`);
    const button = card(reader, parent).locator('[data-action="expand-sub-replies"]');
    const group = reader.page.locator(`[data-sub-replies-for="${parent}"]`);
    await button.click();
    await group.getByText("answer one").waitFor();
    assert.equal(await button.getAttribute("aria-expanded"), "true");
    const [open, shut] = [(n) => say(`post.hideReplies.${n === 1 ? "one" : "other"}`, { count: n }), (n) => say(`post.showReplies.${n === 1 ? "one" : "other"}`, { count: n })];
    const label = async () => (await button.innerText()).trim();
    assert.equal(await label(), open(1));
    await replyAs(writer, parent, "answer two");
    await group.getByText("answer two").waitFor();
    assert.equal(await label(), open(2), "an open group's button");
    await button.click();
    assert.equal(await label(), shut(2));
    await button.click();
    await reader.expectClean("a group that grows");

    // Everything in the group went away before it was opened; then an answer comes.
    const lonely = await replyAs(writer, root, "the other parent");
    const early = await replyAs(writer, lonely, "gone soon");
    await reader.goto(`/posts/${root}`);
    const second = reader.page.locator(`[data-sub-replies-for="${lonely}"]`);
    await card(reader, lonely).locator('[data-action="expand-sub-replies"]').waitFor();
    await asks(writer, "DELETE", `/api/posts/${early}`);
    await card(reader, lonely).locator('[data-action="expand-sub-replies"]').click();
    await second.locator(".empty-state").waitFor();
    await replyAs(writer, lonely, "here after all");
    await second.getByText("here after all").waitFor();
    assert.equal(await second.locator(".empty-state").count(), 0, "it still says there's nothing");
  });
  await writer.close();
  await reader.close();
});

test("a reply that waited goes out when the forum is opened again, also in a new tab", async () => {
  const { person: me, username } = await freshMember("tunnel");
  await me.run("more-waiting", async () => {
    const thread = await postAs(me, unique("a post to answer later"));
    await me.goto(`/posts/${thread}`);
    const words = unique("written with no line");
    await me.context.setOffline(true);
    await me.page.fill(`#reply-${thread}-body`, words);
    await me.page.locator(`form[data-form="reply"][data-post-id="${thread}"] button[type=submit]`).click();
    await me.page.getByText(words).first().waitFor();
    await me.page.goto("about:blank");
    await me.context.setOffline(false);
    const sent = await me.write("POST", new RegExp(`^/api/posts/${thread}/replies$`), () => me.goto("/about"));
    assert.equal(sent.status, 201, sent.text);
    const reader = await Person.open("more-waiting-reader", "member_a");
    const { replies } = await asks(reader, "GET", `/api/posts/${thread}/replies`);
    await reader.close();
    assert.deepEqual(replies.map(({ body, author }) => [body, author.username]), [[words, username]]);

    // Signed out somewhere else: whoever opens this browser next finds none of it.
    const kept = () => me.page.evaluate(async () => {
      const store = await import("/js/core/offline-store.js");
      return [await store.readingOwner() !== null, (await store.savedThreads()).length];
    });
    await me.goto(`/posts/${thread}`);
    await eventually("the thread is kept to read offline", async () => (await kept())[1] > 0);
    await me.context.clearCookies();
    await me.goto("/about");
    await eventually("the kept threads are gone", async () => (await kept()).join() === "false,0");
  });
  await me.close();
});

test("a draft is kept when the browser's own database is shut, and lines around a player stay lines", () => onAPage("more-draft", async (page) => {
  const kept = await page.evaluate(async () => {
    IDBFactory.prototype.open = () => { throw new Error("shut"); };
    const { saveDraft, readDraft, forgetDraft, draftKey } = await import("/js/write/draft-store.js?shut");
    const key = draftKey("reply:7", 3);
    await saveDraft(key, "words in a shut browser");
    const found = await readDraft(key);
    await forgetDraft(key).catch(() => {});
    return [found?.body, (await readDraft(key))?.body ?? null, Math.abs(Date.now() - (found?.savedAt ?? 0)) < 60_000];
  });
  assert.deepEqual(kept, ["words in a shut browser", null, true]);
  await switchOn(page, "embeds");
  await showText(page, "before\n\n\n[My film](https://www.youtube.com/watch?v=dQw4w9WgXcQ)\n \n\nafter");
  const texts = await page.locator("#card p, #card .embed-youtube").evaluateAll((all) => all.map((one) => one.textContent.trim()));
  assert.ok(!texts.includes(""), `an empty line stands there: ${JSON.stringify(texts)}`);
}));

test("a stream asks for its first piece when somebody presses play, not before", () => onAPage("more-stream", async (page) => {
  const pieces = [];
  await page.route(/\/files\/(show\.m3u8|piece0\.ts)$/, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith(".ts")) pieces.push(pathname);
    await route.fulfill(pathname.endsWith(".ts") ? { status: 200, contentType: "video/mp2t", body: Buffer.alloc(188 * 10, 0x47) }
      : { status: 200, contentType: "application/vnd.apple.mpegurl", body: "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.0,\npiece0.ts\n#EXT-X-ENDLIST\n" });
  });
  // Newer Chromium plays these by itself; most browsers can't.
  await page.evaluate(() => { HTMLMediaElement.prototype.canPlayType = () => ""; });
  const list = page.waitForResponse(/show\.m3u8$/);
  await showText(page, `[a show](${new URL(page.url()).origin}/files/show.m3u8)`);
  const media = page.locator("#card video, #card audio").first();
  await media.waitFor({ state: "attached" });
  await list;
  assert.deepEqual(pieces, [], "it loads before anybody asked");
  await media.evaluate((node) => { node.play().catch(() => {}); });
  await eventually("the first piece is asked for", async () => pieces.length > 0);
}));
