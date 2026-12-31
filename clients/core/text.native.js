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

// The core's Rust copy of the forum's markdown against the website's own, on
// texts written to be difficult and a few thousand made at random.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { checklistMarks, nicer, readDate, splitDetails, takeFootnotes, tick, tokenPattern } from "../../public/js/text/markup.js";
import { maskSpoilers, maskedExcerpt, parseBlocks, tokenizeInline } from "../../public/js/shared/markdown-core.js";

const HARD = [
  "", " ", "plain", "**bold** and *italic* and ~~gone~~ and `code`", "||a spoiler|| and ||not one", "****", "** **", "* a *b* c*",
  "[label](https://example.com) [bad](javascript:x) ![picture](/a.png) [](/x) [same](//evil.example)", "[a] (b) [c](/d", "[ü](/tag/ü )",
  "@bob hi @bob, a@b @ **x**@bob @@bob é@bob", "#help #123 a#b ##x #a-b- #café #abc-déf #ab::tag #ab::tagx &#38; /#no #" + "a".repeat(30),
  "# one\n## two\n####### seven\n#none\n#  spaced", "- a\n- b\n\n- c\n  - d\n-no", "> a\n> b\nc\n>no\n\u0085> x", "```js\nlet a = 1;\n**no**\n```\nafter",
  "```\nnever closed\n||x||", "- ||in a list||\n> ||in a quote||\n||over\ntwo lines||", "`||`||a||", "||a||b||c||", "👋 ||😀 hidden 😀|| 👋👋👋👋👋👋", "\ufeff# mark\r\nnext\r\n- x\r",
  "a\u3000\u3000b\tc\n\nd",
  "[details]\na\n[/details]", " [DETAILS=\"a \"\" b\"]\n[/details]", '[details="x"  open]\na\n[details=more things]\nb\n[/details]\nc\n[/details]\nd', "[details]\nnever closed", "[/details]\n[details=]\n[/details]",
  "[details]\n".repeat(6) + "deep\n" + "[/details]\n".repeat(6), "```\n[details]\n[^a]: b\n[ ]\n```\n[/details]", "[details=a b open]\n[/details]",
  "[^a]: one\n[^a]: two\n  [^b]:\tthree  \n[^c]: \na[^a] b[^b] c[^c] ^[in line] ^[] ^[two\nlines] ^[a [ ]", "[^toolong" + "g".repeat(30) + "]",
  "[ ] a [x] b [X] c [] d [](/x) [x](y) ^[ ] [y] `[ ]` [  ]", "- [ ] one\n- [x] two\n> [X] three 👋 [ ]\n[^n]: [ ]\n[details=[ ]]", "`[ ]\n[x]` `é` [ ]",
  ...['time=18:00 timezone="Europe/Paris"', "time=02:30 timezone=America/New_York", "time=24:00", "time=1:00", "time=23:59:59 timezone=Asia/Kathmandu", 'time="" timezone=""', "timezone=Nowhere/Land time=10:00",
    "timezone=europe/paris time=10:00 time=11:00", "color=red", "time=10:00 timezone=UTC", 'time="10:00:61"', "timezone=a.b"].flatMap((typed) => [`[date=2026-03-08 ${typed}] [date=2026-11-01 ${typed}]`]),
  "[date=2026-02-30] [date=2024-02-29] [date=2026-1-1] [date=0001-01-01] [date=2026-12-24 Time=10:00] [date=2026-12-24", "\"a\" 'b' it's (\"c\") --- -- ... .... (C) (r) (TM) \u2014\"d\" ---'e'",
];
const PIECES = ["*", "**", "~~", "||", "`", "[", "]", "(", ")", "@", "#", "/", "!", " ", "\n", "- ", "> ", "# ", "```", "a", "bob", "é", "😀", "-", "::tag", "https://x.example", "_", "1", "[ ]", "[x]", "[^a]", "\n[^a]: ", "^[", "\n[details]\n", "\n[/details]\n", "[date=2026-12-24]", "--", '"', "'", "..."];

// Always the same "random", so a failure can be looked at again.
function* numbers(seed) {
  for (let at = seed; ; ) {
    at = (at * 48271) % 2147483647;
    yield at;
  }
}
const random = numbers(20261230);
const pick = (limit) => random.next().value % limit;
const made = Array.from({ length: 4000 }, () => Array.from({ length: 1 + pick(24) }, () => PIECES[pick(PIECES.length)]).join(""));

const hrefOf = ({ type, href, handle, hashtag }) => (type === "link" ? href : handle ? `/users/${handle}` : hashtag ? `/tag/${hashtag.slug}` : null);
const tokens = (text, hashtags) => tokenizeInline(text, { hashtags }).map((token) => [token.type, token.text, hrefOf(token)]);

// The website shows a preview with its marks, like "**this**". The apps leave
// the marks out, so this puts one together from what the website reads.
const words = (text) => tokenizeInline(text).map((token) => token.text).join("");
const preview = (text) => parseBlocks(maskSpoilers(text)).flatMap((block) => {
  if (block.kind === "code") return block.text;
  const oneByOne = block.kind === "list" || block.kind === "quote";
  return oneByOne ? block.text.map(words) : words(block.text.join("\n"));
}).join(" ").replace(/\s+/g, " ").trim();

const found = (text, [footnotes, dates, checklist]) => {
  const pattern = tokenPattern({ footnotes, dates, checklist });
  return Array.from(pattern ? text.matchAll(pattern) : [], ({ 0: whole, groups: { note, ref, date, attributes, check } }) => {
    if (note !== undefined) return [whole, "note", note];
    if (ref !== undefined) return [whole, "ref", ref];
    if (date === undefined) return [whole, "check", check];
    const typed = readDate(date, attributes);
    return [whole, "date", typed && [typed.at, typed.hasTime, typed.timeZone, typed.raw]];
  });
};
function extra(text) {
  const { body, footnotes } = takeFootnotes(text);
  const marks = checklistMarks(text);
  return {
    details: splitDetails(text), kept: body, notes: [...footnotes].sort(([a], [b]) => (a < b ? -1 : 1)), marks: marks.map(({ mark }) => mark), nicer: nicer(text),
    ticked: marks.flatMap((_, index) => [tick(text, index, true), tick(text, index, false)]),
    found: [[true, true, true], [true, false, false], [false, true, false], [false, false, true], [false, false, false]].map((on) => found(text, on)),
  };
}

test("the core reads a text exactly like the website", () => {
  const texts = [...HARD, ...made];
  const run = spawnSync("cargo", ["run", "--quiet", "--package", "wempos-forum-core", "--example", "read_text"], {
    cwd: join(import.meta.dirname, ".."), input: JSON.stringify(texts), encoding: "utf8", maxBuffer: 1 << 28, env: process.env,
  });
  assert.equal(run.status, 0, run.stderr);
  const answers = JSON.parse(run.stdout);
  assert.equal(answers.length, texts.length);
  answers.forEach((answer, index) => {
    const text = texts[index];
    assert.deepEqual(answer, {
      ...extra(text),
      tokens: tokens(text, false),
      tagged: tokens(text, true),
      blocks: parseBlocks(text).map((block) => [block.kind, block.text, block.level ?? 0, block.info ?? ""]),
      masked: maskSpoilers(text),
      excerpt: maskedExcerpt(text, 12),
      line: preview(text),
    }, JSON.stringify(text));
  });
});
