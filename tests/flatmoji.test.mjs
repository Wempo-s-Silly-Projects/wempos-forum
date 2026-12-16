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

// Flatmoji: the forum's own colour emoji font, and /emoji.css, which picks
// Flatmoji, Twemoji or the reader's system emoji from the EMOJI_SET var.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { isTextDefault, readEmojiList, loadGlyphs, unicodeRange } from "../scripts/flatmoji/build.mjs";
import { emojiSetFor, handleEmojiStylesheet } from "../api/core/emoji-set.mjs";
import { makeEnv, makeAssets } from "./helpers/d1.mjs";
import { call } from "./helpers/seed.mjs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const emoji = readEmojiList();
const glyphs = await loadGlyphs();

// "U+1F600-1F602,U+200D" -> Set of code points
function rangeSet(css) {
  const cps = new Set();
  for (const [, list] of css.matchAll(/unicode-range: ([^;]+);/g)) {
    for (const part of list.split(",")) {
      const [lo, hi] = part.trim().slice(2).split("-").map((h) => parseInt(h, 16));
      for (let cp = lo; cp <= (hi ?? lo); cp += 1) cps.add(cp);
    }
  }
  return cps;
}

test("the Unicode list is the full fully-qualified emoji set", () => {
  assert.equal(emoji.length, 3963);
  assert.deepEqual(emoji[0], { seq: "1F600", cps: [0x1f600], group: "Smileys & Emotion", name: "grinning face" });
});

test("plain-text characters never count as emoji to draw", () => {
  for (const cp of [0x23, 0x2a, 0x30, 0x39, 0xa9, 0xae, 0x203c, 0x2122, 0x2139, 0x2194]) assert.ok(isTextDefault(cp), cp.toString(16));
  for (const cp of [0x1f600, 0x2639, 0x2764, 0x263a]) assert.ok(!isTextDefault(cp), cp.toString(16));
});

test("unicode-range lists collapse runs", () => {
  assert.equal(unicodeRange([0x1f603, 0x1f600, 0x1f601, 0x1f602, 0x200d, 0x200d]), "U+200D,U+1F600-1F603");
});

test("every glyph is a fully-qualified emoji drawn as flat, safe SVG", () => {
  const known = new Set(emoji.map((e) => e.seq));
  assert.ok(glyphs.size >= 172, `glyphs: ${glyphs.size}`);
  for (const [seq, { draw, file }] of glyphs) {
    assert.ok(known.has(seq), `${file}: ${seq} is not in emoji-test.txt`);
    const out = draw();
    assert.match(out, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 128 128">/, seq);
    assert.doesNotMatch(out, /<text|<script|<image|href=|Gradient|NaN|undefined/i, seq);
  }
});

test("all of Smileys & Emotion is drawn", () => {
  const missing = emoji.filter((e) => e.group === "Smileys & Emotion" && !glyphs.has(e.seq)).map((e) => e.seq);
  assert.deepEqual(missing, []);
});

test("the committed font matches the glyphs (run pnpm flatmoji:build after drawing)", () => {
  const css = read("public/fonts/flatmoji/flatmoji.css");
  const counted = [...css.matchAll(/: (\d+) emoji \*\//g)].reduce((sum, [, n]) => sum + Number(n), 0);
  const drawable = emoji.filter((e) => glyphs.has(e.seq) && !isTextDefault(e.cps[0])).length;
  assert.equal(counted, drawable);
  const cps = rangeSet(css);
  for (const e of emoji) {
    if (glyphs.has(e.seq) && !isTextDefault(e.cps[0])) assert.ok(cps.has(e.cps[0]), `${e.seq} missing from unicode-range`);
  }
  for (const [, file] of css.matchAll(/url\("\/fonts\/flatmoji\/([^"]+)"\)/g)) {
    assert.ok(existsSync(new URL(`../public/fonts/flatmoji/${file}`, import.meta.url)), file);
  }
  assert.match(css, /font-family: "Forum Emoji";/);
  assert.match(css, /font-display: swap;/);
});

test("the font never claims digits, #, *, (c), (R) or TM", () => {
  const cps = rangeSet(read("public/fonts/flatmoji/flatmoji.css"));
  for (const cp of [0x23, 0x2a, 0x30, 0x31, 0x39, 0xa9, 0xae, 0x2122, 0x20e3]) assert.ok(!cps.has(cp), cp.toString(16));
});

test("EMOJI_SET picks the set, defaulting to twemoji", () => {
  assert.equal(emojiSetFor({}), "twemoji");
  assert.equal(emojiSetFor({ EMOJI_SET: "flatmoji" }), "flatmoji");
  assert.equal(emojiSetFor({ EMOJI_SET: "Twemoji " }), "twemoji");
  assert.equal(emojiSetFor({ EMOJI_SET: "system" }), "system");
  assert.equal(emojiSetFor({ EMOJI_SET: "noto" }), "twemoji");
});

test("/emoji.css serves the chosen set's stylesheet", async () => {
  const assets = makeAssets((request) => new Response(`/* ${new URL(request.url).pathname} */`, { headers: { "Content-Type": "text/css" } }));
  const env = { ASSETS: assets };
  const get = (extra = {}) => handleEmojiStylesheet(new Request("https://f.test/emoji.css"), { ...env, ...extra }, "/emoji.css");

  assert.equal(await handleEmojiStylesheet(new Request("https://f.test/x"), env, "/styles.css"), null);
  const byDefault = await get();
  assert.equal(byDefault.headers.get("Content-Type"), "text/css; charset=utf-8");
  assert.equal(await byDefault.text(), "/* /fonts/twemoji/twemoji.css */");
  assert.equal(await (await get({ EMOJI_SET: "flatmoji" })).text(), "/* /fonts/flatmoji/flatmoji.css */");
  assert.match(await (await get({ EMOJI_SET: "system" })).text(), /EMOJI_SET=system/);
  const post = await handleEmojiStylesheet(new Request("https://f.test/emoji.css", { method: "POST" }), env, "/emoji.css");
  assert.equal(post.status, 405);
});

test("/emoji.css falls back to system emoji when the set's file is missing", async () => {
  const env = { EMOJI_SET: "twemoji", ASSETS: makeAssets(() => new Response("nope", { status: 404 })) };
  const original = console.error;
  console.error = () => {};
  try {
    const res = await handleEmojiStylesheet(new Request("https://f.test/emoji.css"), env, "/emoji.css");
    assert.equal(res.status, 200);
    assert.match(await res.text(), /emoji font missing/);
  } finally {
    console.error = original;
  }
});

test("the worker answers /emoji.css before the page shell", async () => {
  const env = makeEnv({ ASSETS: makeAssets((request) => new Response(`/* ${new URL(request.url).pathname} */`)) });
  const res = await call(env, "/emoji.css");
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "/* /fonts/twemoji/twemoji.css */");
});

test("pages load /emoji.css and every font stack starts with Forum Emoji", () => {
  assert.match(read("public/index.html"), /<link rel="stylesheet" href="\/emoji\.css">/);
  const styles = read("public/styles.css");
  // Text stacks share --forum-font (Comic Neue + fallbacks, 2026-12-16).
  const forumFont = styles.match(/--forum-font: ([^;]+);/)[1];
  const stacks = [...styles.matchAll(/font-family: ([^;]+);/g)].map(([, s]) => (s === "var(--forum-font)" ? forumFont : s)).filter((s) => s !== "inherit");
  assert.ok(stacks.length > 5);
  for (const stack of stacks) assert.ok(stack.startsWith('"Forum Emoji", '), stack);
  assert.match(read("wrangler.toml"), /"!\/fonts\/\*"/);
});

const TONES = /\b1F3F[B-F]\b/;
test("a drawn person or hand comes in every skin tone, mixed-tone handshakes included", () => {
  const bare = (seq) => seq.replace(/ (1F3F[B-F]|FE0F)/g, "");
  const plainOf = new Map(emoji.filter((e) => !TONES.test(e.seq)).map((e) => [bare(e.seq), e]));
  for (const e of emoji) {
    if (!TONES.test(e.seq)) continue;
    const plain = plainOf.get(bare(e.seq));
    if (plain && glyphs.has(plain.seq)) assert.ok(glyphs.has(e.seq), `${e.seq} (${e.name}) needs its toned version`);
  }
  const mixed = emoji.filter((e) => /^1FAF1 1F3F. 200D 1FAF2 1F3F.$/.test(e.seq));
  assert.equal(mixed.length, 20);
  for (const e of mixed) assert.ok(glyphs.has(e.seq), e.seq);
});

test("the Twemoji set for self-hosters is same-origin, credited and keeps text characters plain", () => {
  const css = read("public/fonts/twemoji/twemoji.css");
  const urls = [...css.matchAll(/url\(("[^"]+")\)/g)].map(([, u]) => u);
  assert.ok(urls.length > 5);
  for (const u of urls) {
    assert.match(u, /^"\/fonts\/twemoji\/[a-z0-9-]+\.woff2"$/);
    assert.ok(existsSync(new URL(`../public${JSON.parse(u)}`, import.meta.url)), u);
  }
  assert.match(css, /font-family: "Forum Emoji";/);
  assert.match(css, /CC-BY 4\.0/);
  assert.match(css, /https:\/\/github\.com\/jdecked\/twemoji/);
  assert.match(css, /\[data-emoji-credit\]\[hidden\] \{ display: inline; \}/);
  const cps = rangeSet(css);
  for (const cp of [0x23, 0x2a, 0x30, 0xa9, 0xae, 0x2122]) assert.ok(!cps.has(cp), cp.toString(16));
  for (const cp of [0x200d, 0xfe0f, 0x1f600, 0x1f44b]) assert.ok(cps.has(cp), cp.toString(16));
  assert.match(read("REUSE.toml"), /path = "public\/fonts\/twemoji\/\*\.woff2"[\s\S]*?CC-BY-4\.0/);
});

test("the footer's Twemoji credit only shows when the Twemoji set is on", () => {
  assert.match(read("public/index.html"),
    /<span data-emoji-credit hidden> · <a data-i18n="shell\.emojiCredit" href="https:\/\/github\.com\/jdecked\/twemoji">/);
  assert.doesNotMatch(read("public/fonts/flatmoji/flatmoji.css"), /data-emoji-credit/);
  assert.doesNotMatch(read("public/styles.css"), /data-emoji-credit/);
});

test("font builds are reproducible (fixed SOURCE_DATE_EPOCH)", () => {
  assert.match(read("scripts/flatmoji/build.mjs"), /SOURCE_DATE_EPOCH: "\d+"/);
});
