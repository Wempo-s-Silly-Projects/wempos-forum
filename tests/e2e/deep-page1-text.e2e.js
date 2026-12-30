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

// What a written text turns into, looked at piece by piece: headings, code,
// spoilers, boxes, dates, links, players and pictures.
/* global document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { answerOf, canBeReached, onAPage, showPictures, showText, styleOf } from "./deep-page1-kit.js";
import { eventually } from "./kit.js";

after(closeBrowser);

const texts = (locator) => locator.allTextContents();
const lines = (count, word = "line") => Array.from({ length: count }, (_, at) => `${word} ${at + 1}`).join("\n");

test("headings, marks inside a line, lists, quotes and links each become their own thing", async () => {
  await onAPage("page1-marks", async (page) => {
    const card = page.locator("#card");
    await showText(page, ["# one", "## two", "### three", "", "**bold** *slanted* ~~gone~~ `code **here**`", "", "- first", "- second", "", "> said"].join("\n"));
    assert.deepEqual(await card.locator(".post-heading").evaluateAll((all) => all.map((node) => [node.tagName, node.textContent])),
      [["H3", "one"], ["H4", "two"], ["H5", "three"]], "headings start at h3 and go one down each");
    assert.deepEqual([await texts(card.locator("strong")), await texts(card.locator("em")), await texts(card.locator("del")), await texts(card.locator("p code"))],
      [["bold"], ["slanted"], ["gone"], ["code **here**"]]);
    assert.deepEqual(await texts(card.locator(".md-list-item")), ["first", "second"]);
    assert.deepEqual(await texts(card.locator(".quote-line")), ["said"]);

    await showText(page, "2 * 3 * 4, **** and ~~~~, snake_case_name");
    assert.equal(await card.locator("strong, em, del").count(), 0, "stars with nothing or a space inside are only stars");
    assert.equal(await card.textContent(), "2 * 3 * 4, **** and ~~~~, snake_case_name");

    await showText(page, "[out](https://example.com/a) [in](/rules) #general #general::tag #apples @Some_One");
    assert.deepEqual(await card.locator("a").evaluateAll((all) => all.map((link) => [link.textContent, link.getAttribute("href"), link.target])), [
      ["out", "https://example.com/a", "_blank"], ["in", "/rules", ""],
      [`#${say("boards.generalLabel")}`, "/c/general", ""], ["#general", "/tag/general", ""], ["#apples", "/tag/apples", ""], ["@Some_One", "/users/Some_One", ""],
    ]);
    assert.deepEqual(await card.locator(".hashtag").evaluateAll((all) => all.map((link) => link.dataset.kind)), ["board", "tag", "tag"]);

    await showText(page, "a :colon_three: and :no_such_thing: here");
    assert.deepEqual(await card.locator("img").evaluateAll((all) => all.map((img) => img.alt)), [":colon_three:"]);
    assert.match(await card.locator("img").getAttribute("src"), /^\/img\/moremoji\//);
    assert.match(await card.textContent(), /:no_such_thing: here/, "a name nobody drew stays as typed");
  });
});

test("a spoiler can't be read before it's opened, with the mouse, Enter or Space", async () => {
  await onAPage("page1-spoiler", async (page) => {
    await showText(page, "before ||one|| ||two|| ||three|| after");
    const hidden = page.locator("#card .spoiler");
    assert.equal(await styleOf(hidden.first(), "color"), "rgba(0, 0, 0, 0)", "the hidden words can be read");
    assert.equal(await styleOf(hidden.first(), "user-select"), "none");
    for (const [at, open] of [[0, () => hidden.nth(0).click()], [1, () => hidden.nth(1).press("Enter")], [2, () => hidden.nth(2).press("Space")]]) {
      await open();
      assert.match(await hidden.nth(at).getAttribute("class"), /spoiler-revealed/, `spoiler ${at + 1} stayed shut`);
    }
    assert.notEqual(await styleOf(hidden.first(), "color"), "rgba(0, 0, 0, 0)", "the opened words are still invisible");
    assert.deepEqual(await hidden.evaluateAll((all) => all.map((node) => [node.tabIndex, node.getAttribute("role"), node.getAttribute("aria-label")])),
      [[-1, null, null], [-1, null, null], [-1, null, null]], "an open spoiler is ordinary text again");
  });
});

test("code: numbers from five lines on, a tree for long JSON, a terminal without its $, colours, and Copy says when it couldn't", async () => {
  await onAPage("page1-code", async (page) => {
    const card = page.locator("#card");
    const block = (language, count) => `\`\`\`${language}\n${lines(count, "let a =")}\n\`\`\``;
    await showText(page, `${block("js", 4)}\n\n${block("js", 5)}\n\n${block("", 6)}`);
    assert.deepEqual(await card.locator("pre").evaluateAll((all) => all.map((pre) => pre.classList.contains("line-numbers"))), [false, true, false]);
    await card.locator("pre .token").first().waitFor();

    await showText(page, "```diff-js\n-let a = 1;\n+let a = 2;\n```");
    await card.locator("pre .token").first().waitFor();
    await showText(page, "```nosuchlanguage\nlet a = 1;\n```");
    assert.equal(await card.locator("pre code").textContent(), "let a = 1;");

    const json = (rows) => `\`\`\`json\n${JSON.stringify(Array.from({ length: rows - 2 }, (_, at) => at), null, 1)}\n\`\`\``;
    await showText(page, `${json(19)}\n\n${json(20)}`);
    assert.deepEqual(await card.locator("pre").evaluateAll((all) => all.map((pre) => pre.querySelectorAll(".json-tree-toggle").length)), [0, 1]);

    await showText(page, "```console\n$ ls -a\na.txt\nb.txt\n$ pwd\n```");
    const terminal = card.locator("pre.command-line");
    assert.equal(await terminal.locator("code").textContent(), "ls -a\na.txt\nb.txt\npwd");
    assert.deepEqual([await terminal.getAttribute("data-prompt"), await terminal.getAttribute("data-output")], ["$", "2-3"]);

    await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("no")); document.execCommand = () => false; });
    await card.locator(".copy-code").click();
    await card.locator(".copy-code-status", { hasText: say("render.copyCodeFailed") }).waitFor();
    assert.notEqual(await card.locator(".copy-code").getAttribute("data-copied"), "true");
  });
});

test("ticked for good, folded boxes, footnotes, dates and nicer dashes", async () => {
  await onAPage("page1-extras", async (page) => {
    const card = page.locator("#card");
    await showText(page, "[ ] open\n[x] done\n[X] for good", { checklist: { postId: 0, body: "[ ] open\n[x] done\n[X] for good" } });
    assert.deepEqual(await card.locator(".md-checkbox").evaluateAll((all) => all.map((box) => [box.checked, box.disabled, box.classList.contains("is-permanent"), box.ariaLabel])), [
      [false, false, false, say("markup.checkTodo")], [true, false, false, say("markup.checkDone")], [true, true, true, say("markup.checkDone")],
    ]);
    assert.equal(await answerOf(page, "/js/text/markup.js", "tick", "[ ] a [X] b", 1, false), null, "a box ticked for good opened again");
    assert.equal(await answerOf(page, "/js/text/markup.js", "tick", "[ ] a `[ ]` [x] b", 1, false), "[ ] a `[ ]` [ ] b", "the wrong box changed");

    await showText(page, '[details="Open me"]\nin the first\n[/details]\n\n[details=second open]\nin the second\n[/details]\n\n[details]\nno name\n[/details]');
    assert.deepEqual(await card.locator("details").evaluateAll((all) => all.map((box) => [box.querySelector("summary").textContent, box.open])),
      [["Open me", false], ["second", true], [say("markup.detailsSummary"), false]]);

    await showText(page, "one[^a] two[^b] again[^a] ^[on the spot]\n\n[^a]: first note\n[^b]: second note");
    assert.deepEqual(await texts(card.locator(".footnote-button")), ["1", "2", "1", "3"], "a note used twice keeps its number");
    assert.deepEqual(await texts(card.locator(".md-footnotes li")), ["first note", "second note", "on the spot"]);
    const button = card.locator(".footnote-button").nth(1);
    const note = card.locator(".footnote-inline").nth(1);
    assert.equal(await note.isVisible(), false);
    await button.click();
    assert.deepEqual([await note.isVisible(), await note.textContent(), await button.getAttribute("aria-expanded")], [true, "second note", "true"]);
    await button.click();
    assert.deepEqual([await note.isVisible(), await button.getAttribute("aria-expanded")], [false, "false"]);

    await showText(page, '[date=2026-12-24 time=18:00 timezone="Europe/Paris"] and [date=2026-07-01] and [date=2026-02-31]');
    assert.deepEqual(await card.locator("time").evaluateAll((all) => all.map((node) => [node.dateTime, node.textContent])),
      [["2026-12-24T17:00:00.000Z", "Dec 24, 2026, 5:00 PM"], ["2026-07-01T00:00:00.000Z", "Jul 1, 2026"]]);
    assert.match(await card.textContent(), /\[date=2026-02-31\]/, "a day that doesn't exist stays text");

    assert.equal(await answerOf(page, "/js/text/markup.js", "nicer", `"so" -- it's 1---2... (c) (tm)`), "\u201cso\u201d \u2013 it\u2019s 1\u20142\u2026 \u00a9 \u2122");
  });
});

test("math is told from money, and a graph written in dot keeps its arrows", async () => {
  await onAPage("page1-math", async (page) => {
    const card = page.locator("#card");
    await showText(page, "it's $x^2$ and $$y+1$$ and `$a$` and ||$b$|| but $5 or $10");
    assert.deepEqual([await texts(card.locator(".math-inline")), await texts(card.locator(".math-display"))], [["$x^2$"], ["$$y+1$$"]]);
    assert.equal(await card.locator(".math-inline, .math-display").count(), 2, "money, code or a spoiler became math");
    await showText(page, "costs $5-$10 each");
    assert.equal(await card.locator(".math-inline").count(), 0, "a price became math");

    const mermaid = (text) => answerOf(page, "/js/text/dot.js", "dotToMermaid", text);
    const edges = async (text) => (await mermaid(text)).trim().split("\n").map((line) => line.trim());
    assert.deepEqual(await edges('digraph G { rankdir=LR; a [label="Start here", shape=diamond]; a -> b -> c [label="yes"]; }'),
      ["flowchart LR", 'n0{"Start here"}', 'n1(["b"])', 'n2(["c"])', 'n0 -->|"yes"| n1', 'n1 -->|"yes"| n2']);
    assert.deepEqual((await edges("digraph { a -> b [dir=back]; b -> c [dir=both]; c -> d [dir=none]; a -> d [style=bold] }")).slice(-4),
      ["n1 --> n0", "n1 <--> n2", "n2 --- n3", "n0 ==> n3"]);
    assert.deepEqual((await edges('graph { a -- b [style=dashed]; subgraph cluster_x { label="Group one"; c; } }')).slice(-4),
      ['subgraph s0["Group one"]', 'n2(["c"])', "end", "n0 -.- n1"]);
    assert.equal(await mermaid("not a graph"), null);
  });
});

test("a long text folds from fifteen lines on, and going into it with the keyboard opens it", async () => {
  await onAPage("page1-fold", async (page) => {
    const box = page.locator("#card .post-body-fold");
    await showText(page, lines(14), { fold: 1 });
    assert.equal(await box.count(), 0, "fourteen lines were folded");
    await showText(page, `${lines(24)}\n\n[a link](/rules) at the end`, { fold: 2 });
    const toggle = box.locator(".post-fold-toggle");
    const content = box.locator(".post-body-fold-content");
    const state = async () => [await box.getAttribute("data-folded"), await toggle.getAttribute("aria-expanded"), await toggle.textContent()];
    assert.deepEqual(await state(), ["true", "false", say("longPost.showMore")]);
    const cut = await content.evaluate((node) => [node.clientHeight, node.scrollHeight]);
    assert.ok(cut[0] < cut[1] - 40, `a folded post shows everything: ${cut}`);
    await toggle.click();
    assert.deepEqual(await state(), ["false", "true", say("longPost.showLess")]);
    assert.ok(await content.evaluate((node) => node.scrollHeight - node.clientHeight) < 2, "an open post is still cut");
    await toggle.click();
    assert.deepEqual(await state(), ["true", "false", say("longPost.showMore")]);
    await content.locator("a").focus();
    assert.deepEqual(await state(), ["false", "true", say("longPost.showLess")]);
  });
});

test("a player starts where its link says, waits for you when things may not move, and names the original", async () => {
  await onAPage("page1-players", async (page, guest) => {
    await guest.context.route((url) => url.hostname === "www.youtube-nocookie.com", (route) => route.fulfill({ contentType: "text/html", body: "<p>video</p>" }));
    const card = page.locator("#card");
    await showText(page, "[ My film ](https://youtu.be/dQw4w9WgXcQ?t=1h2m3s)");
    await card.locator(".embed-youtube-title", { hasText: "My film" }).waitFor();
    assert.equal(await card.locator(".embed-original").getAttribute("href"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3723");
    await card.locator(".embed-youtube-play").click();
    const frame = card.locator("iframe");
    assert.deepEqual([await frame.getAttribute("src"), await frame.getAttribute("title")], ["https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=3723", "My film"]);
    for (const [typed, seconds] of [["90", 90], ["1m30s", 90], ["2h", 7200], ["soon", 0], ["99999999", 0]]) {
      assert.equal(await answerOf(page, "/js/text/embeds.js", "startSeconds", typed), seconds, `t=${typed}`);
    }
    const here = new URL(page.url()).origin;
    const kindOf = async (address) => (await answerOf(page, "/js/text/embeds.js", "embedFor", address, here))?.kind ?? null;
    for (const [address, kind] of [["/files/a.MP4", "video"], ["/files/a.mp3", "audio"], ["/files/a.glb", "model"], ["/files/a.m3u8", "hls"], ["/files/a.txt", null],
      ["https://example.com/a.mp4", null], ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "youtube"], ["https://www.youtube.com/watch?v=short", null]]) {
      assert.equal(await kindOf(address), kind, address);
    }
    await showText(page, "[ a model ](/files/robot.glb)");
    await card.locator(".embed-model-name").waitFor();
    assert.deepEqual(await texts(card.locator(".embed-model-name, .embed-original")), ["a model", "a model"]);

    await page.evaluate(() => {
      const off = document.querySelector('meta[name="site-modules-off"]') ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "site-modules-off" }));
      off.content = "embeds";
    });
    await showText(page, "https://youtu.be/dQw4w9WgXcQ");
    assert.deepEqual([await card.locator(".embed, .embed-pending").count(), await card.textContent()], [0, "https://youtu.be/dQw4w9WgXcQ"], "players switched off still play");
  });
});

const CIRCLE = (colour) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${colour}"/></svg>`;

test("pictures: named one by one, the one waiting for review says so, and closing goes back to the one you were at", async () => {
  await onAPage("page1-pictures", async (page, guest) => {
    await guest.context.route(/\/api\/attachments\//, (route) => route.fulfill({ contentType: "image/svg+xml", body: CIRCLE("green") }));
    const picture = (id, more) => ({ id, version: "1", width: 400, height: 300, mime: "image/png", ...more });
    await showPictures(page, [picture("a"), picture("b", { awaiting: true }), picture("c")]);
    const buttons = page.locator(".attachment-expand");
    const labels = await buttons.evaluateAll((all) => all.map((button) => button.ariaLabel));
    assert.deepEqual(labels, [1, 2, 3].map((index) => say("render.viewFullImageOf", { index, total: 3 })));
    assert.deepEqual((await texts(page.locator(".attachment-pending"))).map((text) => text.trim()), [say("render.imageAwaitingReview")]);
    assert.match(await buttons.nth(1).locator("img").getAttribute("src"), /\/api\/attachments\/b\?v=1$/);

    const big = page.locator("#attachment-lightbox");
    await buttons.nth(1).click();
    await big.locator(".lightbox-counter", { hasText: say("lightbox.counter", { index: 2, total: 3 }) }).waitFor();
    for (const name of ["close", "previous", "next", "size"]) await eventually(`.lightbox-${name} can't be pressed`, () => canBeReached(big.locator(`.lightbox-${name}`)));
    await big.locator(".lightbox-size").click();
    assert.equal(await big.getAttribute("data-size"), "actual");
    await page.keyboard.press("ArrowRight");
    assert.deepEqual([await big.getAttribute("data-size"), await big.locator(".lightbox-next").isDisabled(), await big.locator(".lightbox-previous").isDisabled()], ["fit", true, false]);
    const [close, whole] = [await big.locator(".lightbox-close").boundingBox(), await big.boundingBox()];
    assert.ok(close.y >= whole.y && close.x + close.width <= whole.x + whole.width + 1, "the button that closes it floats away from the picture");
    await big.locator(".lightbox-close").click();
    await big.waitFor({ state: "hidden" });
    assert.equal(await buttons.nth(2).evaluate((node) => node === document.activeElement), true, "the keyboard isn't back on the last picture you saw");

    await showPictures(page, [picture("d")]);
    assert.equal(await buttons.first().getAttribute("aria-label"), say("render.viewFullImage"));
    await buttons.first().click();
    await big.locator("img").first().waitFor();
    assert.equal(await big.locator(".lightbox-step:visible, .lightbox-counter:visible").count(), 0, "one picture alone offers another one");
    await page.keyboard.press("Escape");
    await big.waitFor({ state: "hidden" });
  });
});

test("a GIF stands still until you press play, and stops again", async () => {
  await onAPage("page1-still", async (page, guest) => {
    const gif = Buffer.from("R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs=", "base64");
    await guest.context.route(/\/api\/attachments\//, (route) => route.fulfill({ contentType: "image/gif", body: gif }));
    await showPictures(page, [{ id: "g", version: "1", width: 40, height: 40, mime: "image/gif" }]);
    const toggle = page.locator(".still-gif-toggle");
    const moving = page.locator("img.post-attachment");
    await toggle.waitFor();
    for (const playing of [false, true, false]) {
      if (await toggle.getAttribute("aria-pressed") !== String(playing)) await toggle.click();
      assert.equal(await toggle.getAttribute("aria-pressed"), String(playing), "the button doesn't say whether it plays");
      assert.equal(await moving.isVisible(), playing, playing ? "play shows nothing" : "it moves without being asked");
    }
  });
});

test("a link with borrowed letters asks first: the keyboard stays in the question, and goes back to the link", async () => {
  await onAPage("page1-fake", async (page) => {
    await showText(page, "see [the shop](https://xn--80ak6aa92e.com/x)");
    const link = page.locator("#card a");
    await link.click();
    const warning = page.locator(".link-warning");
    await warning.waitFor();
    assert.equal(await warning.locator(".link-warning-ascii").textContent(), "xn--80ak6aa92e.com");
    await eventually("it can be pressed", () => canBeReached(warning.locator(".link-warning-continue")));
    const focused = () => page.evaluate(() => document.activeElement.className);
    assert.match(await focused(), /link-warning-back/);
    await page.keyboard.press("Tab");
    assert.match(await focused(), /link-warning-continue/);
    await page.keyboard.press("Tab");
    assert.match(await focused(), /link-warning-back/);
    await page.keyboard.press("Escape");
    await warning.waitFor({ state: "detached" });
    assert.equal(await link.evaluate((node) => node === document.activeElement), true);
    await link.click({ button: "right" });
    await page.keyboard.press("Escape");
    assert.equal(await warning.count(), 0, "the menu of a link asks as if you'd opened it");
    const looksFake = (host) => answerOf(page, "/js/text/link-warning.js", "looksFake", host);
    assert.deepEqual([await looksFake("m\u00fcnchen.de"), await looksFake("p\u0430ypal.com"), await looksFake("\u0438\u0442\u0430\u0440.ru")], [false, true, false]);
  });
});
