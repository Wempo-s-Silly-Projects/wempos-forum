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

// Saved vBulletin pages (public/js/import-readers/pages/engines/vbulletin.js).
// Every page here is written by hand; the names and posts are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHtml } from "../public/js/import-readers/pages/html-tree.js";
import * as vbulletin from "../public/js/import-readers/pages/engines/vbulletin.js";

const { detect, read } = vbulletin;
const page = (url, html) => ({ url, html, at: null, from: "a.html", tree: parseHtml(html) });
const guest = '<script>var SECURITYTOKEN = "guest";</script>';
const member = '<script>var SECURITYTOKEN = "1290000000-0f0f";</script><a href="login.php?do=logout&amp;logouthash=1">Raus</a>';
const text = (post) => post.body.text;

const three = (id, n, name, message, more = "") => `<div id="edit${id}"><table id="post${id}"><tr><td class="thead"><a name="post${id}"><img src="images/statusicon/post_old.gif" alt="Old"></a>
  01-0${n}-2008, 03:04 PM</td><td>#<a href="showpost.php?p=${id}&amp;postcount=${n}" id="postcount${id}" name="${n}"><strong>${n}</strong></a></td></tr>
  <tr><td><div id="postmenu_${id}">${name}</div><div>Join Date: Jan 2005</div><div>Posts: 12</div></td></tr>
  <tr><td id="td_post_${id}"><div id="post_message_${id}">${message}</div>${more}</td></tr></table></div>`;
const topic3 = (inside, head = guest) => `<html><head><meta name="generator" content="vBulletin 3.8.4">${head}<title>Glue - Rod Board</title></head><body>
  <span class="navbar"><a href="index.php">Rod Board</a></span> <span class="navbar">&gt; <a href="forumdisplay.php?f=1">Workshop</a></span> <span class="navbar">&gt; <a href="forumdisplay.php?f=3">Tips</a></span>
  <table><tr><td class="navbar"><strong>Glue</strong></td></tr></table>
  <div class="pagenav"><table><tr><td>Page 2 of 14</td><td><span title="Showing results 11 to 20 of 131"><strong>2</strong></span></td><td><a href="showthread.php?t=77&amp;page=3">3</a></td></tr></table></div>
  <div id="posts">${inside}<div id="lastpost"></div></div>
  <a href="printthread.php?t=77">Print</a><a href="showthread.php?t=5">Something similar</a>
  <div>All times are GMT +1. The time now is <span class="time">03:20 PM</span>.</div></body></html>`;

test("a 3.x topic page: who, when, what, where", () => {
  const quote = '<div style="margin:20px"><div class="smallfont">Quote:</div><table><tr><td class="alt2"><div>Originally Posted by <strong>Kim</strong> <a href="showthread.php?p=345#post345" rel="nofollow"><img src="images/buttons/viewpost.gif"></a></div><div>first words</div></td></tr></table></div>';
  const p = page("http://f.example/showthread.php?t=77&page=2", topic3(
    three(345, 1, '<a class="bigusername" href="member.php?u=5">Kim</a>', "first words")
    + three(350, 2, "Passer-by", `${quote}second, see <a href="showthread.php?p=12#post12">that</a> 05-05-2005, 05:05 PM`,
      '<fieldset><a href="attachment.php?attachmentid=9&amp;d=1">plan.zip</a></fieldset><div>__________________<br>my signature</div><div class="smallfont"><em>Last edited by Kim; 01-02-2008 at <span class="time">03:09 PM</span>.</em></div>'),
  ));
  assert.ok(detect(p) > 0.9);
  assert.equal(vbulletin.id, "vbulletin");
  const facts = read(p);
  assert.equal(facts.engine, "vbulletin");
  assert.equal(facts.kind, "topic");
  assert.equal(facts.signedIn, false);
  assert.equal(facts.siteName, "Rod Board");
  assert.match(facts.zone, /GMT \+1/);
  assert.deepEqual(facts.topic, { id: "77", title: "Glue", page: 2, pages: 14, postCount: 131 });
  assert.deepEqual([facts.board.id, facts.board.name, facts.parents.map((b) => b.id)], ["3", "Tips", ["1"]]);
  const [a, b] = facts.posts;
  assert.deepEqual([a.id, a.number, a.author, a.at, text(a)], ["345", 1, { id: "5", name: "Kim", joined: { text: "Jan 2005" } }, { text: "01-01-2008, 03:04 PM" }, "first words"]);
  assert.deepEqual([b.id, b.number, b.author.name, b.author.guest, b.author.id], ["350", 2, "Passer-by", true, undefined]);
  assert.deepEqual(b.quotes, ["345"]);
  assert.deepEqual(b.attachments, [{ id: "9", name: "plan.zip", url: "http://f.example/attachment.php?attachmentid=9&d=1", image: false }]);
  assert.equal(b.edited.text, "01-02-2008 at 03:09 PM");
  assert.doesNotMatch(text(b), /signature|edited/);
});

test("the first post's date survives a theme that moves it below the message", () => {
  const p = page("", `${guest}<table><tr><td><div id="td_post_8"><div id="post_message_8">hi 05-05-2005, 05:05 PM</div></div>
    <p><b id="postmenu_8"><a href="members/5-kim.html">Kim</a></b> <a name="post8"></a>14th June 2008, 09:10</p></td></tr>
    <tr><td><div id="td_post_9"><div id="post_message_9">ho</div></div><p><b id="postmenu_9"><a href="members/lee.html">Lee</a></b> <a name="post9"></a>Gestern, 09:11</p></td></tr></table>`);
  assert.deepEqual(read(p).posts.map((x) => [x.id, x.author.id, x.author.name, x.author.guest, x.at.text]), [["8", "5", "Kim", undefined, "14th June 2008, 09:10"], ["9", undefined, "Lee", undefined, "Gestern, 09:11"]]);
});

test("stubs: deleted and ignored posts are said to be so, with no text", () => {
  const p = page("http://f.example/showthread.php?t=77", topic3(
    three(1, 1, "Kim", "words")
    + '<table id="post2"><tr><td><a name="post2"><img src="images/statusicon/trashcan.gif"></a> 01-02-2008, 03:04 PM</td></tr><tr><td><div id="postmenu_2"><a href="member.php?u=6">Lee</a></div>Weg, von <a href="member.php?u=1">Boss</a></td></tr></table>'
    + '<table id="post3"><tr><td><a name="post3"></a> 01-03-2008, 03:04 PM</td></tr><tr><td><div id="postmenu_3"><a href="member.php?u=7">Mo</a></div>Mo steht auf der <a href="profile.php?do=ignorelist">Liste</a></td></tr></table>', member));
  const facts = read(p);
  assert.equal(facts.signedIn, true);
  assert.deepEqual(facts.posts.map((x) => [x.id, x.deleted, x.ignored, x.author.name, x.body === undefined]), [["1", undefined, undefined, "Kim", false], ["2", true, undefined, "Lee", true], ["3", undefined, true, "Mo", true]]);
});

test("a post whose message isn't found is never called deleted", () => {
  const [post] = read(page("", `${guest}<table id="post2"><tr><td><a name="post2"></a>01-02-2008, 03:04 PM</td></tr><tr><td><div id="postmenu_2">Lee</div></td></tr></table>`)).posts;
  assert.deepEqual([post.id, post.deleted, post.body], ["2", undefined, undefined]);
});

test("a 4.x topic page, in a theme that renamed its classes", () => {
  const p = page("http://f.example/showthread.php?77-Glue-2009/page2", `<html id="vbulletin_html"><head><base href="http://f.example/forum/">${guest}<title>Glue 2009 - Seite 2</title></head><body>
    <div id="breadcrumb"><ul><li><a href="forum.php">Forum</a></li><li class="navbit"><a href="forumdisplay.php?3-Tips">Tips</a></li><li>Glue 2009</li></ul></div>
    <div id="pagination_top"><a href="javascript://">Seite 2 von 3</a> <a href="showthread.php?77-Glue-2009/page3">3</a></div>
    <div class="karte" id="post_345"><div id="post_message_345"><blockquote>words<br>more</blockquote></div>
    <a class="nick" href="member.php?5-Kim"><strong>Kim</strong></a><dl><dt>Registriert seit</dt><dd>02.01.2005</dd></dl>
    <a name="post345" href="showthread.php?77-Glue-2009&amp;p=345#post345" class="postcounter">#11</a><em>02.01.2012,&nbsp;<span class="time">15:04</span></em></div>
    <div class="karte" id="post_346"><div id="post_message_346"><blockquote>last</blockquote></div><span class="nick">Gast</span><em>02.01.2012, 15:05</em></div></body></html>`);
  const facts = read(p);
  assert.deepEqual([facts.topic.id, facts.topic.title, facts.topic.page, facts.topic.pages], ["77", "Glue 2009", 2, 3]);
  assert.deepEqual([facts.board.id, facts.board.name], ["3", "Tips"]);
  assert.deepEqual([facts.posts[0].number, facts.posts[0].author.id, facts.posts[0].author.name, facts.posts[0].author.joined.text, facts.posts[0].at.text, facts.posts[0].body.name], [11, "5", "Kim", "02.01.2005", "02.01.2012, 15:04", "blockquote"]);
  assert.deepEqual([facts.posts[1].author.name, facts.posts[1].author.guest], ["Gast", true]);
});

test("a 5.x topic page", () => {
  const p = page("https://f.example/forum/tips/77-glue", `<html><head><meta name="generator" content="vBulletin 5.6.4"><script>var pageData = {"channelid":"16","nodeid":"77","userid":"0","securitytoken":"guest"};</script><title>Glue - Rod Board</title></head><body>
    <ol id="breadcrumbs"><li><a class="crumb-link" href="https://f.example/">Home</a></li><li><a class="crumb-link" href="https://f.example/forum">Forum</a></li><li><a class="crumb-link" href="https://f.example/forum/tips">Tips</a></li><li>Glue</li></ol>
    <h1 class="main-title">Glue</h1><div class="pagenav" data-totalpages="2"><input class="js-pagenum" value="1"><a class="right-arrow" href="https://f.example/forum/tips/77-glue/page2"></a></div>
    <ul><li class="b-post js-post" data-node-id="77" data-node-publishdate="1700000000"><div class="author"><a href="https://f.example/member/5-kim" data-vbnamecard="5">Kim</a></div>
    <time itemprop="dateCreated" datetime="2023-11-14T23:13:20">11-14-2023, 11:13 PM</time><a class="b-post__count" href="#post77">#1</a><div class="js-post__content-text">words</div>
    <div class="edit">Last edited by <a href="https://f.example/member/1-boss">Boss</a>; <time datetime="2023-11-15T01:00:00">11-15-2023, 01:00 AM</time></div>
    <ul><li class="b-post b-comment js-post" data-node-id="79"><div class="author"><a href="https://f.example/member/6-lee" data-vbnamecard="6">Lee</a></div><time datetime="2023-11-16T01:00:00">11-16-2023, 01:00 AM</time><div class="js-post__content-text">a comment</div></li></ul></li></ul></body></html>`);
  const facts = read(p);
  assert.equal(facts.signedIn, false);
  assert.deepEqual([facts.topic.id, facts.topic.pages, facts.board.id, facts.board.name], ["77", 2, "16", "Tips"]);
  assert.deepEqual(facts.posts.map((x) => [x.id, x.number, x.author.id, x.author.name, x.at.iso, x.at.unix, text(x)]), [["77", 1, "5", "Kim", "2023-11-14T23:13:20", 1700000000, "words"], ["79", undefined, "6", "Lee", "2023-11-16T01:00:00", undefined, "a comment"]]);
  assert.equal(facts.posts[0].edited.iso, "2023-11-15T01:00:00");
});

test("a 3.x board page: sticky, closed, moved and plain topics, and boards below", () => {
  const row = (id, icon, title, n, more = "") => `<tr><td id="td_threadstatusicon_${id}"><img src="images/statusicon/${icon}.gif" id="thread_statusicon_${id}"></td><td id="td_threadtitle_${id}">${more}<a href="showthread.php?t=${id}" id="thread_title_${id}">${title}</a><div><span onclick="window.open('member.php?u=5', '_self')">Kim</span></div></td><td title="Replies: ${n}, Views: 9"><a href="showthread.php?p=${id}1#post${id}1"><img src="images/buttons/lastpost.gif"></a></td><td><a href="misc.php?do=whoposted&amp;t=${id}">${n}</a></td><td>9</td></tr>`;
  const facts = read(page("http://f.example/forumdisplay.php?f=3", `<meta name="generator" content="vBulletin 3.8.4">${guest}<span class="navbar"><a href="index.php">Rod Board</a></span><span class="navbar"><a href="forumdisplay.php?f=1">Workshop</a></span><td class="navbar"><strong>Tips</strong></td>
    <table><tr><td class="alt1Active" id="f15"><a href="forumdisplay.php?f=15"><strong>Old tips</strong></a><div>2 things</div></td><td>last: 01-02-2009</td><td>1,034</td><td>20,001</td></tr></table>
    <table id="threadslist"><tbody id="threadbits_forum_3">${row(7, "thread", "One", 4, '<img src="images/misc/sticky.gif">')}${row(8, "thread_hot_lock", "Two", 12)}
    <tr><td><img src="images/statusicon/thread_moved.gif" id="thread_statusicon_90"></td><td id="td_threadtitle_90"><a href="showthread.php?t=9" id="thread_title_9">Three</a></td><td>-</td><td>-</td></tr></tbody></table>`));
  assert.equal(facts.kind, "board");
  assert.deepEqual([facts.board, facts.parents.map((b) => b.id)], [{ id: "3", name: "Tips" }, ["1"]]);
  assert.deepEqual(facts.topics.map((t) => [t.id, t.title, t.postCount, t.pinned, t.locked, t.movedTo, t.lastPostId, t.author?.name]), [
    ["7", "One", 5, true, undefined, undefined, "71", "Kim"], ["8", "Two", 13, undefined, true, undefined, "81", "Kim"], ["90", "Three", undefined, undefined, undefined, "9", undefined, undefined]]);
  assert.deepEqual(facts.boards, [{ id: "15", name: "Old tips", parentId: "3", topicCount: 1034, postCount: 20001 }]);
});

test("the plain archive and the print view: no post ids, but who and when", () => {
  const archive = read(page("http://f.example/archive/index.php/t-77-p-2.html", `<title>Glue [Archive] - Rod Board</title><div id="navbar"><a href="http://f.example/archive/index.php">Rod Board</a> &gt; <a href="http://f.example/archive/index.php/f-3.html">Tips</a> &gt; Glue</div>
    <p class="largefont">View Full Version : <a href="http://f.example/showthread.php?t=77">Glue</a></p><div id="pagenumbers"><a href="t-77.html">1</a> [<b>2</b>] <a href="t-77-p-3.html">3</a></div>
    <div class="post"><div class="posttop"><div class="username">Kim</div><div class="date">01-02-2008, 03:04 PM</div></div><div class="posttext">words</div></div>`));
  assert.deepEqual([archive.topic, archive.board], [{ id: "77", title: "Glue", page: 2, pages: 3 }, { id: "3", name: "Tips" }]);
  assert.deepEqual(archive.posts.map((x) => [x.id, x.author, x.at.text, text(x)]), [[undefined, { name: "Kim" }, "01-02-2008, 03:04 PM", "words"]]);
  // Nothing on such a page says who saved it. It might be a member's.
  assert.equal(archive.signedIn, true);
  const print = read(page("http://f.example/printthread.php?t=77&pp=40", '<title>Rod Board - Glue</title><meta name="generator" content="vBulletin 3.8.4"><a href="index.php">Rod Board</a><a href="forumdisplay.php?f=3">Tips</a><a href="showthread.php?t=77"><strong>Glue</strong></a><table><tr><td class="page"><table><tr><td style="font-size:14pt">Kim</td><td class="smallfont">01-02-2008 03:04 PM</td></tr></table><hr><div>words</div></td></tr></table>'));
  assert.deepEqual([print.topic.id, print.topic.title, print.board.id], ["77", "Glue", "3"]);
  assert.deepEqual(print.posts.map((x) => [x.author.name, x.at.text, text(x)]), [["Kim", "01-02-2008 03:04 PM", "words"]]);
});

test("no permission closes a topic or board; a wrong address closes nothing", () => {
  const wall = (url, inside) => read(page(url, `<meta name="generator" content="vBulletin 3.8.4">${guest}<form action="login.php?do=login"><input name="vb_login_username" id="navbar_username"></form><td class="panelsurface"><div class="panel">${inside}</div></td>`));
  const login = 'Nein.<ol><li>a</li><li>b</li></ol><form action="login.php?do=login"><input name="vb_login_username"></form>';
  assert.deepEqual([wall("http://f.example/showthread.php?t=77", login).kind, wall("http://f.example/showthread.php?t=77", login).closed], ["closed", { what: "topic", id: "77" }]);
  assert.deepEqual(wall("http://f.example/forumdisplay.php?f=3", login).closed, { what: "board", id: "3" });
  assert.equal(wall("http://f.example/showthread.php?t=77", 'Kein Thema. <a href="sendmessage.php">Mail</a>').kind, "other");
  assert.deepEqual(wall("http://f.example/forumdisplay.php?f=3", '<form action="forumdisplay.php?do=doenterpwd&amp;f=3"><input type="password" name="newforumpwd"></form>').closed, { what: "board", id: "3" });
});

test("a page that doesn't show who saved it counts as a member's", () => {
  assert.equal(read(page("", three(1, 1, "Kim", "words"))).signedIn, true);
  assert.equal(read(page("", `${three(1, 1, "Kim", "words")}<input name="vb_login_username">`)).signedIn, false);
  // Somebody's post linking to the sign-up page proves nothing.
  assert.equal(read(page("", three(1, 1, "Kim", '<a href="register.php">x</a>'))).signedIn, true);
});

test("a number in a rewritten address is an id only where it can't be a part of a name", () => {
  const facts = read(page("http://f.example/tips-2004/77-top-10.html", `<div id="navbar" class="navbar"></div>${["mr-2009", "7-fan", "5-kim"].map((slug, i) => three(i + 1, i + 1, `<a class="bigusername" href="http://f.example/members/${slug}.html">${["Mr. 2009", "#7 Fan", "Kim"][i]}</a>`, "x")).join("")}`));
  assert.deepEqual(facts.posts.map((x) => x.author.id), [undefined, undefined, "5"]);
  assert.equal(facts.topic.id, "77");
});

test("printed 4.x pages number their posts: those are no post ids", () => {
  const facts = read(page("", '<meta name="generator" content="vBulletin 4.2.0"><h1><a href="http://f.example/showthread.php?77-Glue">Glue</a></h1><ul id="postlist"><li class="postbit blockbody" id="post_1"><div class="header"><div class="datetime">01-02-2012, 03:04 PM</div><span class="username">Kim</span></div><div class="content"><blockquote class="restore">words</blockquote></div></li></ul>'));
  assert.deepEqual(facts.posts.map((x) => [x.id, x.number, x.author.name, text(x)]), [[undefined, 1, "Kim", "words"]]);
});

test("a German edit note keeps its date in brackets, and is no post date", () => {
  const [post] = read(page("", three(8, 1, "Kim", "hi", '<div class="smallfont"><em>Geändert von Lee (02.01.2008 um 15:04 Uhr) Grund: um 11:11</em></div>'))).posts;
  assert.deepEqual([post.at.text, post.edited.text], ["01-01-2008, 03:04 PM", "02.01.2008 um 15:04"]);
});

test("a forum that shows days without a clock", () => {
  const li = '<li id="post_8"><div class="posthead"><span class="postdate"><span class="date">01-02-2012</span></span></div><a class="username" href="member.php?5-Kim">Kim</a><div id="post_message_8">hi</div></li>';
  assert.equal(read(page("", li)).posts[0].at.text, "01-02-2012");
});

test("a page with thousands of posts and links is read in seconds", () => {
  const many = Array.from({ length: 1500 }, (_, i) => three(i + 1, 1, '<a class="bigusername" href="member.php?u=5">Kim</a>', '<a href="x.php">x</a>')).join("");
  const from = performance.now();
  assert.equal(read(page("http://f.example/showthread.php?t=77", topic3(many))).posts.length, 1500);
  assert.ok(performance.now() - from < 15000);
});

test("other forums are left alone", () => {
  assert.equal(detect(page("http://f.example/viewtopic.php?t=1", '<meta name="generator" content="phpBB"><div id="p12" class="post"><div class="content">hi</div></div>')), 0);
  assert.equal(detect(page("", "<p>hello</p>")), 0);
});
