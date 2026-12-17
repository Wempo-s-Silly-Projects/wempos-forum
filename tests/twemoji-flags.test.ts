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
// twemoji-flags: self-hosted pride flag SVGs (CC-BY 4.0) shown for
// ":name_flag:" shortcodes in plain post text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { FLAG_NAMES, FORUM_EMOJI, MOREMOJI_FACES, MOREMOJI_FLAGS, flagSrc, shortcodeSrc } from "../public/js/twemoji-flags.js";
import { parseInline, maskSpoilers } from "../public/js/markdown.js";
import { makeFakeDocument } from "./helpers/fake-dom.ts";

const DIR = new URL("../public/img/twemoji-flags/", import.meta.url);
const files = readdirSync(DIR).filter((f) => f.endsWith(".svg"));
const MORE_DIR = new URL("../public/img/moremoji/", import.meta.url);
const moreFiles = readdirSync(MORE_DIR).filter((f) => f.endsWith(".svg"));
const OURS_DIR = new URL("../public/img/forum-emoji/", import.meta.url);
const oursFiles = readdirSync(OURS_DIR).filter((f) => f.endsWith(".svg"));

test("every flag name has its SVG and every SVG is listed", () => {
  assert.deepEqual([...FLAG_NAMES].sort(), files.map((f) => f.slice(0, -4)).sort());
  assert.equal(flagSrc("trans_flag"), "/img/twemoji-flags/trans_flag.svg");
});

test("the flag SVGs carry no scripts, handlers or outside references", () => {
  const all = [...files.map((f) => new URL(f, DIR)), ...moreFiles.map((f) => new URL(f, MORE_DIR)),
    ...oursFiles.map((f) => new URL(f, OURS_DIR))];
  for (const file of all) {
    const text = readFileSync(file, "utf8");
    assert.doesNotMatch(text, /<script|<foreignObject|\son[a-z]+\s*=|javascript:|<!ENTITY|@import|(?:href|url)\s*[=(]\s*["']?\s*(?:https?:)?\/\//i, file);
  }
});

const render = (text) => parseInline(makeFakeDocument(), text);
const imgs = (nodes) => nodes.filter((n) => n.tagName?.toLowerCase() === "img");

test("a flag shortcode in plain text renders the flag image", () => {
  const nodes = render("hi :trans_flag: and :bi_flag:!");
  const flags = imgs(nodes);
  assert.equal(flags.length, 2);
  assert.equal(flags[0].getAttribute("src"), "/img/twemoji-flags/trans_flag.svg");
  assert.equal(flags[0].getAttribute("alt"), ":trans_flag:");
  assert.equal(flags[0].getAttribute("class"), "emoji-flag");
});

test("unknown shortcodes, code spans and spoilers stay text", () => {
  assert.equal(imgs(render("a :not_a_flag: b")).length, 0);
  assert.equal(imgs(render("`:trans_flag:`")).length, 0);
  assert.equal(imgs(render("||:trans_flag:||")).length, 0);
  assert.equal(imgs(render("[:trans_flag:](https://example.com)")).length, 0);
});

test("spoiler masking still works next to a flag", () => {
  assert.equal(maskSpoilers(":trans_flag: ||secret||"), ":trans_flag: ▒▒▒");
});

test("the flags are credited: REUSE annotation and the footer link", () => {
  const reuse = readFileSync(new URL("../REUSE.toml", import.meta.url), "utf8");
  assert.match(reuse, /path = "public\/img\/twemoji-flags\/\*\.svg"[\s\S]*?CC-BY-4\.0/);
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /href="https:\/\/github\.com\/b3yc0d3\/twemoji-flags"/);
});

test("MOREmoji: every face and flag name has its SVG, no name clashes", () => {
  const names = [...MOREMOJI_FACES, ...MOREMOJI_FLAGS];
  assert.deepEqual(names.sort(), moreFiles.map((f) => f.slice(0, -4)).sort());
  for (const name of names) assert.equal(FLAG_NAMES.has(name), false, name);
  assert.equal(shortcodeSrc("smug"), "/img/moremoji/smug.svg");
  assert.equal(shortcodeSrc("trans_flag"), "/img/twemoji-flags/trans_flag.svg");
  assert.equal(shortcodeSrc("nope"), null);
  // The NSFW-ish MOREmoji faces stay out.
  for (const name of ["ahegao", "lewd", "drool"]) assert.equal(shortcodeSrc(name), null, name);
});

test("a MOREmoji face renders as an emoji-sized picture", () => {
  const [face] = imgs(render("lol :smug:"));
  assert.equal(face.getAttribute("src"), "/img/moremoji/smug.svg");
  assert.equal(face.getAttribute("alt"), ":smug:");
  assert.equal(face.getAttribute("class"), "emoji-custom");
});

test("MOREmoji is credited: REUSE annotation and the footer link", () => {
  const reuse = readFileSync(new URL("../REUSE.toml", import.meta.url), "utf8");
  assert.match(reuse, /path = "public\/img\/moremoji\/\*\.svg"[\s\S]*?alleZSoyez[\s\S]*?CC-BY-4\.0/);
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /data-i18n="shell\.moremojiCredit" href="https:\/\/moremoji\.allezsoyez\.com\/"/);
});

test("forum emoji: every name has its SVG, no clash with other shortcodes", () => {
  assert.deepEqual([...FORUM_EMOJI].sort(), oursFiles.map((f) => f.slice(0, -4)).sort());
  for (const name of FORUM_EMOJI) {
    assert.ok(!FLAG_NAMES.has(name) && !MOREMOJI_FACES.has(name) && !MOREMOJI_FLAGS.has(name), name);
  }
  assert.equal(shortcodeSrc("tux"), "/img/forum-emoji/tux.svg");
  assert.equal(shortcodeSrc("anubis"), null, ":anubis: was dropped on purpose");
  const [bot] = imgs(render("ask :wempogpt:"));
  assert.equal(bot.getAttribute("src"), "/img/forum-emoji/wempogpt.svg");
  assert.equal(bot.getAttribute("class"), "emoji-custom");
});

test("forum emoji are credited, Tux under Larry Ewing's own terms", () => {
  const reuse = readFileSync(new URL("../REUSE.toml", import.meta.url), "utf8");
  assert.match(reuse, /path = "public\/img\/forum-emoji\/\*\.svg"[\s\S]*?CC-BY-4\.0/);
  assert.match(reuse, /tux_laptop\.svg"\][\s\S]*?Larry Ewing[\s\S]*?LicenseRef-Tux/);
  const terms = readFileSync(new URL("../LICENSES/LicenseRef-Tux.txt", import.meta.url), "utf8");
  assert.match(terms, /Permission to use and\/or modify this image is granted provided you\s+acknowledge me lewing@isc\.tamu\.edu and The GIMP if someone asks\./);
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /data-i18n="shell\.tuxCredit" href="https:\/\/isc\.tamu\.edu\/~lewing\/linux\/"/);
});
