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
import { FAMILIES, FORUM_FONT_STACK, parseRanges } from "../scripts/forum-font/data.mjs";

const dir = new URL("../public/fonts/forum/", import.meta.url);
const css = readFileSync(new URL("forum-font.css", dir), "utf8");
const coverage = JSON.parse(readFileSync(new URL("../scripts/forum-font/unicode-coverage.json", import.meta.url), "utf8"));
const faces = [...css.matchAll(/@font-face \{([^}]*)\}/g)].map(([, body]) => ({
  family: body.match(/font-family: "([^"]+)"/)[1],
  file: body.match(/url\("\.\/([^"]+)"\)/)[1],
  ranges: parseRanges(body.match(/unicode-range: ([^;]+);/)[1]),
}));
const inRanges = (ranges, cp) => ranges.some(([a, b]) => cp >= a && cp <= b);
const expand = (ranges) => ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));
const device = parseRanges(coverage.device);
const fallbackFamilies = new Set([FAMILIES.historic, FAMILIES.unifont, FAMILIES.lastResort]);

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
  const known = new Set(Object.values(FAMILIES));
  assert.ok(faces.length > 10);
  for (const face of faces) {
    assert.ok(known.has(face.family), face.family);
    const bytes = readFileSync(new URL(face.file, dir));
    assert.equal(bytes.subarray(0, 4).toString("latin1"), "wOF2", face.file);
  }
  assert.ok(faces.some((f) => f.family === FAMILIES.comicNeue && f.file === "comic-neue-regular.woff2"));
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
  assert.match(index, /<link rel="preload" href="\/fonts\/forum\/comic-neue-regular\.woff2" as="font" type="font\/woff2" crossorigin>/);
});
