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

// The forum font (Comic Neue) and its Unicode fallback chain: every Unicode
// 18 character must land on one of our fonts or on a block we leave to the
// reader's device, and the fallbacks must keep out of those blocks.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";
import { FAMILIES, FORUM_FONT_STACK, parseRanges, type CodepointRange } from "../scripts/forum-font/data.ts";
import { FONT_STORAGE_KEY, createFontPicker, readFont } from "#client/reading-comfort.js";
import { APPEARANCE_DEFAULTS, resetAppearance } from "#client/appearance-reset.js";
import { asFake, FakeNode, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";

const dir = new URL("../public/fonts/forum/", import.meta.url);
const css = readFileSync(new URL("forum-font.css", dir), "utf8");
const coverage = JSON.parse(readFileSync(new URL("../scripts/forum-font/unicode-coverage.json", import.meta.url), "utf8"));
const grab = (text: string, pattern: RegExp): string => pattern.exec(text)?.[1] ?? assert.fail("no match for " + pattern);
const faces = [...css.matchAll(/@font-face \{([^}]*)\}/g)].map(([, body = ""]) => ({
  family: grab(body, /font-family: "([^"]+)"/),
  file: grab(body, /url\("\.\/([^"]+)"\)/),
  ranges: parseRanges(grab(body, /unicode-range: ([^;]+);/)),
}));
const inRanges = (ranges: CodepointRange[], cp: number) => ranges.some(([a, b]) => cp >= a && cp <= b);
const expand = (ranges: CodepointRange[]) => ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));
const device = parseRanges(coverage.device);
const fallbackFamilies = new Set<string>([FAMILIES.historic, FAMILIES.unifont, FAMILIES.lastResort]);

test("forum-font.css carries the licence header and credits the OFL fonts", () => {
  // Split so REUSE does not read this line as a licence tag.
  assert.ok(css.includes(["SPDX", "License-Identifier: AGPL-3.0-or-later"].join("-")));
  for (const name of ["Comic Neue", "Comic Relief", "Noto", "GNU Unifont", "Last Resort", "Open Font License"]) {
    assert.ok(css.includes(name), `credit for ${name}`);
  }
  assert.ok(existsSync(new URL("../LICENSES/OFL-1.1.txt", import.meta.url)));
  assert.match(readFileSync(new URL("../REUSE.toml", import.meta.url), "utf8"), /path = "public\/fonts\/forum\/\*\.woff2"[\s\S]*?OFL-1\.1/);
});

test("every face points at a real woff2 file and uses a known family", () => {
  const known = new Set<string>(Object.values(FAMILIES));
  assert.ok(faces.length > 10);
  for (const face of faces) {
    assert.ok(known.has(face.family), face.family);
    const bytes = readFileSync(new URL(face.file, dir));
    assert.equal(bytes.subarray(0, 4).toString("latin1"), "wOF2", face.file);
  }
  assert.ok(faces.some((f) => f.family === FAMILIES.comicNeue && f.file === "comic-neue-bold.woff2"));
  assert.ok(faces.some((f) => f.family === FAMILIES.comicNeue && f.file === "comic-relief-bold-latin.woff2"));
});

test(`every visible Unicode ${coverage.unicode} character has a glyph in the chain`, () => {
  const visible = expand(parseRanges(coverage.visible));
  assert.equal(visible.length, coverage.visibleCharacters);
  assert.ok(visible.length > 170_000);
  const lastResort = faces.filter((f) => f.family === FAMILIES.lastResort).flatMap((f) => f.ranges);
  const ours = faces.flatMap((f) => f.ranges).sort((x, y) => x[0] - y[0]);
  const uncovered = visible.filter((cp) => !inRanges(device, cp) && !inRanges(lastResort, cp));
  assert.deepEqual(uncovered.slice(0, 5), [], `${uncovered.length} characters without a font`);
  // Spot checks across the planes: Latin, Greek, Runic, Egyptian, Tangut, CJK ext B, Seal (new in 18).
  for (const cp of [0x41, 0x3b1, 0x16a0, 0x13000, 0x17000, 0x20000]) {
    assert.ok(inRanges(device, cp) || inRanges(ours, cp), cp.toString(16));
  }
});

test("fallback fonts leave the device blocks, joiners and selectors alone", () => {
  for (const face of faces.filter((f) => fallbackFamilies.has(f.family))) {
    for (const [a, b] of face.ranges) {
      assert.ok(!device.some(([c, d]) => a <= d && c <= b), `${face.file} overlaps a device block at ${a.toString(16)}`);
    }
  }
  for (const face of faces) {
    for (const cp of [0x200d, 0xfe0f, 0xfe0e, 0xe0067]) assert.ok(!inRanges(face.ranges, cp), `${face.file} claims ${cp.toString(16)}`);
  }
  // Noncharacters stay out: mapping U+FFFF breaks the format 4 cmap browsers
  // need, and Chrome then rejects the whole Last Resort file.
  for (const face of faces) {
    for (const cp of [0xfdd0, 0xfffe, 0xffff, 0x1ffff, 0x10ffff]) assert.ok(!inRanges(face.ranges, cp), `${face.file} claims ${cp.toString(16)}`);
  }
});

test("styles.css uses the one forum font stack everywhere", () => {
  const styles = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.ok(styles.includes(`--forum-font: ${FORUM_FONT_STACK};`));
  for (const line of styles.split("\n").filter((l) => /font-family:.*Comic Sans/.test(l))) {
    assert.fail(`stray Comic Sans stack: ${line.trim()}`);
  }
  const index = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(index, /<link rel="stylesheet" href="\/fonts\/forum\/forum-font\.css">/);
  // The Comic Neue preload is added by theme-preload.js, only for the
  // default font, so the "standard" setting downloads no font file.
  assert.doesNotMatch(index, /rel="preload"[^>]*comic-neue/);
  assert.match(readFileSync(new URL("../public/js/theme-preload.js", import.meta.url), "utf8"), /\/fonts\/forum\/comic-neue-bold\.woff2/);
});

// --- the font setting: Default (Comic Neue) / Standard ------------------------

const memoryStorage = (seed: Record<string, string> = {}) => {
  const data = new Map(Object.entries(seed));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: unknown) => { data.set(k, String(v)); }, data };
};

test("the font picker is a labelled select that stores and paints the choice", async () => {
  const doc = makeFakeDocument({ documentElement: new FakeNode("html") });
  const storage = memoryStorage();
  const picker = asFake(createFontPicker(toDom(doc), storage));
  const select = Array.from(picker.children, asFake).find((c) => c.tagName === "SELECT") ?? assert.fail("no select");
  assert.equal(picker.tagName, "LABEL");
  assert.equal(picker.getAttribute("for"), select.id);
  assert.deepEqual(Array.from(select.children, asFake).map((o) => o.value), ["default", "standard"]);
  assert.ok(Array.from(select.children, asFake).every((o) => o.textContent.trim().length > 0));
  assert.equal(select.value, "default");
  select.value = "standard";
  await select.fire("change");
  assert.equal(storage.data.get(FONT_STORAGE_KEY), "standard");
  assert.equal(asFake(doc.documentElement).dataset.font, "standard");
  assert.equal(readFont(memoryStorage({ [FONT_STORAGE_KEY]: "wingdings" })), "default");
  assert.equal(readFont({ getItem() { throw new Error("blocked"); } }), "default");
});

test("Reset appearance puts the font back to Comic Neue", () => {
  const doc = makeFakeDocument({ documentElement: new FakeNode("html") });
  const storage = memoryStorage({ [FONT_STORAGE_KEY]: "standard" });
  assert.equal(APPEARANCE_DEFAULTS[FONT_STORAGE_KEY], "default");
  resetAppearance(toDom(doc), storage, toDom({ matchMedia: () => ({ matches: false }) }));
  assert.equal(storage.data.get(FONT_STORAGE_KEY), "default");
  assert.equal(asFake(doc.documentElement).dataset.font, "default");
});

test("theme-preload adds the Comic Neue preload only for the default font", () => {
  type HeadNode = { tagName: string; href?: string; as?: string };
  const run = (stored: Record<string, string>) => {
    const root = new FakeNode("html");
    const head = { children: [] as HeadNode[], append(node: HeadNode) { this.children.push(node); } };
    const context = {
      localStorage: memoryStorage(stored),
      document: { documentElement: root, head, createElement: (tag: string): HeadNode => ({ tagName: tag }) },
      matchMedia: () => ({ matches: false, addEventListener() {} }),
    };
    vm.runInNewContext(readFileSync(new URL("../public/js/theme-preload.js", import.meta.url), "utf8"), context);
    return { root, head };
  };
  const plain = run({});
  assert.equal(plain.root.dataset.font, undefined);
  // Page speed 2026-12-26: the bold face rides along, so the first screen
  // paints its headings in their own font.
  assert.equal(plain.head.children.length, 2);
  assert.equal(plain.head.children[0]?.href, "/fonts/forum/comic-neue-bold.woff2");
  assert.equal(plain.head.children[0]?.as, "font");
  assert.equal(plain.head.children[1]?.href, "/fonts/forum/comic-relief-bold-latin.woff2");
  assert.equal(plain.head.children[1]?.as, "font");
  const standard = run({ [FONT_STORAGE_KEY]: "standard" });
  assert.equal(standard.root.dataset.font, "standard");
  assert.equal(standard.head.children.length, 0, "standard downloads no font");
});

test("the standard font is a system sans-serif stack with no forum font in it", () => {
  const styles = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
  const stack = grab(styles, /:root\[data-font="standard"\] \{\s*--forum-font: ([^;]+);/);
  assert.match(stack, /^"Forum Emoji", system-ui, .*sans-serif$/);
  for (const family of Object.values(FAMILIES)) assert.ok(!stack.includes(family), family);
  // Code stays monospace whatever the font setting.
  assert.match(styles, /font-family: "Forum Emoji", ui-monospace/);
});

// Security audit #25: every font-build input is pinned by sha256, the Unicode
// data files included (the build refuses an unpinned download).
test("every forum-font build input carries a sha256 pin", async () => {
  const { SOURCES, UCD_FILES } = await import("../scripts/forum-font/data.ts");
  for (const [name, entry] of [...Object.entries(UCD_FILES), ...Object.entries(SOURCES)]) {
    assert.match(String(entry?.sha256 ?? ""), /^[0-9a-f]{64}$/, name);
    assert.match(String(entry?.url ?? ""), /^https:\/\//, name);
  }
});

// --- Comic Sans first, Comic Neue tuned to stand in for it (2026-12-20) -------

test("the stack asks for the reader's Comic Sans first and never ships it", () => {
  const families = FORUM_FONT_STACK.split(", ");
  assert.deepEqual(families.slice(0, 5), ['"Forum Emoji"', '"Comic Sans MS"', '"Comic Sans"', '"Comic Neue"', '"Comic Relief"']);
  assert.equal(families.filter((f) => f === '"Comic Sans MS"').length, 1);
  // Microsoft's font is referenced by name only: no face, file or local() source.
  assert.doesNotMatch(css, /Comic Sans MS"?\s*\)|local\(/i);
  for (const face of faces) assert.doesNotMatch(face.file, /comic-?sans|comic\.ttf/i);
});

test("the Comic Neue stand-in copies Comic Sans's size and line box", () => {
  const bodies = [...css.matchAll(/@font-face \{([^}]*)\}/g)].map(([, body = ""]) => body);
  const neue = bodies.filter((b) => b.includes(`font-family: "${FAMILIES.comicNeue}"`));
  assert.deepEqual(neue.map((b) => grab(b, /font-weight: (\d+)/)), ["400", "700"]);
  assert.ok(neue.every((b) => b.includes("font-style: normal")), "no italic faces: browsers slant, like Comic Sans");
  const n = (b: string, d: string) => Number(grab(b, new RegExp(`${d}: ([\\d.]+)%`)));
  const [regular = "", bold = ""] = neue;
  // Line box = Comic Sans MS: ascent 1.102 em, descent 0.292 em, no gap.
  for (const b of [regular, bold]) {
    const scale = b.includes("size-adjust") ? n(b, "size-adjust") / 100 : 1;
    assert.ok(Math.abs(n(b, "ascent-override") * scale - 110.2) < 0.2, b);
    assert.ok(Math.abs(n(b, "descent-override") * scale - 29.2) < 0.2, b);
    assert.match(b, /line-gap-override: 0%/);
  }
  assert.equal(n(regular, "size-adjust"), 108.4);
  assert.doesNotMatch(bold, /size-adjust/);
});

test("italics are slanted by the browser, fake bold stays off", () => {
  const styles = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(grab(styles, /:root \{([\s\S]*?)\n\}/), /font-synthesis: style;/);
});
