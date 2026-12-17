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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Hashtags (Discourse-parity A20, module "hashtags"): "#board" links the
// board as a chip, "#tag" / "#slug::tag" the tag page; off means plain text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hashtagAt, hashtagTarget, parseInline } from "../public/js/markdown.js";
import { BOARD_BY_SLUG } from "../public/js/boards.js";
import { makeFakeDocument } from "./helpers/fake-dom.ts";

const docWith = (on) => makeFakeDocument({
  querySelector: (selector) => (selector === 'meta[name="site-modules-on"]' && on ? { getAttribute: () => "other, hashtags" } : null),
});
const on = docWith(true);
const links = (text, doc = on) => parseInline(doc, text).filter((node) => node.tagName === "A" || node.tagName === "a");
const plain = (nodes) => nodes.map((node) => node.textContent ?? "").join("");

test("a board hashtag becomes a /c/ chip with the board's translated name", () => {
  const [anchor] = links("see #general for chat");
  assert.equal(anchor.href, "/c/general");
  assert.equal(anchor.textContent, "#" + BOARD_BY_SLUG.general.label);
  assert.equal(anchor.getAttribute("class"), "hashtag");
  assert.equal(anchor.getAttribute("data-kind"), "board");
  assert.ok(anchor.getAttribute("aria-label"));
  assert.equal(plain(parseInline(on, "see #general for chat")).endsWith(" for chat"), true);
});

test("any other slug links the tag page, keeps the text as typed, and ::tag forces the tag", () => {
  const [tag] = links("#Speed-Run!");
  assert.equal(tag.href, "/tag/speed-run");
  assert.equal(tag.textContent, "#Speed-Run");
  assert.equal(tag.getAttribute("data-kind"), "tag");
  const [forced] = links("(#game-dev::tag)");
  assert.equal(forced.href, "/tag/game-dev");
  assert.equal(forced.textContent, "#game-dev");
  assert.equal(plain(parseInline(on, "(#game-dev::tag)")), "(#game-dev)");
});

test("off means plain text: no meta, no links, the text is untouched", () => {
  const off = docWith(false);
  assert.deepEqual(links("#general and #fun", off), []);
  assert.equal(plain(parseInline(off, "#general and #fun")), "#general and #fun");
  assert.deepEqual(links("#general", makeFakeDocument()), []);
});

test("never matches numbers, code, URL fragments, entities, ## or a lone #", () => {
  for (const text of ["#123", "issue #42 fixed", "`#general`", "https://x.test/page#general", "a/#general", "&#38;x", "##general", "# heading", "#a", "#-x", "x#general"]) {
    assert.deepEqual(links(text), [], text);
  }
});

test("slug edges: 24 chars max, any-script letter after ends it, trailing hyphen stays text", () => {
  assert.deepEqual(links("#" + "a".repeat(25)), []);
  assert.equal(links("#" + "a".repeat(24))[0].href, "/tag/" + "a".repeat(24));
  assert.deepEqual(links("#café"), []);
  assert.equal(links("#fun-")[0].href, "/tag/fun");
  assert.equal(links("日本語の#general、")[0].href, "/c/general");
  assert.equal(links("**bold**#fun")[0].href, "/tag/fun");
});

test("mentions, links and hashtags mix in one line", () => {
  const nodes = links("hi @bob, see #help and [docs](/about) #fun");
  assert.deepEqual(nodes.map((node) => node.href), ["/users/bob", "/c/help", "/about", "/tag/fun"]);
});

test("hashtagAt / hashtagTarget: lowercase slug, never a non-slug href", () => {
  assert.deepEqual(hashtagAt("#Help", 0), { slug: "help", typed: "Help", forceTag: false, length: 5 });
  assert.equal(hashtagAt("#!", 0), null);
  assert.equal(hashtagTarget({ slug: "help", typed: "help", forceTag: true }).href, "/tag/help");
  assert.equal(hashtagTarget({ slug: "polls", typed: "polls", forceTag: false }).kind, "board");
});

test("the tag route turns a 404 into the empty tag page only while hashtags are on", () => {
  const source = readFileSync(new URL("../public/js/routes/pages.js", import.meta.url), "utf8");
  assert.ok(source.includes("if (error?.status !== 404 || !siteModuleOptedIn(HASHTAGS_MODULE, document)) throw error;"));
});
