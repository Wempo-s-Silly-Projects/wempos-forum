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

// twemoji-flags: self-hosted pride flag SVGs (CC-BY 4.0) shown for
// ":name_flag:" shortcodes in plain post text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { FLAG_NAMES, FORUM_EMOJI, MOREMOJI_FACES, MOREMOJI_FLAGS, SHORTCODE_ALIASES, flagSrc, shortcodeSrc } from "#client/twemoji-flags.js";
import { parseInline, maskSpoilers } from "#client/markdown.js";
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
    assert.doesNotMatch(text, /<script|<foreignObject|\son[a-z]+\s*=|javascript:|<!ENTITY|@import|(?:href|url)\s*[=(]\s*["']?\s*(?:https?:)?\/\//i, file.href);
  }
});

const render = (text: string) => parseInline(makeFakeDocument(), text);
const imgs = (nodes: ReturnType<typeof render>) => nodes.filter((n) => (n as { tagName?: string }).tagName?.toLowerCase() === "img");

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
  assert.deepEqual([...FORUM_EMOJI].sort(), ["admin", "ban_hammer", "bruh", "forum", "mac", "terminal", "v2", "welcome"]);
  assert.equal(shortcodeSrc("bruh"), "/img/forum-emoji/bruh.svg");
  for (const gone of ["anubis", "tux", "tux_laptop", "wempogpt", "wemposclaude", "owner", "fedora", "github", "git", "windows", "code", "opensource", "code_bug"]) {
    assert.equal(shortcodeSrc(gone), null, `:${gone}: was dropped on purpose`);
  }
  const [hammer] = imgs(render("bonk :ban_hammer:"));
  assert.equal(hammer.getAttribute("src"), "/img/forum-emoji/ban_hammer.svg");
  assert.equal(hammer.getAttribute("class"), "emoji-custom");
  assert.equal(imgs(render("ask :wempogpt:")).length, 0, "removed names stay plain text");
});

test("forum emoji are credited CC-BY 4.0, and the Tux credit left with Tux", () => {
  const reuse = readFileSync(new URL("../REUSE.toml", import.meta.url), "utf8");
  assert.match(reuse, /path = "public\/img\/forum-emoji\/\*\.svg"[\s\S]*?CC-BY-4\.0/);
  assert.doesNotMatch(reuse, /LicenseRef-Tux/);
  assert.ok(!existsSync(new URL("../LICENSES/LicenseRef-Tux.txt", import.meta.url)));
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /tuxCredit/);
});

test(":colon_three: now draws MOREmoji's human :3 (:owo:), and our own picture is gone", () => {
  assert.equal(SHORTCODE_ALIASES["colon_three"], "owo");
  assert.equal(shortcodeSrc("colon_three"), "/img/moremoji/owo.svg");
  assert.equal(FORUM_EMOJI.has("colon_three"), false);
  assert.ok(!oursFiles.includes("colon_three.svg"));
  for (const target of Object.values(SHORTCODE_ALIASES)) assert.ok(shortcodeSrc(target), target);
  const [face] = imgs(render("hi :colon_three:"));
  assert.equal(face?.getAttribute("src"), "/img/moremoji/owo.svg");
  assert.equal(face?.getAttribute("alt"), ":colon_three:");
  assert.equal(face?.getAttribute("class"), "emoji-custom");
  assert.equal(shortcodeSrc("hasOwnProperty"), null, "only real aliases");
});
