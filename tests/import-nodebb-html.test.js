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

// The HTML of a NodeBB post turned into forum markup (api/import/nodebb/html.js).
// Made-up snippets in the shape NodeBB writes them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { convertHtml } from "../api/import/nodebb/html.js";

const POST = { baseUrl: "https://nbb.example.invalid", postId: "7", place: "General" };
const MAX_HTML = 150_000;
const convert = (html) => convertHtml(html, POST);
const lost = ({ missing }) => missing.map(({ kind, reason, detail }) => [kind, reason, detail]);

const CASES = {
  "words, entities and line breaks": [
    ['<p dir="auto">a <strong>b</strong> <b>c</b> <em>d</em> <i>e</i> <del>f</del> <s>g</s> &amp; &lt;h&gt; &#x1F600;<br />next</p>', "a **b** **c** *d* *e* ~~f~~ ~~g~~ & <h> \u{1F600}\nnext"],
    ["<p>one\n  two</p>\n\n<p>three</p>", "one two\n\nthree"],
    ["plain text, no tags", "plain text, no tags"], ["", ""],
  ],
  "code keeps its text": [
    ["<p>run <code>a &lt; b</code></p>", "run `a < b`"],
    ['<pre><code class="hljs language-python">def f():\n    return 1\n</code></pre>', "```python\ndef f():\n    return 1\n```"],
    ["<pre><code>plain</code></pre>", "```\nplain\n```"],
  ],
  "quotes, with a name when there is one": [
    ['<p dir="auto"><a class="plugin-mentions-user plugin-mentions-a" href="/uid/2">@butter</a> said in <a href="/post/3">Waffles?</a>:</p>\n<blockquote>\n<p dir="auto">waffles rule</p>\n<p>yes</p>\n</blockquote>\n<p>agreed</p>', "> @butter: waffles rule\n>\n> yes\n\nagreed"],
    ["<p>@jam said:</p><blockquote>short</blockquote>", "> @jam: short"],
    ["<blockquote><p>wise words</p></blockquote>", "> wise words"],
    ["<p>@jam said:</p><p>no quote here</p>", "@jam said:\n\nno quote here"],
  ],
  "mentions and links": [
    ['<p><a class="plugin-mentions-user" href="/uid/9">@syrup</a> hi</p>', "@syrup hi"],
    ['<p><a href="/topic/3/x">rel</a> <a href="https://ex.invalid/y">abs</a> <a href="javascript:alert(1)">bad</a></p>', "[rel](https://nbb.example.invalid/topic/3/x) [abs](https://ex.invalid/y) bad"],
    ['<p><a href="https://ex.invalid/z">https://ex.invalid/z</a></p>', "https://ex.invalid/z"],
  ],
  "lists, headings and tables": [
    ["<ul>\n<li>one</li>\n<li>two</li>\n</ul>", "- one\n- two"], ["<ol><li>a</li><li>b</li></ol>", "1. a\n2. b"],
    ["<h1>Big</h1><h3>Small</h3><h6>Tiny</h6>", "# Big\n\n### Small\n\n### Tiny"],
    ["<table><thead><tr><th>k</th><th>v</th></tr></thead><tbody><tr><td>a</td><td>1</td></tr></tbody></table>", "k | v\na | 1"],
  ],
  "emoji pictures": [
    ['<p>hi <img src="/assets/plugins/nodebb-plugin-emoji/emoji/android/1f44b.png?v=x" class="not-responsive emoji emoji-android" alt="\u{1F44B}" title=":wave:"></p>', "hi \u{1F44B}"],
    ['<p><img class="emoji" src="/e.png" title=":party:"></p>', ":party:"],
  ],
  "broken HTML": [
    ["<p>a <b>bold <i>both</p></b></i> after", "a **bold *both***\n\nafter"],
    ['<p>x</p><script>alert("no")</script><style>p{}</style><!-- note --><p>y</p>', "x\n\ny"],
    ['<p title="a > b">gt in attr</p>', "gt in attr"],
    ["<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>", "<script>alert(1)</script>"],
    ["<div>".repeat(5000) + "x" + "</div>".repeat(5000), "x"],
  ],
};
for (const [name, cases] of Object.entries(CASES)) {
  test(name, () => {
    for (const [html, body] of cases) assert.equal(convert(html).body, body);
  });
}

test("the forum's own pictures come along, others stay a link and are listed", () => {
  const post = convert('<p>a <img src="/assets/uploads/files/12-My%20Pic.JPG" alt="x"> <img src="https://nbb.example.invalid/assets/uploads/files/b.webp"> <img src="https://cdn.other.invalid/c.gif" alt="cat"> <img src="data:image/png;base64,AAAA"></p>');
  assert.deepEqual(post.images.map(({ sourceId, url, filename, contentType }) => [sourceId, url, filename, contentType]), [
    ["7:img1", "https://nbb.example.invalid/assets/uploads/files/12-My%20Pic.JPG", "12-My Pic.JPG", "image/jpeg"],
    ["7:img2", "https://nbb.example.invalid/assets/uploads/files/b.webp", "b.webp", "image/webp"],
  ]);
  assert.equal(post.body, "a [cat](https://cdn.other.invalid/c.gif)");
  assert.deepEqual(lost(post), [["image", "unsupported", "https://cdn.other.invalid/c.gif"], ["image", "unsupported", "inline picture with no address"]]);
});

test("players become a link and are listed", () => {
  const post = convert('<p>watch</p><iframe src="https://video.example.invalid/e/1"></iframe><video src="/assets/uploads/files/v.mp4"></video>');
  assert.equal(post.body, "watch\n\nhttps://video.example.invalid/e/1\n\nhttps://nbb.example.invalid/assets/uploads/files/v.mp4");
  assert.deepEqual(post.missing.map(({ reason }) => reason), ["embed", "embed"]);
});

test("hidden parts stay behind and are listed; a script is nothing to list", () => {
  const post = convert("<p>a<span hidden>secret</span>b</p><!-- secret -->");
  assert.equal(post.body, "ab");
  assert.deepEqual(post.missing.map(({ kind, reason, sourceId }) => [kind, reason, sourceId]), [["other", "unsupported", "7"]]);
  assert.deepEqual(convert("<p>ab</p><script>x()</script>").missing, []);
});

test("HTML made to be slow isn't", () => {
  const nasty = ["<!--", "<!", "<![CDATA[", '<a "', `<a '"`, "<p>", "<p><b>", "<div>", "<blockquote>"].map((part) => part.repeat(Math.ceil(MAX_HTML / part.length)));
  for (const html of ["<" + "a".repeat(MAX_HTML), ...nasty]) {
    const began = performance.now();
    convert(html.slice(0, MAX_HTML));
    const took = Math.round(performance.now() - began);
    assert.ok(took < 1500, `${html.slice(0, 12)}: ${took} ms`);
  }
});
