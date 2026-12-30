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

// Times and durations in the reader's language. A date that isn't one becomes "".
import { el } from "./dom.js";
import { currentLocale, currentZone } from "./i18n.js";

const MINUTE = 60_000;
const HOUR_MINUTES = 60;
const DAY_MINUTES = 24 * HOUR_MINUTES;
const WEEK_DAYS = 7;

const valueOf = (when) => new Date(when ?? NaN).getTime();

// Making one of these takes longer than using it, and a page has a lot of dates.
const formatters = new Map();
const MOST_FORMATTERS = 200;
function formatter(Kind, locale, options) {
  const key = `${Kind.name} ${locale} ${JSON.stringify(options)}`;
  if (formatters.size >= MOST_FORMATTERS) formatters.clear();
  if (!formatters.has(key)) formatters.set(key, new Kind(locale, options));
  return formatters.get(key);
}

/** "3d 2h 14m" for what's left of a ban or a timer. Zeroes in front are left out, the minutes never are. */
export function durationText(milliseconds, locale = currentLocale()) {
  const all = Math.max(0, Math.floor(milliseconds / MINUTE) || 0);
  const [days, hours, minutes] = [Math.floor(all / DAY_MINUTES), Math.floor(all / HOUR_MINUTES) % 24, all % HOUR_MINUTES];
  const parts = [[days, "day"], [hours, "hour"], [minutes, "minute"]].slice(days ? 0 : hours ? 1 : 2);
  const pieces = parts.map(([value, unit]) => new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "narrow" }).format(value));
  return new Intl.ListFormat(locale, { type: "unit", style: "narrow" }).format(pieces);
}

/** "5 minutes" or "90 seconds": the wait between two replies in slow mode. */
export function slowTime(seconds, locale = currentLocale()) {
  const inMinutes = seconds >= 60 && seconds % 60 === 0;
  return new Intl.NumberFormat(locale, { style: "unit", unit: inMinutes ? "minute" : "second", unitDisplay: "long" }).format(inMinutes ? seconds / 60 : seconds);
}

/** "2 hours ago" for a week, then the date. */
export function timeAgo(when, { now = Date.now(), locale = currentLocale() } = {}) {
  const then = valueOf(when);
  if (Number.isNaN(then)) return "";
  // A clock that runs behind says "now", never "in 3 minutes".
  const minutes = Math.floor(Math.max(0, now - then) / MINUTE);
  const days = Math.floor(minutes / DAY_MINUTES);
  if (days >= WEEK_DAYS) return formatter(Intl.DateTimeFormat, locale, { dateStyle: "medium", timeZone: currentZone() }).format(then);
  const words = formatter(Intl.RelativeTimeFormat, locale, { numeric: "auto" });
  if (minutes < 1) return words.format(0, "second");
  if (minutes < HOUR_MINUTES) return words.format(-minutes, "minute");
  return minutes < DAY_MINUTES ? words.format(-Math.floor(minutes / HOUR_MINUTES), "hour") : words.format(-days, "day");
}

/** The short one for tight lists ("5m ago", "3w ago"): rounded, and never a date. */
export function shortTimeAgo(when, { now = Date.now(), locale = currentLocale() } = {}) {
  const then = valueOf(when);
  if (Number.isNaN(then)) return "";
  const words = formatter(Intl.RelativeTimeFormat, locale, { numeric: "auto", style: "narrow" });
  const minutes = Math.round(Math.max(0, now - then) / MINUTE);
  if (minutes < 1) return words.format(0, "second");
  if (minutes < HOUR_MINUTES) return words.format(-minutes, "minute");
  const hours = Math.round(minutes / HOUR_MINUTES);
  if (hours < 24) return words.format(-hours, "hour");
  const days = Math.round(hours / 24);
  return days < WEEK_DAYS ? words.format(-days, "day") : words.format(-Math.round(days / WEEK_DAYS), "week");
}

/** The whole date and time. */
export function fullTime(when, locale = currentLocale()) {
  const then = valueOf(when);
  return Number.isNaN(then) ? "" : formatter(Intl.DateTimeFormat, locale, { dateStyle: "long", timeStyle: "short", timeZone: currentZone() }).format(then);
}

/** <time> that says how long ago, with the whole date as its tooltip. text: timeAgo or shortTimeAgo. */
export const timeTag = (when, { class: name, text = timeAgo } = {}) =>
  el("time", { class: name, datetime: when ?? "", title: fullTime(when), text: text(when) });
