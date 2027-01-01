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

// The safe-word list (api/filter-safe-words.js): innocent words the built-in
// list used to mask by accident now pass, disguised swears still mask, and the
// owner's own entries are never loosened by it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyWordFilter, containsFilteredWord, safeWordKey, splitFilterEntries } from "../api/filter.js";
import { FILTER_SAFE_WORDS } from "../api/filter-safe-words.js";
import { BUILTIN_FILTER_WORDS, filterWords } from "../api/filterstore.js";

const mask = (text, owner = "") => applyWordFilter(text, filterWords({ FILTERED_WORDS: owner }));
const unchanged = (text) => assert.equal(mask(text), text, text);
const masked = (text) => assert.ok(mask(text).includes("#"), text);

test("innocent words pass, with punctuation, capitals and compounds", () => {
  for (const text of [
    "horse shirt clock count Nigeria", "The horse's shirt, by the clock: count!", "parse the grape tints and shift", "a Nigeria-based team",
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

test("the slur listed only as its stem masks in full, spelled out and with q or @ too", () => {
  const forms = splitFilterEntries(BUILTIN_FILTER_WORDS).filter((entry) => entry.includes("gg+a+[hsz]*"));
  assert.equal(forms.length, 1);
  const word = forms[0].match(/[a-z+]+gg\+a(?=\+)/)[0].replaceAll("+", "") + "s";
  for (const text of [word, [...word].join(" "), word.replace("gg", "@@"), word.replace("gg", "qq"), word.replace("gg", " gg ")]) masked(text);
});

test("short everyday words, addresses and @names aren't stitched into swears", () => {
  for (const text of [
    "as so it is, if it is on me", "is it as I do", "no se si tu te vas", "je ne te le do", "mail me at bob@gmail.com", "ask @gg or @qq",
    "meet @ gym q and a", "read the faq, faqs too", "a q q g game", "x y z a b c", "i am on my PC so gg", "5 x 6 = 30 as is",
  ]) unchanged(text);
});

test("scripts and code blocks keep their safe words, tight code too", () => {
  for (const text of [
    [
      "```lua", "local count,shift = 0,6", "local start = os.clock()", "for i=1,#shirts do count+=2 end",
      "while count<26 do", "  count=count+t; shift[count]=shirt.Color", "  if count%2==0 then grape.Size=Vector3.new(2,count,2) end",
      "end", "print(count,os.clock()-start)", "```",
    ].join("\n"),
    "use `count+=2` or `shift(2)`, never `count_2`", "${count}px $count {count:2} [count=2]", "horse=2;parse(6);hover:26",
  ]) unchanged(text);
});

test("a swear next to a safe word still masks, in code too", () => {
  for (const text of ["count+=shit", "shit=count", "horse.f.u.c.k", "```\nlocal fuck=count+2\n```", "Nigeria-fuuuck"]) masked(text);
  assert.equal(mask("count+=shit"), "count+=####");
  assert.equal(mask("count+=2", "count"), "#####+=2");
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
  const words = filterWords({});
  assert.equal(containsFilteredWord("nigeria", words), false);
  assert.equal(containsFilteredWord("fuck", words), true);
  assert.equal(containsFilteredWord("nigeria", filterWords({ FILTERED_WORDS: "nigeria" })), true);
});
