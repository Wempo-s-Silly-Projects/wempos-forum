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
import { inkStyle } from "./kit.mjs";

// Fixed font timestamps, so a rebuild with the same glyphs gives the same bytes.
const REPRODUCIBLE = { ...process.env, SOURCE_DATE_EPOCH: "1765843200" };
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const BUILD = join(ROOT, "build", "flatmoji");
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

// Skin tone modifiers U+1F3FB..1F3FF are tones 1..5; 0 is the default yellow.
const isTone = (cp) => cp >= 0x1f3fb && cp <= 0x1f3ff;
// A sequence with its tones and FE0F taken out: the key a toned design is
// filed under, so "1F44B 1F3FD" and "1F44B" both find the waving hand.
export const toneKey = (cps) => cps.filter((cp) => cp !== 0xfe0f && !isTone(cp)).map((cp) => cp.toString(16)).join(" ");

// Glyph modules export a default object { "seq": () => svg } and may export
// `toned` { "base seq": (tones) => svg }: one design drawn for every skin
// tone variant Unicode lists (tones = [] for the default, [3] for medium,
// [1, 5] for a couple with light and dark skin).
export async function loadGlyphs(dir = join(HERE, "glyphs"), emoji = readEmojiList()) {
  const glyphs = new Map();
  const tonedByKey = new Map();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".mjs")).sort()) {
    const mod = await import(join(dir, file));
    for (const [seq, draw] of Object.entries(mod.default ?? {})) {
      if (glyphs.has(seq)) throw new Error(`${file}: ${seq} is drawn twice`);
      glyphs.set(seq, { draw: () => inkStyle(draw()), file });
    }
    for (const [seq, draw] of Object.entries(mod.toned ?? {})) {
      const key = toneKey(seq.split(" ").map((h) => parseInt(h, 16)));
      if (tonedByKey.has(key)) throw new Error(`${file}: ${seq} is drawn twice`);
      tonedByKey.set(key, { draw, file, seq });
    }
  }
  const used = new Set();
  for (const e of emoji) {
    const design = tonedByKey.get(toneKey(e.cps));
    if (!design) continue;
    if (glyphs.has(e.seq)) throw new Error(`${design.file}: ${e.seq} is drawn twice`);
    const tones = e.cps.filter(isTone).map((cp) => cp - 0x1f3fa);
    glyphs.set(e.seq, { draw: () => inkStyle(design.draw(tones)), file: design.file });
    used.add(design.seq);
  }
  for (const { seq, file } of tonedByKey.values()) {
    if (!used.has(seq)) throw new Error(`${file}: ${seq} is not a fully-qualified emoji in emoji-test.txt`);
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

// Compile one emoji set ([{ e, svg }]) into per-group woff2 files plus a CSS
// file under public/fonts/<name>/, all with the family "Forum Emoji".
function compileSet({ name, entries, note }) {
  const build = join(BUILD, name);
  const out = join(ROOT, "public", "fonts", name);
  rmSync(build, { recursive: true, force: true });
  mkdirSync(join(build, "svg"), { recursive: true });
  for (const { e, svg } of entries) writeFileSync(join(build, "svg", svgName(e.cps)), svg);

  const ttf = join(build, `${name}.ttf`);
  const svgs = readdirSync(join(build, "svg")).map((f) => join(build, "svg", f));
  execFileSync("nanoemoji", [
    "--color_format", "glyf_colr_0", "--family", name[0].toUpperCase() + name.slice(1),
    "--output_file", `${name}.ttf`, "--build_dir", build, ...svgs,
  ], { stdio: ["ignore", "ignore", "inherit"], env: REPRODUCIBLE });

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const groups = [...new Set(entries.map(({ e }) => e.group))];
  const faces = [];
  for (const group of groups) {
    const inGroup = entries.filter(({ e }) => e.group === group);
    const all = [...new Set([...inGroup.flatMap(({ e }) => fontCps(e.cps)), 0xfe0f])];
    const file = `${slug(group)}.woff2`;
    execFileSync("python3", ["-c", [
      "import sys",
      "from fontTools import subset",
      "opts = subset.Options(); opts.layout_features = ['*']; opts.flavor = 'woff2'; opts.notdef_outline = False",
      "font = subset.load_font(sys.argv[1], opts)",
      "s = subset.Subsetter(opts); s.populate(unicodes=[int(u, 16) for u in sys.argv[3].split(',')]); s.subset(font)",
      "subset.save_font(font, sys.argv[2], opts)",
    ].join("\n"), ttf, join(out, file), all.map((cp) => cp.toString(16)).join(",")], { env: REPRODUCIBLE });
    faces.push(
      `/* ${group}: ${inGroup.length} emoji */\n` +
      `@font-face {\n  font-family: "${FAMILY}";\n  src: url("/fonts/${name}/${file}") format("woff2");\n` +
      `  font-display: swap;\n  unicode-range: ${unicodeRange(all)};\n}\n`,
    );
  }
  writeFileSync(join(out, `${name}.css`), `${CSS_HEADER}\n${note}\n\n${faces.join("\n")}`);
  return groups.length;
}

async function buildFlatmoji(emoji) {
  const known = new Map(emoji.map((e) => [e.seq, e]));
  const glyphs = await loadGlyphs();
  for (const [seq, { file }] of glyphs) {
    if (!known.has(seq)) throw new Error(`${file}: ${seq} is not a fully-qualified emoji in emoji-test.txt`);
  }
  const entries = emoji.filter((e) => glyphs.has(e.seq) && !isTextDefault(e.cps[0])).map((e) => ({ e, svg: glyphs.get(e.seq).draw() }));
  const files = compileSet({
    name: "flatmoji",
    entries,
    note: "/* Flatmoji: the forum's own colour emoji, drawn in scripts/flatmoji/.\n" +
      "   GENERATED by `pnpm flatmoji:build`; edit the glyphs, not this file. */",
  });
  const total = emoji.filter((e) => !isTextDefault(e.cps[0])).length;
  console.log(`Flatmoji: ${entries.length} of ${total} emoji drawn (${glyphs.size} glyph definitions), ${files} font files.`);
}

// Twemoji for self-hosters (EMOJI_SET=twemoji). The graphics are jdecked's
// maintained Twemoji, CC-BY 4.0; pinned to one tag and fetched from jsDelivr
// into build/ (never committed as SVG), then compiled like Flatmoji.
export const TWEMOJI_VERSION = "17.0.3";
const TWEMOJI_BASE = `https://cdn.jsdelivr.net/gh/jdecked/twemoji@v${TWEMOJI_VERSION}/assets/svg/`;
// Twemoji's file names keep FE0F only inside ZWJ sequences.
export const twemojiNames = (cps) => {
  const hex = cps.map((cp) => cp.toString(16));
  const bare = hex.filter((h) => h !== "fe0f").join("-");
  return [...new Set([hex.join("-"), bare])].map((n) => `${n}.svg`);
};

async function buildTwemoji(emoji) {
  const want = emoji.filter((e) => !isTextDefault(e.cps[0]));
  const entries = [];
  const missing = [];
  for (let i = 0; i < want.length; i += 24) {
    await Promise.all(want.slice(i, i + 24).map(async (e) => {
      for (const file of twemojiNames(e.cps)) {
        const res = await fetch(TWEMOJI_BASE + file);
        if (res.ok) { entries.push({ e, svg: await res.text() }); return; }
      }
      missing.push(e.seq);
    }));
  }
  entries.sort((a, b) => emoji.indexOf(a.e) - emoji.indexOf(b.e));
  const files = compileSet({
    name: "twemoji",
    entries,
    note: `/* Twemoji ${TWEMOJI_VERSION} for EMOJI_SET=twemoji. Emoji graphics by Twitter, Inc and\n` +
      "   other contributors (https://github.com/jdecked/twemoji), licensed CC-BY 4.0\n" +
      "   (https://creativecommons.org/licenses/by/4.0/); compiled to COLRv0 by\n" +
      "   `pnpm twemoji:build`, no changes to the drawings. */\n" +
      "/* Shows the footer's Twemoji credit, which stays hidden for the other sets. */\n" +
      "[data-emoji-credit][hidden] { display: inline; }",
  });
  console.log(`Twemoji ${TWEMOJI_VERSION}: ${entries.length} of ${want.length} emoji, ${files} font files.` +
    (missing.length ? ` Not in Twemoji: ${missing.join(", ")}` : ""));
}

async function main() {
  const emoji = readEmojiList();
  if (process.argv.includes("--twemoji")) await buildTwemoji(emoji);
  else await buildFlatmoji(emoji);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
