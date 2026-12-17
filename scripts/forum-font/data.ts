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

// The forum's text font (Comic Neue, a Comic Sans lookalike from Google
// Fonts) and the fallback chain that gives every Unicode 18 character a
// glyph. Shared by scripts/forum-font/build.ts and
// tests/forum-font.test.ts. Every font here is SIL OFL 1.1 (Unifont is dual
// OFL / GPL-with-font-exception; we use it under the OFL).

export const UNICODE_VERSION = "18.0.0";
const UCD = `https://www.unicode.org/Public/${UNICODE_VERSION}/ucd`;
const GOOGLE_FONTS = "https://cdn.jsdelivr.net/gh/google/fonts@214da10a99e5a6d390cb7465c4bd217f4d3f41ce/ofl";
const UNIFONT = "https://ftp.gnu.org/gnu/unifont/unifont-18.0.02";

// Pinned inputs. The build refuses a file whose sha256 doesn't match.
export const UCD_FILES = Object.freeze({
  "UnicodeData.txt": { url: `${UCD}/UnicodeData.txt`, sha256: "0736451de439ae7baf1425136617da495e09ee5afbe6e394374db7009ea08950" },
  "Blocks.txt": { url: `${UCD}/Blocks.txt`, sha256: "a58f8d322f3c5e254f9f97b1cbf76a454a7e02de6ac35619a5e4f27aaabfd553" },
  "DerivedCoreProperties.txt": { url: `${UCD}/DerivedCoreProperties.txt`, sha256: "09c928886a178fcafd93c29e4bd59073a058e5a100b716d425cb563ab50f68c9" },
});

export const SOURCES = Object.freeze({
  comicNeueRegular: { url: `${GOOGLE_FONTS}/comicneue/ComicNeue-Regular.ttf`, sha256: "a0ee5a37c8b27c4db0700137d928598b1e23b0089e1546a8961909176b779360" },
  comicNeueItalic: { url: `${GOOGLE_FONTS}/comicneue/ComicNeue-Italic.ttf`, sha256: "e06bfd1552f5c9464c5665733ffd69239b0593885dbb9e059688a5900f78cf98" },
  comicNeueBold: { url: `${GOOGLE_FONTS}/comicneue/ComicNeue-Bold.ttf`, sha256: "3e7e5fccfd7e0788f317b43312151c1bd5cf058c9697a8d83eac3939050bd61e" },
  comicNeueBoldItalic: { url: `${GOOGLE_FONTS}/comicneue/ComicNeue-BoldItalic.ttf`, sha256: "5c312c2a2fa64eee82f3b87fcfab8f3b12a5e59b043124401d322eb323cfbf16" },
  comicReliefRegular: { url: `${GOOGLE_FONTS}/comicrelief/ComicRelief-Regular.ttf`, sha256: "9ef4958ab06385d91f635f83a15569786b243f9d010cfb3f9a5cdda593c7bc22" },
  comicReliefBold: { url: `${GOOGLE_FONTS}/comicrelief/ComicRelief-Bold.ttf`, sha256: "33aee007212b696afd57d50c901135cd723cd188f7ad98f3a1c572ea64e8f0d5" },
  notoEgyptian: { url: `${GOOGLE_FONTS}/notosansegyptianhieroglyphs/NotoSansEgyptianHieroglyphs-Regular.ttf`, sha256: "b792accc6207ca9caa59fc67f53926b6985a99d255dd432d7c68b68a6dfd62f8" },
  notoCuneiform: { url: `${GOOGLE_FONTS}/notosanscuneiform/NotoSansCuneiform-Regular.ttf`, sha256: "b4e0a892514fcb1beb081c8b652fb36689f77105491d1796c2c3f5a59b4524d2" },
  notoAnatolian: { url: `${GOOGLE_FONTS}/notosansanatolianhieroglyphs/NotoSansAnatolianHieroglyphs-Regular.ttf`, sha256: "be46e1111764b0c65e448634f7fb410a14242ccbffd66002681d8f16a98bf26d" },
  notoBamum: { url: `${GOOGLE_FONTS}/notosansbamum/NotoSansBamum%5Bwght%5D.ttf`, sha256: "ac9c498f2030192040e2c5541302ed428a81184ff4635faacd32417a58d83e53" },
  notoTangut: { url: `${GOOGLE_FONTS}/notoseriftangut/NotoSerifTangut-Regular.ttf`, sha256: "f6098b9210e0a10f2ba2e4fbbb496c1df3594bf84555090929750c79ac75495d" },
  unifont: { url: `${UNIFONT}/unifont-18.0.02.otf`, sha256: "0ff8da810d395c4211187c4a2dcb5e0daf93a97e175ffc68f1a96d99d622a8e7" },
  unifontUpper: { url: `${UNIFONT}/unifont_upper-18.0.02.otf`, sha256: "3d2b61b5f5b30cd161932f5d0dd6c66a65bcb8e3a25d2430aebe21f2f875140d" },
  lastResort: { url: "https://github.com/unicode-org/last-resort-font/releases/download/18.000/LastResortHE-Regular.ttf", sha256: "cb7c2262cb86a33e7bdfabd0a51746e738b0dd10924126c4530c414c5fc7e4b6" },
});

// Blocks of living scripts that every phone and desktop already ships a
// font for. Our fallback fonts stay out of them, so a reader's own Arabic,
// Hindi, Thai or Chinese font wins there instead of Unifont's pixel glyphs.
// (Android's Chrome can't pick system fonts by name, so naming them in the
// CSS stack wouldn't be enough: a fallback font that claimed these ranges
// would beat them.) Everything else in Unicode goes through our chain.
export const DEVICE_BLOCKS = Object.freeze([
  "Basic Latin", "Latin-1 Supplement", "Latin Extended-A", "Latin Extended-B",
  "IPA Extensions", "Spacing Modifier Letters", "Combining Diacritical Marks",
  "Greek and Coptic", "Cyrillic", "Cyrillic Supplement", "Armenian", "Hebrew",
  "Arabic", "Arabic Supplement", "Arabic Extended-A", "Devanagari", "Bengali",
  "Gurmukhi", "Gujarati", "Oriya", "Tamil", "Telugu", "Kannada", "Malayalam",
  "Sinhala", "Thai", "Lao", "Tibetan", "Myanmar", "Georgian", "Hangul Jamo",
  "Ethiopic", "Khmer", "Latin Extended Additional", "Greek Extended",
  "General Punctuation", "CJK Symbols and Punctuation", "Hiragana", "Katakana",
  "Bopomofo", "Hangul Compatibility Jamo", "CJK Unified Ideographs Extension A",
  "CJK Unified Ideographs", "Hangul Syllables", "CJK Compatibility Ideographs",
  "Arabic Presentation Forms-A", "Arabic Presentation Forms-B",
  "Halfwidth and Fullwidth Forms",
]);

// The CSS families, in stack order after "Forum Emoji".
export const FAMILIES = Object.freeze({
  comicNeue: "Comic Neue",
  comicRelief: "Comic Relief",
  historic: "Forum Historic",
  unifont: "Forum Unifont",
  lastResort: "Forum Last Resort",
});

// One font stack for all forum text. Comic Neue first, then Comic Relief
// (same look, adds Greek and Cyrillic), the reader's own fonts, then our
// fallbacks for everything else, ending with Last Resort's labelled boxes.
export const FORUM_FONT_STACK = [
  '"Forum Emoji"', '"Comic Neue"', '"Comic Relief"', '"Comic Sans MS"',
  '"Chalkboard SE"', '"Trebuchet MS"', '"Segoe UI"', '"Noto Sans Ethiopic"',
  '"Kefa"', '"Nyala"', '"Ebrima"', '"Forum Historic"', '"Forum Unifont"',
  '"Forum Last Resort"', "cursive",
].join(", ");

export type CodepointRange = [number, number];
export interface UnicodeBlock { name: string; start: number; end: number }

export function parseRanges(text: string): CodepointRange[] {
  // "U+0041-005A, U+00C0" -> [[0x41, 0x5a], [0xc0, 0xc0]]
  return text.split(",").map((part) => part.trim().replace(/^U\+/i, "")).filter(Boolean).map((part): CodepointRange => {
    const [a = "", b = a] = part.split("-");
    return [parseInt(a, 16), parseInt(b, 16)];
  });
}

export function toRanges(sortedCodepoints: Iterable<number>): CodepointRange[] {
  const out: CodepointRange[] = [];
  for (const cp of sortedCodepoints) {
    const last = out.at(-1);
    if (last && cp === last[1] + 1) last[1] = cp;
    else out.push([cp, cp]);
  }
  return out;
}

export function formatRanges(ranges: readonly (readonly [number, number])[]): string {
  const hex = (n: number): string => n.toString(16).toUpperCase().padStart(4, "0");
  return ranges.map(([a, b]) => (a === b ? `U+${hex(a)}` : `U+${hex(a)}-${hex(b)}`)).join(", ");
}

// Unicode data parsers (UnicodeData.txt, Blocks.txt, DerivedCoreProperties.txt).
export function parseUnicodeData(text: string): Map<number, string> {
  const categories = new Map<number, string>();
  let first: number | null = null;
  for (const line of text.split("\n")) {
    if (!line) continue;
    const [code = "", name = "", category = ""] = line.split(";");
    const cp = parseInt(code, 16);
    if (name.endsWith(", First>")) { first = cp; continue; }
    if (name.endsWith(", Last>")) {
      if (first === null) throw new Error(`UnicodeData.txt: ${name} has no First> line`);
      for (let c = first; c <= cp; c++) categories.set(c, category);
      first = null;
      continue;
    }
    categories.set(cp, category);
  }
  return categories;
}

export function parseBlocks(text: string): UnicodeBlock[] {
  return text.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => {
    const [range = "", name = ""] = l.split(";");
    const [a = NaN, b = NaN] = range.split("..").map((h) => parseInt(h, 16));
    return { name: name.trim(), start: a, end: b };
  });
}

export function parseProperty(text: string, property: string): Set<number> {
  const set = new Set<number>();
  for (const line of text.split("\n")) {
    const body = line.split("#")[0] ?? "";
    const [range, prop] = body.split(";").map((s) => s?.trim());
    if (prop !== property) continue;
    const [a = NaN, b = a] = (range ?? "").split("..").map((h) => parseInt(h, 16));
    for (let c = a; c <= b; c++) set.add(c);
  }
  return set;
}

// Characters that need a glyph: assigned, not a surrogate, private use or
// control, and not default-ignorable (joiners and variation selectors draw
// nothing, and claiming them would split emoji sequences).
export function visibleCharacters(categories: ReadonlyMap<number, string>, ignorable: ReadonlySet<number>): number[] {
  const out: number[] = [];
  for (const [cp, cat] of categories) {
    if (cat === "Cs" || cat === "Co" || cat === "Cc" || ignorable.has(cp)) continue;
    out.push(cp);
  }
  return out.sort((a, b) => a - b);
}

export function deviceCodepointTest(blocks: readonly UnicodeBlock[]): (cp: number) => boolean {
  const wanted = new Set(DEVICE_BLOCKS);
  const missing = DEVICE_BLOCKS.filter((n) => !blocks.some((b) => b.name === n));
  if (missing.length) throw new Error(`unknown Unicode blocks: ${missing.join(", ")}`);
  const ranges = blocks.filter((b) => wanted.has(b.name)).map((b): CodepointRange => [b.start, b.end]);
  return (cp) => ranges.some(([a, b]) => cp >= a && cp <= b);
}
