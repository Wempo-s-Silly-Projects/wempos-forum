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

// pnpm forumfont:build
//
// Builds public/fonts/forum/: Comic Neue (the forum's Comic Sans lookalike,
// from Google Fonts) plus the fallback fonts that give every Unicode 18
// character a glyph, each cut into woff2 slices with a unicode-range so a
// browser only downloads the slices a page actually uses. Writes
// forum-font.css and scripts/forum-font/unicode-coverage.json (the test's
// copy of the Unicode data). Needs python3 with 'fonttools[woff]'
// (pyftsubset). Every download is pinned by sha256 in data.mjs.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  FAMILIES, SOURCES, UCD_FILES, UNICODE_VERSION, deviceCodepointTest, formatRanges,
  parseBlocks, parseProperty, parseUnicodeData, toRanges, visibleCharacters,
} from "./data.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = path.join(ROOT, "node_modules/.cache/forum-font");
const OUT = path.join(ROOT, "public/fonts/forum");
const SLICE = 2500; // max characters per fallback slice

// Uses the cached copy when it has one. A fresh download is checked against
// its pinned sha256 before it is cached, so a bad one never sticks around.
async function download(name, url, sha256) {
  // No pin, no download: every input is checked, never just the fonts.
  if (!/^[0-9a-f]{64}$/.test(sha256 ?? "")) throw new Error(`${name}: no sha256 pin in data.mjs`);
  const file = path.join(CACHE, name);
  const check = (bytes) => {
    const got = createHash("sha256").update(bytes).digest("hex");
    if (got !== sha256) throw new Error(`${name}: sha256 ${got}, pinned ${sha256}`);
    return bytes;
  };
  try {
    return { file, bytes: check(await readFile(file)) };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bytes = check(Buffer.from(await res.arrayBuffer()));
  await writeFile(file, bytes, { flag: "wx" });
  return { file, bytes };
}

function cmaps(files) {
  const py = "import json,sys\nfrom fontTools.ttLib import TTFont\n" +
    "print(json.dumps({f: sorted(TTFont(f, lazy=True).getBestCmap()) for f in sys.argv[1:]}))";
  return JSON.parse(execFileSync("python3", ["-I", "-c", py, ...files], { maxBuffer: 1 << 30 }));
}

function subset(src, out, codepoints) {
  const list = path.join(CACHE, "unicodes.txt");
  return writeFile(list, formatRanges(toRanges(codepoints)).replaceAll(", ", "\n")).then(() =>
    execFileSync("pyftsubset", [src, `--unicodes-file=${list}`, `--output-file=${out}`, "--flavor=woff2",
      "--layout-features=*", "--no-hinting", "--desubroutinize", "--name-IDs=0,1,2,3,4,5,6,13,14"],
    { env: { ...process.env, SOURCE_DATE_EPOCH: "1765843200" }, stdio: "inherit" }));
}

// Splits sorted code points into slices of at most SLICE, cutting at block
// edges where it can so a page in one script fetches one file.
function slices(codepoints, blocks) {
  const byBlock = new Map();
  for (const cp of codepoints) {
    const block = blocks.find((b) => cp >= b.start && cp <= b.end)?.name ?? "unassigned";
    if (!byBlock.has(block)) byBlock.set(block, []);
    byBlock.get(block).push(cp);
  }
  const out = [];
  let cur = { names: [], cps: [] };
  for (const [name, cps] of byBlock) {
    for (let i = 0; i < cps.length; i += SLICE) {
      const part = cps.slice(i, i + SLICE);
      if (cur.cps.length && cur.cps.length + part.length > SLICE) { out.push(cur); cur = { names: [], cps: [] }; }
      cur.names.push(name);
      cur.cps.push(...part);
    }
  }
  if (cur.cps.length) out.push(cur);
  return out;
}

const fontFace = ({ family, file, cps, weight = 400, style = "normal", ranges }) =>
  `@font-face {\n  font-family: "${family}";\n  font-style: ${style};\n  font-weight: ${weight};\n` +
  `  font-display: swap;\n  src: url("./${file}") format("woff2");\n` +
  `  unicode-range: ${formatRanges(ranges ?? toRanges(cps))};\n}\n`;

async function main() {
  await mkdir(CACHE, { recursive: true });
  const ucd = {};
  for (const [name, { url, sha256 }] of Object.entries(UCD_FILES)) ucd[name] = (await download(name, url, sha256)).bytes.toString("utf8");
  const src = {};
  for (const [key, { url, sha256 }] of Object.entries(SOURCES)) src[key] = (await download(path.basename(url), url, sha256)).file;

  const categories = parseUnicodeData(ucd["UnicodeData.txt"]);
  const blocks = parseBlocks(ucd["Blocks.txt"]);
  const ignorable = parseProperty(ucd["DerivedCoreProperties.txt"], "Default_Ignorable_Code_Point");
  const isDevice = deviceCodepointTest(blocks);
  const visible = visibleCharacters(categories, ignorable);
  const fallback = visible.filter((cp) => !isDevice(cp));
  const map = cmaps(Object.values(src));
  const has = (key) => new Set(map[src[key]]);

  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  const faces = [];
  const counts = {};

  // Comic Neue: whole font, four styles.
  for (const [key, style, weight] of [["comicNeueRegular", "normal", 400], ["comicNeueItalic", "italic", 400],
    ["comicNeueBold", "normal", 700], ["comicNeueBoldItalic", "italic", 700]]) {
    const file = `comic-neue-${weight === 700 ? "bold" : "regular"}${style === "italic" ? "-italic" : ""}.woff2`;
    const cps = map[src[key]];
    await subset(src[key], path.join(OUT, file), cps);
    faces.push(fontFace({ family: FAMILIES.comicNeue, file, cps, weight, style }));
  }
  const neue = has("comicNeueRegular");
  counts.comicNeue = neue.size;

  // Comic Relief: only what Comic Neue lacks (Greek, Cyrillic, more Latin).
  for (const [key, weight] of [["comicReliefRegular", 400], ["comicReliefBold", 700]]) {
    const cps = map[src[key]].filter((cp) => !neue.has(cp) && !ignorable.has(cp));
    const file = `comic-relief-${weight === 700 ? "bold" : "regular"}.woff2`;
    await subset(src[key], path.join(OUT, file), cps);
    faces.push(fontFace({ family: FAMILIES.comicRelief, file, cps, weight }));
    counts.comicRelief = cps.length;
  }

  // Historic scripts Unifont can't draw: Noto fonts, sliced.
  const taken = new Set();
  let n = 0;
  for (const key of ["notoEgyptian", "notoCuneiform", "notoAnatolian", "notoBamum", "notoTangut"]) {
    const set = has(key);
    const cps = fallback.filter((cp) => set.has(cp) && !taken.has(cp));
    cps.forEach((cp) => taken.add(cp));
    for (const slice of slices(cps, blocks)) {
      const file = `historic-${String(++n).padStart(2, "0")}.woff2`;
      await subset(src[key], path.join(OUT, file), slice.cps);
      faces.push(`/* ${slice.names.join(", ")} */\n` + fontFace({ family: FAMILIES.historic, file, cps: slice.cps }));
    }
  }
  counts.historic = taken.size;

  // GNU Unifont 18 for the rest of Unicode outside the device blocks.
  n = 0;
  const lower = has("unifont");
  const upper = has("unifontUpper");
  let unifontCount = 0;
  for (const [key, set, plane0] of [["unifont", lower, true], ["unifontUpper", upper, false]]) {
    const cps = fallback.filter((cp) => (cp <= 0xffff) === plane0 && set.has(cp) && !taken.has(cp));
    unifontCount += cps.length;
    for (const slice of slices(cps, blocks)) {
      const file = `unifont-${String(++n).padStart(2, "0")}.woff2`;
      await subset(src[key], path.join(OUT, file), slice.cps);
      faces.push(`/* ${slice.names.join(", ")} */\n` + fontFace({ family: FAMILIES.unifont, file, cps: slice.cps }));
    }
  }
  counts.unifont = unifontCount;

  // Last Resort: every code point outside the device blocks (unassigned ones
  // too, so characters newer than Unicode 18 still get a labelled box).
  const lastResort = [];
  for (let cp = 0; cp <= 0x10ffff; cp++) {
    const cat = categories.get(cp);
    if (isDevice(cp) || ignorable.has(cp) || cat === "Cs" || cat === "Co" || cat === "Cc") continue;
    if ((cp >= 0xd800 && cp <= 0xdfff) || (cp >= 0xe000 && cp <= 0xf8ff) || cp >= 0xf0000) continue;
    if ((cp & 0xfffe) === 0xfffe || (cp >= 0xfdd0 && cp <= 0xfdef)) continue; // noncharacters
    lastResort.push(cp);
  }
  await subset(src.lastResort, path.join(OUT, "last-resort.woff2"), lastResort);
  // Last Resort keeps its whole map in a Unicode-platform format 13 cmap,
  // which browsers' font sanitizer (OTS) ignores, and the subset loses the
  // Windows BMP table, so Chrome rejects the file. Rewrite the map as a
  // Windows 3/10 format 13 table plus a 3/1 format 4 table for the BMP.
  execFileSync("python3", ["-I", "-c", [
    "import sys",
    "from fontTools.ttLib import TTFont",
    "from fontTools.ttLib.tables._c_m_a_p import CmapSubtable",
    "f = TTFont(sys.argv[1]); full = f.getBestCmap()",
    "def table(fmt, enc, cmap):",
    "    t = CmapSubtable.newSubtable(fmt); t.platformID = 3; t.platEncID = enc; t.language = 0; t.cmap = cmap; return t",
    "f['cmap'].tables = [table(4, 1, {c: g for c, g in full.items() if c <= 0xFFFF}), table(13, 10, dict(full))]",
    "f.flavor = 'woff2'; f.save(sys.argv[1])",
  ].join("\n"), path.join(OUT, "last-resort.woff2")], { env: { ...process.env, SOURCE_DATE_EPOCH: "1765843200" } });
  faces.push(fontFace({ family: FAMILIES.lastResort, file: "last-resort.woff2", cps: lastResort }));

  const header = (await readFile(path.join(ROOT, "public/fonts/twemoji/twemoji.css"), "utf8")).split("*/\n").slice(0, 3).join("*/\n") + "*/\n";
  const css = `${header}
/* The forum's text font: Comic Neue, a Comic Sans lookalike (Google Fonts),
   and a fallback chain that gives every Unicode ${UNICODE_VERSION} character a glyph.
   Built by \`pnpm forumfont:build\` (scripts/forum-font/build.mjs); don't edit
   by hand. All fonts are SIL Open Font License 1.1 (LICENSES/OFL-1.1.txt):
     Comic Neue (c) 2014 The Comic Neue Project Authors
     Comic Relief (c) 2013 The Comic Relief Project Authors (Greek, Cyrillic)
     Noto Sans Egyptian Hieroglyphs, Cuneiform, Anatolian Hieroglyphs, Bamum,
       Noto Serif Tangut (c) The Noto Project Authors
     GNU Unifont 18.0.02 (c) 1998-2026 Roman Czyborra, Paul Hardy et al.
       (dual OFL 1.1 / GPL 2+ with font embedding exception; used under OFL)
     Last Resort 18.000 (c) 2020-2026 Unicode, Inc.
   Living scripts that every device ships fonts for (Latin, Arabic, Indic,
   Thai, CJK, Hangul, ...) are left to the reader's own fonts.
   Characters: Comic Neue ${counts.comicNeue}, Comic Relief +${counts.comicRelief},
   historic +${counts.historic}, Unifont +${counts.unifont}, Last Resort for the rest. */

${faces.join("\n")}`;
  await writeFile(path.join(OUT, "forum-font.css"), css);

  const deviceRanges = toRanges(visible.filter(isDevice));
  await writeFile(path.join(ROOT, "scripts/forum-font/unicode-coverage.json"), JSON.stringify({
    unicode: UNICODE_VERSION,
    note: "Derived from the Unicode Character Database by scripts/forum-font/build.mjs.",
    visibleCharacters: visible.length,
    visible: formatRanges(toRanges(visible)),
    device: formatRanges(deviceRanges),
  }, null, 1) + "\n");
  console.log(`forum font: ${faces.length} faces, ${visible.length} visible characters`, counts);
}

await main();
