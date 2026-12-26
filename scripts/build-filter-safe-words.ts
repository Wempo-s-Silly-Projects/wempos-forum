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

// Builds api/filter-safe-words.ts: real words that the built-in word list
// masks by accident. Run `pnpm filter:safe-words [dir]`; dir caches the word
// frequency lists (downloaded when missing) and must stay outside the repo.
//
// Words come from the top RANKS of hermitdave/FrequencyWords (code MIT,
// content CC-BY-SA-4.0, per its README), built from OpenSubtitles 2018. A
// word goes in the set when
// - the real filter masks it only through a fuzzy pass (scramble, elongation,
//   stitching, skeleton) and it is not in KEEP_MASKED, or
// - a wildcard pattern catches it by accident and it is in PATTERN_COLLISIONS.
// A word that is itself on the built-in list is never safe. Both hand lists
// were reviewed by reading every masked word of the run, so review the diff of
// the generated file after regenerating.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyWordFilter, BUILTIN_LIST_MARKER, safeWordKey, splitFilterEntries } from "../api/filter.ts";
import { BUILTIN_FILTER_WORDS } from "../api/filterstore.ts";

export const RANKS = 50_000;
export const HELD_OUT_END = 60_000;
export const LANGUAGES = ["en", "es", "fr", "de", "pl", "ru", "uk", "zh_cn", "it", "pt", "pt_br", "nl",
  "sv", "da", "no", "fi", "cs", "ro", "hu", "tr", "id", "vi"];

const words = (text: string) => new Set(text.trim().split(/\s+/));

// Variants of listed swears and slurs that only a fuzzy pass catches today.
const KEEP_MASKED = words(`
  anaal anale anali analt analu arsed arses arsle boners bordeel bordell bordelle bordelli bordello
  bordels bordelu bordelul branlettes branleurs butts cacca chuja chuje chuji chuju clito connards
  connasses crapping craps crappy cunth cunts démerde douchebag douchebags emmerde emmerdé fagot
  fotzen fricken goddam gooks japie japos japse jebanym kurvája kurvák kurvára kurvás kurvát kurwą
  merder merdes merdle merdé negern negers negger néger nigar nigga niggrer nipple nipples orgasme
  orgasmi orgasmos orgasms orgasmu orgazmo orgazmu pissa pisse pisses pissing pisst pissy pissé porna
  porni pornoa pornon pornos pornu pornó pornós pornósztár pornót pornô pornôs pricks pusses pusset
  pussys putada putas putita raped raper rapes salauds salopes scheisse sexxy sexys shits shitter
  shitty skanks skanky skurwiela skurwiele skurwieli skurwielu skurwysyna skurwysynu skurwysyny sluts
  slutty spermaa sperman spermát spermă sucka swingers tapettes tittie titties titsy turds vergas
  vibratore vibratori vibrátor whores`);

// Innocent words that a built-in wildcard such as *ni+g+er* swallows whole.
const PATTERN_COLLISIONS = words(`
  nigeria nigeriaanse nigerian nigerianerne nigeriano nigerianos nigerii nigéria nigériai doniger
  einiger einigermaßen enigerlei hanniger peiniger sonniger wahnsinniger weniger zorniger abtrünniger
  abschießen abzuschießen beschießen beschleuniger bogenschießen brandbeschleuniger
  teilchenbeschleuniger erschieße erschießen schießeisen schießen schießerei schießereien wegschießen
  süßkartoffeln sukacita sukai sukair sukakan sukakannya sukan sukant sukanya sukar sukarela
  sukarelawan sukarno sukat débil débiles debilidad debilidade debilidades debilita debilitada
  debilitado debilitan debilitando debilitar debilitating escorta escortat escorte escorted escorteer
  escortera escorteren escortes escortez escorteze escorting escorté escortée escortă penisilin
  penisilliiniä penisola penistone boffin sniger sniggering sniggers siskoja fakkel fakkelen fakkels
  fukkatsu нигерии дебаты дебатов ганнибал ганнибала гарибальди арчибальд ханнигер ошибалась ошибались
  ошибался ошибаться колебался колебаний колебания колебаться муниципалитет муниципалитета небу
  небуття перебить серцебиття сногсшибательно потребителей потребу учебу гребите хребет разгребать
  себастиан себастьян себастьяна себастьяном себастіан себастіане истребители истребитель
  истребительница истребить вышибала порибалити рибалити рибалка рибалки рибалку порахуй рахуй випала
  випали випало кончено кончена кончить кончиться кончится педикюр`);

// The first HELD_OUT_END words of one language, most frequent first. Ranks
// past RANKS are held out: only the scorer reads them.
export async function frequencyWords(language: string, directory: string): Promise<string[]> {
  if (!/^[a-z]{2,3}(?:_[a-z]{2,3})?$/.test(language)) throw new Error(`bad language code: ${language}`);
  const file = join(directory, language + ".txt");
  if (!existsSync(file)) {
    const url = `https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/${language}/${language}_full.txt`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    // Keep only "word count" lines: the cache holds words, never raw page text.
    const lines = (await response.text()).split("\n").slice(0, HELD_OUT_END)
      .filter((line) => /^[\p{L}\p{M}'’-]{1,64} \d+$/u.test(line.trim()));
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    // "wx": fail rather than overwrite a file someone else created meanwhile.
    writeFileSync(file, lines.join("\n") + "\n", { flag: "wx", mode: 0o600 });
  }
  return readFileSync(file, "utf8").split("\n").map((line) => line.split(" ")[0] ?? "").filter(Boolean);
}

// A per-checkout cache (node_modules is git-ignored), not the shared temp dir.
export const defaultDirectory = () => join(import.meta.dirname, "../node_modules/.cache/wempo-freqwords");

// The built-in list with no marker: the filter as it behaves with no safe set.
export const UNGUARDED_WORDS = BUILTIN_FILTER_WORDS.replace(BUILTIN_LIST_MARKER, "");

const entries = splitFilterEntries(UNGUARDED_WORDS);
const patterns = entries.filter((entry) => entry.startsWith("/")).join("\n");
// Every listed word as written, pattern syntax stripped.
const listed = new Set(entries.map((entry) => entry.startsWith("/")
  ? entry.replace(/^\/(\(\?<!\[\\p\{L\}\\p\{N\}\]\))?|(\(\?!\[\\p\{L\}\\p\{N\}\]\))?\/u$/g, "")
    .replace(/\[\\p\{L\}\\p\{N\}\]\*|\+/g, "")
  : entry));
const masks = (word: string, list: string) => applyWordFilter(word, list).includes("#");

export const fuzzyOnly = (word: string) =>
  !listed.has(word) && masks(word, UNGUARDED_WORDS) && !masks(word, patterns);

async function main(directory: string): Promise<void> {
  const safe = new Set([...PATTERN_COLLISIONS].filter((word) => !listed.has(word)));
  const seen = new Set<string>();
  for (const language of LANGUAGES) {
    for (const raw of (await frequencyWords(language, directory)).slice(0, RANKS)) {
      const word = safeWordKey(raw);
      // Hyphenated words are looked up part by part, and digits are leet.
      if (seen.has(word) || !/^[\p{L}\p{M}'’]{3,}$/u.test(word)) continue;
      seen.add(word);
      if (!KEEP_MASKED.has(word) && fuzzyOnly(word)) safe.add(word);
    }
  }
  const sorted = [...safe].sort();
  const lines = [];
  for (let i = 0; i < sorted.length; i += 8) lines.push("  " + sorted.slice(i, i + 8).join(" "));
  const header = readFileSync(join(import.meta.dirname, "../src/client/api.ts"), "utf8").split("\n").slice(0, 19).join("\n");
  writeFileSync(join(import.meta.dirname, "../api/filter-safe-words.ts"), `${header}

// GENERATED by scripts/build-filter-safe-words.ts (pnpm filter:safe-words).
// Do not edit by hand. Real words the built-in word filter would mask by
// accident. Selected from hermitdave/FrequencyWords word lists
// (https://github.com/hermitdave/FrequencyWords, content CC-BY-SA-4.0).
export const FILTER_SAFE_WORDS: ReadonlySet<string> = new Set(\`
${lines.join("\n")}
\`.trim().split(/\\s+/));
`);
  console.log(`${sorted.length} safe words`);
}

if (import.meta.main) await main(process.argv[2] ?? defaultDirectory());
