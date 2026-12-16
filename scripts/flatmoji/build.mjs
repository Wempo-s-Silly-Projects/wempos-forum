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

// Builds Flatmoji, the forum's own colour emoji font.
//
//   pnpm flatmoji:build
//
// Needs Python 3 with nanoemoji and fonttools[woff]:
//   python3 -m pip install nanoemoji 'fonttools[woff]'
//
// Steps: draw every glyph in scripts/flatmoji/glyphs/ to SVG, compile them
// into one COLRv0 font with nanoemoji, then split it by Unicode emoji group
// into public/fonts/flatmoji/*.woff2 and write public/fonts/flatmoji/
// flatmoji.css. Each @font-face only claims the code points actually drawn,
// so an emoji nobody has drawn yet falls back to the reader's system emoji.

import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const BUILD = join(ROOT, "build", "flatmoji");
const OUT = join(ROOT, "public", "fonts", "flatmoji");
export const FAMILY = "Forum Emoji";

// Characters that are plain text first (digits, #, *, (c), (R), TM, arrows,
// small squares...). Claiming them would turn every "1" or "(c)" in a post
// into an emoji, so they never enter a unicode-range; their emoji forms
// (keycaps, the FE0F versions) keep the system emoji.
export function isTextDefault(cp) {
  if (cp < 0x2100) return true;
  return [
    0x2122, 0x2139, 0x2194, 0x2195, 0x2196, 0x2197, 0x2198, 0x2199, 0x21a9, 0x21aa,
    0x24c2, 0x25aa, 0x25ab, 0x25b6, 0x25c0, 0x3030, 0x303d, 0x3297, 0x3299,
  ].includes(cp);
}

// emoji-test.txt -> [{ seq: "1F600", cps: [0x1f600], group, name }]
export function readEmojiList(file = join(HERE, "emoji-test.txt")) {
  const list = [];
  let group = "";
  for (const raw of readFileSync(file, "utf8").split("\n")) {
    const g = raw.match(/^# group: (.+)$/);
    if (g) { group = g[1].trim(); continue; }
    const m = raw.match(/^([0-9A-F ]+?)\s*; fully-qualified\s*# \S+ E[\d.]+ (.+)$/);
    if (m) list.push({ seq: m[1], cps: m[1].split(" ").map((h) => parseInt(h, 16)), group, name: m[2] });
  }
  return list;
}

export async function loadGlyphs(dir = join(HERE, "glyphs")) {
  const glyphs = new Map();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".mjs")).sort()) {
    const mod = (await import(join(dir, file))).default;
    for (const [seq, draw] of Object.entries(mod)) {
      if (glyphs.has(seq)) throw new Error(`${file}: ${seq} is drawn twice`);
      glyphs.set(seq, { draw, file });
    }
  }
  return glyphs;
}

// The font keys a glyph by its code points without FE0F, the way emoji fonts
// do; FE0F itself stays in the cmap so "red heart + FE0F" shapes as one.
const fontCps = (cps) => cps.filter((cp) => cp !== 0xfe0f);
const svgName = (cps) => `emoji_u${fontCps(cps).map((cp) => cp.toString(16)).join("_")}.svg`;

// [0x1f600, 0x1f601, 0x1f603] -> "U+1F600-1F601,U+1F603"
export function unicodeRange(cps) {
  const sorted = [...new Set(cps)].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < sorted.length; i += 1) {
    let j = i;
    while (sorted[j + 1] === sorted[j] + 1) j += 1;
    const hex = (n) => n.toString(16).toUpperCase();
    parts.push(j > i ? `U+${hex(sorted[i])}-${hex(sorted[j])}` : `U+${hex(sorted[i])}`);
    i = j;
  }
  return parts.join(",");
}

const slug = (group) => group.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const CSS_HEADER = `${readFileSync(join(ROOT, "public", "styles.css"), "utf8").split("\n\n")[0]}\n`;

async function main() {
  const emoji = readEmojiList();
  const known = new Map(emoji.map((e) => [e.seq, e]));
  const glyphs = await loadGlyphs();
  for (const [seq, { file }] of glyphs) {
    if (!known.has(seq)) throw new Error(`${file}: ${seq} is not a fully-qualified emoji in emoji-test.txt`);
  }

  rmSync(BUILD, { recursive: true, force: true });
  mkdirSync(join(BUILD, "svg"), { recursive: true });
  const drawn = emoji.filter((e) => glyphs.has(e.seq) && !isTextDefault(e.cps[0]));
  for (const e of drawn) writeFileSync(join(BUILD, "svg", svgName(e.cps)), glyphs.get(e.seq).draw());

  const ttf = join(BUILD, "Flatmoji.ttf");
  const svgs = readdirSync(join(BUILD, "svg")).map((f) => join(BUILD, "svg", f));
  execFileSync("nanoemoji", [
    "--color_format", "glyf_colr_0", "--family", "Flatmoji",
    "--output_file", "Flatmoji.ttf", "--build_dir", BUILD, ...svgs,
  ], { stdio: ["ignore", "ignore", "inherit"] });

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const groups = [...new Set(drawn.map((e) => e.group))];
  const faces = [];
  for (const group of groups) {
    const cps = drawn.filter((e) => e.group === group).flatMap((e) => fontCps(e.cps));
    const all = [...new Set([...cps, 0xfe0f])];
    const file = `${slug(group)}.woff2`;
    execFileSync("python3", ["-c", [
      "import sys",
      "from fontTools import subset",
      "opts = subset.Options(); opts.layout_features = ['*']; opts.flavor = 'woff2'; opts.notdef_outline = False",
      "font = subset.load_font(sys.argv[1], opts)",
      "s = subset.Subsetter(opts); s.populate(unicodes=[int(u, 16) for u in sys.argv[3].split(',')]); s.subset(font)",
      "subset.save_font(font, sys.argv[2], opts)",
    ].join("\n"), ttf, join(OUT, file), all.map((cp) => cp.toString(16)).join(",")]);
    faces.push(
      `/* ${group}: ${drawn.filter((e) => e.group === group).length} emoji */\n` +
      `@font-face {\n  font-family: "${FAMILY}";\n  src: url("/fonts/flatmoji/${file}") format("woff2");\n` +
      `  font-display: swap;\n  unicode-range: ${unicodeRange(all)};\n}\n`,
    );
  }
  writeFileSync(join(OUT, "flatmoji.css"),
    `${CSS_HEADER}\n/* Flatmoji: the forum's own colour emoji, drawn in scripts/flatmoji/.\n` +
    `   GENERATED by \`pnpm flatmoji:build\`; edit the glyphs, not this file. */\n\n${faces.join("\n")}`);

  const total = emoji.filter((e) => !isTextDefault(e.cps[0])).length;
  console.log(`Flatmoji: ${drawn.length} of ${total} emoji drawn (${glyphs.size} glyph definitions), ${groups.length} font files.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
