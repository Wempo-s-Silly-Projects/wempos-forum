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

// Outside HTML to plain text (api/fediverse/objects.js). Any server with a
// valid signature can send it, and the free plan gives a request about 10 ms
// of CPU, so its cost must grow with the length, never faster.
import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlToText, textToHtml } from "../api/fediverse/objects.js";
import { MAX_REMOTE_TEXT } from "../api/fediverse/core.js";

const text = (html) => htmlToText(html, MAX_REMOTE_TEXT);

test("outside HTML becomes readable text", () => {
  assert.equal(
    text('<p>hi <a href="https://a.example/@sam" class="u-url">@<span>sam</span></a>, see <a rel="x" href="https://b.example/post">this</a></p><p>one<br/>two &amp; three &#39;ok&#x27;</p>'),
    "hi @sam, see this (https://b.example/post)\n\none\ntwo & three 'ok'",
  );
  assert.equal(text('<a href="https://b.example/x"><span>https://</span><span>b.example/x</span></a>'), "https://b.example/x");
  assert.equal(text("<ul><li>a</li><li>b</li></ul>a < b"), "a\n\nb\n\na < b");
  assert.equal(text('<a data-href="https://no.example">word</a> <abbr>y</abbr>'), "word y");
  assert.equal(text('<a href="https://b.example/x">never closed'), "never closed");
});

test("text that still looks like a tag is escaped when shown", () => {
  const out = textToHtml(text("&lt;script&gt;x&lt;/script&gt; <scr<b>ipt>"));
  assert.doesNotMatch(out, /<script/i);
});

const HOSTILE = {
  "unfinished tags": "<",
  "unfinished link tags": '<a href="',
  "links that never close": '<a href="x">',
  "links that do close": '<a href="x">y</a>',
  "links holding links": '<a href="x">y<a ',
  "one long tag name": "a",
  "many href words": " href",
  "href and spaces": " href = ",
  "closers only": "</a>",
  "entities": "&#x",
  "newlines": "\n",
  "spaces": " ",
};

for (const [name, piece] of Object.entries(HOSTILE)) {
  test("hostile outside HTML stays cheap: " + name, () => {
    const size = MAX_REMOTE_TEXT * 4;
    for (const start of ["", "<a", "<"]) {
      const html = (start + piece.repeat(Math.ceil(size / piece.length))).slice(0, size - 1) + "x";
      let best = Infinity;
      for (let i = 0; i < 5; i += 1) {
        const at = performance.now();
        text(html);
        best = Math.min(best, performance.now() - at);
      }
      assert.ok(best < 10, JSON.stringify(start) + " took " + best.toFixed(1) + " ms");
    }
  });
}

test("a link whose label nearly matches its address stays cheap", () => {
  const html = '<a href="' + "a".repeat(9000) + 'b">' + "a".repeat(9900) + "</a>";
  const at = performance.now();
  text(html);
  assert.ok(performance.now() - at < 30);
});

test("only real entities are decoded", () => {
  assert.equal(htmlToText("a &amp; b &#39;c&#x27; &constructor; &nope;", 100), "a & b 'c' &constructor; &nope;");
});
