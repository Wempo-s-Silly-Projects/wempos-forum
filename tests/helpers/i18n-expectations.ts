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

// What the locale tests may accept beyond "translated, same placeholders":
// - a language that i18n/confidence.json marks "cant-verify" keeps English for
//   text nobody here can vouch for (sign-in, safety, moderation). Every other
//   language still has to be translated.
// - a ".one" form may add {count}: in many languages it also covers 0 or 21.
import { readFileSync } from "node:fs";

const labels = JSON.parse(readFileSync(new URL("../../i18n/confidence.json", import.meta.url), "utf8")) as
  Record<string, { level: string }>;

// Loanwords that are spelled the same as the English.
const SAME_WORD = new Set(["ca online.staff", "fil nav.account", "fil composer.pollLabel"]);

/** True when this language may show this English on purpose. Takes "aa" or "aa.json". */
export const mayKeepEnglish = (locale: string, key = ""): boolean => {
  const code = locale.replace(/\.json$/, "");
  return labels[code]?.level === "cant-verify" || SAME_WORD.has(`${code} ${key}`);
};

const EXTRA_FORM = /\.(?:zero|two|few|many)$/;

/** A bundle's keys without the extra plural forms (.few, .many…) its language needs and English has not got. */
export const withoutExtraPlurals = (keys: readonly string[], englishKeys: readonly string[]): string[] => {
  const english = new Set(englishKeys);
  return keys.filter((key) => english.has(key) || !EXTRA_FORM.test(key) || !english.has(key.replace(EXTRA_FORM, ".other")));
};

/** The English placeholders this string has to carry, plus {count} when a ".one" form adds it. */
export const expectedPlaceholders = (key: string, english: readonly string[], actual: readonly string[]): string[] => {
  const added = actual.find((name) => name === "count" || name === "{count}");
  const extra = key.endsWith(".one") && added !== undefined && !english.includes(added);
  return extra ? [...english, added].sort() : [...english];
};
