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

// Text inside public posts that the old forum never showed a visitor must
// not turn public here (public/js/import-readers/hidden-text.js, html-text.js).
import assert from "node:assert/strict";
import test from "node:test";
import { attachmentParts } from "../public/js/import-readers/common.js";
import { asPageShowed, convertDiscourseRaw } from "../public/js/import-readers/discourse-markup.js";
import { convertFlarumText, flarumHiding } from "../public/js/import-readers/flarum-markup.js";
import { CustomCodes } from "../public/js/import-readers/hidden-text.js";
import { htmlToMarkup, visibleHtml } from "../public/js/import-readers/html-text.js";
import { convertMybbText } from "../public/js/import-readers/mybb.js";
import { convertPhpbbText } from "../public/js/import-readers/phpbb.js";
import { convertVanillaText } from "../public/js/import-readers/vanilla-markup.js";
import { convertXenforoText } from "../public/js/import-readers/xenforo.js";

function phpbbCodes(...rows) {
  const codes = new CustomCodes();
  for (const [bbcode_tag, bbcode_match, bbcode_tpl] of rows) codes.addPhpbb({ bbcode_tag, bbcode_match, bbcode_tpl });
  return codes;
}
function mycodes(...rows) {
  const codes = new CustomCodes();
  for (const [regex, replacement, active = 1] of rows) codes.addMybb({ regex, replacement, active, title: "x" });
  return codes;
}

test("a phpBB code whose own words say it's for members keeps its text back", () => {
  const code = (bbcode_tag, bbcode_helpline) => {
    const codes = new CustomCodes();
    codes.addPhpbb({ bbcode_tag, bbcode_match: `[${bbcode_tag}]{TEXT}[/${bbcode_tag}]`, bbcode_tpl: "<div>{TEXT}</div>", bbcode_helpline });
    return codes.hides(bbcode_tag.toUpperCase());
  };
  for (const words of ["Only members can read this", "Visible to registered users", "Not for guests", "log in to see it", "Nur für Mitglieder", "Только для участников",
    "Vous devez être connecté pour voir ce texte", "Only staff can read this", "Moderators only", "VIPs only", "Only shown after you reply", "Only logged on users see this", "Not visible to visitors", "Private text", "Nur für Benutzer sichtbar", "Solo usuarios identificados", "Somente para usuários logados", "Tylko dla zalogowanych"]) assert.equal(code("box", words), true, words);
  for (const words of ["Moderator note", "Strike the text through", "remember this", "Mention a member: [user]Ann[/user]", "Registered trademark sign", "ГОСТ number", "Quote text in your reply", "", undefined]) assert.equal(code("box", words), false, words);
});

test("a MyBB code whose own words say it's for members keeps its text back", () => {
  const code = (title, description) => {
    const codes = new CustomCodes();
    codes.addMybb({ regex: "\\[box\\](.*?)\\[/box\\]", replacement: "<div>$1</div>", active: 1, title, description });
    return codes.hides("BOX");
  };
  assert.deepEqual([code("Box", "Only for registered members"), code("Members only", undefined), code("Box", "Puts text in a box")], [true, true, false]);
});

test("what a browser shows of a piece of HTML", () => {
  const cases = [
    ["a<input list=x><datalist id=x><option>s</datalist>b", "a<input list=x>b"], ["a<ruby>b<rp>s</rp></ruby>", "a<ruby>b</ruby>"], ["a<div popover>s</div>b", "ab"],
    ["a<svg><desc>s</desc></svg>b", "a<svg></svg>b"], ["a<meter value=1>s</meter>b", "a<meter value=1></meter>b"], ["a<b style='color: transparent'>s</b>b", "ab"],
    ["a<!-- s -->b", "ab"], ["a<!--> b", "a b"], ["a<!-- s --!>b", "ab"], ["a<!-- s", "a"], ["a<!--[if IE]>s<![endif]-->b", "ab"],
    ["a<![if !IE]>b<![endif]>c", "abc"], ['a<div style="display:none">s<div>s</div>s</div>b', "ab"], ["a<span STYLE='color:red; Display : /**/ none !important'>s</span>b", "ab"],
    ["a<p hidden>s<b>s</b></p>b", "ab"], ["a<p hidden>s<div>b</div>", "a<div>b</div>"], ['a<span class="x d-none">s</span>b', "ab"],
    ['a<span title="1 > 0" hidden>s</span>b', "ab"], ['a<script>if (a < b) "</div>"</script>b', "ab"], ['a<div style="display:none">s', "a"],
    ['a<div hidden><script>"</div>"</script>s</div>b', "ab"], ['a<b x="', "a"], ['a<b style="position:absolute; left:-9999px">s</b>b', "ab"],
    ['a<b style="height:0;overflow:hidden">s</b>b', "ab"], ['<b style="line-height:0;overflow:hidden">b</b>', '<b style="line-height:0;overflow:hidden">b</b>'],
    ['a<span data-style="display:none">b</span>', 'a<span data-style="display:none">b</span>'], ["1 < 2 and 3 > 2", "1 < 2 and 3 > 2"],
    ['<span style="font-size:0.9em;opacity:0.5">b</span>', '<span style="font-size:0.9em;opacity:0.5">b</span>'],
    ['a<span style="display&#58;none">s</span>b', "ab"], ['<video src="v">old browser</video>b', '<video src="v"></video>b'],
    // Not an end tag, so a comment.
    ["a</ s >b", "ab"], ["a</>b", "ab"], ["a</3 s>b", "ab"], ["a <b>s</b> </", "a <b>s</b> </"],
    // The last word in a style counts, if a browser knows it.
    ['<b style="display:none;display:block">b</b>', '<b style="display:none;display:block">b</b>'], ['a<b style="display:block;display:none">s</b>b', "ab"],
    ['<b style="display:block !important;display:none">b</b>', '<b style="display:block !important;display:none">b</b>'],
    ['a<b style="display:none!important;display:block">s</b>b', "ab"], ['a<b style="display:none;display:blok">s</b>b', "ab"],
    ['a<b style="display:none;display:block;visibility:hidden">s</b>b', "ab"], ['a<b style="display:none;x:\'y;display:block\'">s</b>b', "ab"],
  ];
  for (const [html, shown] of cases) assert.equal(visibleHtml(html).text, shown, html);
  assert.equal(htmlToMarkup('<input value="a > s">b'), "b");
});

test("hostile HTML is read in linear time", () => {
 for (const [start, part, end] of [["<iframe>", "</iframe ", ""], ["", "<a ", 'x=">"'], ["<a", " ", "=>"]]) {
    const html = start + part.repeat(60_000) + end;
    const began = performance.now();
    visibleHtml(html);
    htmlToMarkup(html);
    assert.ok(performance.now() - began < 1500, part);
  }
  for (const part of ["<a ", '<a "', "<!--", "<div hidden>", "<script>", '<a x="', "<p hidden>", "<video>"]) {
    const html = part.repeat(60_000);
    const began = performance.now();
    visibleHtml(`${html}>`);
    visibleHtml(html);
    htmlToMarkup(html);
    assert.ok(performance.now() - began < 1500, part);
  }
});

test("hostile codes are read in linear time, however deep", () => {
  const n = 20_000;
  const texts = ["[hide]".repeat(n), `${"[hide]".repeat(n)}x${"[/hide]".repeat(n)}`, `${"[b]".repeat(n)}x${"[/b]".repeat(n)}`, "[code]".repeat(n), "[video=a]".repeat(n), "[code][hide]".repeat(n)];
  for (const text of texts) {
    const began = performance.now();
    convertXenforoText(text);
    convertMybbText(text, { html: true });
    assert.ok(performance.now() - began < 3000, text.slice(0, 20));
  }
});

test("240 KB of codes that never end takes no time in Discourse and Vanilla posts", () => {
  const size = 240_000;
  for (const part of ["[quote=a", "[quote a", "[quote=a]", '[details="a', "[spoiler]", "[b]", "[i]", "[url=", "[url]", "[url=a]", "[img]", "<img ", "\n"]) {
    const text = part.repeat(Math.ceil(size / part.length));
    const began = performance.now();
    const out = convertDiscourseRaw(text);
    convertDiscourseRaw(`[quote]${text}x[/quote]`);
    asPageShowed(out, "<p>a page</p>");
    convertVanillaText(text, "Markdown", { base: "https://old.example", codes: new CustomCodes() });
    assert.ok(performance.now() - began < 3000, part);
  }
});

test("Discourse codes are paired as before: the innermost block, the first end", () => {
  const cases = [
    ["[quote=a]x[quote=b]y[/quote]z[/quote]", "> @a: x\n>\n> > @b: y\n>\n> z"], ["[quote=a[quote=b]x[/quote]", "> @a[quote=b: x"],
    ["[quote=a\nb]x[/QUOTE]", "> @a: x"], ["[quote a\nb]x[/quote]", "[quote a\nb]x[/quote]"], ["[b]x[b]y[/B]z[/b]", "**x[b]y**z[/b]"],
    ["[url=][url=https://a.example]x[/url]", "[url=][x](https://a.example)"], ["[url]https://a.example[/url]", "https://a.example"],
  ];
  for (const [raw, text] of cases) assert.equal(convertDiscourseRaw(raw).text, text, raw);
});

test("tags left open in a huge post come out as typed, in order", () => {
  const huge = "[code][b]".repeat(150_000);
  assert.equal(convertXenforoText(huge).text.replaceAll('\\', "").length, huge.length);
  assert.equal(convertXenforoText("a[b]c[i]d[u]e[/u]f").text, "a[b]c[i]def");
  assert.match(convertXenforoText("[b]x[list][*]one[i]two[*]three").text, /one\[i\]two[\s\S]*three/);
});

test("phpBB: add-on hide boxes and custom codes that swallow their text", () => {
  const codes = phpbbCodes(
    ["aside", "[aside]{TEXT}[/aside]", '<span style="display:none">{TEXT}</span>'], ["glaze=", "[glaze={TEXT1}]{TEXT2}[/glaze]", '<i title="{TEXT1}">{TEXT2}</i>'],
    ["mod-note", "[mod-note]{TEXT}[/mod-note]", "<!-- {TEXT} -->"], ["who", "[who]{TEXT}[/who]", '<xsl:if test="$S_USER_LOGGED_IN">{TEXT}</xsl:if>'],
    ["who2", "[who2]{TEXT}[/who2]", "<!-- IF S_USER_LOGGED_IN -->{TEXT}<!-- ELSE -->log in<!-- ENDIF -->"],
    ["fold", "[fold]{TEXT}[/fold]", '<button onclick="t(this)">show</button><div style="display:none">{TEXT}</div>'],
  );
  const xml = (tag) => `<r>a <${tag}><s>[x]</s><B><s>[b]</s>secret<e>[/b]</e></B><e>[/x]</e></${tag}> b</r>`;
  for (const tag of ["HIDE", "ASIDE", "MOD-NOTE", "WHO", "WHO2"]) {
    const r = convertPhpbbText(xml(tag), "", codes);
    assert.equal(r.text, "a  b", tag);
    assert.equal(r.hiddenParts, 1);
  }
  assert.equal(convertPhpbbText(xml("GLAZE"), "", codes).text, "a **secret** b");
  assert.equal(convertPhpbbText(xml("FOLD"), "", codes).text, "a ||**secret**|| b");
  // 3.0 storage, inside a quote, and typed without the post's uid.
  assert.equal(convertPhpbbText("[quote:1a2b][aside:1a2b]secret[/aside:1a2b]ok[/quote:1a2b]", "1a2b", codes).text, "> ok");
  assert.equal(convertPhpbbText("a [hide]secret[/hide][b:1a2b]c[/b:1a2b]", "1a2b").text, "a **c**");
});

test("XenForo: codes that keep their text back, whatever is nested in them", () => {
  const codes = new CustomCodes();
  const add = (bb_code_id, replace_html, more = {}) => codes.addXenforo({ bb_code_id, replace_html, bb_code_mode: "replace", active: 1, ...more });
  add("staff_note", "<!-- {text} -->");
  add("redacted", "<b>removed</b>");
  add("brew", "<b>{text}</b> ({option})");
  add("php", "", { bb_code_mode: "callback" });
  add("off", "", { active: 0 });
  const text = (s) => convertXenforoText(s, codes).text;
  assert.equal(text("a[STAFF_NOTE]secret[/STAFF_NOTE]b[redacted]secret[/redacted]c"), "abc");
  assert.equal(text("[brew=3 min]tea[/brew]"), "tea");
  assert.equal(text("[off]typed[/off]"), "[off]typed[/off]");
  assert.equal(text("[b]x[hide]secret[/b]secret[/hide]y"), "[b]xy");
  assert.equal(text("[hide]secret[code][/hide][/code]secret[/hide]y"), "y");
  assert.equal(text("[hide]a[hide]secret[/hide]secret[/hide]y"), "y");
  assert.equal(text("[url=https://a.example][HIDEPOSTS=5]secret[/HIDEPOSTS][/url]"), "https://a.example");
  // Never closed, or closed once too few: the hidden side wins.
  assert.equal(text("a [hide]secret"), "a");
  assert.equal(text("a [hide]secret [hide]x[/hide]b"), "a b");
  assert.equal(text("a [code] [hide]secret[/hide]b"), "a [code] b");
  assert.equal(text("[code][hide]x[/hide][/code]"), "```\n[hide]x[/hide]\n```");
});

test("MyBB: custom MyCode, and boards with HTML switched on", () => {
  const codes = mycodes(["\\[modnote\\](.*?)\\[/modnote\\]", "<!-- $1 -->"], ["\\[gauge=([0-9]+)\\](.*?)\\[/gauge\\]", "<i>$2</i>"],
    ["@@(.*?)@@", ""], ["\\[idle\\](.*?)\\[/idle\\]", "", 0]);
  const text = (s, html = false) => convertMybbText(s, { codes, html }).text;
  assert.equal(text("a[modnote]secret[/modnote]b @@secret@@c"), "ab c");
  assert.equal(text("[gauge=16]rail[/gauge] [idle]typed[/idle]"), "rail [idle]typed[/idle]");
  assert.equal(text("a<!-- typed -->"), "a<!-- typed -->");
  assert.equal(text('a<!-- secret --><div style="display:none">[b]secret[/b]</div><a href="https://a.example">b</a>', true), "a[b](https://a.example)");
  assert.equal(text("[code]<!-- shown -->[/code]", true), "```\n<!-- shown -->\n```");
  assert.equal(text("a<!-- [code]secret[/code]", true), "a");
  // Not a plain [tag]text[/tag]: matched the way MyBB did.
  const odd = mycodes(["\\[note[:=](.*?)\\]", "<!-- $1 -->"], ["\\[(staff|mod)\\](.*?)\\[/\\1\\]", ""], ["\\{s\\}((?:.|\\n)*?)\\{/s\\}", ""], ["\\[x](.*?)\\[/x\\]", "<b>$1</b>"]);
  assert.equal(convertMybbText("a[note:secret]b[note=secret]c[mod]secret[/mod]d{s}secret\nsecret{/s}e[x]f[/x]", { codes: odd }).text, "abcdef");
  assert.equal(convertMybbText("[code][note:shown][/code]", { codes: odd }).text, "```\n[note:shown]\n```");
  const hide = mycodes(["\\[hide\\](.*?)\\[/hide\\]", "<!-- $1 -->"]);
  assert.ok(!convertMybbText("[html][hide]secret[/hide][/html] [icode][hide]secret[/hide][/icode] [hide]secret [hide]x[/hide]", { codes: hide }).text.includes("secret"));
  assert.equal(convertMybbText("just [hide] typed", { codes: hide }).text, "just [hide] typed");
  for (const regex of ["(?<=x(*SKIP))(.*)", "\\{s\\}((?:a|a)+)\\{/s\\}", "x((a+)*)y"]) assert.throws(() => mycodes([regex, ""]), /custom MyCode/, regex);
});

test("Flarum: text behind log in, reply or like", () => {
  for (const tag of ["LOGIN", "REPLY", "LIKE", "REPLY2SEE"]) {
    assert.equal(convertFlarumText(`<r><p>a <${tag}><s>[x]</s>secret<e>[/x]</e></${tag}>b</p></r>`).text, "a b", tag);
  }
});

test("Discourse: raw HTML posts and link definitions", () => {
  assert.equal(convertDiscourseRaw('<p>a</p><div style="display:none">secret</div><p>*b*</p>', true).text, "a\n\n*b*");
  // Discourse strips the style of a normal post, so the text shows.
  assert.equal(convertDiscourseRaw('<div style="display:none">shown</div>').text, "shown");
  const cases = [
    ["a\n\n[//]: # (secret)\n\nb", "a\n\nb"], ['[//]: # "secret\nsecret"\nb', "b"], ["> [//]: # (secret)\n> b", "> b"], ['[quote="x"]\n[//]: # (secret)\nb\n[/quote]', "> @x: b"],
    ['see [the site][s] or [s]\n\n[S]: https://a.example "tip"', "see [the site](https://a.example) or [s](https://a.example)"],
    ["words\n[note]: shown", "words\n[note]: shown"], ["[note]: more words here", "[note]: more words here"], ["[^1]: a footnote", ""],
    ["see\n[sic]\n[Note]: shown", "see\n[sic]\n[Note]: shown"], ["a ` b\n\n[//]: # (secret)\n\n<!-- secret -->\n\nc ` d", "a ` b\n\nc ` d"],
    ["a ` b\n<!-- secret -->\nc ` d", "a ` b\n\nc ` d"], ["\\`<!-- secret -->\\`", "\\`\\`"], ["`<!-- shown -->` and ``a ` b``", "`<!-- shown -->` and ``a ` b``"],
    ["a <script>secret</script>b", "a b"], ['a\n\n[x]: /y "o\n\nshown"', 'a\n\n[x]: /y "o\n\nshown"'],
  ];
  for (const [raw, text] of cases) assert.equal(convertDiscourseRaw(raw).text, text, raw);
});

test("a picture inside a hidden part stays behind, and the owner is told", () => {
  const att = (id) => ({ id, filename: `${id}.png`, size: 1, mime: "image/png", url: `https://a.example/${id}` });
  const r = convertXenforoText('[HIDE][ATTACH type="full"]12[/ATTACH][/HIDE][ATTACH]13[/ATTACH]');
  const parts = attachmentParts([att("12"), att("13")], "7", "General", r.hiddenFiles);
  assert.deepEqual(parts.images.map((i) => i.sourceId), ["13"]);
  assert.match(parts.missing[0]?.detail ?? "", /12\.png \(hidden/);
  assert.ok(convertPhpbbText('<r><HIDE><ATTACHMENT filename="a.png" index="0"><s>[attachment=0]</s>a.png<e>[/attachment]</e></ATTACHMENT></HIDE></r>', "").hiddenFiles?.has("a.png"));
  assert.ok(convertFlarumText('<r><p><HIDE><s>[hide]</s><URL url="https://a.example/s.png"><s>[url]</s>file<e>[/url]</e></URL><e>[/hide]</e></HIDE></p></r>').hiddenFiles?.has("https://a.example/s.png"));
  assert.ok(convertMybbText("<!-- [attachment=5] -->", { html: true }).hiddenFiles?.has("5"));
});

test("phpBB: a code that asks who is looking is read as a visitor", () => {
  const LOGIN = "not($S_USER_LOGGED_IN)";
  const ask = (test_, html = "<p>{TEXT}</p>") => `<xsl:if test="${test_}">${html}</xsl:if>`;
  const pick = '<xsl:choose><xsl:when test="$S_USER_LOGGED_IN and not($S_IS_BOT)">{TEXT}</xsl:when><xsl:otherwise>log in</xsl:otherwise></xsl:choose>';
  const cases = [
    [ask(LOGIN), true], [ask("$S_USER_LOGGED_IN"), false], [ask("$S_USER_LOGGED_IN or not($S_IS_BOT)"), true], [pick, false],
    [ask("not($S_USER_LOGGED_IN and $S_IS_BOT)"), true], [ask(LOGIN, ask("$S_IS_BOT")), false], [ask(`${LOGIN} and $S_ELSE`), false],
    [ask("$S_USER_LOGGED_IN = 0"), false], [ask("$S_USER_LOGGED_IN)"), false], [ask("not($S_ELSE)"), false],
  ];
  for (const [html, shows] of cases) {
    const text = convertPhpbbText("<r><X><s>[x]</s>words<e>[/x]</e></X></r>", "", phpbbCodes(["x", "[x]{TEXT}[/x]", html])).text;
    assert.equal(text.includes("words"), shows, html);
  }
});

test("phpBB: a spoiler you click open shows; a code this board closes does not", () => {
  const spoil = phpbbCodes(["spoil", "[spoil]{TEXT}[/spoil]", '<div class="spoilbtn">show</div><div class="spoilcontent" style="display:none">{TEXT}</div>']);
  assert.ok(convertPhpbbText("<r><SPOIL><s>[spoil]</s>words<e>[/spoil]</e></SPOIL></r>", "", spoil).text.includes("words"));
  const r = convertPhpbbText("<r>a <NOTE><s>[note]</s>secret<e>[/note]</e></NOTE>b</r>", "", new CustomCodes(), new Set(["NOTE"]));
  assert.equal(r.text, "a b");
  assert.equal(r.hiddenParts, 1);
});

test("MyBB: MGW Hide cuts its own tags, in code blocks too", () => {
  const codes = new CustomCodes();
  codes.addMgwHide({ tag_name: "members", is_active: 1 });
  codes.addMgwHide({ tag_name: "old", is_active: 0 });
  assert.equal(convertMybbText("a [MEMBERS]secret[/members]b [old]shown[/old] [members]shown", { codes }).text, "a b [old]shown[/old] [members]shown");
  assert.ok(!convertMybbText("[code]x [members]secret[/members][/code]", { codes }).text.includes("secret"));
  const wall = "[members]".repeat(100_000);
  const start = performance.now();
  convertMybbText(wall, { codes });
  assert.ok(performance.now() - start < 5000);
  codes.mgwHideOff();
  assert.ok(convertMybbText("[members]shown[/members]", { codes }).text.includes("shown"));
});

test("MyBB with HTML on: a style tag is printed, so its words show", () => {
  assert.ok(convertMybbText("<style>.x { color: red }</style> after", { html: true }).text.includes("color: red"));
});

test("Flarum: login2seeplus keeps links, code, pictures and long posts back", () => {
  const settings = (more) => flarumHiding(new Map(Object.entries({ extensions_enabled: '["jslirola-login2seeplus"]', "jslirola.login2seeplus.post": "-1", ...more })));
  const link = '<r><p>see <URL url="https://secret.example/a"><s>[</s>the site<e>](x)</e></URL></p></r>';
  const key = (name) => `jslirola.login2seeplus.${name}`;
  assert.equal(convertFlarumText(link, { hiding: settings({ [key("link")]: "1" }) }).text, "see");
  assert.equal(convertFlarumText(link, { hiding: settings({ [key("link")]: "2" }) }).text, "see the site");
  assert.deepEqual(convertFlarumText(link, { hiding: settings({}) }).text.match(/https:[^\s()\]]+/g), ["https://secret.example/a"]);
  assert.equal(convertFlarumText("<r><p>a <C><s>`</s>secret<e>`</e></C></p></r>", { hiding: settings({ [key("code")]: "1" }) }).text, "a");
  assert.ok(!convertFlarumText('<r><p>a <IMG src="https://a.example/secret.png">x</IMG></p></r>', { hiding: settings({ [key("image")]: "1" }) }).text.includes("secret"));
  const short = convertFlarumText("<t>12345secret</t>", { hiding: settings({ [key("post")]: "5" }) });
  assert.equal(short.text, "12345");
  assert.equal(short.hiddenParts, 1);
  // No add-on, or one that is switched off: all of it shows.
  assert.equal(flarumHiding(new Map([["extensions_enabled", "[]"], [key("link"), "1"]])).links, "shown");
});

test("Flarum: irony/login2see hides in the opening post only", () => {
  const hiding = flarumHiding(new Map([["extensions_enabled", '["irony-login2see"]']]));
  const text = "<r><p>a <LOGIN><s>[login]</s>words<e>[/login]</e></LOGIN></p></r>";
  assert.equal(convertFlarumText(text, { hiding, isFirst: true }).text, "a");
  assert.ok(convertFlarumText(text, { hiding, isFirst: false }).text.includes("words"));
});

test("Discourse: hide boxes, and footnotes nothing points at", () => {
  const box = (raw, hideBoxes) => convertDiscourseRaw(raw, false, { hideBoxes }).text;
  assert.equal(box("a\n\n[hide]\nsecret\n[/hide]\n\nb", 1), "a\n\nb");
  assert.equal(box("a\n[hide]secret[/hide]\nb", 1), "a\n\nb");
  assert.ok(box("a [hide]shown[/hide] b", 0).includes("shown"));
  assert.ok(!box("a [hide]secret[/hide] b", 1).includes("secret"));
  assert.ok(!box("a\n[hide]\nsecret without an end", 1).includes("secret"));
  assert.ok(box("[hide]\nshown\n[/hide]", null).includes("shown"));
  assert.equal(convertDiscourseRaw("a[^1]\n\n[^1]: shown\n\n[^2]: secret\n\n    secret too\n\nb").text.includes("secret"), false);
  assert.ok(convertDiscourseRaw("a[^1]\n\n[^1]: shown").text.includes("shown"));
  assert.ok(convertDiscourseRaw("a\n\n[^2]: shown", false, { footnotes: false }).text.includes("shown"));
});

test("walls of half-open footnotes and template questions are read in linear time", () => {
  const start = performance.now();
  convertDiscourseRaw("[^".repeat(100_000));
  phpbbCodes(["x", "[x]{TEXT}[/x]", `<xsl:choose>${'<xsl:when test="$S_IS_BOT">'.repeat(100_000)}</xsl:choose>`]);
  assert.ok(performance.now() - start < 5000);
});

test("a Discourse post keeps only what its old page showed, whatever the add-on is called", () => {
  const read = (raw, cooked) => asPageShowed(convertDiscourseRaw(raw), cooked);
  const boxed = read("found the spot\n\n[some-box]\n42\n\nsecret hill\n[/some-box]\n\nbring boots", '<p>found the spot</p><div class="box-placeholder" data-n="0"></div><p>bring boots</p>');
  assert.equal(boxed.text, "found the spot\n\nbring boots");
  assert.equal(boxed.hiddenParts, 1);
  assert.equal(read('by hand\n\n<div class="some-box">\n\nplace: secret\n\n</div>', "<p>by hand</p><div></div>").text, "by hand");
  assert.equal(read("all secret", "<p>log in to read this</p>").text, "");
  // Things that look different on the page, but were all there.
  for (const [raw, cooked] of [
    ['[quote="Zoë Bright, post:2, topic:3, username:zoe"]\nhello there\n[/quote]\n\nagreed', '<aside data-username="zoe"><div>zoe:</div><blockquote><p>hello there</p></blockquote></aside><p>agreed</p>'],
    ["```sql\nselect one\n```", '<pre><code class="lang-sql">select one</code></pre>'],
    ["https://www.youtube.com/watch?v=dQ-KETTLE_1", '<div class="lazy-video-container" data-video-id="dQ-KETTLE_1"></div>'],
    ["**bold** w<b>or</b>ld &hearts; [link](https://a.example/x)", '<p><strong>bold</strong> w<b>or</b>ld ♥ <a href="https://a.example/x">link</a></p>'],
  ]) assert.deepEqual(read(raw, cooked), convertDiscourseRaw(raw), raw);
});

test("Discourse: the settings of a code stay behind, a date keeps its day, time and place", () => {
  const read = (raw, cooked) => asPageShowed(convertDiscourseRaw(raw, false, { cooked }), cooked).text;
  assert.equal(read('[wrap=card note="secret"]\nsizes\n[/wrap]', '<div class="d-wrap" data-note="secret" data-wrap="card"><p>sizes</p></div>'), "sizes");
  assert.equal(read('hi [event name="secret" start="2024-01-02"] all', '<p>hi <span data-name="secret"></span> all</p>'), "hi  all");
  assert.equal(read('see you [date=2024-01-02 time=10:00:00 timezone="Europe/Rome" note="secret"]', "<p>see you <span>2024-01-02T09:00:00Z</span></p>"), "see you 2024-01-02 10:00:00 Europe/Rome");
  assert.equal(read("type `[wrap=card]` first", "<p>type <code>[wrap=card]</code> first</p>"), "type `[wrap=card]` first");
});

test("Discourse: a comment its page printed in full is text, words for old browsers are not", () => {
  const read = (raw, cooked) => asPageShowed(convertDiscourseRaw(raw, false, { cooked }), cooked).text;
  assert.equal(read("so <!-- one -- two --> it is", "<p>so &lt;!-- one – two → it is</p>"), "so <!-- one -- two --> it is");
  assert.equal(read("so <!-- one\n\ntwo --> it is", "<p>so &lt;!-- one</p><p>two → it is</p>"), "so <!-- one\n\ntwo --> it is");
  assert.equal(read("<!-->empty, the rest shows -->", "empty, the rest shows --&gt;"), "empty, the rest shows -->");
  assert.equal(read("so <!-- secret --> it is", "<p>so  it is</p>"), "so  it is");
  assert.equal(read("`<!--` so <!-- secret --> it is", "<p><code>&lt;!--</code> so  it is</p>"), "`<!--` so  it is");
  assert.equal(read("<ruby>word<rp>(secret</rp><rt>sound</rt></ruby>", "<p><ruby>word<rp>(secret</rp><rt>sound</rt></ruby></p>"), "wordsound");
  assert.equal(read("so <audio controls>secret</audio> it goes", '<p>so <audio controls="">secret</audio> it goes</p>'), "so  it goes");
});

test("a picture the old page didn't show stays behind too", () => {
  const sha = "1111111111111111111111111111111111111111";
  const raw = `look\n\n![](/uploads/default/original/1X/${sha}.png)`;
  assert.equal(asPageShowed(convertDiscourseRaw(raw), `<p>look</p><img src="//cdn.example/optimized/1X/${sha}_2_690x388.png">`).uploads.length, 1);
  const hidden = asPageShowed(convertDiscourseRaw(raw), "<p>look</p>");
  assert.deepEqual([hidden.uploads.length, hidden.hiddenParts], [0, 1]);
});

test("words from two boxes or two table cells never run together", () => {
  assert.equal(htmlToMarkup("<center>small</center><marquee>passing</marquee>").trim(), "small\npassing");
  assert.deepEqual(htmlToMarkup("<table><tr><td>one</td><th>two</th></tr><tr><td>three</td></tr></table>").split(/\s+/).filter(Boolean), ["one", "two", "three"]);
});
