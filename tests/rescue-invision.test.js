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

// Saved Invision pages (public/js/import-readers/pages/engines/invision.js):
// IPB 1.3 and its free hosts, 2.x, 3.x, Invision Community 4 and 5, lo-fi.
// Every page here is made up and written by hand; only its shape is real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHtml } from "../public/js/import-readers/pages/html-tree.js";
import { address, detect, id, read } from "../public/js/import-readers/pages/engines/invision.js";

const page = (html, url = "") => ({ url, html, at: null, from: "x.html", tree: parseHtml(html) });
const look = (html, url) => read(page(html, url));
const IF = "http://z1.freehost.example/Lantern/index.php";
const brief = (posts) => posts.map((p) => [p.id, p.author?.id, p.author?.name, p.at?.iso ?? p.at?.unix ?? p.at?.text]);
/** The message without what the reader wants dropped. */
function words(post) {
  const out = [];
  const go = (node) => {
    if (typeof node === "string") return void out.push(node);
    if (!post.drop?.includes(node)) for (const kid of node.kids) go(kid);
  };
  go(post.body);
  return out.join(" ").replace(/\s+/g, " ").trim();
}

const post13 = (id, who, date, text) => `<!--Begin Msg Number ${id}--><table width='100%'><tr>
 <td valign='middle' class='row4' width='1%'><a name='entry${id}'></a>${who}</td>
 <td class='row4'><div><img src='x.gif'><span class='postdetails'><b><a title='Link' href='#' onclick='link_to_post(${id}); return false;'>Posted:</a></b> ${date}</span></div></td></tr>
 <tr><td class='post1'><span class='postdetails'><br>Group: Members<br>Posts: 5<br>Member No.: 7<br>Joined: 4-November 04<br></span></td>
 <td class='post1'><!-- THE POST ${id} --><div class='postcolor'>${text}</div><br><br>--------------------<br><div class='signature'>sigword <a href='?showuser=99'>x</a></div></td></tr></table>`;
const nav13 = `<div id='navstrip'><a href='${IF}?act=idx'>Lantern Club</a> -&gt; <a href='${IF}?c=1'>Halls</a> -&gt; <a href='${IF}?showforum=3'>Lamps &amp; Oil</a></div>`;
const topic13 = `<html><head><title>Lantern Club -> Wicks, and more</title></head><body><div id='ipbwrapper'><div id='userlinks'>Welcome Guest ( <a href='${IF}?act=Login&CODE=00'>Log In</a> | <a href='${IF}?act=Reg&CODE=00'>Register</a> )</div>${nav13}
 <table><tr><td>Pages: (3) <a href='${IF}?showtopic=12&st=0'>1</a> <b>[2]</b> <a href='${IF}?showtopic=12&st=30'>3</a></td></tr></table>
 <div class='maintitle'><img src='x'> <b>Wicks, and more</b>, trimming</div>
 ${post13(101, `<span class='normalname'><a href='${IF}?showuser=7'>Ember</a></span>`, "Nov 4 2004, 06:12 PM", "one<br><br></div><table><tr><td><b>QUOTE</b> (Moth @ Nov 3 2004, 01:00 PM)</td></tr><tr><td id='QUOTE'>said</td></tr></table><div class='postcolor'>two<br><br><span class='edit'><b>Edited by</b> Ember on Nov 5 2004, 07:00 AM</span>")}
 ${post13(104, "<span class='unreg'>Moth</span>", "Yesterday, 10:41 PM", "three")}
 </div></body></html>`;

test("1.3 and its free hosts: a quote cuts the message in pieces, all of them count", () => {
  const f = look(topic13, `${IF}?showtopic=12&st=15`);
  assert.equal(f.kind, "topic");
  assert.equal(f.signedIn, false);
  assert.deepEqual(f.topic, { id: "12", title: "Wicks, and more", page: 2, pages: 3 });
  assert.deepEqual(f.board, { id: "3", name: "Lamps & Oil" });
  assert.deepEqual(f.parents, [{ id: "c1", name: "Halls" }]);
  assert.deepEqual(brief(f.posts), [["101", "7", "Ember", "Nov 4 2004, 06:12 PM"], ["104", undefined, "Moth", "Yesterday, 10:41 PM"]]);
  assert.equal(f.posts[1].author.guest, true);
  assert.equal(words(f.posts[0]), "one QUOTE (Moth @ Nov 3 2004, 01:00 PM) said two");
  assert.equal(f.posts[0].edited.text, "Nov 5 2004, 07:00 AM");
  assert.equal(f.posts[0].author.joined.text, "4-November 04");
  assert.equal(words(f.posts[1]), "three");
});

test("without an address the page still says which topic and page it is", () => {
  const f = look(topic13);
  assert.equal(f.topic.id, "12");
  assert.deepEqual([f.topic.page, f.topic.pages], [2, 3]);
});

const post2 = (id, { name = "Ember", uid = 7, date = "12.4.2006, 12:27", text = "body", n = 1 } = {}) => `<table class='ipbtable'><tr><td class='post_head'><a name="entry${id}"></a>
 <div id="post-member-${id}" class='popmenubutton-new-out'><span class="normalname"><a href='http://f.example/ipb/index.php?showuser=${uid}'>${name}</a></span></div>
 <div class='popupmenu-new' id='post-member-${id}_menu'><a href="http://f.example/ipb/index.php?showuser=${uid}">Profil</a> <a href="http://f.example/ipb/index.php?act=Msg&CODE=4&MID=${uid}">PN</a></div></td>
 <td class="post_head"><div><span class="postdetails"><img src='s.gif'> ${date}</span></div><div><span class="postdetails">Beitrag <a href="http://f.example/ipb/index.php?showtopic=40&view=findpost&p=${id}" onclick="link_to_post(${id}); return false;">#${n}</a></span></div></td></tr>
 <tr><td class="post2"><span class="postdetails">Gruppe: Mitglieder<br />Mitglied seit: 18.1.2006<br /></span></td>
 <td class="post2" id='post-main-${id}'><div class="postcolor" id='post-${id}'>${text}</div></td></tr></table>`;
const shell2 = (inside, user) => `<html><head><title>Öl kaufen - Laternen</title><script>var ipb_input_f = "8"; var ipb_input_t = "40"; var ipb_md5_check = "${user ? "0123456789abcdef0123456789abcdef" : "880ea6a14ea49e853634fbdc5015a024"}";</script></head><body><div id="ipbwrapper">
 <div id="userlinks">${user ? "<a href='http://f.example/ipb/index.php?showuser=7'>Ember</a> (<a href='http://f.example/ipb/index.php?act=Login&amp;CODE=03'>Abmelden</a>)" : "<a href='http://f.example/ipb/index.php?act=Login&amp;CODE=00'>Anmelden</a>"}</div>
 <div id="navstrip"><a href="http://f.example/ipb/index.php?act=idx">Laternen</a> &gt; <a href="http://f.example/ipb/index.php?showforum=2">Hallen</a> &gt; <a href="http://f.example/ipb/index.php?showforum=8">Handel</a></div>${inside}</div></body></html>`;

test("2.x in German: names, dates, numbers and quotes need no English", () => {
  const f = look(shell2(`<div class="maintitle"><b>Öl kaufen</b>, Preise</div>${post2(501, { text: "hallo <div class='quotetop'>ZITAT(Moth @ 11.4.2006, 09:00) <a href='index.php?act=findpost&amp;pid=480'><img src='p.gif'></a></div><div class='quotemain'>alt</div>neu<div class='edit'>Der Beitrag wurde von <b>Ember</b> bearbeitet: 13.4.2006, 08:01</div>" })}${post2(502, { name: "Moth", uid: 9, n: 2 })}`), "http://f.example/ipb/index.php?showtopic=40");
  assert.deepEqual(brief(f.posts), [["501", "7", "Ember", "12.4.2006, 12:27"], ["502", "9", "Moth", "12.4.2006, 12:27"]]);
  assert.deepEqual(f.posts.map((p) => p.number), [1, 2]);
  assert.deepEqual(f.posts[0].quotes, ["480"]);
  assert.equal(f.posts[0].edited.text, "13.4.2006, 08:01");
  assert.equal(f.posts[0].author.joined.text, "18.1.2006");
  assert.ok(!words(f.posts[0]).includes("bearbeitet"));
  assert.deepEqual([f.topic.title, f.topic.page, f.topic.pages, f.board.id, f.signedIn], ["Öl kaufen", 1, 1, "8", false]);
});

test("a log-out link means signed in, but not one a post links to", () => {
  const url = "http://f.example/ipb/index.php?showtopic=40";
  assert.equal(look(shell2(post2(501), true), url).signedIn, true);
  assert.equal(look(shell2(post2(501, { text: "<a href='index.php?act=Login&CODE=03'>klick</a>" })), url).signedIn, false);
});

test("a theme with all posts as rows of one table keeps every name with its own post", () => {
  const row = (id, name) => `<tr><td><a name='entry${id}'></a><span class='normalname'><a href='?showuser=${id}0'>${name}</a></span></td><td>Jan ${id} 2005, 10:0${id} AM</td></tr><tr><td colspan='2'><div class='postcolor'>t${id}</div></td></tr>`;
  const f = look(`<div id='navstrip'><a href='?showforum=3'>B</a></div><table>${row(1, "Ann")}${row(2, "Bo")}${row(3, "Cy")}</table>`, `${IF}?showtopic=5`);
  assert.deepEqual(brief(f.posts), [["1", "10", "Ann", "Jan 1 2005, 10:01 AM"], ["2", "20", "Bo", "Jan 2 2005, 10:02 AM"], ["3", "30", "Cy", "Jan 3 2005, 10:03 AM"]]);
});

test("a private message and a search result are no topic", () => {
  assert.equal(look(shell2(post2(501), true), "http://f.example/ipb/index.php?act=Msg&CODE=03&VID=in&MSID=501").kind, "other");
  assert.equal(look(shell2(post2(501)), "http://f.example/ipb/index.php?act=Search&CODE=show&searchid=1").kind, "other");
  assert.equal(look(`<body data-pageapp="core"><div id="comment-5_wrap" data-commentapp="core" data-commentid="5"><div data-role="commentContent">psst</div></div></body>`, "https://f.example/messenger/3/").posts, undefined);
});

const post3 = (id, { name = "Ember", uid = 7, extra = "", text = "<p>body</p>", cls = "" } = {}) => `<a id='entry${id}'></a><div class='post_block hentry ${cls}' id='post_id_${id}'><div class='post_wrap'>
 <h3><span class="author vcard">${uid ? `<a class="url fn" hovercard-id="${uid}" href='http://f.example/user/${uid}-ember/'>${name}</a>` : name}</span><span class='post_id'><a href='http://f.example/topic/40-oil/?p=${id}'>#21</a></span></h3>
 <div class='post_body'><p class='posted_info'>Posted <abbr class="published" title="2012-08-08T12:00:00+00:00">08 August 2012 - 12:00 PM</abbr></p>
 <div itemprop="commentText" class='post entry-content'>${text}</div>${extra}<div class='signature'>sigword</div></div></div></div>`;

test("3.x: friendly addresses, ids of quotes, the attach box, a stub for an ignored post", () => {
  const f = look(`<html><head><title>Oil - Lamps - Lantern Club</title><script>ipb.vars['member_id'] = parseInt( 7 ); ipb.vars['secure_hash'] = '0123456789abcdef0123456789abcdef';</script></head><body id='ipboard_body'>
   <ol id='breadcrumb'><li><a href='http://f.example/'>Lantern Club</a></li><li><a href='http://f.example/forum/2-halls/'>Halls</a></li><li><a href='http://f.example/forum/8-lamps/'>Lamps</a></li><li>Oil</li></ol>
   <h1 class='ipsType_pagetitle'>Oil</h1><ul class='pages'><li class='page'><a href='http://f.example/topic/40-oil/'>1</a></li><li class='page active'>2</li></ul>
   ${post3(601, { text: `<blockquote class="ipsBlockquote" data-author="Moth" data-cid="590"><p>old</p></blockquote><p>new</p><br><p class='edit'>Edited by Ember, 09 August 2012 - 01:00 PM.</p>`, extra: `<div id='attach_wrap'><h4>Attached Files</h4><ul><li><a href="http://f.example/index.php?app=core&amp;module=attach&amp;section=attach&amp;attach_id=77" title="Download"><img src='z.gif'></a> <a href="http://f.example/index.php?app=core&amp;module=attach&amp;section=attach&amp;attach_id=77"><strong>plan.zip</strong></a> 12K</li></ul></div>` })}
   ${post3(602, { name: "Guest_Moth_*", uid: 0 })}
   <div class='post_block post_ignore' id='post_id_603'>You ignore <a href='http://f.example/user/9-moth/'>Moth</a>. <a href='#' id='unhide_post_603'>Show</a></div>
   ${post3(604, { cls: "moderated" })}</body></html>`, "http://f.example/topic/40-oil/page__st__20");
  assert.equal(f.signedIn, true);
  assert.deepEqual([f.topic.id, f.topic.title, f.topic.page, f.topic.pages], ["40", "Oil", 2, 2]);
  assert.deepEqual(brief(f.posts).slice(0, 2), [["601", "7", "Ember", "2012-08-08T12:00:00+00:00"], ["602", undefined, "Guest_Moth_*", "2012-08-08T12:00:00+00:00"]]);
  assert.deepEqual(f.posts[0].quotes, ["590"]);
  assert.deepEqual(f.posts[0].attachments, [{ id: "77", name: "plan.zip", url: "http://f.example/index.php?app=core&module=attach&section=attach&attach_id=77", image: false }]);
  assert.equal(words(f.posts[0]), "old new");
  assert.equal(f.posts[0].edited.text, "09 August 2012 - 01:00 PM");
  assert.deepEqual([f.posts[2].id, f.posts[2].ignored, f.posts[2].body], ["603", true, undefined]);
  assert.equal(f.posts[3].memberOnly[0], f.posts[3].body, "a post only staff saw");
});

const post4 = (id, { name = "Ember", uid = 7, text = "<p>body</p>", bare = false } = {}) => `<a id="comment-${id}"></a><article id="elComment_${id}" class="cPost ipsComment">
 <aside class="ipsComment_author cAuthorPane"><h3 class="cAuthorPane_author"><strong>${uid ? `<a href="https://f.example/profile/${uid}-x/">${name}</a>` : name}</strong></h3><ul><li data-role="joined">Joined <time datetime="2010-01-01T00:00:00Z">2010</time></li></ul></aside>
 <div id="comment-${id}_wrap" data-commentapp="forums" data-commentid="${id}" ${bare ? "" : `data-quotedata='{"userid":${uid || "null"},"username":"${name}","timestamp":1514808000,"contentapp":"forums","contentid":40,"contentcommentid":${id}}'`}>
 <div class="ipsComment_meta"><a href="https://f.example/topic/40-oil/?do=findComment&amp;comment=${id}">Posted <time datetime="2018-01-01T12:00:00Z">January 1, 2018</time></a></div>
 <div data-role="commentContent" class="ipsType_richText">${text}<span data-excludequote><strong>Edited <time datetime="2018-01-02T09:00:00Z">January 2, 2018</time> by ${name}</strong></span></div>
 <ul class="ipsReact_reactions"><li><a href="https://f.example/profile/99-liker/">Liker</a></li></ul><div data-role="memberSignature">sigword</div></div></article>`;
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
const shell4 = (inside, { member = 0, head = "", crumb = true } = {}) => `<html><head><title>Oil - Page 2 - Lamps - Lantern Club</title>${head}<script>var ipsSettings = { baseURL: "//f.example/", memberID: ${member}, csrfKey: "x" };</script></head>
 <body ${member ? "data-loggedin" : ""} data-pageapp="forums" data-pagelocation="front" data-pagemodule="forums" data-pagecontroller="topic" data-pageid="40">
 ${crumb ? `<nav class="ipsBreadcrumb"><ul data-role="breadcrumbList"><li><a href="https://f.example/">Forums</a></li><li><a href="https://f.example/forum/2-halls/">Halls</a></li><li><a href="https://f.example/forum/8-lamps/">Lamps</a></li><li>Oil</li></ul></nav>` : ""}${inside}</body></html>`;

test("4.x: the quote data carries id, name and time", () => {
  const f = look(shell4(`<h1 class="ipsType_pageTitle"><span><i class="fa fa-lock"></i></span> <span class="ipsType_break"><span>Oil</span></span></h1>
   <ul class="ipsPagination" data-pages="3"><li><a href="https://f.example/topic/40-oil/" data-page="1">1</a></li><li class="ipsPagination_page ipsPagination_active"><a href="https://f.example/topic/40-oil/page/2/" data-page="2">2</a></li><li><a href="https://f.example/topic/40-oil/page/3/" data-page="3">3</a></li></ul>
   <div data-role="recommendedComments"><div class="ipsBox" data-commentid="701"><div class="ipsType_richText">body</div></div></div>
   ${post4(701, { text: `<blockquote class="ipsQuote" data-ipsquote-username="Moth" data-ipsquote-contentcommentid="690"><div class="ipsQuote_citation">Moth said</div><p>old</p></blockquote><p>new <a class="ipsAttachLink" data-fileid="5" href="https://f.example/applications/core/interface/file/attachment.php?id=5">plan.zip</a></p>` })}${post4(702, { name: "Guest Moth", uid: 0 })}`), "https://f.example/topic/40-oil/page/2/");
  assert.deepEqual(brief(f.posts), [["701", "7", "Ember", "2018-01-01T12:00:00Z"], ["702", undefined, "Guest Moth", "2018-01-01T12:00:00Z"]]);
  assert.deepEqual(f.topic, { id: "40", title: "Oil", page: 2, pages: 3, locked: true });
  assert.deepEqual([f.signedIn, f.board.id, f.parents[0].id], [false, "8", "2"]);
  assert.deepEqual([f.posts[0].edited.iso, f.posts[0].quotes, f.posts[0].attachments[0].id], ["2018-01-02T09:00:00Z", ["690"], "5"]);
  assert.equal(words(f.posts[0]), "Moth said old new plan.zip");
  assert.equal(look(shell4(post4(701), { member: 7 }), "https://f.example/topic/40-oil/").signedIn, true);
});

test("4.x with a stripped theme: JSON-LD fills what the page no longer shows", () => {
  const head = ld({ "@type": "DiscussionForumPosting", headline: "Oil", url: "https://f.example/topic/40-oil/", pageStart: 1, pageEnd: 4, dateCreated: "2018-01-01T12:00:00+0000", author: { name: "Ember", url: "https://f.example/profile/7-x/" },
    interactionStatistic: [{ interactionType: "http://schema.org/CommentAction", userInteractionCount: 61 }],
    comment: [{ "@id": "https://f.example/topic/40-oil/#comment-702", dateCreated: "2018-01-01T13:00:00+0000", author: { name: "Moth", url: "https://f.example/profile/9-x/" } }] })
    + ld({ "@type": "BreadcrumbList", itemListElement: [{ position: 1, item: { "@id": "https://f.example/forum/8-lamps/", name: "Lamps" } }] });
  const bare = (id) => `<section id="elComment_${id}"><div data-role="commentContent"><p>t${id}</p></div></section>`;
  const f = look(shell4(bare(701) + bare(702), { head, crumb: false }), "https://f.example/topic/40-oil/");
  assert.deepEqual(brief(f.posts), [["701", "7", "Ember", "2018-01-01T12:00:00+0000"], ["702", "9", "Moth", "2018-01-01T13:00:00+0000"]]);
  assert.deepEqual([f.topic.title, f.topic.pages, f.topic.postCount, f.board.name], ["Oil", 4, 62, "Lamps"]);
});

test("a lo-fi page has no post ids: it says the number instead", () => {
  const f = look(`<html><head><title>Lantern Club &gt; Oil</title></head><body><div id='largetext'>Full Version: <a href='http://f.example/index.php?showtopic=40'>Oil</a></div>
   <div class='ipbnav'><a href='http://f.example/lofiversion/index.php'>Lantern Club</a> &gt; <a href='http://f.example/lofiversion/index.php/f8.html'>Lamps</a></div><div>Pages: <a href='http://f.example/lofiversion/index.php/t40.html'>1</a>, 2</div>
   <div class='postwrapper'><div class='posttopbar'><div class='postname'>Ember</div><div class='postdate'>Nov 4 2004, 06:12 PM</div></div><div class='postcontent'>one</div></div></body></html>`, "http://f.example/lofiversion/index.php/t40-50.html");
  assert.deepEqual([f.kind, f.topic.id, f.topic.page, f.topic.pages, f.board.id, f.topic.title], ["topic", "40", 2, 2, "8", "Oil"]);
  assert.deepEqual([f.posts[0].id, f.posts[0].number, f.posts[0].author.name, f.posts[0].at.text], [undefined, 51, "Ember", "Nov 4 2004, 06:12 PM"]);
  assert.equal(f.signedIn, undefined, "nothing on it tells");
});

test("ZetaBoards: a post is a few rows, its id on the first", () => {
  const row = (id, uid, name) => `<tr id="post-${id}"><td class="c_username"><a class="member" href="http://z.example/Lantern/profile/${uid}/">${name}</a></td><td class="c_postinfo"><span class="left">Nov 4 2010, 06:12 PM</span><span class="right"><a href="http://z.example/Lantern/single/?p=${id}&amp;t=40">Post #${id - 800}</a></span></td></tr>
   <tr><td class="c_user"><dl class="user_info"><dt>Posts:</dt><dd>3</dd></dl></td><td class="c_post">text${id}<div class="editby">Edited by <a href="http://z.example/Lantern/profile/${uid}/">${name}</a>, Nov 5 2010, 07:00 AM.</div></td></tr><tr><td></td><td class="c_sig">sigword</td></tr><tr class="c_postfoot"><td></td></tr>`;
  const f = look(`<html><head><title>Oil - Lantern</title></head><body><div id="top_info"><a href="http://z.example/Lantern/login/">Log In</a></div><table id="nav"><tr><td><a href="http://z.example/Lantern/index/">Lantern</a> &gt; <a href="http://z.example/Lantern/forum/2/">Halls</a> &gt; <a href="http://z.example/Lantern/forum/8/">Lamps</a></td></tr></table>
   <ul class="cat-pages"><li><span>1</span></li><li><a href="http://z.example/Lantern/topic/40/2/">2</a></li></ul><table class="topic" id="topic_viewer"><thead><tr><th>Oil</th></tr></thead>${row(801, 7, "Ember")}${row(802, 9, "Moth")}</table></body></html>`, "http://z.example/Lantern/topic/40/1/");
  assert.deepEqual(brief(f.posts), [["801", "7", "Ember", "Nov 4 2010, 06:12 PM"], ["802", "9", "Moth", "Nov 4 2010, 06:12 PM"]]);
  assert.deepEqual([f.topic.title, f.topic.page, f.topic.pages, f.board.id, f.signedIn, words(f.posts[1])], ["Oil", 1, 2, "8", false, "text802"]);
});

test("a board page: topics, pinned, locked, moved, a guest's topic, and boards inside it", () => {
  const row = (id, { icon = "f_norm", who = `<a href='${IF}?showuser=7'>Ember</a>`, replies = `<a href='javascript:who_posted(${id});'>14</a>`, views = 90, title = `T${id}` } = {}) => `<tr><td><img src='s/${icon}.gif'></td><td>&nbsp;</td><td><a href='${IF}?showtopic=${id}' title='x'>${title}</a> <a href='${IF}?showtopic=${id}&st=15'>2</a><br><span class='desc'>d</span></td><td>${who}</td><td>${replies}</td><td>${views}</td><td>Nov 4 2004, 06:12 PM<br><a href='${IF}?showtopic=${id}&view=getlastpost'>Last</a>: <a href='${IF}?showuser=9'>Moth</a></td></tr>`;
  const f = look(`<html><head><title>Lantern Club -> Lamps &amp; Oil</title></head><body>${nav13}
   <div class='maintitle'>In here</div><table><tr><td><img src='s/bf_new.gif'></td><td><b><a href='${IF}?showforum=5'>Matches</a></b><br>d</td><td>12</td><td>1,099</td><td>Nov 4<br><a href='${IF}?showtopic=77&view=getlastpost'>Last one</a></td></tr></table>
   <table>${row(20, { icon: "f_pinned" })}${row(21, { icon: "f_closed", who: "Wanderer" })}${row(22, { icon: "f_moved", replies: "--", views: "--" })}</table></body></html>`, `${IF}?showforum=3`);
  assert.equal(f.kind, "board");
  assert.deepEqual(f.board, { id: "3", name: "Lamps & Oil" });
  assert.deepEqual(f.boards, [{ id: "5", name: "Matches", parentId: "3", topicCount: 12, postCount: 1111 }]);
  assert.deepEqual(f.topics, [
    { id: "20", title: "T20", boardId: "3", postCount: 15, pinned: true, author: { id: "7", name: "Ember" } },
    { id: "21", title: "T21", boardId: "3", postCount: 15, locked: true, author: { name: "Wanderer", guest: true } },
    { id: "22", title: "T22", boardId: "3", movedTo: "22", author: { id: "7", name: "Ember" } },
  ]);
});

test("the index of 4.x: a category, its boards, a board inside a board", () => {
  const f = look(`<html><head><title>Forums - Lantern Club</title></head><body data-pageapp="forums" data-pagecontroller="index" data-pagemodule="forums"><ol><li class="cForumRow" data-categoryid="2"><h2><a href="#" data-action="toggle"></a><a href="https://f.example/forum/2-halls/">Halls</a></h2>
   <ol><li class="cForumRow ipsDataItem" data-forumid="8"><div><h4><a href="https://f.example/forum/8-lamps/">Lamps</a></h4><ul class="ipsDataItem_subList"><li><a href="https://f.example/forum/9-wicks/">Wicks</a></li></ul></div>
   <dl><dt class="ipsDataItem_stats_number">1.2k</dt></dl><ul class="ipsDataItem_lastPoster"><li><a href="https://f.example/topic/40-oil/?do=getNewComment">Oil</a></li></ul></li></ol></li></ol></body></html>`, "https://f.example/");
  assert.equal(f.kind, "index");
  assert.deepEqual(f.boards, [{ id: "2", name: "Halls" }, { id: "8", name: "Lamps", parentId: "2" }, { id: "9", name: "Wicks", parentId: "8" }]);
  assert.equal(f.topics, undefined);
});

test("no permission closes what the address names, never more", () => {
  const wall = `<div id='ipbwrapper'><div class='maintitle'>Board Message</div><div class='errorwrap'>Sorry</div><form action='index.php'><input type='hidden' name='act' value='Login'><input type='hidden' name='CODE' value='01'><input name='UserName'></form></div>`;
  assert.deepEqual(look(wall, `${IF}?showtopic=12`).closed, { what: "topic", id: "12" });
  assert.deepEqual(look(wall, `${IF}?showforum=3`).closed, { what: "board", id: "3" });
  assert.deepEqual(look(wall, `${IF}`).closed, { what: "site" });
  const unsure = look(wall);
  assert.deepEqual([unsure.kind, unsure.closed], ["closed", undefined]);
  assert.deepEqual(look(`<body data-pageapp="forums"><section id="elError"><h1>Sorry</h1></section></body>`, "https://f.example/topic/40-oil/").closed, { what: "topic", id: "40" });
});

test("addresses of every age", () => {
  const at = (s) => address(s, "http://f.example/forum/index.php");
  assert.deepEqual(at("index.php?s=abc&act=ST&f=3&t=12&st=15&#entry9"), { topic: "12", st: 15, post: "9" });
  assert.deepEqual(at("/index.php?/topic/12-a-b/page-3"), { topic: "12", page: 3 });
  assert.deepEqual(at("/topic/12-a-b/page__st__40__p__77"), { topic: "12", st: 40, post: "77" });
  assert.deepEqual(at("/topic/12-a/?page=2#comment-8"), { topic: "12", page: 2, post: "8" });
  assert.deepEqual(at("?app=forums&module=forums&section=findpost&pid=8"), { post: "8" });
  assert.deepEqual(at("?app=forums&module=forums&controller=forums&id=8"), { board: "8" });
  assert.deepEqual(at("?act=Profile&CODE=03&MID=5"), { user: "5" });
  assert.deepEqual(at("/lofiversion/index.php?f8-150.html"), { board: "8", st: 150, lofi: true });
  assert.deepEqual(at("http://["), {});
});

test("other software is left alone", () => {
  assert.equal(detect(page("<html><body><div id='p1' class='postbody'><a href='viewtopic.php?t=1'>x</a></div></body></html>", "http://f.example/viewtopic.php?t=1")), 0);
  assert.equal(look("<p>hello</p>", "http://f.example/"), null);
  assert.ok(detect(page(topic13, `${IF}?showtopic=12`)) > 0.8);
  assert.equal(id, "invision");
});

const SITE = "https://f.example";
const trail3 = `<ol id='breadcrumb'><li><a href='${SITE}/'>Lantern Club</a></li><li><a href='${SITE}/forum/12-lamps/'>Lamps</a></li><li><a href='${SITE}/forum/13-wicks/'>Wicks</a></li></ol>`;
const page3 = (inside, title) => `<html><head><title>${title}</title></head><body id='ipboard_body'><div id='ipbwrapper'>${inside}</div></body></html>`;

test("a topic may be called what a board above it is called", () => {
  const post = `<div class='post_block' id='post_id_5'><span class='author vcard'><a href='${SITE}/user/7-ember/'>Ember</a></span><div class='post entry-content'>x</div></div>`;
  const named = page3(`${trail3}<h1 class='ipsType_pagetitle'>Lamps</h1>${post}`, "Lamps - Wicks - Lantern Club");
  assert.equal(look(named, `${SITE}/topic/9-lamps/`).topic.title, "Lamps");
  const bare = page3(`${trail3}<div class='big'>Lamps</div>${post}`, "Lamps - Wicks - Lantern Club");
  assert.equal(look(bare, `${SITE}/topic/9-lamps/`).topic.title, "Lamps");
});

test("a member whose name is a day, and the day a post was written, are no day of joining", () => {
  const f = look(page3(`${trail3}<h1>Oil</h1><div class='post_block' id='post_id_5'><span class='author vcard'><a href='${SITE}/user/7-x/'>May 5 2005</a></span>
   <a href='${SITE}/topic/9-oil/#entry5'><time datetime='2006-01-02T03:04:05Z'>January 2, 2006</time></a><div class='post entry-content'>x</div>
   <div class='ipsLikeBar'><a href='${SITE}/user/8-y/'>June 6 2005</a> likes this</div></div>`, "Oil - Lantern Club"), `${SITE}/topic/9-oil/`);
  assert.deepEqual(f.posts[0].author, { id: "7", name: "May 5 2005" });
});

test("a page with nothing but an ignored post is still a page of its topic", () => {
  const f = look(page3(`${trail3}<h1>Oil</h1><div class='post_block post_ignore' id='post_id_5'>ignored <a href='#' id='unhide_post_5'>View it</a></div>`, "Oil - Lantern Club"), `${SITE}/topic/9-oil/`);
  assert.equal(f.kind, "topic");
  assert.deepEqual(f.posts, [{ id: "5", ignored: true }]);
});

test("3.x index: a button beside the first category does not make it a trail", () => {
  const f = look(page3(`<div class='category_block'><h3 class='maintitle'><a class='toggle' href='#'>Toggle</a> <a href='${SITE}/forum/1-halls/'>Halls</a></h3>
   <table><tr class='row1'><td></td><td class='col_c_forum'><h4><a href='${SITE}/forum/12-lamps/'>Lamps</a></h4></td><td class='col_c_stats'></td><td class='col_c_post'></td></tr></table></div>`, "Lantern Club"), `${SITE}/`);
  assert.deepEqual(f.boards, [{ id: "1", name: "Halls" }, { id: "12", name: "Lamps", parentId: "1" }]);
});

test("5: the starter of a topic, though a hidden link over the whole row comes first", () => {
  const f = look(`<body data-pageapp="forums" data-pagecontroller="forums" data-pageid="12"><ol><li class="ipsData__item" data-rowid="9"><a href="${SITE}/topic/9-oil/" class="ipsLinkPanel" aria-hidden="true"><span>Oil</span></a>
   <div class="ipsData__main"><h4><a href="${SITE}/topic/9-oil/">Oil</a></h4><p><a href="${SITE}/profile/7-ember/">Ember</a></p></div></li></ol></body>`, `${SITE}/forum/12-lamps/`);
  assert.deepEqual(f.topics[0].author, { id: "7", name: "Ember" });
});

test("no address: the answer button names topic and board; 2.x says how many pages there are", () => {
  const f = look(`<html><head><title>Oil</title></head><body><div id='ipbwrapper'><a href='${IF}?act=Post&CODE=02&f=3&t=12'>Reply</a>
   <span class='pagelink' id='page-jump'>14 pages</span><span class='pagecurrent'>1</span><span class='pagelink'><a href='${IF}?showtopic=12&st=15'>2</a></span>
   ${post13(101, "<span class='unreg'>Moth</span>", "Nov 4 2004, 06:12 PM", "one")}</div></body></html>`);
  assert.equal(f.board.id, "3");
  assert.deepEqual([f.topic.id, f.topic.page, f.topic.pages], ["12", 1, 14]);
});
