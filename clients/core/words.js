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

// node clients/core/words.js: what the apps say, in every language the forum
// has, into src/words.json. The texts are the website's own (public/locales),
// and app-words.json has what only the apps say; without a translation there
// it's in English. Only what a screen or the core asks for comes along. Rust has no Intl, so
// "5 minutes ago", dates and plural forms come along as small tables too. The
// result is committed, so building an app needs no Node.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { slowTime } from "../../public/js/core/time.js";
import { LOCALES } from "../../public/js/shared/locales.js";

const HERE = import.meta.dirname;
const LOCALE_FILES = join(HERE, "../../public/locales");
export const WORDS_FILE = join(HERE, "src/words.json");
const FORMS = ["zero", "one", "two", "few", "many", "other"];
const DAY_MS = 86_400_000;
const YEAR = 2033;
const [LATE, EARLY] = [28, 5];
// SLOW_MODE_SECONDS in api/thread-gates.js.
const PAUSES = [30, 60, 300, 900];
const count = (length) => Array.from({ length }, (_, index) => index);
const APP_WORDS = JSON.parse(readFileSync(join(HERE, "app-words.json"), "utf8"));
const readTexts = (code) => ({ ...JSON.parse(readFileSync(join(LOCALE_FILES, `${code}.json`), "utf8")), ...APP_WORDS[code] });

/** Every text the screens and the core name, found as "group.name" in their code. */
function usedKeys(english) {
  const files = [[join(HERE, "../screens"), /^[a-z]+\.js$/], [join(HERE, "src"), /\.rs$/], [join(HERE, "../admin/src"), /\.rs$/]]
    .flatMap(([folder, kind]) => readdirSync(folder, { recursive: true }).filter((name) => kind.test(name)).map((name) => join(folder, name)));
  const named = files.flatMap((file) => [...readFileSync(file, "utf8").matchAll(/"([a-z]\w*(?:\.\w+)+)"/gi)].map(([, key]) => key));
  return [...new Set(named)].sort().flatMap((key) => [key, ...FORMS.map((form) => `${key}.${form}`)])
    .filter((key) => key in english || FORMS.some((form) => key.endsWith(`.${form}`) && key.replace(/\w+$/, "other") in english));
}

const only = (texts, keys) => Object.fromEntries(keys.filter((key) => typeof texts[key] === "string").map((key) => [key, texts[key]]));

/** "vor 5 Minuten" for 1 to `last` as one sentence with {n} and which number uses which sentence. */
function sentences(forms, last, write, number) {
  return count(last).map((index) => {
    const form = write(index + 1).replace(number(index + 1), "{n}");
    if (!forms.includes(form)) forms.push(form);
    return forms.indexOf(form).toString(36);
  }).join("");
}

function replaceOnce(text, found, name, about) {
  if (text.split(found).length !== 2) throw new Error(`${about}: "${found}" isn't once in "${text}"`);
  return text.replace(found, name);
}

/** The 28th of each month as a sentence with {d} or {dd}, {y} and, with a time, {t}. */
function months(locale, options, time) {
  const inCalendar = new Intl.DateTimeFormat(`en-u-nu-latn-ca-${options.calendar}`, { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" });
  const days = count(366).map((day) => {
    const at = Date.UTC(YEAR, 0, 1, 15, 47) + day * DAY_MS;
    const parts = Object.fromEntries(inCalendar.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
    return { at, ...parts };
  });
  const format = new Intl.DateTimeFormat(locale, { ...options.look, timeZone: "UTC" });
  const plain = new Intl.NumberFormat(locale, { useGrouping: false });
  const padded = new Intl.NumberFormat(locale, { useGrouping: false, minimumIntegerDigits: 2 });
  return count(12).map((index) => {
    const [late, early] = [LATE, EARLY].map((wanted) => days.find(({ month, day }) => month === index + 1 && day === wanted));
    const twoDigits = format.formatToParts(early.at).find(({ type }) => type === "day").value === padded.format(EARLY);
    const about = `${locale} month ${index + 1}`;
    const withTime = time ? replaceOnce(format.format(late.at), time.format(late.at), "{t}", about) : format.format(late.at);
    return replaceOnce(replaceOnce(withTime, plain.format(late.year), "{y}", about), plain.format(LATE), twoDigits ? "{dd}" : "{d}", about);
  });
}

/** What's left of a ban ("3d 2h 14m"): how each plural form of a unit looks, and how two or three units go together. */
function durations(known, number) {
  const rules = new Intl.PluralRules(known);
  const looks = (unit) => {
    const words = new Intl.NumberFormat(known, { style: "unit", unit, unitDisplay: "narrow", useGrouping: false });
    return FORMS.map((form) => {
      const example = count(200).find((value) => rules.select(value) === form);
      return example === undefined ? "" : words.format(example).replace(number(example), "{n}");
    });
  };
  const lists = new Intl.ListFormat(known, { type: "unit", style: "narrow" });
  return { units: ["day", "hour", "minute"].map(looks), pair: lists.format(["{0}", "{1}"]), three: lists.format(["{0}", "{1}", "{2}"]) };
}

function times(code) {
  // A language Node knows nothing about gets English times, as on a computer that doesn't know it.
  const known = Intl.DateTimeFormat.supportedLocalesOf(code).length ? code : "en";
  const { calendar } = new Intl.DateTimeFormat(known, { dateStyle: "medium" }).resolvedOptions();
  const digits = new Intl.NumberFormat(known, { useGrouping: false });
  const number = (value) => digits.format(value);
  const [ago, until] = ["auto", "always"].map((numeric) => new Intl.RelativeTimeFormat(known, { numeric }));
  const time = new Intl.DateTimeFormat(known, { timeStyle: "short", timeZone: "UTC" });
  const forms = [];
  const table = (last, unit, words, sign) => sentences(forms, last, (value) => words.format(sign * value, unit), number);
  return {
    calendar, digits: count(10).map(number).join(""), now: ago.format(0, "second"), forms,
    ago: { minute: table(59, "minute", ago, -1), hour: table(23, "hour", ago, -1), day: table(6, "day", ago, -1) },
    until: { minute: table(60, "minute", until, 1), hour: table(24, "hour", until, 1), day: table(31, "day", until, 1) },
    left: durations(known, number),
    pauses: Object.fromEntries(PAUSES.map((seconds) => [seconds, slowTime(seconds, known)])),
    date: months(known, { calendar, look: { dateStyle: "medium" } }),
    full: months(known, { calendar, look: { dateStyle: "long", timeStyle: "short" } }, time),
    months: count(12).map((month) => new Date(Date.UTC(YEAR, month, 15)).toLocaleDateString(known, { calendar: "gregory", month: "long", timeZone: "UTC" })),
    hours: count(24).map((hour) => replaceOnce(time.format(Date.UTC(YEAR, 0, 1, hour, 47)), number(47), "{m}", `${known} hour ${hour}`)),
  };
}

// The website uses English plural forms where the computer doesn't know a
// language's own. From 200 on only the last two digits count.
function plurals(code) {
  const own = new Intl.PluralRules(code);
  const rules = own.resolvedOptions().locale.split("-")[0] === code.split("-")[0] ? own : new Intl.PluralRules("en");
  return count(200).map((number) => FORMS.indexOf(rules.select(number))).join("");
}

/** The whole file as text. */
export function madeWords() {
  const english = readTexts("en");
  const keys = usedKeys(english);
  const languages = LOCALES.map(({ code, name, dir }) => {
    const texts = only(readTexts(code), keys);
    const own = code === "en" ? texts : Object.fromEntries(Object.entries(texts).filter(([key, text]) => text !== english[key]));
    return JSON.stringify({ code, name, dir, plurals: plurals(code), times: times(code), texts: own });
  });
  return `[\n${languages.join(",\n")}\n]\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(WORDS_FILE, madeWords());
