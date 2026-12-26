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

// `pnpm i18n:check`: the translation checker and the stale gate.
//
// Every locale string is checked against en.json for things a machine can
// prove: the key set, {placeholders}, HTML tags, plural forms, script, length,
// brand names, glossary terms, bidi controls and whitespace. On top of that,
// i18n/sources/<code>.json records, for every key, a short hash of the
// English the translation was made from. When the English changes, the hash
// stops matching and the string is STALE until someone re-translates it and
// runs `pnpm i18n:check --accept <code> <key...>`, or resets it to the
// current English with `pnpm i18n:check --reset <key...>` (honest English
// beats an outdated meaning).
//
//   pnpm i18n:check                     summary table, exit 1 on any error
//   pnpm i18n:check --json <file>       full result as JSON
//   pnpm i18n:check --locale fr         list every issue for one locale
//   pnpm i18n:check --accept fr a.b c.d record that fr's a.b, c.d match today's English
//   pnpm i18n:check --accept-all fr     same, for every key of fr
//   pnpm i18n:check --reset a.b         set a.b to the English text in every locale
//   pnpm i18n:check --sync-new          give new keys (no ledger entry) a ledger entry
//
// WEMPO_LOCALES_DIR / WEMPO_I18N_DIR point the checker at copies (the
// planted-error test uses that). WEMPO_I18N_BT_DIR adds the optional
// translate-back scores (TSV per locale, see docs/translating.md).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_LOCALE = "en";
// sr-Latn is generated from sr by transliteration, so it inherits sr's
// ledger and is checked for script only.
const DERIVED: Record<string, string> = { "sr-Latn": "sr" };

export type Severity = "error" | "warn";
export type Tier = 1 | 2;
export interface Issue { locale: string; key: string; check: string; severity: Severity; tier: Tier; detail: string }
type Table = Record<string, string>;
export interface Paths { localesDir: string; i18nDir: string; btDir?: string | undefined }

export function defaultPaths(): Paths {
  return {
    localesDir: process.env.WEMPO_LOCALES_DIR ? resolve(process.env.WEMPO_LOCALES_DIR) : join(ROOT, "public", "locales"),
    i18nDir: process.env.WEMPO_I18N_DIR ? resolve(process.env.WEMPO_I18N_DIR) : join(ROOT, "i18n"),
    btDir: process.env.WEMPO_I18N_BT_DIR ? resolve(process.env.WEMPO_I18N_BT_DIR) : undefined,
  };
}

// Strings people must read right to stay safe: security, sign-in, safety
// and moderation. They are checked and repaired first.
const TIER1_PREFIXES = [
  "security.", "auth.", "twofa.", "account.", "recoveryEmail.", "safety.", "signupSafety.",
  "banned.", "modnotice.", "takeItDown.", "dsaReports.", "reports.", "appeals.", "blocks.",
  "consent.", "kids.", "age.", "policy.", "apiKeys.", "accountsV2.", "turnstile.", "errors.",
  "threadLock.", "flagHide.", "data.", "hideProfile.", "screenedUrls.",
];
export const tierOf = (key: string): Tier => (TIER1_PREFIXES.some((prefix) => key.startsWith(prefix)) ? 1 : 2);

export const sourceHash = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 10);

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;

export function localeCodes(paths: Paths): string[] {
  return readdirSync(paths.localesDir).filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -5)).sort();
}

const placeholderList = (text: string): string[] => (text.match(/\{[^{}\s]*\}/g) ?? []).sort();
const tagList = (text: string): string[] => (text.match(/<\/?[a-z][a-z0-9]*\b[^>]*>/gi) ?? []).map((tag) => tag.replace(/\s.*?(\/?)>$/s, "$1>").toLowerCase()).sort();
const brokenBraces = (text: string): boolean => /[{}]/.test(text.replace(/\{[^{}\s]*\}/g, ""));
const sameList = (a: string[], b: string[]): boolean => a.length === b.length && a.every((item, index) => item === b[index]);

const BRANDS = ["Wempo's Forum", "Wempo Accounts", "WemposClaude", "WempoGPT", "Wempo Chat", "Anubis", "YouTube", "GIF", "Markdown", "Discord"];

// Names an admin types into a setting exactly as written. A translation may
// explain them, but the names themselves have to stay.
const LITERALS = new Map([["siteSettings.desc.topMenu", ["latest", "new", "bookmarks", "posted"]]]);

// Scripts are told apart by Unicode property; the dominant one per locale is
// measured from the file itself, so no table has to be kept in step.
const SCRIPTS = ["Latin", "Cyrillic", "Arabic", "Hebrew", "Thaana", "Devanagari", "Bengali", "Tamil", "Tibetan",
  "Thai", "Myanmar", "Ethiopic", "Canadian_Aboriginal", "Han", "Hiragana", "Katakana", "Hangul", "Armenian", "Greek", "Georgian"] as const;
const SCRIPT_RES = SCRIPTS.map((name) => [name, new RegExp(`\\p{Script=${name}}`, "u")] as const);
// Japanese mixes Han and kana; Korean may carry Han; Chinese uses only Han.
const SCRIPT_FAMILY: Record<string, string> = { Hiragana: "Japanese", Katakana: "Japanese" };

// A character has one script, so each one is looked up once.
const scriptOf = new Map<string, string>();
function scriptOfCharacter(character: string): string {
  let name = scriptOf.get(character);
  if (name === undefined) scriptOf.set(character, name = SCRIPT_RES.find(([, re]) => re.test(character))?.[0] ?? "");
  return name;
}

function scriptCounts(text: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const character of text) {
    const name = scriptOfCharacter(character);
    found.set(name, (found.get(name) ?? 0) + 1);
  }
  const counts = new Map<string, number>();
  for (const name of SCRIPTS) {
    const letters = found.get(name) ?? 0;
    const family = SCRIPT_FAMILY[name] ?? name;
    if (letters) counts.set(family, (counts.get(family) ?? 0) + letters);
  }
  return counts;
}

function dominantScripts(table: Table): Set<string> {
  const total = scriptCounts(Object.values(table).join(" "));
  const sorted = [...total.entries()].sort((a, b) => b[1] - a[1]);
  const top = sorted[0];
  if (!top) return new Set(["Latin"]);
  const keep = new Set([top[0]]);
  // A second script that is a real part of the writing system (kanji in
  // Japanese, Han in Korean) shows up in a large share of the text.
  for (const [name, count] of sorted.slice(1)) if (name !== "Latin" && count > top[1] * 0.15) keep.add(name);
  if (keep.has("Japanese")) keep.add("Han");
  return keep;
}

// Letters outside the locale's scripts, after removing what was copied from
// the English (brand names, code, {placeholders}), are a wrong-script flag.
function foreignScript(value: string, english: string, scripts: Set<string>): { detail: string; latin: boolean } | null {
  let rest = value.replace(/\{[^{}]*\}/g, " ").replace(/<[^>]+>/g, " ").replace(/https?:\/\/\S+/g, " ");
  for (const word of english.match(/[\p{L}\p{N}][\p{L}\p{N}'.-]*/gu) ?? []) rest = rest.split(word).join(" ");
  for (const brand of BRANDS) rest = rest.split(brand).join(" ");
  const counts = scriptCounts(rest);
  const letters = [...counts.values()].reduce((sum, count) => sum + count, 0);
  for (const [name, count] of counts) {
    if (scripts.has(name)) continue;
    // Latin words (tech terms) inside a non-Latin locale are common and
    // legitimate unless they make up most of the string.
    if (name === "Latin" && !scripts.has("Latin") && count < letters * 0.6) continue;
    if (count >= 2) return { detail: `${count} ${name} letters`, latin: name === "Latin" };
  }
  return null;
}

// CLDR plural categories: which ones a locale has, and whether "one" covers
// numbers other than 1 (then .one must carry {count}).
function pluralFacts(code: string): { categories: Set<string>; oneIsNotJustOne: boolean } {
  const language = code.split("-")[0] ?? code;
  let rules: Intl.PluralRules;
  try {
    rules = new Intl.PluralRules(code);
    if ((rules.resolvedOptions().locale.split("-")[0] ?? "") !== language) rules = new Intl.PluralRules("en");
  } catch {
    rules = new Intl.PluralRules("en");
  }
  const categories = new Set<string>(rules.resolvedOptions().pluralCategories);
  const oneIsNotJustOne = [0, 21, 31, 101].some((n) => rules.select(n) === "one");
  return { categories, oneIsNotJustOne };
}

interface Glossary { address?: string; terms?: Record<string, { use?: string[]; avoid?: string[] }> }

function loadGlossary(paths: Paths, code: string): Glossary | null {
  const file = join(paths.i18nDir, "glossary", `${code}.json`);
  return existsSync(file) ? readJson<Glossary>(file) : null;
}

export interface BtRow { chrf: number; labse: number; engine: string }
function loadBt(paths: Paths, code: string): Map<string, BtRow> {
  const rows = new Map<string, BtRow>();
  if (!paths.btDir) return rows;
  const file = join(paths.btDir, `${code}.tsv`);
  if (!existsSync(file)) return rows;
  for (const line of readFileSync(file, "utf8").split("\n").slice(1)) {
    const [key, chrf, labse, engine] = line.split("\t");
    if (key) rows.set(key, { chrf: Number(chrf), labse: Number(labse), engine: engine ?? "" });
  }
  return rows;
}

// Translate-back thresholds: both signals must be low before a string is
// flagged, because each alone misreads short UI strings.
const BT_CHRF_LOW = 25;
const BT_LABSE_LOW = 0.55;
const LENGTH_RATIO_HIGH = 3.2;
const LENGTH_RATIO_LOW = 0.25;
const LENGTH_MIN_CHARS = 12;
const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface LocaleResult { locale: string; keys: number; issues: Issue[]; stale: number; untranslated: number }

interface Ctx { code: string; en: Table; table: Table; add: (key: string, check: string, severity: Severity, detail: string) => void }

function checkKeySet({ en, table, add }: Ctx, categories: Set<string>): void {
  for (const key of Object.keys(en)) if (!(key in table)) add(key, "missing-key", "error", "key is missing");
  for (const key of Object.keys(table)) {
    if (key in en) continue;
    const base = key.replace(/\.(zero|two|few|many)$/, "");
    const allowed = base !== key && `${base}.other` in en && categories.has(key.slice(base.length + 1));
    if (!allowed) add(key, "extra-key", "error", "key is not in en.json (or a plural form this language doesn't have)");
  }
}

function checkShape({ en, add }: Ctx, key: string, value: string, english: string): void {
  // tn() always passes {count}, so a .one form may show it even where the
  // English .one doesn't ("1 image" in English, "{count} image" in French,
  // whose "one" also covers 0).
  const englishPlaceholders = placeholderList(english);
  const countAllowed = key.endsWith(".one") && !englishPlaceholders.includes("{count}")
    && (en[`${key.slice(0, -4)}.other`] ?? "").includes("{count}") && value.includes("{count}");
  const expected = countAllowed ? [...englishPlaceholders, "{count}"].sort() : englishPlaceholders;
  if (!sameList(placeholderList(value), expected)) {
    add(key, "placeholder", "error", `has ${placeholderList(value).join(" ") || "none"}, English has ${englishPlaceholders.join(" ") || "none"}`);
  } else if (brokenBraces(value) && !brokenBraces(english)) {
    add(key, "placeholder", "error", "stray { or } (a broken placeholder)");
  }
  if (!sameList(tagList(value), tagList(english))) add(key, "html-tag", "error", `tags ${tagList(value).join("") || "none"} vs English ${tagList(english).join("") || "none"}`);
  // LRM/RLM marks are fine; embeddings and overrides can flip the rest of
  // the line if left open, and the translator isolates values itself.
  if (/[\u202A-\u202E]/.test(value)) add(key, "bidi-control", "error", "bidi embedding/override control (use plain text; values are isolated automatically)");
  if (/^\s|\s$/.test(value) !== /^\s|\s$/.test(english)) add(key, "whitespace", "warn", "leading/trailing space differs from English");
  for (const brand of BRANDS) {
    if (english.includes(brand) && !value.includes(brand)) add(key, "brand", "warn", `"${brand}" should stay as is`);
  }
  for (const word of LITERALS.get(key) ?? []) {
    if (!value.split(/[^\w]+/).includes(word)) add(key, "literal", "error", `"${word}" is typed into the setting, so it has to stay as is`);
  }
}

// The same few hundred terms are looked for in every string.
const termPatterns = new Map<string, RegExp>();
function termPattern(term: string): RegExp {
  let pattern = termPatterns.get(term);
  if (pattern === undefined) termPatterns.set(term, pattern = new RegExp(`\\b${escapeRe(term)}`, "i"));
  return pattern;
}

function checkGlossary({ code, add }: Ctx, glossary: Glossary | null, key: string, value: string, english: string): void {
  if (!glossary?.terms) return;
  // Setting names like PASSWORD_PEPPER aren't words of either language.
  const lower = value.replace(/\b[A-Z]+(?:_[A-Z]+)+\b/g, "").toLocaleLowerCase(code);
  for (const [term, rule] of Object.entries(glossary.terms)) {
    if (!termPattern(term).test(english)) continue;
    const bad = rule.avoid?.find((word) => lower.includes(word.toLocaleLowerCase(code)));
    if (bad) add(key, "glossary", tierOf(key) === 1 ? "error" : "warn", `"${term}" written as "${bad}"; glossary says ${rule.use?.join(" / ") ?? "something else"}`);
  }
}

function checkPlurals({ code, en, table, add }: Ctx, facts: { categories: Set<string>; oneIsNotJustOne: boolean }): void {
  if (DERIVED[code]) return;
  for (const key of Object.keys(en).filter((item) => item.endsWith(".one"))) {
    const base = key.slice(0, -4);
    const one = table[key];
    const other = table[`${base}.other`];
    if (typeof one !== "string" || typeof other !== "string") continue;
    const englishOther = en[`${base}.other`] ?? "";
    if (facts.oneIsNotJustOne && englishOther.includes("{count}") && !one.includes("{count}")) {
      add(key, "plural", "error", "this language also uses the 'one' form for numbers other than 1 (like 0 or 21), so it needs {count}");
    }
    // Many languages keep the noun the same after a number (Swedish "svar",
    // Turkish "konu"), so this is a pointer, not an error.
    if (facts.categories.has("one") && one === other && en[key] !== englishOther) {
      add(`${base}.other`, "plural", "warn", ".other is the same text as .one");
    }
    for (const form of ["zero", "two", "few", "many"]) {
      const extra = table[`${base}.${form}`];
      if (typeof extra === "string" && !sameList(placeholderList(extra), placeholderList(englishOther))) {
        add(`${base}.${form}`, "placeholder", "error", `plural form has ${placeholderList(extra).join(" ") || "none"}, English .other has ${placeholderList(englishOther).join(" ") || "none"}`);
      }
    }
  }
}

export function checkLocale(code: string, en: Table, paths: Paths): LocaleResult {
  const table = readJson<Table>(join(paths.localesDir, `${code}.json`));
  const issues: Issue[] = [];
  const add = (key: string, check: string, severity: Severity, detail: string): void => {
    issues.push({ locale: code, key, check, severity, tier: tierOf(key), detail });
  };
  const ctx: Ctx = { code, en, table, add };
  const ledgerFile = join(paths.i18nDir, "sources", `${DERIVED[code] ?? code}.json`);
  const ledger: Table = existsSync(ledgerFile) ? readJson<Table>(ledgerFile) : {};
  const scripts = dominantScripts(table);
  const facts = pluralFacts(code);
  const glossary = loadGlossary(paths, code);
  const bt = loadBt(paths, code);
  let stale = 0;
  let untranslated = 0;
  checkKeySet(ctx, facts.categories);
  for (const [key, english] of Object.entries(en)) {
    const value = table[key];
    if (typeof value !== "string") continue;
    if (!value.trim()) { add(key, "empty", "error", "empty string"); continue; }
    if (value === english) untranslated += 1;
    checkShape(ctx, key, value, english);
    if (DERIVED[code]) continue; // sr-Latn: shape only, the rest is checked on sr
    const wrong = value !== english ? foreignScript(value, english, scripts) : null;
    // Untranslated-looking Latin in a non-Latin locale is a warning (often a
    // tech term); letters from a third script are an error.
    if (wrong) add(key, "script", wrong.latin ? "warn" : "error", wrong.detail);
    const ratio = value.length / Math.max(english.length, 1);
    if (english.length >= LENGTH_MIN_CHARS && value !== english && (ratio > LENGTH_RATIO_HIGH || ratio < LENGTH_RATIO_LOW)) {
      add(key, "length", "warn", `${value.length} chars vs English ${english.length} (x${ratio.toFixed(1)})`);
    }
    const recorded = ledger[key];
    if (!recorded) add(key, "unrecorded", "error", "no ledger entry: run pnpm i18n:check --sync-new");
    else if (recorded !== sourceHash(english)) { stale += 1; add(key, "stale", "error", "English changed after this was translated"); }
    checkGlossary(ctx, glossary, key, value, english);
    const score = bt.get(key);
    if (score && value !== english && score.chrf < BT_CHRF_LOW && score.labse < BT_LABSE_LOW) {
      add(key, "back-translation", "warn", `translate-back chrF ${score.chrf.toFixed(0)}, LaBSE ${score.labse.toFixed(2)} (${score.engine})`);
    }
  }
  checkPlurals(ctx, facts);
  return { locale: code, keys: Object.keys(en).length, issues, stale, untranslated };
}

export function checkAll(paths: Paths = defaultPaths()): LocaleResult[] {
  const en = readJson<Table>(join(paths.localesDir, `${SOURCE_LOCALE}.json`));
  return localeCodes(paths).filter((code) => code !== SOURCE_LOCALE).map((code) => checkLocale(code, en, paths));
}

// ---- ledger writes ---------------------------------------------------------

const ledgerPath = (paths: Paths, code: string): string => join(paths.i18nDir, "sources", `${code}.json`);
const readLedger = (paths: Paths, code: string): Table => (existsSync(ledgerPath(paths, code)) ? readJson<Table>(ledgerPath(paths, code)) : {});
function writeLedger(paths: Paths, code: string, en: Table, ledger: Table): void {
  const ordered = Object.fromEntries(Object.keys(en).map((key) => [key, ledger[key] ?? ""]));
  writeFileSync(ledgerPath(paths, code), JSON.stringify(ordered, null, 2) + "\n");
}

export function accept(paths: Paths, code: string, keys: string[]): number {
  const en = readJson<Table>(join(paths.localesDir, `${SOURCE_LOCALE}.json`));
  const ledger = readLedger(paths, code);
  let changed = 0;
  for (const key of keys) {
    const english = en[key];
    if (english === undefined) throw new Error(`unknown key ${key}`);
    if (ledger[key] !== sourceHash(english)) { ledger[key] = sourceHash(english); changed += 1; }
  }
  writeLedger(paths, code, en, ledger);
  return changed;
}

export function resetToEnglish(paths: Paths, keys: string[]): void {
  const en = readJson<Table>(join(paths.localesDir, `${SOURCE_LOCALE}.json`));
  for (const key of keys) if (en[key] === undefined) throw new Error(`unknown key ${key}`);
  for (const code of localeCodes(paths).filter((item) => item !== SOURCE_LOCALE)) {
    const localeFile = join(paths.localesDir, `${code}.json`);
    const table = readJson<Table>(localeFile);
    for (const key of keys) table[key] = en[key] as string;
    writeFileSync(localeFile, JSON.stringify(table, null, 2) + "\n");
    if (DERIVED[code]) continue;
    const ledger = readLedger(paths, code);
    for (const key of keys) ledger[key] = sourceHash(en[key] as string);
    writeLedger(paths, code, en, ledger);
  }
}

export function syncNew(paths: Paths): void {
  const en = readJson<Table>(join(paths.localesDir, `${SOURCE_LOCALE}.json`));
  for (const code of localeCodes(paths).filter((item) => item !== SOURCE_LOCALE && !DERIVED[item])) {
    const ledger = readLedger(paths, code);
    for (const [key, english] of Object.entries(en)) if (!ledger[key]) ledger[key] = sourceHash(english);
    writeLedger(paths, code, en, ledger);
  }
}

function printSummary(results: LocaleResult[]): void {
  console.log("locale\terrors\twarns\tstale\tuntranslated\terror-rate");
  for (const result of results) {
    const errors = result.issues.filter((issue) => issue.severity === "error").length;
    const rate = (100 * errors / result.keys).toFixed(1);
    console.log(`${result.locale}\t${errors}\t${result.issues.length - errors}\t${result.stale}\t${result.untranslated}\t${rate}%`);
  }
}

function main(argv: string[]): number {
  const paths = defaultPaths();
  const [flag, first] = argv;
  if (flag === "--accept" || flag === "--accept-all") {
    if (!first || DERIVED[first]) throw new Error("give a locale code (sr-Latn follows sr)");
    const keys = flag === "--accept" ? argv.slice(2) : Object.keys(readJson<Table>(join(paths.localesDir, `${SOURCE_LOCALE}.json`)));
    console.log(`${first}: ${accept(paths, first, keys)} ledger entries updated`);
    return 0;
  }
  if (flag === "--reset") { resetToEnglish(paths, argv.slice(1)); console.log("reset done"); return 0; }
  if (flag === "--sync-new") { syncNew(paths); return 0; }
  const results = checkAll(paths);
  const jsonAt = argv.indexOf("--json");
  const jsonFile = jsonAt >= 0 ? argv[jsonAt + 1] : undefined;
  if (jsonFile) writeFileSync(jsonFile, JSON.stringify(results));
  const localeAt = argv.indexOf("--locale");
  if (localeAt >= 0) {
    const result = results.find((item) => item.locale === argv[localeAt + 1]);
    for (const issue of result?.issues ?? []) console.log(`${issue.severity}\tT${issue.tier}\t${issue.check}\t${issue.key}\t${issue.detail}`);
  } else {
    printSummary(results);
  }
  return results.some((result) => result.issues.some((issue) => issue.severity === "error")) ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
