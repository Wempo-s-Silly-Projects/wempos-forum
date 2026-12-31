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

// A post's body from a saved page -> forum markup
// (public/js/import-readers/pages/body.js). Hand-written pages with the shape
// each forum software gives its posts; people and words are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyToMarkup } from "../public/js/import-readers/pages/body.js";
import { parseHtml } from "../public/js/import-readers/pages/html-tree.js";

const PAGE = "http://old.example/forum/viewtopic.php?t=5";
const read = (html, options = {}) => bodyToMarkup(parseHtml(`<div id="b">${html}</div>`).first("#b"), { pageUrl: PAGE, ...options });
const text = (html, options) => read(html, options).text;
const quoted = (name, words, after = "") => `> **${name}** wrote:\n> ${words}${after && `\n\n${after}`}`;

const QUOTES = {
  "phpBB 2": ['</span><table width="90%"><tr><td><span class="genmed"><b>Mira wrote:</b></span></td></tr><tr><td class="quote">old words</td></tr></table><span class="postbody"><br />mine'],
  "phpBB 3.0, German": ["<blockquote><div><cite>Mira hat geschrieben:</cite>old words</div></blockquote>mine"],
  "phpBB 3.3": ['<blockquote cite="./viewtopic.php?p=12#p12"><div><cite><a href="./memberlist.php?mode=viewprofile&amp;u=2">Mira</a> wrote: <a href="./viewtopic.php?p=12#p12" data-post-id="12">↑</a><span class="responsive-hide">Mon Jan 04, 2010 9:00 am</span></cite>old words</div></blockquote>mine', "12"],
  "vBulletin 3": ['<div style="margin:20px; margin-top:5px;"><div class="smallfont" style="margin-bottom:2px">Quote:</div><table cellpadding="6" width="100%"><tr><td class="alt2" style="border:1px inset"><div>Originally Posted by <strong>Mira</strong> <a href="showthread.php?p=12#post12" rel="nofollow"><img class="inlineimg" src="images/buttons/viewpost.gif" alt="View Post" /></a></div><div style="font-style:italic">old words</div></td></tr></table></div>mine', "12"],
  "vBulletin 4": ['<div class="bbcode_container"><div class="bbcode_quote"><div class="quote_container"><div class="bbcode_quote_container"></div><div class="bbcode_postedby"><img src="images/misc/quote_icon.png" alt="Quote" /> Ursprünglich geschrieben von <strong>Mira</strong> <a href="showthread.php?p=12#post12"><img class="inlineimg" src="x.png" alt="View Post" /></a></div><div class="message">old words</div></div></div></div>mine', "12"],
  "SMF 1": ['<div class="quoteheader"><a href="http://old.example/index.php?topic=3.msg12#msg12">Quote from: Mira on January 03, 2009, 10:00:00 am</a></div><div class="quote">old words</div>mine', "12"],
  "SMF 2.0, German": ['<div class="quoteheader"><div class="topslice_quote"><a href="http://old.example/index.php?topic=3.msg12#msg12">Zitat von: Mira am 03. Januar 2009, 10:00:00</a></div></div><blockquote class="bbc_standard_quote">old words</blockquote><div class="quotefooter"><div class="botslice_quote"></div></div>mine', "12"],
  "SMF 2.1": ['<blockquote class="bbc_standard_quote"><cite><a href="http://old.example/index.php?msg=12">Quote from: Mira on January 03, 2009, 10:00:00 AM</a></cite>old words</blockquote>mine', "12"],
  "Invision 1": ['<table border="0" align="center"><tr><td><b>QUOTE</b> (Mira @ Jan 3 2005, 10:00 AM)</td></tr><tr><td id="QUOTE">old words</td></tr></table>mine'],
  "Invision 2": ['<div class="quotetop">QUOTE (Mira @ Jan 3 2009, 10:00 AM) <a href="index.php?act=findpost&amp;pid=12"><img src="snap.gif"></a></div><div class="quotemain">old words</div>mine', "12"],
  "Invision 3.0": ['<p class="citation">Mira, on 03 January 2010 - 10:00 AM, said:<a class="snapback" rel="citation" href="http://old.example/index.php?app=forums&amp;findpost=1&amp;pid=12"><img src="s.png" alt="View Post"></a></p><div class="blockquote"><div class="quote">old words</div></div><p>mine</p>', "12"],
  "Invision 3.4": ['<blockquote class="ipsBlockquote" data-author="Mira" data-cid="12" data-time="1262509200"><p>old words</p></blockquote><p>mine</p>', "12"],
  "Invision 4": ['<blockquote class="ipsQuote" data-ipsquote="" data-ipsquote-username="Mira" data-ipsquote-contentid="3" data-ipsquote-contentcommentid="12"><div class="ipsQuote_citation">Mira said:</div><div class="ipsQuote_contents ipsClearfix"><p>old words</p></div></blockquote><p>mine</p>', "12"],
  "XenForo 1": ['<div class="bbCodeBlock bbCodeQuote" data-author="Mira"><aside><div class="attribution type">Mira said: <a href="goto/post?id=12#post-12" class="AttributionLink">&uarr;</a></div><blockquote class="quoteContainer"><div class="quote">old words</div><div class="quoteExpand">Click to expand...</div></blockquote></aside></div>mine', "12"],
  "XenForo 2": ['<blockquote data-attributes="member: 2" data-quote="Mira" data-source="post: 12" class="bbCodeBlock bbCodeBlock--expandable bbCodeBlock--quote js-expandWatch"><div class="bbCodeBlock-title"><a href="/goto/post?id=12" class="bbCodeBlock-sourceJump">Mira said:</a></div><div class="bbCodeBlock-content"><div class="bbCodeBlock-expandContent js-expandContent ">old words</div><div class="bbCodeBlock-expandLink js-expandLink"><a role="button" tabindex="0">Click to expand...</a></div></div></blockquote>mine', "12"],
  "MyBB 1.6": ['<blockquote><cite><span> (01-02-2010, 10:00 PM)</span>Mira Wrote: <a href="http://old.example/showthread.php?pid=12#pid12" class="quick_jump">&nbsp;</a></cite>old words</blockquote>mine', "12"],
  "MyBB 1.8": ['<blockquote class="mycode_quote"><cite><span> (01-02-2010, 10:00 PM)</span>Mira Wrote:  <a href="showthread.php?pid=12#pid12" class="quick_jump"></a></cite>old words</blockquote>mine', "12"],
  "punBB": ['<blockquote><div class="incqbox"><h4>Mira wrote:</h4><p>old words</p></div></blockquote><p>mine</p>'],
  "FluxBB": ['<div class="quotebox"><cite>Mira wrote:</cite><blockquote><div><p>old words</p></div></blockquote></div><p>mine</p>'],
  "Phorum": ['<blockquote class="bbcode"><div><small>Quote<br /></small><strong>Mira</strong><br />old words</div></blockquote>mine'],
};

for (const [name, [html, postId]] of Object.entries(QUOTES)) {
  test(`a quote says who said it once: ${name}`, () => {
    const out = read(html);
    assert.equal(out.text, quoted("Mira", "old words", "mine"));
    assert.deepEqual(out.quotes, [{ author: "Mira", ...(postId ? { postId } : {}) }]);
    assert.equal(out.plain, "mine");
  });
}

test("a quote with nobody's name loses its label in every software", () => {
  for (const html of [
    '<blockquote class="uncited"><div>old</div></blockquote>', '<blockquote class="mycode_quote"><cite>Zitat:</cite>old</blockquote>',
    '<div class="quoteheader">Quote</div><div class="quote">old</div>', '<div class="quotetop">QUOTE</div><div class="quotemain">old</div>',
    '<table><tr><td><span class="genmed"><b>Quote:</b></span></td></tr><tr><td class="quote">old</td></tr></table>',
    '<div style="margin:20px"><div class="smallfont">Quote:</div><table><tr><td class="alt2" style="border:1px inset">old</td></tr></table></div>',
  ]) {
    const out = read(html);
    assert.equal(out.text, "> old", html);
    assert.deepEqual(out.quotes, [{}]);
  }
});

test("quotes in quotes keep their own names", () => {
  const want = "> **Oda** wrote:\n> > **Mira** wrote:\n> > first\n>\n> second\n\nthird";
  const xf = (name, inner) => `<blockquote data-quote="${name}" class="bbCodeBlock bbCodeBlock--quote"><div class="bbCodeBlock-title">${name} said:</div><div class="bbCodeBlock-content"><div class="bbCodeBlock-expandContent">${inner}</div></div></blockquote>`;
  const ipb = (name, inner) => `<p class="citation">${name}, on 03 January 2010 - 10:00 AM, said:</p><div class="blockquote"><div class="quote">${inner}</div></div>`;
  const smf = (name, inner) => `<div class="quoteheader">Quote from: ${name}</div><div class="quote">${inner}</div>`;
  const bb = (name, inner) => `<blockquote><div><cite>${name} wrote:</cite>${inner}</div></blockquote>`;
  const flux = (name, inner) => `<div class="quotebox"><cite>${name} wrote:</cite><blockquote><div>${inner}</div></blockquote></div>`;
  const two = (name, inner) => `<table><tr><td><b>${name} wrote:</b></td></tr><tr><td class="quote">${inner}</td></tr></table>`;
  const vb = (name, inner) => `<div class="bbcode_container"><div class="bbcode_quote"><div class="quote_container"><div class="bbcode_quote_container"></div><div class="bbcode_postedby">Originally Posted by <strong>${name}</strong></div><div class="message">${inner}</div></div></div></div>`;
  for (const q of [xf, ipb, smf, bb, flux, two, vb]) {
    const out = read(`${q("Oda", `${q("Mira", "first")}second`)}third`);
    assert.equal(out.text, want, q("Oda", "x"));
    assert.deepEqual(out.quotes, [{ author: "Oda" }, { author: "Mira" }]);
    assert.equal(out.plain, "third");
    // Nothing but a quote inside a quote is still two quotes.
    assert.deepEqual(read(q("Oda", q("Mira", "first"))).quotes, [{ author: "Oda" }, { author: "Mira" }]);
  }
});

test("names that look like dates, verbs or marks", () => {
  const name = (line) => read(`<blockquote><cite>${line}</cite>x</blockquote>`).quotes[0].author;
  assert.equal(name("Man on Moon 2000 wrote:"), "Man on Moon 2000");
  assert.equal(name("ann_1999 a écrit :"), "ann_1999");
  assert.equal(name("Ann (the old one) schrieb:"), "Ann (the old one)");
  assert.equal(name("Анна писал(а):"), "Анна");
  assert.equal(name("Mira kirjuttas:"), "Mira", "a language nobody listed");
  assert.equal(name("*Star* wrote:"), "*Star*");
  assert.equal(read('<div class="quoteheader">Quote from: Man on Moon on January 03, 2009, 10:00:00 am</div><div class="quote">x</div>').quotes[0].author, "Man on Moon");
  assert.equal(read("<blockquote><b>Shopping list:</b><br>milk</blockquote>").text, "> **Shopping list:**\n> milk");
  assert.equal(read("<blockquote>He said:<br>milk</blockquote>").text, "> He said:\n> milk");
});

test("a quote whose name stands before the box", () => {
  assert.equal(text("<b>Mira wrote:</b><br><blockquote>old</blockquote>new"), quoted("Mira", "old", "new"));
});

test("vBulletin's [indent] is no quote", () => {
  assert.equal(text("a<blockquote>b</blockquote>c", { engine: "vbulletin" }), "a\n\nb\n\nc");
});

test("code blocks keep lines and indents, and lose buttons, numbers and colours", () => {
  const want = "```\nif (a) {\n  b();\n\n  c();\n}\n```\n\nafter";
  const lines = "if (a) {\n  b();\n\n  c();\n}";
  const br = "if (a) {<br />\n&nbsp; b();<br />\n<br />\n&nbsp; c();<br />\n}";
  const all = {
    phpbb2: `<table><tr><td><span class="genmed"><b>Code:</b></span></td></tr><tr><td class="code">${br}</td></tr></table>after`,
    phpbb30: `<dl class="codebox"><dt>Code: <a href="#" onclick="selectCode(this); return false;">Select all</a></dt><dd><code>${br}</code></dd></dl>after`,
    phpbb33: `<div class="codebox"><p>Code: <a href="#">Select all</a></p><pre><code>${lines}</code></pre></div>after`,
    vb3: `<div style="margin:20px"><div class="smallfont">Code:</div><pre class="alt2" dir="ltr">${lines}</pre></div>after`,
    vb3php: `<div style="margin:20px"><div class="smallfont">PHP Code:</div><div class="alt2" dir="ltr"><code style="white-space:nowrap"><code><span style="color:#000">if&nbsp;(a)&nbsp;{<br />&nbsp;&nbsp;</span><span style="color:#070">b();<br /><br />&nbsp;&nbsp;c();<br />}</span></code></code></div></div>after`,
    vb4: `<div class="bbcode_container"><div class="bbcode_description">Code:</div><pre class="bbcode_code" style="height:50px">${lines}</pre></div>after`,
    smf1: `<div class="codeheader">Code:</div><div class="code">${br}</div>after`,
    smf2: `<div class="codeheader">Code: <a href="javascript:void(0);" onclick="return smfSelectText(this);" class="codeoperation">[Select]</a></div><code class="bbc_code">${br}</code>after`,
    ipb2: `<div class="codetop">CODE</div><div class="codemain">${br}</div>after`,
    ipb3: `<pre class="prettyprint">${lines}</pre>after`,
    xf1: `<div class="bbCodeBlock bbCodeCode"><div class="type">Code:</div><pre>${lines}</pre></div>after`,
    xf2: `<div class="bbCodeBlock bbCodeBlock--screenLimited bbCodeBlock--code"><div class="bbCodeBlock-title">Code:</div><div class="bbCodeBlock-content" dir="ltr"><pre class="bbCodeCode" dir="ltr" data-lang=""><code>${lines}</code></pre></div></div>after`,
    mybb: `<div class="codeblock"><div class="title">Code:</div><div class="body" dir="ltr"><code>${br}</code></div></div>after`,
    fluxbb: `<div class="codebox"><pre class="vscroll"><code>${lines}</code></pre></div><p>after</p>`,
    copy: `<div class="code-block"><button>Copy</button><pre><code><span class="hljs-keyword">if</span> (a) {\n  b();\n\n  c();\n}</code></pre></div>after`,
    geshiList: `<div class="geshi"><ol><li><div class="de1">if (a) {</div></li><li><div class="de1">&nbsp; b();</div></li><li><div class="de1">&nbsp;</div></li><li><div class="de1">&nbsp; c();</div></li><li><div class="de1">}</div></li></ol></div>after`,
    gutter: `<div class="syntaxhighlighter"><table><tr><td class="gutter"><div class="line">1</div><div class="line">2</div></td><td class="code"><div class="container"><div class="line"><code>if (a) {</code></div><div class="line"><code>&nbsp;&nbsp;</code><code>b();</code></div><div class="line">&nbsp;</div><div class="line"><code>&nbsp;&nbsp;</code><code>c();</code></div><div class="line"><code>}</code></div></div></td></tr></table></div>after`,
    numberCell: `<div class="highlight"><table><tr><td><pre>1\n2\n3\n4\n5</pre></td><td><pre>${lines}</pre></td></tr></table></div>after`,
  };
  for (const [name, html] of Object.entries(all)) assert.equal(text(html).replace(/[ ]+\n/g, "\n"), want, name);
  assert.equal(text('<pre><code class="language-js">a</code></pre>'), "```js\na\n```");
});

test("inline code stays in its line", () => {
  assert.equal(text('use <code class="bbCodeInline">a  b</code> or <span class="bbc_tt">c</span> or <tt>d</tt>'), "use `a b` or `c` or `d`");
});

test("spoilers a visitor can open stay, covered", () => {
  const all = {
    details: "<details><summary>Spoiler</summary>the end</details>after",
    xf2: '<div class="bbCodeSpoiler"><button type="button" class="button bbCodeSpoiler-button"><span class="button-text"><span>Spoiler</span></span></button><div class="bbCodeSpoiler-content"><div class="bbCodeBlock bbCodeBlock--spoiler"><div class="bbCodeBlock-content">the end</div></div></div></div>after',
    xf1: '<div class="ToggleTriggerAnchor bbCodeSpoilerContainer"><button class="button bbCodeSpoilerButton ToggleTrigger" data-target="> .SpoilerTarget"><span>Spoiler</span></button><div class="SpoilerTarget bbCodeSpoilerText">the end</div></div>after',
    ips4: '<div class="ipsSpoiler" data-ipsspoiler=""><div class="ipsSpoiler_header"><span>Spoiler</span></div><div class="ipsSpoiler_contents">the end</div></div>after',
    ipb3: '<div class="bbc_spoiler"><span class="spoiler_title">Spoiler</span> <input type="button" class="bbc_spoiler_show" value="Show" /><div class="bbc_spoiler_wrapper"><div class="bbc_spoiler_content" style="display:none;">the end</div></div></div>after',
    wrap: '<div class="sp-wrap"><div class="sp-head folded clickable">Spoiler</div><div class="sp-body">the end</div></div>after',
    vb3: '<div style="margin:20px"><div class="smallfont"><b>Spoiler</b>: <input type="button" value="Show" onclick="x()"></div><div class="alt2"><div style="display: none;">the end</div></div></div>after',
  };
  for (const [name, html] of Object.entries(all)) {
    const out = read(html);
    assert.match(out.text, /\|\|the end\|\|\s+after$/, name);
    assert.equal(out.hiddenParts, 0, name);
    assert.doesNotMatch(out.text, /Show/, name);
  }
  assert.equal(text(all.xf2), "||the end||\n\nafter");
  assert.equal(text('so <span class="bbCodeInlineSpoiler">he did it</span>, yes'), "so ||he did it||, yes");
  assert.equal(text("<details><summary>Chapter 4</summary>the end</details>"), "Chapter 4\n||the end||");
  assert.equal(text('<div class="spoiler">a<br>b</div>'), "||a\nb||");
  assert.equal(text(all.xf2.replace("<span>Spoiler</span>", '<span>Spoiler: <span class="bbCodeSpoiler-button-title">Chapter 4</span></span>')), "Chapter 4\n||the end||\n\nafter");
  // A cover can't reach over a quote or a list, so each line gets its own.
  assert.equal(text('<div class="spoiler"><blockquote>a</blockquote>b<ul><li>c</ul></div>'), "> ||a||\n\n||b||\n- ||c||");
});

test("what a visitor could not see is cut and counted", () => {
  const cut = (html, options) => { const { text: t, hiddenParts } = read(html, options); return [t, hiddenParts]; };
  assert.deepEqual(cut('a <div style="display:none">staff only</div> b'), ["a b", 1]);
  assert.deepEqual(cut('a <div class="messageHide messageHide--link">You must log in or register to see links.</div> b'), ["a b", 1]);
  assert.deepEqual(cut('a <a href="ucp.php?mode=register">[Only registered users can see links]</a> b'), ["a b", 1]);
  assert.deepEqual(cut('<div>good words <b class="hide-note">You must reply to view this content</b></div>'), ["good words", 1]);
  assert.deepEqual(cut('a <div class="hidebox">Bitte <a href="login.php">einloggen</a>, um den Inhalt zu sehen.</div>'), ["a", 1]);
  assert.deepEqual(cut("I said: you must log in to see your mail there."), ["I said: you must log in to see your mail there.", 0]);
  const own = '<p>I had to register to view it. You must login to read it <a href="http://z.example/login">here</a></p>';
  assert.equal(cut(own)[1], 0, "the poster's own words");
  const tree = parseHtml('<div id="b">a <div id="m">for members <blockquote><cite>Mira wrote:</cite>secret</blockquote></div><p id="d">my signature</p></div>');
  const out = bodyToMarkup(tree.first("#b"), { memberOnly: [tree.first("#m")], drop: [tree.first("#d")] });
  assert.deepEqual([out.text, out.hiddenParts, out.quotes, out.plain], ["a", 1, [], "a"]);
});

test("bold, italic and strike, however they are written", () => {
  assert.equal(text('<b>a</b> <strong>b</strong> <span style="font-weight: bold">c</span> <i>d</i> <span style="font-style:italic">e</span> <s>f</s> <span style="text-decoration: line-through">g</span>'), "**a** **b** **c** *d* *e* ~~f~~ ~~g~~");
  assert.equal(text('<font color="red" size="7">red</font> H<sub>2</sub>O <u>under</u>'), "red H2O under");
  assert.equal(text("<b>a<b>b</b></b>"), "**ab**");
  assert.equal(text("<b>one<br>two</b>"), "**one**\n**two**");
  assert.equal(text("<b>say <i>it</i> now</b>"), "**say *it* now**");
  assert.equal(text("<b><i>both</i></b>"), "**both**", "the forum can't read ***");
  assert.equal(text("<b><blockquote>x</blockquote></b>"), "> **x**");
  assert.equal(text("<b> </b>a"), "a");
});

test("lists, tables, headings and lines", () => {
  assert.equal(text("<ul><li>a<li>b<ul><li>c</ul></ul>d"), "- a\n- b\n  - c\n\nd");
  assert.equal(text('<ol style="list-style-type: decimal"><li>a</li><li>b</li></ol>'), "1. a\n2. b");
  assert.equal(text('<ul style="list-style-type: decimal"><li>a</li></ul>'), "1. a");
  assert.equal(text("<ul><li>a</li><ul><li>b</li></ul></ul>"), "- a\n  - b");
  assert.equal(text("<table><thead><tr><th>x</th><th>y</th></tr></thead><tbody><tr><td>1</td><td><b>2</b></td></tr></tbody></table>z"), "x | y\n1 | **2**\n\nz");
  assert.equal(text("<table><tr><td>only a frame<br>two lines</td></tr></table>"), "only a frame\ntwo lines");
  assert.equal(text("<table><tr><td>a</td><td><pre>b\n c</pre></td></tr></table>"), "a\n\n```\nb\n c\n```");
  assert.equal(text("<h2>Big <i>one</i></h2>text<hr>more"), "## Big *one*\n\ntext\n\nmore");
  assert.equal(text("<p>a</p><p>&nbsp;</p><p>b</p>\n\n c<br />\nd<br /><br /><br /><br />e"), "a\n\nb\n\nc\nd\n\ne");
});

test("smilies become what was typed, or an emoji", () => {
  assert.equal(text('hi <img src="./images/smilies/icon_e_smile.gif" alt=":)" title="Smile" /> there'), "hi :) there");
  assert.equal(text('<img src="clear.png" class="mceSmilieSprite mceSmilie1" alt=":p" title="Stick Out Tongue    :p" />'), ":p");
  assert.equal(text('<img src="data:image/gif;base64,R0" class="smilie smilie--sprite" alt="Cool" data-shortname=":cool:" />'), ":cool:");
  assert.equal(text('<img src="images/smilies/biggrin.png" alt="Big Grin" title="Big Grin" class="smilie smilie_4" />'), ":biggrin:");
  assert.equal(text('<img src="images/smiles/icon_wink.gif" alt="Wink" border="0" />'), ":wink:");
  assert.equal(text('<img class="smilie smilie--emoji" alt="😀" title="Grinning    :grinning:" src="https://cdn.example/6.5/png/1f600.png">'), "😀");
  assert.equal(text('<img class="emoji" src="https://cdn.example/svg/1f1f3-1f1f1.svg">'), "🇳🇱");
  assert.equal(text('a <i class="smilie" title=":("></i> b'), "a :( b");
  assert.deepEqual(read('<img src="./images/smilies/a.gif" alt=":)">').remoteImages, []);
});

test("links: whole, clean and http only", () => {
  const link = (href, words = "x") => text(`<a href="${href}">${words}</a>`);
  assert.equal(link("./viewtopic.php?f=2&amp;t=9&amp;sid=0123456789abcdef0123456789abcdef#p4"), "[x](http://old.example/forum/viewtopic.php?f=2&t=9#p4)");
  assert.equal(link("index.php?PHPSESSID=abc123;topic=4.0"), "[x](http://old.example/forum/index.php?topic=4.0)");
  assert.equal(link("showthread.php?s=0123456789abcdef0123456789abcdef&amp;t=9"), "[x](http://old.example/forum/showthread.php?t=9)");
  assert.equal(link("http://a.example/?utm_source=q&amp;id=1&amp;s=short"), "[x](http://a.example/?id=1&s=short)");
  assert.equal(link("https://web.archive.org/web/20100101000000/http://a.example/p"), "[x](http://a.example/p)");
  assert.equal(link("http://anonym.to/?http://a.example/p"), "[x](http://a.example/p)");
  assert.equal(link("/redirect-to/?redirect=http%3A%2F%2Fa.example%2Fp%3Fb%3D1"), "[x](http://a.example/p?b=1)");
  assert.equal(link("/proxy.php?link=https%3A%2F%2Fa.example%2Fp&amp;hash=9"), "[x](https://a.example/p)");
  assert.equal(link("http://a.example/share?url=http%3A%2F%2Fb.example%2F"), "[x](http://a.example/share?url=http%3A%2F%2Fb.example%2F)");
  assert.equal(link("http://a.example/A_(b)"), "[x](http://a.example/A_%28b%29)");
  for (const bad of ["javascript:alert(1)", "mailto:mira@old.example", "data:text/html,x", "http://", "ftp://a.example/"]) assert.equal(link(bad), "x", bad);
  assert.equal(link("http://example.com/very/long/way/to/the/thing.html", "http://example.com/very/lo...ng.html"), "http://example.com/very/long/way/to/the/thing.html");
  assert.equal(link("http://example.com/very/long/way/to/the/thing.html", "example.com/very/long/w…"), "http://example.com/very/long/way/to/the/thing.html");
  assert.equal(link("http://example.com/", "example.com"), "http://example.com/");
  assert.equal(link("http://example.com/a", "wait ... what"), "[wait ... what](http://example.com/a)");
  assert.equal(link("http://a.example/", "<b>bold</b>"), "**[bold](http://a.example/)**");
  assert.equal(text('buy <a class="vglnk" href="http://shop.example/?q=shoes">shoes</a> now'), "buy shoes now");
  assert.equal(text('hey <a class="username" data-user-id="4" href="/members/mira.4/">@Mira</a>'), "hey @Mira");
  assert.equal(bodyToMarkup(parseHtml('<p><a href="x.php">y</a></p>')).text, "y");
});

test("pictures: the real address, proxies and lazy loading undone", () => {
  const pics = (html) => read(html).remoteImages;
  assert.deepEqual(pics('<img src="http://a.example/p.jpg">'), ["http://a.example/p.jpg"]);
  assert.deepEqual(pics('<img src="data:image/gif;base64,R0" data-src="/data/p.jpg" class="lazyload"><noscript><img src="/data/p.jpg"></noscript>'), ["http://old.example/data/p.jpg"]);
  assert.deepEqual(pics('<img src="blank.gif" class="lazy"><noscript><img src="http://a.example/p.jpg"></noscript>'), ["http://a.example/p.jpg"]);
  assert.deepEqual(pics('<img src="/proxy.php?image=http%3A%2F%2Fa.example%2Fp.jpg&amp;hash=1" class="bbImage">'), ["http://a.example/p.jpg"]);
  assert.deepEqual(pics('<img src="/proxy.php?image=x" data-url="http://a.example/p.jpg" class="bbImage">'), ["http://a.example/p.jpg"]);
  assert.deepEqual(pics('<img src="http://old.example/applications/core/interface/imageproxy/imageproxy.php?img=http://a.example/p.jpg&amp;key=9">'), ["http://a.example/p.jpg"]);
  assert.deepEqual(pics('<img src="https://camo.example/0123456789abcdef0123456789abcdef01234567/687474703a2f2f612e6578616d706c652f702e6a7067">'), ["http://a.example/p.jpg"]);
  assert.deepEqual(pics('<a href="attachment.php?attachmentid=3&amp;d=1"><img src="attachment.php?attachmentid=3&amp;thumb=1" alt="p.jpg"></a>'), ["http://old.example/forum/attachment.php?attachmentid=3&d=1"]);
  assert.equal(text('a<img src="http://a.example/p.jpg">b'), "a http://a.example/p.jpg b");
  assert.equal(text('<a href="http://site.example/page"><img src="http://a.example/t.jpg"></a>'), "http://a.example/t.jpg http://site.example/page");
});

test("players become a link", () => {
  const tube = "https://www.youtube.com/watch?v=abcDEF12345";
  for (const html of [
    '<iframe src="//www.youtube.com/embed/abcDEF12345?wmode=opaque"></iframe>',
    '<div class="bbMediaWrapper" data-media-site-id="youtube" data-media-key="abcDEF12345"><div class="bbMediaWrapper-inner"><iframe data-src="https://www.youtube.com/embed/abcDEF12345"></iframe></div></div>',
    '<span data-s9e-mediaembed="youtube"><span><iframe src="https://www.youtube.com/embed/abcDEF12345"></iframe></span></span>',
    '<object><param name="movie" value="http://www.youtube.com/v/abcDEF12345&amp;hl=en"><embed src="http://www.youtube.com/v/abcDEF12345&amp;hl=en"></object>',
    '<lite-youtube videoid="abcDEF12345"></lite-youtube>',
    '<div class="youtube-player" data-id="abcDEF12345"></div>',
  ]) {
    const out = read(`a${html}b`);
    assert.equal(out.text, `a\n${tube}\nb`, html);
    assert.deepEqual(out.embeds, [tube]);
  }
  assert.equal(text('<iframe src="https://player.vimeo.com/video/123?x=1"></iframe>'), "https://vimeo.com/123");
  assert.equal(text('<video controls><source src="/files/a.mp4"></video>'), "http://old.example/files/a.mp4");
});

test("buttons, notes and markers of the page are no words of the post", () => {
  assert.equal(text('a\u200b<span class="u-srOnly">Quote</span> <a href="posting.php?mode=quote&amp;p=3">Reply</a><script>x()</script><style>p{}</style><textarea>t</textarea>'), "a");
  assert.equal(text('a<div class="post_edit">Edited by Mira</div>'), "a");
  assert.equal(text('a<span class="gensmall"><br /><br />Last edited by Mira on Mon Jan 04, 2010 9:00 am; edited 1 time in total</span>'), "a");
  assert.equal(text("a<br>Edit: b"), "a\nEdit: b");
});

test("plain: the words alone, quotes left out", () => {
  assert.equal(read('<blockquote>no</blockquote><b>wo</b>rd <a href="http://a.example/">link</a><ul><li>one</li><li>two</li></ul><pre>x = 1</pre>').plain, "word link one two x = 1");
});

test("a quote of somebody who asked to be left out goes, name and words", () => {
  const page = parseHtml(`<div>before<blockquote><cite>Mira wrote:</cite>my old words<blockquote><cite>Jun wrote:</cite>inner</blockquote></blockquote><blockquote><cite>Jun wrote:</cite>stays</blockquote>after</div>`);
  const { text: made } = bodyToMarkup(page, { isLeftOut: ({ author }) => author === "Mira" });
  assert.doesNotMatch(made, /Mira|my old words|inner/);
  assert.match(made, /before[^]*\[quote removed\][^]*stays[^]*after/);
});

test("hostile pages take time in step with their size", () => {
  const start = process.cpuUsage(); // its own work: a busy machine changes the clock, not this
  const deep = parseHtml(`<div>${"<blockquote>".repeat(100000)}x`);
  assert.ok(bodyToMarkup(deep).text.includes("x"));
  assert.ok(text("<b> <i>".repeat(10000)).length >= 0);
  assert.equal(text(`<b>${"<i><br></i>".repeat(10000)}</b>`), "");
  assert.equal(text(`<b>a${"&nbsp; ".repeat(60000)}b</b>`), "**a b**");
  assert.ok(text("<div><span style='display:none'>x</span>".repeat(10000)).length >= 0);
  assert.ok(text('<div class="spoiler">a'.repeat(10000)).length > 0);
  assert.ok(text("<table><tr><td>a".repeat(10000)).length > 0);
  assert.ok(text('<a href="http://a.example/">'.repeat(10000)).length >= 0);
  assert.ok(text(`<ul><li>${"<ul><li>a".repeat(10000)}`).length > 0);
  for (const many of ["<span>a</span>", "<pre>a</pre>", "a<img src='p.png'>", "<noscript><img src='p.png'></noscript>"]) assert.ok(text(`<div class="code">${many.repeat(10000)}</div>`).length > 0 && text(many.repeat(10000)).length > 0);
  // A body can't smuggle in the renderer's own marks for code.
  const mark = "\u00010\u0001";
  assert.ok(text(`${"<blockquote>".repeat(40)}${`<pre>${mark}${mark}</pre>`.repeat(40)}`).length < 10000);
  const spent = process.cpuUsage(start).user / 1000;
  assert.ok(spent < 12000, `${spent} ms`);
});

test("XMB's code box: the label's cell has the code's class", () => {
  const html = '<table class="code"><tr><td class="code">Code:</td></tr><tr><td class="codemessage"><code>go(1);\n    stop();</code></td></tr></table>after';
  assert.equal(text(html), "```\ngo(1);\n    stop();\n```\n\nafter");
});
