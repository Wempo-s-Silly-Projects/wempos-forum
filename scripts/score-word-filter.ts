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

// Scores the built-in word filter before and after the safe-word list, per
// language. Run `node scripts/score-word-filter.ts [freq-dir] [out-dir]`.
// Prints a table and, with out-dir, writes filter-scores.json and .md there.
//
// - Words masked: the share of frequency ranks 50,001-60,000, which the safe
//   list was never built from. The lists come from film subtitles, so this
//   includes real swears. "fuzzy" is the part only a fuzzy pass masks, which
//   is where the accidental masks are.
// - Disguised catch: variants made from each language's own list words.
//   "before" is the old filter, "after" the current one. A language with no
//   list is "not proven".
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { applyWordFilter } from "../api/filter.ts";
import { BUILTIN_EXTRA_WORDS, BUILTIN_FILTER_WORDS } from "../api/filterstore.ts";
import {
  defaultDirectory, frequencyWords, HELD_OUT_END, LANGUAGES, RANKS, UNGUARDED_WORDS,
} from "./build-filter-safe-words.ts";

const require = createRequire(import.meta.url);
// Word list → the frequency list of the same language.
const LISTS: Readonly<Record<string, string>> = {
  en: "en", es: "es", fr: "fr", de: "de", pl: "pl", ru: "ru", ru_lat: "", ua: "uk", ch: "zh_cn",
};
const extra = new Set(BUILTIN_EXTRA_WORDS);
const OLD = UNGUARDED_WORDS.split("\n").filter((entry) => !extra.has(entry)).join("\n");
const OLD_PATTERNS = OLD.split("\n").filter((entry) => entry.startsWith("/")).join("\n");
const NOW = BUILTIN_FILTER_WORDS;

const masks = (text: string, list: string) => applyWordFilter(text, list).includes("#");
const percent = (hits: number, total: number) => (total ? Math.round((hits / total) * 10_000) / 100 : null);

const LEET: Readonly<Record<string, string>> = { a: "4", e: "3", i: "1", o: "0", s: "$" };
const VARIANTS: Readonly<Record<string, (word: string) => string | null>> = {
  plain: (word) => word,
  leet: (word) => /[aeios]/.test(word) ? word.replace(/[aeios]/, (letter) => LEET[letter] ?? letter) : null,
  elongated: (word) => /[aeiouyаеёиоуыэюяіїє]/u.test(word)
    ? word.replace(/[aeiouyаеёиоуыэюяіїє]/u, (letter) => letter.repeat(4)) : null,
  dotted: (word) => [...word].join("."),
  spaced: (word) => [...word].join(" "),
  inserted: (word) => {
    const at = Math.ceil(word.length / 2);
    return word.slice(0, at) + (/[а-яіїє]/u.test(word) ? "ъ" : "x") + word.slice(at);
  },
};

function listWords(list: string): string[] {
  const loaded = require(`bad-words-next/lib/${list}`);
  const words: string[] = (loaded.default ?? loaded).words;
  const cores = words.map((word) => word.toLowerCase().replace(/[*+]/g, "").replace(/_/g, " "))
    .filter((word) => (list === "ch" || word.length >= 3) && !word.includes(" "));
  return [...new Set(cores)];
}

function catchRates(list: string) {
  const words = listWords(list);
  const kinds = list === "ch" ? ["plain", "dotted", "spaced"] : Object.keys(VARIANTS);
  return Object.fromEntries(kinds.map((kind) => {
    const variants = words.map((word) => VARIANTS[kind]?.(word)).filter((word): word is string => !!word);
    return [kind, {
      variants: variants.length,
      before: percent(variants.filter((word) => masks(word, OLD)).length, variants.length),
      after: percent(variants.filter((word) => masks(word, NOW)).length, variants.length),
    }];
  }));
}

async function falseMasks(language: string, directory: string) {
  const held = (await frequencyWords(language, directory)).slice(RANKS, HELD_OUT_END);
  const before = held.filter((word) => masks(word, OLD));
  const after = held.filter((word) => masks(word, NOW));
  const fuzzy = (words: string[]) => words.filter((word) => !masks(word, OLD_PATTERNS)).length;
  return {
    words: held.length,
    maskedBefore: percent(before.length, held.length),
    maskedAfter: percent(after.length, held.length),
    fuzzyBefore: percent(fuzzy(before), held.length),
    fuzzyAfter: percent(fuzzy(after), held.length),
  };
}

// How many of the forum's own English interface strings get changed.
function interfaceLines() {
  const strings: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === "string") strings.push(value);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(JSON.parse(readFileSync(join(import.meta.dirname, "../public/locales/en.json"), "utf8")));
  return {
    lines: strings.length,
    changedBefore: strings.filter((line) => applyWordFilter(line, OLD) !== line).length,
    changedAfter: strings.filter((line) => applyWordFilter(line, NOW) !== line).length,
  };
}

const directory = process.argv[2] ?? defaultDirectory();
const out = process.argv[3];
const falseRates: Record<string, Awaited<ReturnType<typeof falseMasks>>> = {};
for (const language of LANGUAGES) falseRates[language] = await falseMasks(language, directory);
const caught = Object.fromEntries(Object.keys(LISTS).map((list) => [list, catchRates(list)]));
const ui = interfaceLines();

const listed = new Set(Object.values(LISTS));
const kinds = Object.keys(VARIANTS);
const table = [
  "# Word filter scores",
  "",
  "Before -> after. Catch rates are on variants made from the filter's own list words, so they say",
  "nothing about swears the list does not have. Words masked are on frequency ranks 50,001-60,000 and",
  "include real swears; \"fuzzy\" is the accidental-mask share.",
  "",
  `| list | ${kinds.join(" | ")} |`,
  `|---|${kinds.map(() => "---|").join("")}`,
  ...Object.entries(caught).map(([list, rates]) => `| ${list} | ${kinds.map((kind) => {
    const rate = rates[kind];
    return rate?.variants ? `${rate.before}% -> ${rate.after}%` : "n/a";
  }).join(" | ")} |`),
  "",
  "| language | words masked | fuzzy only | swear catch |",
  "|---|---|---|---|",
  ...Object.entries(falseRates).map(([language, rate]) =>
    `| ${language} | ${rate.maskedBefore}% -> ${rate.maskedAfter}% | ${rate.fuzzyBefore}% -> ${rate.fuzzyAfter}% | ` +
    `${listed.has(language) ? "see above" : "not proven"} |`),
  "| ru_lat | not proven (no frequency list) | not proven | see above |",
  "| every other language | not proven | not proven | not proven |",
  "",
  `English interface strings changed: ${ui.changedBefore} -> ${ui.changedAfter} of ${ui.lines}.`,
  "",
].join("\n");
console.log(table);
if (out) {
  writeFileSync(join(out, "filter-scores.json"), JSON.stringify({ heldOutRanks: [RANKS + 1, HELD_OUT_END], falseRates, caught, ui }, null, 2) + "\n");
  writeFileSync(join(out, "filter-scores.md"), table);
}
