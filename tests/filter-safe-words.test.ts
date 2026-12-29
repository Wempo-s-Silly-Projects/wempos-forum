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

// The safe-word list (api/filter-safe-words.ts): innocent words the built-in
// list used to mask by accident now pass, disguised swears still mask, and the
// owner's own entries are never loosened by it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyWordFilter, containsFilteredWord, safeWordKey, splitFilterEntries } from "../api/filter.ts";
import { FILTER_SAFE_WORDS } from "../api/filter-safe-words.ts";
import { BUILTIN_FILTER_WORDS, filterWords } from "../api/filterstore.ts";
import { asEnv } from "./helpers/d1.ts";

const mask = (text: string, owner = "") => applyWordFilter(text, filterWords(asEnv({ FILTERED_WORDS: owner })));
const unchanged = (text: string) => assert.equal(mask(text), text, text);
const masked = (text: string) => assert.ok(mask(text).includes("#"), text);

test("innocent words pass, with punctuation, capitals and compounds", () => {
  for (const text of [
    "horse shirt clock count Nigeria", "The horse's shirt, by the clock: count!", "a Nigeria-based team",
    "Homer watched the shore", "die Zahl ist weniger", "wir schießen Fotos", "saya sukai ini", "puedo pedalar", "你在幹什麼", "他是幹部",
  ]) unchanged(text);
});

test("a sample of the generated set passes through", () => {
  const all = [...FILTER_SAFE_WORDS];
  assert.ok(all.length > 500 && all.length < 3000, String(all.length));
  for (let i = 0; i < all.length; i += 9) unchanged(all[i] ?? "");
});

test("no word on the built-in list is in the safe set", () => {
  for (const entry of splitFilterEntries(BUILTIN_FILTER_WORDS)) {
    if (!entry.startsWith("/")) assert.ok(!FILTER_SAFE_WORDS.has(safeWordKey(entry)), entry);
  }
});

test("disguised swears still mask", () => {
  for (const text of [
    "sh1t", "shiiit", "s.h.i.t", "s h i t", "shxit", "fuxck", "fuuuck", "f u c k", "f.u.c.k", "biiitch",
    "shіt" /* Cyrillic і */, "cοck" /* Greek ο */, "c0unt the sh1t", "Nigeria is fine, n1gger is not",
  ]) masked(text);
});

test("listed swears still mask in every language of the built-in list", () => {
  for (const text of [
    "shit", "mierda", "salope", "scheiße", "kurwa", "пиздец", "pizdec", "піздець", "傻瓜",
    "shits", "sluts", "pornos", "jackass", "twats", "puttana", "cacat", "dupą", "dziwką", "skurwysynów", "äss",
    "幹你", "幹!",
  ]) masked(text);
});

test("the owner's own entries and patterns ignore the safe set", () => {
  assert.equal(mask("a horse", "horse"), "a #####");
  assert.equal(mask("a horse", "/hors/"), "a ####e");
  assert.equal(mask("a shore", "hore"), "a #####");
  assert.equal(mask("horse and badword", "badword"), "horse and #######");
});

test("the name check agrees with masking", () => {
  const words = filterWords(asEnv({}));
  assert.equal(containsFilteredWord("nigeria", words), false);
  assert.equal(containsFilteredWord("fuck", words), true);
  assert.equal(containsFilteredWord("nigeria", filterWords(asEnv({ FILTERED_WORDS: "nigeria" }))), true);
});
