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

// Builds the forum's Twemoji colour emoji font (EMOJI_SET=twemoji).
//
//   pnpm twemoji:build
//
// Needs Python 3 with nanoemoji and fonttools[woff]:
//   python3 -m pip install nanoemoji 'fonttools[woff]'
//
// Steps: fetch the Twemoji SVGs (pinned fork + extra region flags) from
// jsDelivr, fill every emoji they lack with our own Twemoji-style drawings
// (scripts/emoji/twemoji-extra.ts), compile them into one COLRv0 font with
// nanoemoji, then split it by Unicode emoji group into
// public/fonts/twemoji/*.woff2 and write public/fonts/twemoji/twemoji.css.

import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TWEMOJI_EXTRAS } from "./twemoji-extra.ts";

// Fixed font timestamps, so a rebuild with the same glyphs gives the same bytes.
const REPRODUCIBLE = { ...process.env, SOURCE_DATE_EPOCH: "1765843200" };
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const BUILD = join(ROOT, "build", "emoji");
export const FAMILY = "Forum Emoji";

// One emoji: its emoji-test.txt sequence, code points, group and name, plus
// the file it comes from for the extra flag sets.
export interface EmojiEntry { seq: string; cps: number[]; group: string; name: string; file?: string }
interface CompiledEntry { e: EmojiEntry; svg: string }

// Characters that are plain text first (digits, #, *, (c), (R), TM, arrows,
// small squares...). Claiming them would turn every "1" or "(c)" in a post
// into an emoji, so they never enter a unicode-range; their emoji forms
// (keycaps, the FE0F versions) keep the system emoji.
export function isTextDefault(cp: number): boolean {
  if (cp < 0x2100) return true;
  return [
    0x2122, 0x2139, 0x2194, 0x2195, 0x2196, 0x2197, 0x2198, 0x2199, 0x21a9, 0x21aa,
    0x24c2, 0x25aa, 0x25ab, 0x25b6, 0x25c0, 0x3030, 0x303d, 0x3297, 0x3299,
  ].includes(cp);
}

// emoji-test.txt -> [{ seq: "1F600", cps: [0x1f600], group, name }]. Takes the
// fully-qualified emoji plus the components (skin tone swatches, hair), which
// emoji-sequences.txt lists as emoji of their own.
export function readEmojiList(file = join(HERE, "emoji-test.txt")): EmojiEntry[] {
  const list: EmojiEntry[] = [];
  let group = "";
  for (const raw of readFileSync(file, "utf8").split("\n")) {
    const g = raw.match(/^# group: (.+)$/);
    if (g) { group = g[1]?.trim() ?? ""; continue; }
    const m = raw.match(/^([0-9A-F ]+?)\s*; (?:fully-qualified|component)\s*# \S+ E[\d.]+ (.+)$/);
    if (m?.[1] && m[2] !== undefined) list.push({ seq: m[1], cps: m[1].split(" ").map((h) => parseInt(h, 16)), group, name: m[2] });
  }
  return list;
}

// The font keys a glyph by its code points without FE0F, the way emoji fonts
// do; FE0F itself stays in the cmap so "red heart + FE0F" shapes as one.
const fontCps = (cps: readonly number[]): number[] => cps.filter((cp) => cp !== 0xfe0f);
const svgName = (cps: readonly number[]): string => `emoji_u${fontCps(cps).map((cp) => cp.toString(16)).join("_")}.svg`;

// [0x1f600, 0x1f601, 0x1f603] -> "U+1F600-1F601,U+1F603"
export function unicodeRange(cps: Iterable<number>): string {
  const sorted = [...new Set(cps)].sort((a, b) => a - b);
  const parts: string[] = [];
  const hex = (n: number): string => n.toString(16).toUpperCase();
  for (let i = 0; i < sorted.length; i += 1) {
    let j = i;
    while (sorted[j + 1] !== undefined && sorted[j + 1] === (sorted[j] ?? NaN) + 1) j += 1;
    const start = sorted[i] ?? 0;
    const end = sorted[j] ?? start;
    parts.push(j > i ? `U+${hex(start)}-${hex(end)}` : `U+${hex(start)}`);
    i = j;
  }
  return parts.join(",");
}

const slug = (group: string): string => group.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const CSS_HEADER = `${readFileSync(join(ROOT, "public", "styles.css"), "utf8").split("\n\n")[0]}\n`;

// Compile the set ([{ e, svg }]) into per-group woff2 files plus a CSS file
// under public/fonts/<name>/, all with the family "Forum Emoji".
function compileSet({ name, entries, note }: { name: string; entries: readonly CompiledEntry[]; note: string }): number {
  const build = join(BUILD, name);
  const out = join(ROOT, "public", "fonts", name);
  rmSync(build, { recursive: true, force: true });
  mkdirSync(join(build, "svg"), { recursive: true });
  for (const { e, svg } of entries) writeFileSync(join(build, "svg", svgName(e.cps)), svg);

  const ttf = join(build, `${name}.ttf`);
  const svgs = readdirSync(join(build, "svg")).map((f) => join(build, "svg", f));
  execFileSync("nanoemoji", [
    "--color_format", "glyf_colr_0", "--family", name.slice(0, 1).toUpperCase() + name.slice(1),
    "--output_file", `${name}.ttf`, "--build_dir", build, ...svgs,
  ], { stdio: ["ignore", "ignore", "inherit"], env: REPRODUCIBLE });

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const groups = [...new Set(entries.map(({ e }) => e.group))];
  const faces: string[] = [];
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

// Twemoji for self-hosters (EMOJI_SET=twemoji). The graphics come from
// ez-me/twemoji-fork (jdecked's Twemoji 17 plus fixes and extra flags), CC-BY
// 4.0; pinned to one commit and fetched from jsDelivr into build/ (never
// committed as SVG), then compiled into the font.
export const TWEMOJI_VERSION = "v3";
const TWEMOJI_REPO = "ez-me/twemoji-fork";
const TWEMOJI_COMMIT = "decbdb19c4792fdd1a15fbdc1a52cae192ff2e04"; // tag v3
const TWEMOJI_BASE = `https://cdn.jsdelivr.net/gh/${TWEMOJI_REPO}@${TWEMOJI_COMMIT}/assets/svg/`;

// Flags the fork draws that aren't in emoji-test.txt: subdivision flags are
// tag sequences (black flag, tag letters, CANCEL TAG), like England's. Only
// fonts that know them show one flag; everywhere else they fall back as usual.
const tagFlag = (code: string): EmojiEntry => ({
  seq: ["1F3F4", ...[...code].map((c) => (0xe0000 + c.charCodeAt(0)).toString(16).toUpperCase()), "E007F"].join(" "),
  cps: [0x1f3f4, ...[...code].map((c) => 0xe0000 + c.charCodeAt(0)), 0xe007f],
  group: "Flags",
  name: `flag: ${code.slice(0, 2).toUpperCase()}-${code.slice(2).toUpperCase()}`,
});
const US_STATES = "al ak az ar ca co ct de dc fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh " +
  "nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy";
export const TWEMOJI_EXTRA_FLAGS = Object.freeze(
  ["caqc", "esct", "esvc", ...US_STATES.split(" ").map((s) => `us${s}`)].map(tagFlag),
);

// Belgian, German and Dutch region flags from lrenhrda/twemoji-constituent-flags
// (Twemoji-style, ISC per its package.json), pinned to one commit. Its US
// states are skipped: the fork above already draws all of them.
const CONSTITUENT_REPO = "lrenhrda/twemoji-constituent-flags";
const CONSTITUENT_COMMIT = "a34e1f7f4420ac3bb8ebaecfc0e4855a596a7d22";
const CONSTITUENT_BASE = `https://cdn.jsdelivr.net/gh/${CONSTITUENT_REPO}@${CONSTITUENT_COMMIT}/svg/`;
const CONSTITUENT_CODES = {
  be: "bru van vbr vlg vli vov vwv wal wbr wht wlg wlx wna",
  de: "bb be bw by hb he hh mv ni nw rp sh sl sn st th",
  nl: "aw bq1 bq2 bq3 cw dr fl fr ge gr li nb nh ov sx ut ze zh",
};
export const CONSTITUENT_FLAGS = Object.freeze(Object.entries(CONSTITUENT_CODES)
  .flatMap(([country, subs]) => subs.split(" ").map((sub) => tagFlag(country + sub)))
  .map((e) => ({ ...e, file: `${e.name.slice(6)}.svg` })));

// Brazil's 26 states and the Distrito Federal, Twemoji-inspired, by Vincent
// Caetano (https://github.com/vincent-caetano/tweemoji-brazil-state-flags,
// artwork CC-BY 4.0), pinned to one commit. Already 36x36, used as they are.
const BRAZIL_REPO = "vincent-caetano/tweemoji-brazil-state-flags";
const BRAZIL_COMMIT = "7d87a09f529e480e6b8a4aa9af98669f2c2834b9";
const BRAZIL_BASE = `https://cdn.jsdelivr.net/gh/${BRAZIL_REPO}@${BRAZIL_COMMIT}/svg/`;
const BRAZIL_STATES = "ac al am ap ba ce df es go ma mg ms mt pa pb pe pi pr rj rn ro rr rs sc se sp to";
export const BRAZIL_FLAGS = Object.freeze(BRAZIL_STATES.split(" ")
  .map((uf) => ({ ...tagFlag(`br${uf}`), file: `br-${uf}.svg` })));

// Drops <!-- comments --> again and again until none are left: one pass
// over "<!<!-- -->-- x -->" would leave a fresh "<!--" behind.
function withoutComments(text: string): string {
  let out = text;
  let before: string;
  do {
    before = out;
    out = out.replace(/<!--[\s\S]*?-->/g, "");
  } while (out !== before);
  return out;
}

// Those SVGs are 36x26 Sketch exports: centre them in Twemoji's 36x36 box,
// turn their rounded-corner masks into clip paths (nanoemoji can't do masks)
// and drop ids nothing points at (Sketch repeats them, which picosvg rejects).
export function constituentFlagSvg(raw: string): string {
  const body = withoutComments(raw.replace(/<\?xml[^>]*>/, ""))
    .replace(/<title>[\s\S]*?<\/title>/g, "").replace(/<desc>[\s\S]*?<\/desc>/g, "")
    .replace(/<mask\b([^>]*)>/g, (_: string, attrs: string) => `<clipPath${(attrs.match(/\sid="[^"]*"/) || [""])[0]}>`)
    .replace(/<\/mask>/g, "</clipPath>")
    .replace(/\smask="url\(#([^)]+)\)"/g, ' clip-path="url(#$1)"');
  const used = new Set([...body.matchAll(/(?:href="#|url\(#)([^")]+)/g)].map((m) => m[1]));
  const inner = body.replace(/\sid="([^"]*)"/g, (m: string, id: string) => (used.has(id) ? m : ""))
    .replace(/^[\s\S]*?<svg\b[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
    `viewBox="0 0 36 36"><g transform="translate(0 5)">${inner}</g></svg>`;
}

// Downloaded art is untrusted. The fork's redrawn files carry an empty
// <script xmlns=""/> (an editor leftover, no code); drop exactly that, and stop
// the build on anything else that could run or load something.
export function safeSvg(svg: string, label: string): string {
  const out = svg.replace(/<script xmlns=""\/>/g, "");
  if (/<script|<foreignObject|\son[a-z]+\s*=|(?:href|src)\s*=\s*"(?:https?:|javascript:|data:)/i.test(out)) {
    throw new Error(`${label}: unsafe SVG content`);
  }
  return out;
}

// Twemoji's file names keep FE0F only inside ZWJ sequences.
export const twemojiNames = (cps: readonly number[]): string[] => {
  const hex = cps.map((cp) => cp.toString(16));
  const bare = hex.filter((h) => h !== "fe0f").join("-");
  return [...new Set([hex.join("-"), bare])].map((n) => `${n}.svg`);
};

async function buildTwemoji(emoji: readonly EmojiEntry[]): Promise<void> {
  const want: EmojiEntry[] = [...emoji.filter((e) => e.cps[0] === undefined || !isTextDefault(e.cps[0])), ...TWEMOJI_EXTRA_FLAGS];
  const entries: CompiledEntry[] = [];
  const missing: EmojiEntry[] = [];
  for (let i = 0; i < want.length; i += 24) {
    await Promise.all(want.slice(i, i + 24).map(async (e) => {
      for (const file of twemojiNames(e.cps)) {
        const res = await fetch(TWEMOJI_BASE + file);
        if (res.ok) { entries.push({ e, svg: safeSvg(await res.text(), file) }); return; }
      }
      missing.push(e);
    }));
  }
  // Whatever the fork lacks, we draw (twemoji-extra.ts). Adapted drawings
  // start from the fork's own art, fetched the same way.
  const fetchTwemoji = async (name: string): Promise<string> => {
    const res = await fetch(`${TWEMOJI_BASE}${name}.svg`);
    if (!res.ok) throw new Error(`${TWEMOJI_REPO}: ${name}.svg -> HTTP ${res.status}`);
    return safeSvg(await res.text(), `${name}.svg`);
  };
  const drawn: string[] = [];
  for (const e of missing.splice(0)) {
    const extra = TWEMOJI_EXTRAS[e.seq];
    if (!extra) { missing.push(e); continue; }
    const sources = await Promise.all((extra.from ?? []).map(fetchTwemoji));
    entries.push({ e, svg: extra.draw(...sources) });
    drawn.push(e.seq);
  }
  for (const e of CONSTITUENT_FLAGS) {
    const res = await fetch(CONSTITUENT_BASE + e.file);
    if (!res.ok) throw new Error(`${CONSTITUENT_REPO}: ${e.file} -> HTTP ${res.status}`);
    want.push(e);
    entries.push({ e, svg: constituentFlagSvg(safeSvg(await res.text(), e.file)) });
  }
  for (const e of BRAZIL_FLAGS) {
    const res = await fetch(BRAZIL_BASE + e.file);
    if (!res.ok) throw new Error(`${BRAZIL_REPO}: ${e.file} -> HTTP ${res.status}`);
    want.push(e);
    entries.push({ e, svg: safeSvg(await res.text(), e.file) });
  }
  entries.sort((a, b) => want.indexOf(a.e) - want.indexOf(b.e));
  const files = compileSet({
    name: "twemoji",
    entries,
    note: `/* Twemoji (${TWEMOJI_REPO} ${TWEMOJI_VERSION}) for EMOJI_SET=twemoji. Emoji graphics by\n` +
      "   Twitter, Inc and other contributors (https://github.com/jdecked/twemoji), with\n" +
      "   ez-me's fork (https://github.com/ez-me/twemoji-fork), licensed CC-BY 4.0\n" +
      "   (https://creativecommons.org/licenses/by/4.0/). Belgian, German and Dutch region\n" +
      "   flags by Lauren Herda (https://github.com/lrenhrda/twemoji-constituent-flags), ISC.\n" +
      "   Brazilian state flags by Vincent Caetano\n" +
      "   (https://github.com/vincent-caetano/tweemoji-brazil-state-flags), CC-BY 4.0.\n" +
      "   Emoji Twemoji doesn't have yet are drawn by the forum in Twemoji style, some\n" +
      "   adapted from Twemoji art (scripts/emoji/twemoji-extra.ts, same licence).\n" +
      "   Compiled to COLRv0 by `pnpm twemoji:build`. */\n" +
      "/* Shows the footer's Twemoji credit, which stays hidden for the other sets. */\n" +
      "[data-emoji-credit][hidden] { display: inline !important; }",
  });
  console.log(`Twemoji (${TWEMOJI_REPO} ${TWEMOJI_VERSION}): ${entries.length} of ${want.length} emoji ` +
    `(${drawn.length} drawn by us), ${files} font files.` +
    (missing.length ? ` Still missing: ${missing.map((e) => e.seq).join(", ")}` : ""));
}

async function main(): Promise<void> {
  const emoji = readEmojiList();
  await buildTwemoji(emoji);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
