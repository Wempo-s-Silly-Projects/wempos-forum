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

// Saved MyBB pages (public/js/import-readers/pages/engines/mybb.js). The pages
// are written by hand in the shapes MyBB 1.2 to 1.8 and its themes use.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHtml } from "../public/js/import-readers/pages/html-tree.js";
import { detect, id, read } from "../public/js/import-readers/pages/engines/mybb.js";

const SITE = "http://old.example/";
const page = (path, html) => ({ url: path === null ? "" : SITE + path, html, at: null, from: "x.html", tree: parseHtml(html) });
const readPage = (path, html) => read(page(path, html));

const GUEST = '<a href="member.php?action=login">x</a> <a href="member.php?action=register">x</a>';
const MEMBER = '<a href="usercp.php">x</a> <a href="member.php?action=logout&amp;logoutkey=0a">x</a>';
const CRUMBS = '<div class="navigation"><a href="http://old.example/index.php">Tea Room</a> / <a href="forumdisplay.php?fid=1">Kitchen</a> / <a href="forumdisplay.php?fid=4&amp;page=2">Cakes &amp; Pies</a><div class="pagination" id="breadcrumb_multipage_popup"><a href="forumdisplay.php?fid=4">1</a> <a class="pagination_current" href="forumdisplay.php?fid=4&amp;page=2">2</a></div> / <span class="active">Plum: cake</span></div>';
const wrap = (inner, head = GUEST) => `<html><head><title>Plum: cake</title></head><body>${head}${CRUMBS}${inner}<div class="tfoot"><a href="showthread.php?tid=9&amp;action=nextnewest">x</a></div><a href="printthread.php?tid=9">x</a><a href="http://mybb.com">MyBB</a></body></html>`;

/** 1.8: everything in div#post_N. */
const div18 = ({ pid, n, name, uid, at, text, edited = "", extra = "", cls = "" }) => `<a name="pid${pid}" id="pid${pid}"></a>
<div class="post ${cls}" id="post_${pid}"><div class="post_author"><div class="author_information"><strong><span class="largetext">${uid ? `<a href="${SITE}member.php?action=profile&amp;uid=${uid}">${name}</a>` : name}</span></strong></div><div class="author_statistics">${uid ? "Posts: 4<br />Joined: Nov 2007" : ""}</div></div>
<div class="post_content"><div class="post_head"><div><strong><a href="showthread.php?tid=9&amp;pid=${pid}#pid${pid}">#${n}</a></strong></div><span class="post_date">${at} <span class="post_edit" id="edited_by_${pid}">${edited}</span></span></div>
<div class="post_body" id="pid_${pid}">${text}</div>${extra}<div class="signature">sig, 01-01-2001, 01:01 AM</div></div></div>`;

test("a topic page of MyBB 1.8", () => {
  const facts = readPage("showthread.php?tid=9&page=2", wrap(`<div class="pagination"><span class="pages">x (3):</span> <a href="showthread.php?tid=9" class="pagination_page">1</a> <span class="pagination_current">2</span> <a href="showthread.php?tid=9&amp;page=3" class="pagination_page">3</a></div><div id="posts">
${div18({ pid: 51, n: 11, name: "Ida Loaf", uid: 7, at: "04-17-2015, 07:53 AM", text: "one", edited: `<span class="edited_post">(x: 04-24-2015, 01:04 PM y <a href="member.php?action=profile&amp;uid=3">Moder</a>. <em>z</em>)</span>` })}
${div18({ pid: 52, n: 12, name: "Passer By", uid: 0, at: '<span title="04-18-2015">Yesterday</span>, 09:00 PM', text: '<blockquote class="mycode_quote"><cite><span> (04-17-2015, 07:53 AM)</span>Ida Loaf x: <a href="showthread.php?pid=51#pid51" class="quick_jump"></a></cite>one</blockquote>two <a href="showthread.php?tid=1&amp;pid=1#pid1">there</a>' })}
</div>`));
  assert.equal(facts.engine, "mybb");
  assert.equal(facts.kind, "topic");
  assert.equal(facts.signedIn, false);
  assert.equal(facts.siteName, "Tea Room");
  assert.deepEqual(facts.board, { id: "4", name: "Cakes & Pies" });
  assert.deepEqual(facts.parents, [{ id: "1", name: "Kitchen" }]);
  assert.equal(facts.topic.id, "9");
  assert.equal(facts.topic.title, "Plum: cake");
  assert.deepEqual([facts.topic.page, facts.topic.pages], [2, 3]);
  const [a, b] = facts.posts;
  assert.deepEqual([a.id, a.number, a.author.id, a.author.name, a.author.joined.text], ["51", 11, "7", "Ida Loaf", "Nov 2007"]);
  assert.equal(a.at.text, "04-17-2015, 07:53 AM");
  assert.equal(a.edited.text, "04-24-2015, 01:04 PM");
  assert.equal(a.body.text, "one");
  assert.deepEqual([b.id, b.author], ["52", { name: "Passer By", guest: true }]);
  assert.equal(b.at.text, "04-18-2015, 09:00 PM");
  assert.deepEqual(b.quotes, ["51"]);
});

test("the last page, when the link to the first has no number in its address", () => {
  const nav = (links) => `<div class="pagination"><span class="pages">x (2):</span> ${links} <span class="pagination_current">2</span></div>`;
  const post = div18({ pid: 51, n: 11, name: "A", uid: 7, at: "04-17-2015, 07:53 AM", text: "ok" });
  const topic = readPage(null, wrap(nav('<a href="showthread.php?tid=9" class="pagination_page">1</a>') + post));
  assert.deepEqual([topic.topic.page, topic.topic.pages], [2, 2]);
  // 1.2 keeps the sorting in the links of a board's pages.
  const board = readPage(null, `<html><body>${GUEST}<div class="navigation"><a href="index.php">Tea Room</a> / <span class="active">Cakes</span></div><div><span>x (2):</span> <a href="forumdisplay.php?fid=4&amp;sortby=lastpost&amp;order=DESC&amp;datecut=9999&amp;page=1">1</a> <span class="pagenavcurrent">[2]</span></div><a href="misc.php?action=markread&amp;fid=4">x</a><table><tr><td><a href="showthread.php?tid=9" id="tid_9">Plum</a></td><td><a href="javascript:MyBB.whoPosted(9);">3</a></td></tr></table></body></html>`);
  assert.deepEqual([board.kind, board.board], ["board", { id: "4", name: "Cakes", page: 2, pages: 2 }]);
});

test("a poster's empty website link doesn't end the post", () => {
  const rows = (pid) => `<tr><td><a name="pid${pid}" id="pid${pid}"></a><strong><a href="member.php?action=profile&amp;uid=8">Ole</a></strong></td><td><div id="pid_${pid}">x</div></td></tr><tr><td><span>05-04-2009 10:00 PM</span></td><td><a href="http://" target="_blank">x</a><a href="http://shop.example/">x</a></td></tr>`;
  const facts = readPage("showthread.php?tid=9", wrap(`<table>${rows(5)}${rows(6)}</table>`));
  assert.deepEqual(facts.posts.map((p) => p.at.text), ["05-04-2009 10:00 PM", "05-04-2009 10:00 PM"]);
});

test("MyBB 1.2 and 1.6 rows: a post is some rows of one big table, the date last", () => {
  const rows = (pid, n, who, at) => `<tr><td><a name="pid${pid}" id="pid${pid}"></a><strong><span class="largetext">${who}</span></strong></td><td><table><tr><td><span><strong>x <a href="showthread.php?tid=9&amp;pid=${pid}#pid${pid}">#${n}</a></strong></span><div id="pid_${pid}"><p>text ${n}</p></div><hr />sig words<div><p class="smalltext">x: 05-05-2009 05:05 AM y <a href="member.php?action=profile&amp;uid=1">Boss</a>.</p></div></td></tr></table></td></tr><tr><td><span class="smalltext">${at}</span></td><td><a href="newreply.php?tid=9&amp;pid=${pid}">x</a></td></tr>`;
  const table = (inner) => `<table><tr><td>x</td></tr>${inner}<tr><td class="tfoot"><a href="showthread.php?tid=9&amp;action=nextoldest">x</a></td></tr></table>`;
  const link = '<a href="member.php?action=profile&amp;uid=8">Ole</a>';
  const two = readPage("showthread.php?tid=9", wrap(table(rows(5, 1, link, "05-04-2009 10:00 PM") + rows(6, 2, "Guest Q", "05-04-2009 11:00 PM"))));
  assert.deepEqual(two.posts.map((p) => [p.id, p.number, p.author.id, p.author.name, p.at.text, p.edited.text]), [
    ["5", 1, "8", "Ole", "05-04-2009 10:00 PM", "05-05-2009 05:05 AM"],
    ["6", 2, undefined, "Guest Q", "05-04-2009 11:00 PM", "05-05-2009 05:05 AM"],
  ]);
  const one = readPage("showthread.php?tid=9", wrap(table(rows(5, 1, link, "05-04-2009 10:00 PM"))));
  assert.deepEqual([one.posts[0].author.name, one.posts[0].at.text, one.topic.page, one.topic.pages], ["Ole", "05-04-2009 10:00 PM", 1, 1]);
});

test("a theme with two boxes per post, the name in a menu and no class names", () => {
  const box = (pid, uid, name) => `<table id="post_${pid}"><tr><td>03.04.2012, 17:0${pid % 9}</td><td><a href="thread-9-post-${pid}.html#pid${pid}">#${pid}</a></td></tr></table><table id="post_${pid}"><tr><td><a id="pid${pid}"></a><a id="username_tools_${pid}" href="#">${name}</a><div id="username_tools_${pid}_popup"><a href="user-${uid}.html">Profil</a><a href="search.php?action=finduser&amp;uid=${uid}">x</a></div></td><td><div id="pid_${pid}">t${pid}</div></td></tr></table>`;
  const facts = readPage("thread-9.html", wrap(box(61, 4, "Ana") + box(62, 5, "Ben")));
  assert.deepEqual(facts.posts.map((p) => [p.id, p.author.id, p.author.name, p.at.text]), [["61", "4", "Ana", "03.04.2012, 17:07"], ["62", "5", "Ben", "03.04.2012, 17:08"]]);
});

test("addresses rewritten by a plugin: ids come from the parts that need them", () => {
  const post = `<div id="post_70"><span style="font-weight:700"><a href="User-Ana-Bell">Ana Bell</a></span> <span>May 3rd, 2012, 5:07 pm</span> <a href="Thread-Plum-cake?pid=70#pid70">#1</a><div id="pid_70">hi</div><a href="search.php?action=finduser&amp;uid=44">x</a></div>`;
  const facts = readPage("Thread-Plum-cake", `<html><head><title>Plum: cake</title></head><body>${GUEST}<div class="breadcrumb"><a href="index.php">Tea Room</a> <a href="Forum-Cakes">Cakes</a> <h3>Plum: cake</h3></div>${post}<a href="printthread.php?tid=9">x</a><a href="newthread.php?fid=4">x</a><script src="jscripts/general.js"></script></body></html>`);
  assert.equal(facts.topic.id, "9");
  assert.deepEqual(facts.board, { id: "4", name: "Cakes" });
  assert.deepEqual([facts.posts[0].author.id, facts.posts[0].author.name, facts.posts[0].at.text], ["44", "Ana Bell", "May 3rd, 2012, 5:07 pm"]);
});

test("signed in or not: private wins when a page says both or nothing", () => {
  const post = div18({ pid: 51, n: 1, name: "A", uid: 7, at: "04-17-2015, 07:53 AM", text: '<a href="member.php?action=login">in a post</a>' });
  assert.equal(readPage("showthread.php?tid=9", wrap(post, MEMBER)).signedIn, true);
  assert.equal(readPage("showthread.php?tid=9", wrap(post, MEMBER + GUEST)).signedIn, true);
  assert.equal(readPage("showthread.php?tid=9", wrap(post, "")).signedIn, true);
  assert.equal(readPage("showthread.php?tid=9", wrap(post.replace("action=login", "action=logout"), GUEST)).signedIn, false);
});

test("posts a guest never saw are marked, and stubs have no text", () => {
  const at = "04-17-2015, 07:53 AM";
  const facts = readPage("showthread.php?tid=9", wrap(`${div18({ pid: 51, n: 1, name: "A", uid: 7, at, text: "ok" })}
<a id="pid52"></a><div class="post deleted_post_hidden" id="post_52"><div><strong><span class="largetext"><a href="user-8.html">B</a></span></strong></div><div class="post_content"><em>gone</em></div></div>
<div class="deleted_post_collapsed" id="deleted_post_53"><a href="user-9.html">C</a></div>${div18({ pid: 53, n: 2, name: "C", uid: 9, at, text: "removed words" })}
${div18({ pid: 54, n: 3, name: "D", uid: 10, at, text: "waiting", cls: "unapproved_post" })}
<div id="ignored_post_55"><a href="user-11.html">E</a></div>${div18({ pid: 55, n: 4, name: "E", uid: 11, at, text: "shy" })}`, MEMBER));
  assert.deepEqual(facts.posts.map((p) => [p.id, p.deleted, p.ignored, p.body.text]), [
    ["51", undefined, undefined, "ok"], ["52", true, undefined, ""], ["53", true, undefined, "removed words"], ["54", true, undefined, "waiting"], ["55", undefined, undefined, "shy"],
  ]);
});

test("attachments are listed once and their box is no part of the text", () => {
  const box = '<div class="mb"><strong>Files</strong><br /><img src="images/zip.png" />&nbsp;<a href="attachment.php?aid=3">rec ipe.zip</a> (x 1 KB)<a href="attachment.php?aid=4"><img src="attachment.php?thumbnail=4" title="Name: plum.png&#13;Size: 3 KB" /></a></div>';
  const facts = readPage("showthread.php?tid=9", wrap(div18({ pid: 51, n: 1, name: "A", uid: 7, at: "04-17-2015, 07:53 AM", text: `see<br /><img src="x.png" />&nbsp;<a href="attachment.php?aid=5">in.pdf</a> (x 2 KB / y 3) here ${box}` })));
  const [post] = facts.posts;
  assert.deepEqual(post.attachments.map((a) => [a.id, a.name, a.image, a.url]), [
    ["5", "in.pdf", false, `${SITE}attachment.php?aid=5`], ["3", "rec ipe.zip", false, `${SITE}attachment.php?aid=3`], ["4", "plum.png", true, `${SITE}attachment.php?aid=4`],
  ]);
  const left = (el) => el.kids.map((kid) => (typeof kid === "string" ? kid : post.drop.includes(kid) ? "" : left(kid))).join("");
  assert.equal(left(post.body).replace(/\s+/g, " ").trim(), "see here");
});

test("poll, closed topic, and the page's own clock", () => {
  const post = div18({ pid: 51, n: 1, name: "A", uid: 7, at: "04-17-2015, 07:53 AM", text: "ok" });
  const facts = readPage("showthread.php?tid=9", wrap(`<form action="polls.php" method="post"><input type="hidden" name="pid" value="2" /><table><tr><td class="thead"><strong>Poll: Tea: "yes"?</strong></td></tr><tr><td><input type="radio" name="option" value="1" /></td><td>Yes</td></tr></table></form><a href="newreply.php?tid=9" class="button closed_button"><span>x</span></a>${post}<span id="current_time"><strong>Now:</strong> 01-02-2016, 03:04 AM</span>`));
  assert.equal(facts.topic.poll, 'Tea: "yes"?');
  assert.equal(facts.topic.locked, true);
  assert.equal(facts.now.text, "01-02-2016, 03:04 AM");
});

test("the results of a poll nobody can vote in", () => {
  const poll = '<table><tr><td class="thead"><strong>Poll: Which cake?</strong></td></tr><tr><td>Plum</td><td><div class="pollbar" style="width: 60%"></div></td></tr></table><table><tr><td><a href="polls.php?action=showresults&amp;pid=2">x</a></td></tr></table>';
  assert.equal(readPage("showthread.php?tid=9", wrap(poll + div18({ pid: 51, n: 1, name: "A", uid: 7, at: "", text: "ok" }))).topic.poll, "Which cake?");
});

test("a board page", () => {
  const row = ({ tid, title, uid, who, replies, cls = "", icon = "folder", pre = "" }) => `<tr class="inline_row"><td class="${cls}"><span class="thread_status ${icon}">&nbsp;</span></td><td class="${cls}"><div><span>${pre} <a href="showthread.php?tid=${tid}&amp;action=newpost"><img src="j.png" /></a><span id="tid_${tid}"><a href="showthread.php?tid=${tid}">${title}</a></span> <span>(<a href="showthread.php?tid=${tid}">1</a> <a href="showthread.php?tid=${tid}&amp;page=2">2</a>)</span></span><div class="author"><a href="member.php?action=profile&amp;uid=${uid}">${who}</a></div></div></td><td>${replies === "-" ? "-" : `<a href="javascript:MyBB.whoPosted(${tid});">${replies}</a>`}</td><td>9,999</td><td><span>04-17-2015, 07:53 AM<br /><a href="showthread.php?tid=${tid}&amp;action=lastpost">x</a>: <a href="member.php?action=profile&amp;uid=99">Last</a></span></td></tr>`;
  const html = `<html><body>${GUEST}<div class="navigation"><a href="index.php">Tea Room</a> / <a href="forumdisplay.php?fid=1">Kitchen</a> / <span class="active">Cakes</span></div>
<table><tr><td><strong><a href="forumdisplay.php?fid=6">Tins</a></strong><div class="smalltext">about 3 tins<br /><a href="forumdisplay.php?fid=7">Old tins</a></div></td><td>1,204</td><td>3</td><td><a href="showthread.php?tid=1&amp;action=lastpost">Some 12</a> 04-17-2015, 07:53 AM</td></tr></table>
<div class="pagination"><span class="pagination_current">1</span> <a href="forumdisplay.php?fid=4&amp;page=2">2</a></div>
<table><tr><td class="trow_sep">Important</td></tr>${row({ tid: 3, title: "Rules", uid: 1, who: "Boss", replies: "1,234", icon: "newclosefolder" })}<tr><td class="trow_sep">Normal</td></tr>${row({ tid: 9, title: "Plum: cake", uid: 7, who: "Ida", replies: "11" })}${row({ tid: 12, title: "Went", uid: 7, who: "Ida", replies: "-", pre: "Moved:", icon: "movefolder" })}</table><form action="forumdisplay.php"><input type="hidden" name="fid" value="4" /><select name="datecut"><option value="9999" selected="selected">x</option></select></form></body></html>`;
  for (const at of ["forumdisplay.php?fid=4", null]) {
    const facts = readPage(at, html);
    assert.equal(facts.kind, "board");
    assert.deepEqual(facts.board, { id: "4", name: "Cakes", page: 1, pages: 2 });
    assert.deepEqual(facts.parents, [{ id: "1", name: "Kitchen" }]);
    assert.deepEqual(facts.topics, [
      { id: "3", title: "Rules", boardId: "4", postCount: 1235, pinned: true, locked: true, author: { id: "1", name: "Boss" } },
      { id: "9", title: "Plum: cake", boardId: "4", postCount: 12, author: { id: "7", name: "Ida" } },
      { id: "12", title: "Went", movedTo: "12", author: { id: "7", name: "Ida" } },
    ]);
    assert.deepEqual(facts.boards, [{ id: "6", name: "Tins", parentId: "4", topicCount: 1204, postCount: 3 }, { id: "7", name: "Old tins", parentId: "6" }]);
    assert.equal(facts.closed, undefined);
  }
});

test("lists in themes that move things: words before the name, two ways here, boards in a menu", () => {
  const row = (tid, by) => `<tr><td><a href="showthread.php?tid=${tid}" id="tid_${tid}">T${tid}</a><div class="author">Started by ${by} <span><a href="showthread.php?tid=${tid}&amp;page=2">2</a></span></div></td><td><a href="javascript:MyBB.whoPosted(${tid});">3</a></td></tr>`;
  const board = readPage("forumdisplay.php?fid=4", `<html><body>${GUEST}<div class="navigation"><a href="index.php">Tea Room</a> / <a href="forumdisplay.php?fid=1">Kitchen</a> / <span class="active">Cakes</span></div><div class="phone"><a href="forumdisplay.php?fid=1">Kitchen</a></div>
<table><tr><td><strong><a href="forumdisplay.php?fid=5">Plums</a></strong><div class="popup"><table><tr><td><a href="forumdisplay.php?fid=6">Dried</a></td></tr></table></div></td></tr></table>
<table>${row(9, '<a href="member.php?action=profile&amp;uid=8">Ole</a>')}${row(10, "Guest Q")}</table></body></html>`);
  assert.deepEqual(board.boards, [{ id: "5", name: "Plums", parentId: "4" }, { id: "6", name: "Dried", parentId: "5" }]);
  assert.deepEqual(board.topics.map((t) => t.author), [{ id: "8", name: "Ole" }, { name: "Guest Q", guest: true }]);
});

test("a guest's name that only stands in the menu's links", () => {
  const box = div18({ pid: 51, n: 1, name: '<a id="username_tools_51" href="#"></a><div id="username_tools_51_popup" class="popup_menu"><a href="member.php?action=profile&amp;uid=0">View Profile</a><a href="usercp.php?action=do_editlists&amp;add_username=Passer By&amp;x=1">Add</a></div>', uid: 0, at: "04-17-2015, 07:53 AM", text: "ok" });
  assert.deepEqual(readPage("showthread.php?tid=9", wrap(box)).posts[0].author, { name: "Passer By", guest: true });
});

test("a board of boards, saved without its address, is known by its link to the light page", () => {
  const board = readPage(null, `<html><body>${GUEST}<div class="navigation"><a href="index.php">Tea Room</a> / <span class="active">Kitchen</span></div><table><tr><td><strong><a href="forumdisplay.php?fid=4">Cakes</a></strong></td><td>3</td><td>40</td></tr></table><a href="archive/index.php/forum-1.html">Lite Mode</a><a href="http://mybb.com">x</a></body></html>`);
  assert.deepEqual([board.kind, board.board.id, board.boards], ["board", "1", [{ id: "4", name: "Cakes", parentId: "1", topicCount: 3, postCount: 40 }]]);
});

test("a list without a table that holds one topic", () => {
  const board = readPage("forumdisplay.php?fid=4", `<html><body>${GUEST}${CRUMBS}<div><div><a href="announcements.php?aid=1">News</a> <a href="member.php?action=profile&amp;uid=1">Boss</a></div><div><h6><a href="showthread.php?tid=9"><span id="tid_9">Plum</span></a></h6><p>by <a href="member.php?action=profile&amp;uid=8">Ole</a></p><a href="misc.php?action=whoposted&amp;tid=9">3</a></div></div></body></html>`);
  assert.deepEqual(board.topics, [{ id: "9", title: "Plum", boardId: "4", postCount: 4, author: { id: "8", name: "Ole" } }]);
});

test("a board that shows a guest no topics is closed until shown otherwise", () => {
  const facts = readPage("forumdisplay.php?fid=4", `<html><body>${GUEST}<div class="navigation"><a href="index.php">Tea Room</a> / <span class="active">Cakes</span></div><table><tr><td>Sorry</td></tr></table><form action="forumdisplay.php"><input type="hidden" name="fid" value="4" /><select name="sortby"><option>x</option></select></form></body></html>`);
  assert.equal(facts.kind, "board");
  assert.deepEqual(facts.closed, { what: "board", id: "4" });
});

test("the index: boards, their boxes and counts, in rows of any kind", () => {
  const facts = readPage("index.php", `<html><head><title>Tea Room</title></head><body>${GUEST}<div class="navigation"><span class="active">Tea Room</span></div>
<table><thead><tr><td><strong><a href="forum-1.html">Kitchen</a></strong></td></tr></thead><tbody id="cat_1_e"><tr><td><span id="mark_read_4"></span></td><td><strong><a href="forum-4.html">Cakes</a></strong><div>since 1999 <a href="forum-6.html">Tins</a></div></td><td><span>4 Threads</span></td><td><span>31 Posts</span></td><td><a href="thread-9-lastpost.html">Plum 5</a> 04-17-2015, 07:53 AM</td></tr></tbody></table>
<div class="card"><h5><a href="forum-2.html">Garden</a></h5><div id="cat_2_e"><div class="row"><div id="mark_read_5"></div><div class="col"><h6><a href="forum-5.html">Herbs</a></h6><p>all of 7</p></div><div class="col">12<br /><span>Threads</span></div><div class="col">1.204<br /><span>Posts</span></div><div class="col"><a href="thread-9-lastpost.html">Plum 5</a></div></div></div></div></body></html>`);
  assert.equal(facts.kind, "index");
  assert.equal(facts.siteName, "Tea Room");
  assert.deepEqual(facts.boards, [
    { id: "1", name: "Kitchen" }, { id: "4", name: "Cakes", parentId: "1", topicCount: 4, postCount: 31 }, { id: "6", name: "Tins", parentId: "4" },
    { id: "2", name: "Garden" }, { id: "5", name: "Herbs", parentId: "2", topicCount: 12, postCount: 1204 },
  ]);
});

test("closed doors", () => {
  const door = (inner) => `<html><body>${GUEST}<div class="navigation"><a href="index.php">Tea Room</a> / <span class="active">x</span></div>${inner}<a href="http://mybb.com">MyBB</a></body></html>`;
  assert.deepEqual(readPage("showthread.php?tid=9", door("No.")).closed, { what: "topic", id: "9" });
  assert.deepEqual(readPage("thread-9-post-5.html", door("No.")).closed, { what: "topic", id: "9" });
  assert.deepEqual(readPage("forumdisplay.php?fid=4", door("No.")).closed, { what: "board", id: "4" });
  assert.deepEqual(readPage(null, door('<form action="member.php"><input name="action" value="do_login" /><input type="hidden" name="url" value="/forumdisplay.php?fid=4" /></form>')).closed, { what: "board", id: "4" });
  const locked = readPage("forumdisplay.php?fid=4", door('<form action="/forumdisplay.php?fid=4" method="post"><input type="password" name="pwverify" /></form>'));
  assert.deepEqual([locked.kind, locked.closed], ["closed", { what: "board", id: "4" }]);
  assert.deepEqual(readPage("index.php", door("Back soon.")).closed, { what: "site" });
});

test("no topic after this one says nothing about this one", () => {
  assert.equal(readPage("thread-9-nextnewest.html", `<html><body>${GUEST}${CRUMBS}<a href="http://mybb.com">x</a>none</body></html>`).kind, "other");
});

test("pages that hold no public talk are other, a private message most of all", () => {
  const pm = div18({ pid: 51, n: 1, name: "A", uid: 7, at: "04-17-2015, 07:53 AM", text: "secret" });
  assert.equal(readPage("private.php?action=read&pmid=51", wrap(pm, MEMBER)).kind, "other");
  const facts = readPage(null, wrap(`${pm}<a href="private.php?action=send&amp;pmid=51&amp;do=reply">x</a>`, MEMBER).replace(/printthread/g, "x"));
  assert.deepEqual([facts.kind, facts.posts], ["other", undefined]);
  assert.equal(readPage("member.php?action=profile&uid=3", wrap("")).kind, "other");
});

test("threaded view: one post, and no claim that it is the whole topic", () => {
  const facts = readPage("showthread.php?mode=threaded&tid=9&pid=51#pid51", wrap(`${div18({ pid: 51, n: 1, name: "A", uid: 7, at: "04-17-2015, 07:53 AM", text: "ok" })}<table><tr><td><div><strong>Plum: cake</strong></div><div style="margin-left: 13px"><a href="showthread.php?tid=9&amp;pid=52&amp;mode=threaded">RE</a></div></td></tr></table>`));
  assert.deepEqual([facts.posts.length, facts.topic.page, facts.topic.pages, facts.topic.postCount], [1, undefined, undefined, undefined]);
});

test("the light pages: archive and print view", () => {
  const lite = (nav, inner, full = "showthread.php?tid=9") => `<html><head><title>Tea Room</title><link rel="stylesheet" href="${SITE}archive/screen.css" /></head><body><div id="container"><h1><a href="${SITE}index.php">Tea Room</a></h1><div class="navigation">${nav}</div><div id="fullversion"><strong>x</strong> <a href="${SITE}${full}">${full.includes("tid") ? "Plum: cake" : "Cakes"}</a></div><div id="content">${inner}</div></div></body></html>`;
  const post = (who, text) => `<div class="post"><div class="header"><div class="author"><h2>${who}</h2></div><div class="dateline">12-09-2010, 01:21 AM</div></div><div class="message">${text}</div></div>`;
  const facts = readPage("archive/index.php?thread-9-2.html", lite(`<a href="${SITE}archive/index.php">Tea Room</a> &gt; <a href="${SITE}archive/index.php?forum-4.html">Cakes</a> &gt; Plum: cake`, `${post(`<a href="${SITE}member.php?action=profile&amp;uid=7">Ida</a>`, "one")}${post("Guest", "two")}<div class="multipage"><strong>x</strong> <a href="${SITE}archive/index.php?thread-9-1.html">1</a> <strong>2</strong> </div>`));
  assert.deepEqual([facts.kind, facts.topic.id, facts.topic.title, facts.topic.page, facts.topic.pages, facts.board], ["topic", "9", "Plum: cake", 2, 2, { id: "4", name: "Cakes" }]);
  assert.deepEqual(facts.posts.map((p) => [p.id, p.author.id, p.author.name, p.at.text, p.body.text]), [[undefined, "7", "Ida", "12-09-2010, 01:21 AM", "one"], [undefined, undefined, "Guest", "12-09-2010, 01:21 AM", "two"]]);
  const list = readPage("archive/index.php/forum-4.html", lite(`<a href="${SITE}archive/index.php">Tea Room</a> &gt; Cakes`, `<div class="listing"><div class="header"><h2>Cakes</h2></div><div class="threadlist"><ol><li><a href="${SITE}archive/index.php/thread-9.html">Plum: cake</a><span class="replycount"> (11 x)</span></li></ol></div></div>`, "forumdisplay.php?fid=4"));
  assert.deepEqual([list.kind, list.board, list.topics], ["board", { id: "4", name: "Cakes", page: 1, pages: 1 }, [{ id: "9", title: "Plum: cake", boardId: "4", postCount: 12 }]]);

  const print = readPage("printthread.php?tid=9", `<html><head><title>Plum: cake - x</title></head><body><table><tr><td><a href="index.php"><img src="logo.png" alt="Tea Room" /></a></td></tr><tr><td><span class="largetext"><a href="showthread.php?tid=9">Plum: cake</a> - x</span><br />+- Tea Room (<em>http://old.example</em>)<br />+-- x: Cakes (<i>http://old.example/forumdisplay.php?fid=4</i>)<br />+--- x: Plum: cake (<em>/showthread.php?tid=9</em>)</td></tr><tr><td><br /><hr size="1" /><strong>Plum: cake</strong> - <a href="member.php?action=profile&amp;uid=7">Ida</a> -  <strong>10-03-2018, 07:00 PM</strong><br /><br />one<hr>still one<br /><br /><hr size="1" /><strong>RE: Plum: cake</strong> - <a href="member.php?action=profile&amp;uid=0">Guest</a> -  <strong>Yesterday</strong> <strong>08:00 PM</strong><br /><br />two<br /><br /><hr size="1" /></td></tr></table></body></html>`);
  assert.deepEqual([print.kind, print.topic.id, print.topic.title, print.board], ["topic", "9", "Plum: cake", { id: "4", name: "Cakes" }]);
  assert.deepEqual(print.posts.map((p) => [p.author.id, p.author.name, p.at.text, p.body.text]), [["7", "Ida", "10-03-2018, 07:00 PM", "one still one"], [undefined, "Guest", "Yesterday 08:00 PM", "two"]]);
  assert.equal(print.posts[1].author.guest, true);
});

test("which pages are MyBB's", () => {
  assert.equal(id, "mybb");
  assert.ok(detect(page("showthread.php?tid=9", wrap(div18({ pid: 51, n: 1, name: "A", uid: 7, at: "", text: "ok" })))) > 0.8);
  assert.ok(detect(page("viewtopic.php?t=9", '<html><body><div id="p51"><a href="viewtopic.php?p=51#p51">x</a><a href="memberlist.php?mode=viewprofile&amp;u=2">x</a></div></body></html>')) < 0.2);
  assert.ok(detect(page("showthread.php?t=9", '<html><body><div id="post51"><a href="showthread.php?p=51#post51">x</a><a href="member.php?u=2">x</a></div></body></html>')) < 0.2);
  assert.equal(read(page("x.html", "<html><body>hello</body></html>")), null);
});
