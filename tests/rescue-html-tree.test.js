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

// Saved forum pages as a tree (public/js/import-readers/pages/html-tree.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeHtml, parseHtml } from "../public/js/import-readers/pages/html-tree.js";

/** The tree as short text: name(kids). */
const show = (node) => (typeof node === "string" ? JSON.stringify(node) : `${node.name}(${node.kids.map(show).join(" ")})`);
const tree = (html) => parseHtml(html).kids.map(show).join(" ");

test("nesting that old themes leave open is closed the way a browser does", () => {
  assert.equal(tree("<ul><li>a<li>b<ul><li>c</ul><li>d</ul>e"), 'ul(li("a") li("b" ul(li("c"))) li("d")) "e"');
  assert.equal(tree("<table><tr><td>a<td>b<tr><td>c</table>d"), 'table(tr(td("a") td("b")) tr(td("c"))) "d"');
  assert.equal(tree("<table><tr><td><table><tr><td>x</table>y</table>"), 'table(tr(td(table(tr(td("x"))) "y")))');
  assert.equal(tree("<p>a<p>b<div>c</div>"), 'p("a") p("b") div("c")');
  assert.equal(tree("<dl><dt>a<dd>b<dt>c</dl>"), 'dl(dt("a") dd("b") dt("c"))');
});

test("stray and crossed end tags break nothing around them", () => {
  assert.equal(tree("<table><tr><td><div>a</td><td>b</td></tr></table>"), 'table(tr(td(div("a")) td("b")))');
  assert.equal(tree("<b>a<i>b</b>c</i>d"), 'b("a" i("b")) i("c") "d"');
  assert.equal(tree("<div><font>a<div>b</font>c</div>d</div>"), 'div(font("a" div("bc")) "d")');
  assert.equal(tree("a</span></p>b"), '"ab"');
});

test("scripts are text of their own, and no part of what is read", () => {
  const page = parseHtml('<div>a<script>if (a<b) "</div>"</script>b<!-- c --><style>.x{}</style><br>d<p>e</p></div>');
  assert.equal(page.first("div").text, "ab d e");
  assert.equal(page.first("script").kids[0], 'if (a<b) "</div>"');
  assert.deepEqual(page.comments, [" c "]);
});

test("attributes and entities", () => {
  const a = parseHtml(`<A HREF='x?a=1&amp;b=2' class=q data-x="1>2" checked>caf&eacute;&nbsp;&#150; &lt;b&gt; &nope; &#x1F600;</A>`).first("a");
  assert.equal(a.attr("href"), "x?a=1&b=2");
  assert.equal(a.attr("data-x"), "1>2");
  assert.equal(a.attrs.checked, "");
  assert.equal(a.kids[0], "café\u00a0– <b> &nope; 😀");
  assert.equal(decodeHtml("?a=1&copy=2&lt=3"), "?a=1©=2<=3");
  assert.equal(decodeHtml("?a=1&copy=2&lt;=3", true), "?a=1&copy=2<=3");
});

test("selectors", () => {
  const page = parseHtml('<div class="post bg1" id="p12"><div class="in"><a href="./viewtopic.php?p=12#p12">x</a><b><a rel="y">z</a></b></div></div><a>out</a>');
  assert.equal(page.all("a").length, 3);
  assert.equal(page.all(".post a").length, 2);
  assert.equal(page.all("div > a").length, 1);
  assert.equal(page.all('div.post[id^="p"] b > a, .in > a[href*="viewtopic"]').length, 2);
  assert.equal(page.first("b a").closest("div.post").id, "p12");
  assert.equal(page.first("b").all("div a").length, 0, "nothing above the start counts");
  assert.ok(page.first(".in").matches("div#p12 > .in"));
});

test("a hostile page takes no more than its own length", () => {
  const start = process.cpuUsage(); // not the clock: a busy machine isn't a slow parser
  parseHtml("<div>".repeat(200_000));
  parseHtml("<a <a ".repeat(100_000));
  parseHtml("<b><i>".repeat(50_000) + "</b>".repeat(50_000));
  parseHtml("<!--".repeat(200_000));
  parseHtml("<li><p>".repeat(100_000));
  const { user } = process.cpuUsage(start);
  assert.ok(user < 6e6, `${user / 1e6} s`);
});
