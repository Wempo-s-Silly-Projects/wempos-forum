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

// NodeBB post HTML -> forum markup (api/import/nodebb/html.ts). Made-up
// snippets shaped like NodeBB's markdown plugin output.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertHtml, parseHtml } from '../api/import/nodebb/html.ts';
import { MAX_POST_HTML } from '../api/import/nodebb/convert.ts';

const ctx = { baseUrl: 'https://nbb.example.invalid', postId: '7', place: 'General' };
const body = (html: string): string => convertHtml(html, ctx).body;

test('inline styles, entities and line breaks', () => {
  assert.equal(body('<p dir="auto">a <strong>b</strong> <b>c</b> <em>d</em> <i>e</i> <del>f</del> <s>g</s> &amp; &lt;h&gt; &#x1F600;<br />next</p>'),
    'a **b** **c** *d* *e* ~~f~~ ~~g~~ & <h> \u{1F600}\nnext');
});

test('paragraphs are split by one blank line; HTML whitespace collapses', () => {
  assert.equal(body('<p>one\n  two</p>\n\n<p>three</p>'), 'one two\n\nthree');
});

test('inline code and code blocks keep their text', () => {
  assert.equal(body('<p>run <code>a &lt; b</code></p>'), 'run `a < b`');
  assert.equal(body('<pre><code class="hljs language-python">def f():\n    return 1\n</code></pre>'), '```python\ndef f():\n    return 1\n```');
  assert.equal(body('<pre><code>plain</code></pre>'), '```\nplain\n```');
});

test('NodeBB quote "@name said in ...:" becomes > @name:', () => {
  const html = '<p dir="auto"><a class="plugin-mentions-user plugin-mentions-a" href="/uid/2">@butter</a> said in <a href="/post/3">Waffles?</a>:</p>\n<blockquote>\n<p dir="auto">waffles rule</p>\n<p>yes</p>\n</blockquote>\n<p>agreed</p>';
  assert.equal(body(html), '> @butter: waffles rule\n>\n> yes\n\nagreed');
  assert.equal(body('<p>@jam said:</p><blockquote>short</blockquote>'), '> @jam: short');
});

test('a plain blockquote stays a quote; a "said" line without a quote stays text', () => {
  assert.equal(body('<blockquote><p>wise words</p></blockquote>'), '> wise words');
  assert.equal(body('<p>@jam said:</p><p>no quote here</p>'), '@jam said:\n\nno quote here');
});

test('mentions keep the @name text, links become absolute, unsafe links drop', () => {
  assert.equal(body('<p><a class="plugin-mentions-user" href="/uid/9">@syrup</a> hi</p>'), '@syrup hi');
  assert.equal(body('<p><a href="/topic/3/x">rel</a> <a href="https://ex.invalid/y">abs</a> <a href="javascript:alert(1)">bad</a></p>'),
    '[rel](https://nbb.example.invalid/topic/3/x) [abs](https://ex.invalid/y) bad');
  assert.equal(body('<p><a href="https://ex.invalid/z">https://ex.invalid/z</a></p>'), 'https://ex.invalid/z');
});

test('lists, headings and tables', () => {
  assert.equal(body('<ul>\n<li>one</li>\n<li>two</li>\n</ul>'), '- one\n- two');
  assert.equal(body('<ol><li>a</li><li>b</li></ol>'), '1. a\n2. b');
  assert.equal(body('<h1>Big</h1><h3>Small</h3><h6>Tiny</h6>'), '# Big\n\n### Small\n\n### Tiny');
  assert.equal(body('<table><thead><tr><th>k</th><th>v</th></tr></thead><tbody><tr><td>a</td><td>1</td></tr></tbody></table>'), 'k | v\na | 1');
});

test('emoji pictures become their text', () => {
  assert.equal(body('<p>hi <img src="/assets/plugins/nodebb-plugin-emoji/emoji/android/1f44b.png?v=x" class="not-responsive emoji emoji-android" alt="\u{1F44B}" title=":wave:"></p>'), 'hi \u{1F44B}');
  assert.equal(body('<p><img class="emoji" src="/e.png" title=":party:"></p>'), ':party:');
});

test('forum-hosted pictures are copied; outside ones are a link + missing', () => {
  const r = convertHtml('<p>a <img src="/assets/uploads/files/12-My%20Pic.JPG" alt="x"> <img src="https://nbb.example.invalid/assets/uploads/files/b.webp"> <img src="https://cdn.other.invalid/c.gif" alt="cat"> <img src="data:image/png;base64,AAAA"></p>', ctx);
  assert.deepEqual(r.images.map((i) => [i.sourceId, i.url, i.filename, i.contentType]), [
    ['7:img1', 'https://nbb.example.invalid/assets/uploads/files/12-My%20Pic.JPG', '12-My Pic.JPG', 'image/jpeg'],
    ['7:img2', 'https://nbb.example.invalid/assets/uploads/files/b.webp', 'b.webp', 'image/webp'],
  ]);
  assert.equal(r.body, 'a [cat](https://cdn.other.invalid/c.gif)');
  assert.deepEqual(r.missing.map((m) => [m.kind, m.reason, m.detail]), [
    ['image', 'unsupported', 'https://cdn.other.invalid/c.gif'],
    ['image', 'unsupported', 'inline picture with no address'],
  ]);
});

test('iframes and videos are listed as embeds and kept as a link', () => {
  const r = convertHtml('<p>watch</p><iframe src="https://video.example.invalid/e/1"></iframe><video src="/assets/uploads/files/v.mp4"></video>', ctx);
  assert.equal(r.body, 'watch\n\nhttps://video.example.invalid/e/1\n\nhttps://nbb.example.invalid/assets/uploads/files/v.mp4');
  assert.deepEqual(r.missing.map((m) => m.reason), ['embed', 'embed']);
});

test('tolerant: unclosed and stray tags, scripts, styles and comments', () => {
  assert.equal(body('<p>a <b>bold <i>both</p></b></i> after'), 'a **bold *both***\n\nafter');
  assert.equal(body('<p>x</p><script>alert("no")</script><style>p{}</style><!-- note --><p>y</p>'), 'x\n\ny');
  assert.equal(body('<p title="a > b">gt in attr</p>'), 'gt in attr');
  assert.equal(body('plain text, no tags'), 'plain text, no tags');
  assert.equal(body(''), '');
});

test('parseHtml never recurses past its depth cap', () => {
  const deep = '<div>'.repeat(5000) + 'x' + '</div>'.repeat(5000);
  assert.equal(convertHtml(deep, ctx).body, 'x');
  assert.ok(parseHtml(deep).length === 1);
});

test('no HTML survives: tags in text come out as text, never markup', () => {
  assert.equal(body('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>'), '<script>alert(1)</script>');
});

test('hostile HTML is read in linear time', () => {
  const ctx = { baseUrl: 'https://old.example.com', postId: '1', place: 'General' };
  const nasty = ['<' + 'a'.repeat(200_000), '<!--'.repeat(50_000), '<!'.repeat(100_000), '<![CDATA['.repeat(20_000), '<a "'.repeat(50_000), `<a '"`.repeat(40_000), '<p>'.repeat(60_000), '<p><b>'.repeat(40_000), '<div>'.repeat(50_000), '<blockquote>'.repeat(25_000)];
  for (const long of nasty) {
    const html = long.slice(0, MAX_POST_HTML);
    const began = performance.now();
    convertHtml(html, ctx);
    const took = performance.now() - began;
    assert.ok(took < 1500, `${html.slice(0, 12)}... took ${Math.round(took)} ms`);
  }
});

test('hidden parts of a post stay behind and are listed, scripts are not', () => {
  const ctx = { baseUrl: 'https://old.example', postId: '7', place: 'General' };
  const r = convertHtml('<p>a<span hidden>secret</span>b</p><!-- secret -->', ctx);
  assert.equal(r.body, 'ab');
  assert.deepEqual(r.missing.map((m) => [m.kind, m.reason, m.sourceId]), [['other', 'unsupported', '7']]);
  assert.deepEqual(convertHtml('<p>ab</p><script>x()</script>', ctx).missing, []);
});
