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
import { maskSpoilers, maskedExcerpt, parseBlocks, tokenizeInline } from "../../public/js/shared/markdown-core.js";

const HARD = [
  "", " ", "plain", "**bold** and *italic* and ~~gone~~ and `code`", "||a spoiler|| and ||not one", "****", "** **", "* a *b* c*",
  "[label](https://example.com) [bad](javascript:x) ![picture](/a.png) [](/x) [same](//evil.example)", "[a] (b) [c](/d", "[ü](/tag/ü )",
  "@bob hi @bob, a@b @ **x**@bob @@bob é@bob", "#help #123 a#b ##x #a-b- #café #abc-déf #ab::tag #ab::tagx &#38; /#no #" + "a".repeat(30),
  "# one\n## two\n####### seven\n#none\n#  spaced", "- a\n- b\n\n- c\n  - d\n-no", "> a\n> b\nc\n>no\n\u0085> x", "```js\nlet a = 1;\n**no**\n```\nafter",
  "```\nnever closed\n||x||", "- ||in a list||\n> ||in a quote||\n||over\ntwo lines||", "`||`||a||", "||a||b||c||", "👋 ||😀 hidden 😀|| 👋👋👋👋👋👋", "\ufeff# mark\r\nnext\r\n- x\r",
  "a\u3000\u3000b\tc\n\nd",
];
const PIECES = ["*", "**", "~~", "||", "`", "[", "]", "(", ")", "@", "#", "/", "!", " ", "\n", "- ", "> ", "# ", "```", "a", "bob", "é", "😀", "-", "::tag", "https://x.example", "_", "1"];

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
      tokens: tokens(text, false),
      tagged: tokens(text, true),
      blocks: parseBlocks(text).map((block) => [block.kind, block.text, block.level ?? 0, block.info ?? ""]),
      masked: maskSpoilers(text),
      excerpt: maskedExcerpt(text, 12),
      line: preview(text),
    }, JSON.stringify(text));
  });
});
