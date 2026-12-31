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

// Finds a date in a short text, in the languages old forums speak. It only
// says where the date is and whether it has a time of day: dates.js reads it.

// The first letters of the months; enough to tell "3 March 2009" from "3 cats 2009".
const MONTH = "(?:jan|feb|mar|apr|m[aeä]y|mai|maj|jun|jul|aug|sep|o[ck]t|nov|de[cz]|"
  + "ene|abr|ago|set|dic|dez|out|gen|mag|giu|lug|ott|janv|f[ée]v|avr|juin|juil|ao[ûu]|d[ée]c|m[äa]r|mrt|mei|okt|"
  + "tam|hel|maa|huh|tou|kes|hei|elo|syy|lok|jou|sty|lut|kwi|cze|lip|sie|wrz|pa[źz]|lis|gru|led|[úu]no|b[řr]e|dub|kv[ěe]|[čc]er|srp|z[áa][řr]|[řr][íi]j|pro|"
  + "oca|[şs]ub|nis|haz|tem|a[ğg]u|eyl|eki|kas|ara|янв|фев|мар|апр|ма[йяр]|июн|июл|авг|сен|окт|ноя|дек|січ|лют|бер|кві|тра|чер|лип|сер|вер|жов|лис|гру)";
const TODAY = "(?:today|yesterday|heute|gestern|vorgestern|aujourd[’']hui|hier|hoy|ayer|oggi|ieri|hoje|ontem|vandaag|gisteren|idag|i dag|ig[åa]r|i g[åa]r|t[äa]n[äa][äa]n|eilen|dzisiaj|dzi[śs]|wczoraj|dnes|v[čc]era|ma|tegnap|bug[üu]n|d[üu]n|сегодня|вчера|сьогодні|вчора|σήμερα|χθες|今天|昨天|今日|昨日|"
  + "monday|tuesday|wednesday|thursday|friday|saturday|sunday)";
const TIME = "\\d{1,2}(?:[:h]|\\.(?=\\d\\d(?!\\d|[./-]\\d)))\\d{2}(?::\\d{2})?(?:\\s?[ap]\\.?m\\b\\.?)?";
const DAY = [
  "\\d{4}\\s?年\\s?\\d{1,2}\\s?月\\s?\\d{1,2}\\s?日",
  ...["-", "\\.", "/"].map((mark) => `(?<![\\d.])(?:\\d{4}${mark}\\d{1,2}${mark}\\d{1,2}|\\d{1,2}${mark}\\s?\\d{1,2}${mark}\\s?(?:\\d{4}|\\d{2}))(?!\\d)`),
  `(?<!\\d)\\d{1,2}(?:st|nd|rd|th|er|\\.|º)?[\\s-]{1,3}(?:de |of )?${MONTH}\\p{L}{0,9}\\.?,?[\\s-]{1,3}(?:de )?['’]?(?:\\d{4}|\\d{2})(?!\\d|:)`,
  `(?<!\\p{L})${MONTH}\\p{L}{0,9}\\.?[\\s-]{1,3}\\d{1,2}(?:st|nd|rd|th)?,?[\\s-]{1,3}(?:\\d{4}|'\\d{2})(?!\\d)`,
  `(?<!\\p{L})${TODAY}(?!\\p{L})`,
].join("|");
const JOIN = "(?:\\s*[,;•·|@–-]?\\s*(?:at|um|à|às|a las|alle|ore|om|kl\\.?|о|в|o|klo|klokken)?\\s*)";

const DAY_TIME = new RegExp(`(?:${DAY})${JOIN}(${TIME})`, "iu");
const TIME_DAY = new RegExp(`(${TIME})(?:\\s*[,;•·|–-]?\\s*(?:on|am|le|el|il|op|den)?\\s*(?:\\p{L}{2,10}[.,]{0,2}\\s+)?)(?:${DAY})`, "iu");
/** "Wed Apr  5 02:28:07 2006" */
const UNIX = new RegExp(`(?<!\\p{L})${MONTH}\\p{L}{0,6}\\s{1,2}\\d{1,2}\\s${TIME}(?:\\s[A-Z]{3,5})?\\s\\d{4}`, "iu");
/** "5 Mar, 10:41 PM": this year's. */
const SHORT = new RegExp(`(?<!\\d)(?:\\d{1,2}(?:st|nd|rd|th|\\.)?\\s${MONTH}\\p{L}{0,9}\\.?|${MONTH}\\p{L}{0,9}\\.?\\s\\d{1,2}(?:st|nd|rd|th)?)${JOIN}(${TIME})`, "iu");
const ONLY_DAY = new RegExp(DAY, "iu");
const CLOCK = /\d[:.h]\d\d/;
const SAYS_DAY = new RegExp(`\\d[-./]\\s?\\d|\\d{4}|['’]\\d\\d|(?<!\\p{L})${TODAY}(?!\\p{L})`, "iu");

/** A cheap first look: could there be a date in it? */
export const maybeDate = (text) => CLOCK.test(text) || SAYS_DAY.test(text);

/** { text, time: has it a time of day? } or null. */
export function findDate(text) {
  if (text.length > 400 || !/[\d\p{L}]/u.test(text)) return null;
  const forms = [[UNIX, true], [DAY_TIME, true], [TIME_DAY, true], [SHORT, true], [ONLY_DAY, false]];
  for (const [form, time] of CLOCK.test(text) ? forms : forms.slice(-1)) {
    const m = form.exec(text);
    if (!m) continue;
    // "ma" and "may" are words too: a day alone needs a digit or a clear word.
    if (!time && !/\d/.test(m[0]) && text.trim().length > m[0].length + 12) continue;
    return { text: m[0].replace(/\s+/g, " ").trim(), time };
  }
  return null;
}
