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

// The parts of writing that don't need a page (public/js/write).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isShouting, sentenceCase } from "../public/js/write/caps.js";
import { draftKey, readable } from "../public/js/write/draft-store.js";
import { placeOf } from "../public/js/write/edit.js";
import { findEmoji, unpack, withTone } from "../public/js/write/emoji-picker.js";
import { arrange } from "../public/js/write/gallery.js";
import { bestMatches, mentionAt } from "../public/js/write/mentions.js";
import { sift } from "../public/js/write/pictures.js";
import { repeated } from "../public/js/write/poll.js";
import { quoteLine } from "../public/js/write/quotes.js";
import { formattedHtml, linkTarget } from "../public/js/write/rich-paste.js";
import { requestBody, signature } from "../public/js/write/send.js";
import { emojiModule, readSource } from "../scripts/emoji-data.js";
import { SPOILER_MASK } from "../public/js/shared/markdown-core.js";

const HOUR = 60 * 60 * 1000;

test("only a post that's nearly all capitals is shouting", () => {
  assert.ok(isShouting("WHY IS NOBODY HERE"));
  assert.ok(isShouting("ПОЧЕМУ ТУТ НИКОГО"));
  for (const calm of ["LOL OK", "The NASA and ESA teams met", "see https://EXAMPLE.COM/ALL-OF-THIS and `SELECT ALL ROWS`", "これは長い日本語の文章です。大文字はない", ""]) assert.ok(!isShouting(calm), calm);
});

test("lowering capitals keeps links, code, names and new sentences", () => {
  assert.equal(sentenceCase("HI THERE! I AM HERE.\nBYE"), "Hi there! I am here.\nBye");
  assert.equal(sentenceCase("LOOK AT https://X.com/ABC, `MY CODE` AND @WempoFan"), "Look at https://X.com/ABC, `MY CODE` and @WempoFan");
});

test("a mention is the @name right before the caret", () => {
  assert.deepEqual(mentionAt("hey @Wem", 8), { start: 4, name: "wem" });
  assert.deepEqual(mentionAt("(@a b", 3), { start: 1, name: "a" });
  for (const [text, caret] of [["mail@example", 12], ["hey @", 5], ["@name ", 6], [`@${"a".repeat(101)}`, 102]]) assert.equal(mentionAt(text, caret), null, text);
});

test("the name itself comes first, then names that start with it", () => {
  const users = ["xcat", "Catnip", "cat", "carrot", "bobcat"].map((username) => ({ username }));
  assert.deepEqual(bestMatches(users, "cat"), ["cat", "Catnip", "bobcat", "xcat"]);
  const scores = new Map([["xcat", 0.9], ["bobcat", 0.4], ["carrot", 0.2]]);
  assert.deepEqual(bestMatches(users, "cat", scores), ["xcat", "bobcat", "carrot"]);
});

test("a draft says whose it is and goes stale after a week", () => {
  const now = 1e12;
  const kept = (savedAt) => JSON.stringify({ body: "hi", savedAt });
  assert.equal(draftKey("reply:42", 5), "forum-draft:u5:reply:42");
  assert.notEqual(draftKey("reply:42", 5), draftKey("reply:42", 6));
  assert.deepEqual(readable(kept(now - HOUR), now), { body: "hi", savedAt: now - HOUR });
  for (const bad of [kept(now - 8 * 24 * HOUR), kept(now + 25 * HOUR), "{", "null", null, '{"body":1,"savedAt":1}']) assert.equal(readable(bad, now), null, String(bad));
});

test("pictures: three at most, the right kind, and not too big", () => {
  const file = (name, type = "image/png", size = 10) => ({ name, type, size });
  const { fitting, notices } = sift([file("a"), file("b.svg", "image/svg+xml"), file("big", "image/png", 11 * 1024 * 1024), file("c"), file("d")], 2);
  assert.deepEqual(fitting.map(({ name }) => name), ["a", "c"]);
  assert.equal(notices.length, 3);
});

test("the gallery puts yours first and can sort by use", () => {
  const pictures = [["a", 1], ["b", 9], ["c", 5]].map(([id, useCount]) => ({ id, useCount }));
  const ids = ({ recent, rest }) => [recent, rest].map((list) => list.map(({ id }) => id).join(""));
  assert.deepEqual(ids(arrange(pictures, ["c", "gone"], "newest")), ["c", "ab"]);
  assert.deepEqual(ids(arrange(pictures, [], "popular")), ["", "bca"]);
});

test("poll options that say the same are found, whatever their capitals", () => {
  assert.deepEqual(repeated(["Yes", " yes ", "no", ""]), [0, 1]);
  assert.deepEqual(repeated(["yes", "no", "", ""]), []);
});

test("a quote is one short line", () => {
  assert.equal(quoteLine("wempo", "hi\n\nthere"), "> @wempo: hi there\n");
  assert.equal(quoteLine("wempo", "x".repeat(130)), `> @wempo: ${"x".repeat(120)}…\n`);
});

test("a fast edit only happens when it's clear which words", () => {
  assert.equal(placeOf("one two three", "two"), 4);
  assert.equal(placeOf("two and two", "two"), -1);
  assert.equal(placeOf("one", "four"), -1);
  assert.equal(placeOf(`a ${SPOILER_MASK} b`, `a ${SPOILER_MASK}`), -1);
});

test("a paste is only changed when something in it is formatted", () => {
  const clipboard = (html, files = []) => ({ files, types: ["text/html", "text/plain"], getData: () => html });
  assert.equal(formattedHtml(clipboard("<p>hi <b>you</b></p>")), "<p>hi <b>you</b></p>");
  assert.equal(formattedHtml(clipboard("<span>hi</span>")), null);
  assert.equal(formattedHtml(clipboard("<b>hi</b>", [{}])), null);
  assert.equal(formattedHtml(clipboard(`<b>${"x".repeat(200_000)}</b>`)), null);
  assert.equal(linkTarget("https://example.com/a b(c)"), "https://example.com/a%20b%28c%29");
  for (const bad of ["javascript:alert(1)", "//example.com", "data:text/html,hi", "#top", null]) assert.equal(linkTarget(bad), null, String(bad));
});

test("the same post keeps its key, a changed one doesn't", () => {
  const picture = { name: "a.png", size: 5, type: "image/png", lastModified: 1 };
  const post = { body: "hi", board: "general", files: [picture], gifs: [] };
  assert.equal(signature(post), signature({ ...post, files: [{ ...picture }] }));
  for (const change of [{ body: "ho" }, { board: "help" }, { targetId: 4 }, { files: [] }, { gifs: ["x"] }]) assert.notEqual(signature(post), signature({ ...post, ...change }));
});

test("a post without pictures goes out as plain JSON", () => {
  assert.deepEqual(requestBody({ body: "hi", board: null, gifs: [] }, []), { body: "hi" });
  const parts = requestBody({ body: "hi", board: "help", gifs: ["g1", "g2"] }, [new File(["x"], "a.png")]);
  assert.deepEqual([parts.get("body"), parts.get("board"), parts.get("images").name, parts.getAll("gifIds")], ["hi", "help", "a.png", ["g1", "g2"]]);
});

test("the emoji list is what Unicode's file says", () => {
  assert.equal(readFileSync(new URL("../public/js/write/emoji-data.js", import.meta.url), "utf8"), emojiModule(readSource()), "run pnpm emoji:data");
});

test("emoji: names, skin tones and search", () => {
  const list = unpack("👋~waving_hand~t|❤️~red_heart|☝️~index_pointing_up~t");
  assert.deepEqual(list.map(({ slug, tones }) => [slug, tones]), [["waving_hand", true], ["red_heart", false], ["index_pointing_up", true]]);
  assert.equal(withTone("👋", "\u{1F3FD}"), "👋🏽");
  assert.equal(withTone("☝️", "\u{1F3FD}"), "☝🏽");
  assert.deepEqual(findEmoji(list, "Heart red").map(({ slug }) => slug), ["red_heart"]);
  assert.deepEqual(findEmoji(list, " "), []);
});
