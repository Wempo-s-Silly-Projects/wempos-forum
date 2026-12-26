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
} from "./data.ts";
import type { CodepointRange, UnicodeBlock } from "./data.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = path.join(ROOT, "node_modules/.cache/forum-font");
const OUT = path.join(ROOT, "public/fonts/forum");
const SLICE = 2500; // max characters per fallback slice

function required<V>(map: ReadonlyMap<string, V>, key: string): V {
  const value = map.get(key);
  if (value === undefined) throw new Error(`forum font: nothing loaded for ${key}`);
  return value;
}

// Uses the cached copy when it has one. A fresh download is checked against
// its pinned sha256 before it is cached, so a bad one never sticks around.
async function download(name: string, url: string, sha256: string | undefined): Promise<{ file: string; bytes: Buffer }> {
  // No pin, no download: every input is checked, never just the fonts.
  if (!/^[0-9a-f]{64}$/.test(sha256 ?? "")) throw new Error(`${name}: no sha256 pin in data.ts`);
  const file = path.join(CACHE, name);
  const check = (bytes: Buffer): Buffer => {
    const got = createHash("sha256").update(bytes).digest("hex");
    if (got !== sha256) throw new Error(`${name}: sha256 ${got}, pinned ${sha256}`);
    return bytes;
  };
  try {
    return { file, bytes: check(await readFile(file)) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") throw error;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bytes = check(Buffer.from(await res.arrayBuffer()));
  await writeFile(file, bytes, { flag: "wx" });
  return { file, bytes };
}

function cmaps(files: readonly string[]): Record<string, number[]> {
  const py = "import json,sys\nfrom fontTools.ttLib import TTFont\n" +
    "print(json.dumps({f: sorted(TTFont(f, lazy=True).getBestCmap()) for f in sys.argv[1:]}))";
  return JSON.parse(execFileSync("python3", ["-I", "-c", py, ...files], { encoding: "utf8", maxBuffer: 1 << 30 }));
}

function subset(src: string, out: string, codepoints: Iterable<number>): Promise<Buffer> {
  const list = path.join(CACHE, "unicodes.txt");
  return writeFile(list, formatRanges(toRanges(codepoints)).replaceAll(", ", "\n")).then(() =>
    execFileSync("pyftsubset", [src, `--unicodes-file=${list}`, `--output-file=${out}`, "--flavor=woff2",
      "--layout-features=*", "--no-hinting", "--desubroutinize", "--name-IDs=0,1,2,3,4,5,6,13,14"],
    { env: { ...process.env, SOURCE_DATE_EPOCH: "1765843200" }, stdio: "inherit" }));
}

// Splits sorted code points into slices of at most SLICE, cutting at block
// edges where it can so a page in one script fetches one file.
interface Slice { names: string[]; cps: number[] }

function slices(codepoints: readonly number[], blocks: readonly UnicodeBlock[]): Slice[] {
  const byBlock = new Map<string, number[]>();
  for (const cp of codepoints) {
    const block = blocks.find((b) => cp >= b.start && cp <= b.end)?.name ?? "unassigned";
    const list = byBlock.get(block) ?? [];
    byBlock.set(block, list);
    list.push(cp);
  }
  const out: Slice[] = [];
  let cur: Slice = { names: [], cps: [] };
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

interface FontFace {
  family: string;
  file: string;
  cps: readonly number[];
  weight?: number;
  style?: string;
  ranges?: readonly CodepointRange[];
  descriptors?: readonly string[];
}

const fontFace = ({ family, file, cps, weight = 400, style = "normal", ranges, descriptors = [] }: FontFace): string =>
  `@font-face {\n  font-family: "${family}";\n  font-style: ${style};\n  font-weight: ${weight};\n` +
  `  font-display: swap;\n  src: url("./${file}") format("woff2");\n` +
  descriptors.map((d) => `  ${d};\n`).join("") +
  `  unicode-range: ${formatRanges(ranges ?? toRanges(cps))};\n}\n`;

// Comic Sans MS (Windows/macOS) line box, measured from the font: win
// ascent 2257 and descent 597 of 2048 units, no line gap. Our faces copy it
// so swapping between Comic Sans and our stand-in never moves the layout.
const COMIC_SANS_ASCENT = 2257 / 2048;
const COMIC_SANS_DESCENT = 597 / 2048;
// Comic Neue Bold drawn at 108.4% matches Comic Sans Regular: same average
// width over running English text (78.98 em vs 72.90 em per sample), x-height
// 0.535 vs 0.540, and a stroke close to Comic Sans's (Comic Neue Regular
// is far thinner). Comic Relief already has Comic Sans's exact advances.
const COMIC_NEUE_AS_SANS = 1.084;
const pct = (n: number): string => `${(n * 100).toFixed(1)}%`;
const comicSansBox = (sizeAdjust = 1): string[] => [
  ...(sizeAdjust === 1 ? [] : [`size-adjust: ${pct(sizeAdjust)}`]),
  `ascent-override: ${pct(COMIC_SANS_ASCENT / sizeAdjust)}`,
  `descent-override: ${pct(COMIC_SANS_DESCENT / sizeAdjust)}`,
  "line-gap-override: 0%",
];

async function main(): Promise<void> {
  await mkdir(CACHE, { recursive: true });
  const ucd = new Map<string, string>();
  for (const [name, { url, sha256 }] of Object.entries(UCD_FILES)) ucd.set(name, (await download(name, url, sha256)).bytes.toString("utf8"));
  const src = new Map<string, string>();
  for (const [key, { url, sha256 }] of Object.entries(SOURCES)) src.set(key, (await download(path.basename(url), url, sha256)).file);

  const categories = parseUnicodeData(required(ucd, "UnicodeData.txt"));
  const blocks = parseBlocks(required(ucd, "Blocks.txt"));
  const ignorable = parseProperty(required(ucd, "DerivedCoreProperties.txt"), "Default_Ignorable_Code_Point");
  const isDevice = deviceCodepointTest(blocks);
  const visible = visibleCharacters(categories, ignorable);
  const fallback = visible.filter((cp) => !isDevice(cp));
  const map = cmaps([...src.values()]);
  // The code points a source font draws.
  const drawn = (key: string): number[] => map[required(src, key)] ?? [];
  const has = (key: string): Set<number> => new Set(drawn(key));

  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  const faces: string[] = [];
  const counts: { comicNeue?: number; comicRelief?: number; historic?: number; unifont?: number } = {};

  // Comic Neue, tuned to stand in for Comic Sans when the reader doesn't have
  // it: Comic Neue Bold is the regular weight (see COMIC_NEUE_AS_SANS), and
  // bold is Comic Relief Bold, which keeps Comic Sans Bold's widths. No
  // italic faces: Comic Sans has none, so browsers slant it, and ours match.
  const neue = has("comicNeueBold");
  const neueCps = drawn("comicNeueBold");
  await subset(required(src, "comicNeueBold"), path.join(OUT, "comic-neue-bold.woff2"), neueCps);
  faces.push(fontFace({ family: FAMILIES.comicNeue, file: "comic-neue-bold.woff2", cps: neueCps, descriptors: comicSansBox(COMIC_NEUE_AS_SANS) }));
  const reliefBold = has("comicReliefBold");
  const boldCps = neueCps.filter((cp) => reliefBold.has(cp));
  await subset(required(src, "comicReliefBold"), path.join(OUT, "comic-relief-bold-latin.woff2"), boldCps);
  faces.push(fontFace({ family: FAMILIES.comicNeue, file: "comic-relief-bold-latin.woff2", cps: boldCps, weight: 700, descriptors: comicSansBox() }));
  counts.comicNeue = neue.size;

  // Comic Relief: only what Comic Neue lacks (Greek, Cyrillic, more Latin).
  for (const [key, weight] of [["comicReliefRegular", 400], ["comicReliefBold", 700]] as const) {
    const cps = drawn(key).filter((cp) => !neue.has(cp) && !ignorable.has(cp));
    const file = `comic-relief-${weight === 700 ? "bold" : "regular"}.woff2`;
    await subset(required(src, key), path.join(OUT, file), cps);
    faces.push(fontFace({ family: FAMILIES.comicRelief, file, cps, weight, descriptors: comicSansBox() }));
    counts.comicRelief = cps.length;
  }

  // Historic scripts Unifont can't draw: Noto fonts, sliced.
  const taken = new Set<number>();
  let n = 0;
  for (const key of ["notoEgyptian", "notoCuneiform", "notoAnatolian", "notoBamum", "notoTangut"]) {
    const set = has(key);
    const cps = fallback.filter((cp) => set.has(cp) && !taken.has(cp));
    cps.forEach((cp) => taken.add(cp));
    for (const slice of slices(cps, blocks)) {
      const file = `historic-${String(++n).padStart(2, "0")}.woff2`;
      await subset(required(src, key), path.join(OUT, file), slice.cps);
      faces.push(`/* ${slice.names.join(", ")} */\n` + fontFace({ family: FAMILIES.historic, file, cps: slice.cps }));
    }
  }
  counts.historic = taken.size;

  // GNU Unifont 18 for the rest of Unicode outside the device blocks.
  n = 0;
  const lower = has("unifont");
  const upper = has("unifontUpper");
  let unifontCount = 0;
  for (const [key, set, plane0] of [["unifont", lower, true], ["unifontUpper", upper, false]] as const) {
    const cps = fallback.filter((cp) => (cp <= 0xffff) === plane0 && set.has(cp) && !taken.has(cp));
    unifontCount += cps.length;
    for (const slice of slices(cps, blocks)) {
      const file = `unifont-${String(++n).padStart(2, "0")}.woff2`;
      await subset(required(src, key), path.join(OUT, file), slice.cps);
      faces.push(`/* ${slice.names.join(", ")} */\n` + fontFace({ family: FAMILIES.unifont, file, cps: slice.cps }));
    }
  }
  counts.unifont = unifontCount;

  // Last Resort: every code point outside the device blocks (unassigned ones
  // too, so characters newer than Unicode 18 still get a labelled box).
  const lastResort: number[] = [];
  for (let cp = 0; cp <= 0x10ffff; cp++) {
    const cat = categories.get(cp);
    if (isDevice(cp) || ignorable.has(cp) || cat === "Cs" || cat === "Co" || cat === "Cc") continue;
    if ((cp >= 0xd800 && cp <= 0xdfff) || (cp >= 0xe000 && cp <= 0xf8ff) || cp >= 0xf0000) continue;
    if ((cp & 0xfffe) === 0xfffe || (cp >= 0xfdd0 && cp <= 0xfdef)) continue; // noncharacters
    lastResort.push(cp);
  }
  await subset(required(src, "lastResort"), path.join(OUT, "last-resort.woff2"), lastResort);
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
/* The forum's text font: the reader's own Comic Sans MS (never bundled), else
   Comic Neue tuned to stand in for it (Comic Neue Bold at Comic Sans size
   and line box, Comic Relief Bold for bold), and a fallback chain that gives every Unicode ${UNICODE_VERSION} character a glyph.
   Built by \`pnpm forumfont:build\` (scripts/forum-font/build.ts); don't edit
   by hand. All fonts are SIL Open Font License 1.1 (LICENSES/OFL-1.1.txt):
     Comic Neue (c) 2014 The Comic Neue Project Authors
     Comic Relief (c) 2013 The Comic Relief Project Authors (bold, Greek, Cyrillic)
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
    note: "Derived from the Unicode Character Database by scripts/forum-font/build.ts.",
    visibleCharacters: visible.length,
    visible: formatRanges(toRanges(visible)),
    device: formatRanges(deviceRanges),
  }, null, 1) + "\n");
  console.log(`forum font: ${faces.length} faces, ${visible.length} visible characters`, counts);
}

await main();
