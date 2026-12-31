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

// The forum in your own language. The texts are the website's
// (/locales/<code>.json), so only what the website says too is translated.
// Everything else, like the names of the commands, is in English.
import { LOCALES } from "./locales.js";
import { cleanText } from "./text.js";

const BY_CODE = new Map(LOCALES.map((locale) => [locale.code.toLowerCase(), locale]));
// Computers that know a language by another code.
const OTHER_CODES = new Map([["iw", "he"], ["in", "id"], ["no", "nb"], ["nn", "nb"], ["tl", "fil"]]);
const TRADITIONAL_CHINESE = ["hant", "tw", "hk", "mo"];
// Plural forms English doesn't have, so there's no English text to fall back to.
const OWN_PLURALS = ["zero", "two", "few", "many"];
/** The texts this program uses; the rest of the file isn't kept. */
const USED = /^(?:errors|counts|glance|render|boards|intro|newcomer|capsGuard|api|autoTranslate|app\.betaBanner|profile|tutorial|solved|catchUp|boardHint|welcome|account\.sessions\w+|feed\.(?:introTitle|view\w+|myPosts|suggestionRank)|nav\.savedPosts|polls\.total)\b/;

/** Our language for a tag like "pt-BR" or "pt_BR.UTF-8", or null. */
export function matchLocale(tag) {
  const lower = String(tag ?? "").trim().toLowerCase().replace(/[.@].*$/, "").replaceAll("_", "-");
  const exact = BY_CODE.get(lower);
  if (exact) return exact.code;
  const [language, ...rest] = lower.split("-");
  if (language === "zh") return rest.some((part) => TRADITIONAL_CHINESE.includes(part)) ? "zh-Hant" : "zh-Hans";
  if (language === "sr") return rest.includes("latn") ? "sr-Latn" : "sr";
  return BY_CODE.get(OTHER_CODES.get(language) ?? language)?.code ?? null;
}

/** The language you picked, or else your computer's. */
export const pickLocale = (picked, env = process.env) => picked ?? matchLocale(env.LC_ALL || env.LC_MESSAGES || env.LANG) ?? "en";

export const usedTexts = (all) => Object.fromEntries(Object.entries(all && typeof all === "object" ? all : {}).filter(([key, text]) => USED.test(key) && typeof text === "string"));

/** The texts and what goes in them come from the forum, so neither may give the terminal orders. */
const fill = (text, vars) => cleanText(text.replace(/\{(\w+)\}/g, (whole, name) => (Object.hasOwn(vars, name) ? String(vars[name]) : whole)));

/** say(key, english, vars) and many(key, count, english): the text in this language, or the English one given. */
export function makeWords(code = "en", texts = {}) {
  const rules = new Intl.PluralRules(code);
  const time = new Intl.RelativeTimeFormat(code, { numeric: "auto" });
  return {
    code,
    isEnglish: code === "en",
    say: (key, english, vars = {}) => fill(texts[key] ?? english, vars),
    many(key, count, english, vars = {}) {
      const form = rules.select(Number(count));
      const text = OWN_PLURALS.includes(form) || form === "one" ? texts[`${key}.${form}`] : undefined;
      return fill(text ?? texts[`${key}.other`] ?? english, { count, ...vars });
    },
    /** `amount` is below zero for the past, `unit` like "hour". */
    time: (amount, unit) => time.format(amount, unit),
  };
}
