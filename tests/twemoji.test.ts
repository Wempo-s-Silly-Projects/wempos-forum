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

// The forum's Twemoji colour emoji font, and /emoji.css, which picks Twemoji
// or the reader's system emoji from the EMOJI_SET var.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { isTextDefault, readEmojiList, unicodeRange, TWEMOJI_EXTRA_FLAGS, CONSTITUENT_FLAGS, BRAZIL_FLAGS, constituentFlagSvg, safeSvg } from "../scripts/emoji/build.ts";
import { TWEMOJI_EXTRAS } from "../scripts/emoji/twemoji-extra.ts";
import { emojiSetFor, handleEmojiStylesheet } from "../api/core/emoji-set.ts";
import { asEnv, makeEnv, makeAssets } from "./helpers/d1.ts";
import { call } from "./helpers/seed.ts";

const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const emoji = readEmojiList();

// "U+1F600-1F602,U+200D" -> Set of code points
function rangeSet(css: string | undefined) {
  const cps = new Set<number>();
  for (const [, list = ""] of (css ?? "").matchAll(/unicode-range: ([^;]+);/g)) {
    for (const part of list.split(",")) {
      const [lo = 0, hi = lo] = part.trim().slice(2).split("-").map((h) => parseInt(h, 16));
      for (let cp = lo; cp <= hi; cp += 1) cps.add(cp);
    }
  }
  return cps;
}

test("the Unicode list is every fully-qualified emoji plus the components", () => {
  // Unicode 18.0: 3,963 fully-qualified + 5 skin tone swatches + 4 hair components
  assert.equal(emoji.length, 3972);
  assert.ok(emoji.some((e) => e.seq === "1F3FB") && emoji.some((e) => e.seq === "1F9B0"));
  assert.deepEqual(emoji[0], { seq: "1F600", cps: [0x1f600], group: "Smileys & Emotion", name: "grinning face" });
});

test("plain-text characters never count as emoji to draw", () => {
  for (const cp of [0x23, 0x2a, 0x30, 0x39, 0xa9, 0xae, 0x203c, 0x2122, 0x2139, 0x2194]) assert.ok(isTextDefault(cp), cp.toString(16));
  for (const cp of [0x1f600, 0x2639, 0x2764, 0x263a]) assert.ok(!isTextDefault(cp), cp.toString(16));
});

test("unicode-range lists collapse runs", () => {
  assert.equal(unicodeRange([0x1f603, 0x1f600, 0x1f601, 0x1f602, 0x200d, 0x200d]), "U+200D,U+1F600-1F603");
});

test("our Twemoji-style extras are safe 36x36 art for real emoji", () => {
  const known = new Set(emoji.map((e) => e.seq));
  const thumbsUp = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><path fill="#FFDB5E" d="M0 0h1z"/></svg>';
  for (const [seq, { from = [], draw }] of Object.entries(TWEMOJI_EXTRAS)) {
    assert.ok(known.has(seq), `${seq} is not in emoji-test.txt`);
    const out = draw(...from.map(() => thumbsUp));
    assert.match(out, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 36 36">/, seq);
    assert.doesNotMatch(out, /<text|<script|<image|href=|NaN|undefined/i, seq);
  }
  // the 19 emoji new in Unicode 18.0, which Twemoji doesn't draw yet
  const e18 = emoji.filter((e) => /^(1FAEB|1FAF9|1FAFA|1FACC|1FADD|1F6D9|1FA8[BCD])( |$)/.test(e.seq)).map((e) => e.seq);
  assert.deepEqual(Object.keys(TWEMOJI_EXTRAS).sort(), e18.sort());
});

test("the committed font claims every emoji in the Unicode list (run pnpm twemoji:build after changes)", () => {
  const css = read("public/fonts/twemoji/twemoji.css");
  const cps = rangeSet(css);
  for (const e of emoji) {
    if (isTextDefault(e.cps[0] ?? 0)) continue;
    for (const cp of e.cps) assert.ok(cps.has(cp), `${e.seq} (${e.name}): U+${cp.toString(16)} missing from unicode-range`);
  }
  assert.match(css, /font-display: swap;/);
});

test("the font never claims digits, #, *, (c), (R) or TM", () => {
  const cps = rangeSet(read("public/fonts/twemoji/twemoji.css"));
  for (const cp of [0x23, 0x2a, 0x30, 0x31, 0x39, 0xa9, 0xae, 0x2122, 0x20e3]) assert.ok(!cps.has(cp), cp.toString(16));
});

test("EMOJI_SET picks the set, defaulting to twemoji", () => {
  assert.equal(emojiSetFor({}), "twemoji");
  assert.equal(emojiSetFor({ EMOJI_SET: "flatmoji" }), "twemoji"); // removed 2026-12-16
  assert.equal(emojiSetFor({ EMOJI_SET: "Twemoji " }), "twemoji");
  assert.equal(emojiSetFor({ EMOJI_SET: "system" }), "system");
  assert.equal(emojiSetFor({ EMOJI_SET: "noto" }), "twemoji");
});

test("/emoji.css serves the chosen set's stylesheet", async () => {
  const assets = makeAssets((request) => new Response(`/* ${new URL(request.url).pathname} */`, { headers: { "Content-Type": "text/css" } }));
  const env = asEnv({ ASSETS: assets });
  const get = async (extra = {}) => (await handleEmojiStylesheet(new Request("https://f.test/emoji.css"), asEnv({ ASSETS: assets, ...extra }), "/emoji.css")) ?? assert.fail("no response");

  assert.equal(await handleEmojiStylesheet(new Request("https://f.test/x"), env, "/styles.css"), null);
  const byDefault = await get();
  assert.equal(byDefault.headers.get("Content-Type"), "text/css; charset=utf-8");
  assert.equal(await byDefault.text(), "/* /fonts/twemoji/twemoji.css */");
  assert.match(await (await get({ EMOJI_SET: "system" })).text(), /EMOJI_SET=system/);
  const post = (await handleEmojiStylesheet(new Request("https://f.test/emoji.css", { method: "POST" }), env, "/emoji.css")) ?? assert.fail("no response");
  assert.equal(post.status, 405);
});

test("/emoji.css falls back to system emoji when the set's file is missing", async () => {
  const env = asEnv({ EMOJI_SET: "twemoji", ASSETS: makeAssets(() => new Response("nope", { status: 404 })) });
  const original = console.error;
  console.error = () => {};
  try {
    const res = (await handleEmojiStylesheet(new Request("https://f.test/emoji.css"), env, "/emoji.css")) ?? assert.fail("no response");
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
  const forumFont = styles.match(/--forum-font: ([^;]+);/)?.[1] ?? "";
  const stacks = [...styles.matchAll(/font-family: ([^;]+);/g)].map(([, s = ""]) => (s === "var(--forum-font)" ? forumFont : s)).filter((s) => s !== "inherit");
  assert.ok(stacks.length > 5);
  for (const stack of stacks) assert.ok(stack.startsWith('"Forum Emoji", '), stack);
  assert.match(read("wrangler.toml"), /"!\/fonts\/\*"/);
});

test("the Twemoji set is same-origin, credited and keeps text characters plain", () => {
  const css = read("public/fonts/twemoji/twemoji.css");
  const urls = [...css.matchAll(/url\(("[^"]+")\)/g)].map(([, u = ""]) => u);
  assert.ok(urls.length > 5);
  for (const u of urls) {
    assert.match(u, /^"\/fonts\/twemoji\/[a-z0-9-]+\.woff2"$/);
    assert.ok(existsSync(new URL(`../public${JSON.parse(u)}`, import.meta.url)), u);
  }
  assert.match(css, /font-family: "Forum Emoji";/);
  assert.match(css, /CC-BY 4\.0/);
  assert.ok(css.includes("https://github.com/ez-me/twemoji-fork"));
  assert.match(css, /\[data-emoji-credit\]\[hidden\] \{ display: inline !important; \}/);
  const cps = rangeSet(css);
  for (const cp of [0x23, 0x2a, 0x30, 0xa9, 0xae, 0x2122]) assert.ok(!cps.has(cp), cp.toString(16));
  for (const cp of [0x200d, 0xfe0f, 0x1f600, 0x1f44b]) assert.ok(cps.has(cp), cp.toString(16));
  assert.match(read("REUSE.toml"), /path = "public\/fonts\/twemoji\/\*\.woff2"[\s\S]*?CC-BY-4\.0/);
});

test("the Twemoji set has the fork's extra subdivision flags (US states, Quebec, Catalonia, Valencia)", () => {
  assert.equal(TWEMOJI_EXTRA_FLAGS.length, 54);
  const texas = TWEMOJI_EXTRA_FLAGS.find((e) => e.name === "flag: US-TX") ?? assert.fail("US-TX");
  assert.deepEqual(texas.cps, [0x1f3f4, 0xe0075, 0xe0073, 0xe0074, 0xe0078, 0xe007f]);
  assert.equal(texas.group, "Flags");
  const flags = read("public/fonts/twemoji/twemoji.css").split("/* Flags:")[1];
  const cps = rangeSet(flags);
  // every tag letter the extras spell (u, s, t, x, q, v...) plus CANCEL TAG
  for (const e of TWEMOJI_EXTRA_FLAGS) for (const cp of e.cps) assert.ok(cps.has(cp), `${e.name} ${cp.toString(16)}`);
});

test("constituent flags add Belgian, German and Dutch regions without repeating the fork's", () => {
  assert.equal(CONSTITUENT_FLAGS.length, 47);
  const fork = new Set(TWEMOJI_EXTRA_FLAGS.map((e) => e.seq));
  for (const e of CONSTITUENT_FLAGS) assert.ok(!fork.has(e.seq), e.name);
  const saba = CONSTITUENT_FLAGS.find((e) => e.name === "flag: NL-BQ2") ?? assert.fail("NL-BQ2");
  assert.equal(saba.file, "NL-BQ2.svg");
  assert.deepEqual(saba.cps, [0x1f3f4, 0xe006e, 0xe006c, 0xe0062, 0xe0071, 0xe0032, 0xe007f]);
  const css = read("public/fonts/twemoji/twemoji.css");
  assert.ok(css.includes("https://github.com/lrenhrda/twemoji-constituent-flags"));
  const cps = rangeSet(css.split("/* Flags:")[1]);
  for (const e of CONSTITUENT_FLAGS) for (const cp of e.cps) assert.ok(cps.has(cp), `${e.name} ${cp.toString(16)}`);
});

test("Brazilian state flags add all 27 units without clashing with other flag sets", () => {
  assert.equal(BRAZIL_FLAGS.length, 27);
  const taken = new Set([...TWEMOJI_EXTRA_FLAGS, ...CONSTITUENT_FLAGS].map((e) => e.seq));
  for (const e of BRAZIL_FLAGS) assert.ok(!taken.has(e.seq), e.name);
  const sp = BRAZIL_FLAGS.find((e) => e.file === "br-sp.svg") ?? assert.fail("br-sp");
  assert.deepEqual(sp.cps, [0x1f3f4, 0xe0062, 0xe0072, 0xe0073, 0xe0070, 0xe007f]);
  const css = read("public/fonts/twemoji/twemoji.css");
  assert.ok(css.includes("https://github.com/vincent-caetano/tweemoji-brazil-state-flags"));
  const cps = rangeSet(css.split("/* Flags:")[1]);
  for (const e of BRAZIL_FLAGS) for (const cp of e.cps) assert.ok(cps.has(cp), `${e.file} ${cp.toString(16)}`);
  assert.match(read("public/index.html"),
    /data-i18n="shell\.brazilFlagsCredit" href="https:\/\/github\.com\/vincent-caetano\/tweemoji-brazil-state-flags">[^<]*<\/a><\/span>/);
});

test("downloaded emoji art drops the fork's empty script tag and refuses anything active", () => {
  assert.equal(safeSvg('<svg><script xmlns=""/><path d="M0 0"/></svg>', "x"), '<svg><path d="M0 0"/></svg>');
  for (const bad of ['<svg><script>alert(1)</script></svg>', '<svg onload="x()"/>', '<svg><foreignObject/></svg>',
    '<svg><use href="https://evil.example/a.svg#x"/></svg>', '<svg><image xlink:href="javascript:x"/></svg>']) {
    assert.throws(() => safeSvg(bad, "bad.svg"), /bad\.svg: unsafe SVG content/);
  }
  assert.equal(safeSvg('<svg><use xlink:href="#a"/></svg>', "ok"), '<svg><use xlink:href="#a"/></svg>');
});

test("constituent flag SVGs are boxed to 36x36 with masks turned into clip paths", () => {
  const raw = '<?xml version="1.0"?><svg width="36" height="26" viewBox="0 0 36 26"><title>X</title>' +
    '<defs><rect id="a" width="36" height="26" rx="4"/></defs><mask id="b" fill="#fff"><use xlink:href="#a"/></mask>' +
    '<path id="dup" mask="url(#b)" d="M0 0h1z"/><path id="dup" d="M1 1h1z"/></svg>';
  const svg = constituentFlagSvg(raw);
  assert.match(svg, /viewBox="0 0 36 36"><g transform="translate\(0 5\)">/);
  assert.match(svg, /<clipPath id="b"><use xlink:href="#a"\/><\/clipPath>/);
  assert.match(svg, /clip-path="url\(#b\)"/);
  assert.doesNotMatch(svg, /mask|<title>|<\?xml|id="dup"/);
  assert.match(svg, /id="a"/);
});

test("the footer's Twemoji credit only shows when the Twemoji set is on", () => {
  assert.match(read("public/index.html"),
    /<span data-emoji-credit hidden> · <a data-i18n="shell\.emojiCredit" href="https:\/\/github\.com\/ez-me\/twemoji-fork">[^<]*<\/a> · <a data-i18n="shell\.constituentFlagsCredit" href="https:\/\/github\.com\/lrenhrda\/twemoji-constituent-flags">/);
  assert.doesNotMatch(read("public/styles.css"), /data-emoji-credit/);
});

test("font builds are reproducible (fixed SOURCE_DATE_EPOCH)", () => {
  assert.match(read("scripts/emoji/build.ts"), /SOURCE_DATE_EPOCH: "\d+"/);
});
