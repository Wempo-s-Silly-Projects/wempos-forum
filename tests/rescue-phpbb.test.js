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

// Saved phpBB pages as Facts (public/js/import-readers/pages/engines/phpbb.js).
// The pages are written by hand: the shape of phpBB's, none of its templates.
import { test } from "node:test";
import assert from "node:assert/strict";
import { detect, read, readLink } from "../public/js/import-readers/pages/engines/phpbb.js";

const SITE = "https://kettles.example/forum/";
const at = (path, html) => read({ url: SITE + path, html });
const plain = (value) => JSON.parse(JSON.stringify(value));
/** What the message says, without the parts to drop. */
function said(post) {
  const gone = new Set(post.drop ?? []);
  const go = (el) => el.kids.map((kid) => (typeof kid === "string" ? kid : gone.has(kid) ? "" : ` ${go(kid)} `)).join("");
  return go(post.body).replace(/\s+/g, " ").trim();
}

const GUEST = `<a href="./ucp.php?mode=login">Login</a> <a href="./ucp.php?mode=register">Register</a>`;
const MEMBER = `<a href="./ucp.php">Panel</a> <a href="./ucp.php?mode=logout&amp;sid=0a">Logout</a>`;
const WAY = `<ul><li><a href="./index.php">Board index</a> › <a href="./viewforum.php?f=3">Kitchen</a> › <a href="./viewforum.php?f=4">Kettles</a></li></ul>`;
const page3 = (body, { who = GUEST, title = "Old kettles - Kettle Forum", way = WAY } = {}) =>
  `<html><head><title>${title}</title></head><body id="phpbb"><h1>Kettle Forum</h1>${who}${way}${body}<p>All times are <span>UTC</span></p></body></html>`;
const post3 = ({ id, by, when, text, more = "" }) => `<div id="p${id}" class="post">
  <dl class="postprofile" id="profile${id}"><dt>${by}</dt><dd><strong>Joined:</strong> 01 Feb 2009, 09:00</dd></dl>
  <div class="postbody"><h3><a href="#p${id}">Re: Old kettles</a></h3>
  <p class="author"><a href="./viewtopic.php?p=${id}#p${id}">Post</a> by <strong>${by}</strong> » ${when}</p>
  <div class="content">${text}</div>${more}</div></div>`;
const user = (id, name) => `<a href="./memberlist.php?mode=viewprofile&amp;u=${id}" class="username">${name}</a>`;
const HEAD = `<h2><a href="./viewtopic.php?f=4&amp;t=9">Old kettles</a></h2><a href="./posting.php?mode=reply&amp;f=4&amp;t=9">Reply</a>`;

test("3.x: a topic page gives posts, authors, dates, board, pages and count", () => {
  const facts = at("viewtopic.php?f=4&t=9", page3(`${HEAD}
    <div>12 posts • <a href="./viewtopic.php?f=4&amp;t=9&amp;start=0">Page 1 of 2</a> <strong>1</strong> <a href="./viewtopic.php?f=4&amp;t=9&amp;start=10">2</a></div>
    ${Array.from({ length: 10 }, (_, i) => post3({ id: 40 + i, by: i === 1 ? `<span class="username">Passing Guest</span>` : user(7, "Mia &amp; co"), when: `Sat Mar ${10 + i}, 2012 9:4${i} am`, text: `Kettle number ${i}` })).join("")}`));
  assert.equal(facts.kind, "topic");
  assert.equal(facts.engine, "phpbb");
  assert.equal(facts.signedIn, false);
  assert.equal(facts.siteName, "Kettle Forum");
  assert.match(facts.zone, /UTC/);
  assert.deepEqual(facts.topic, { id: "9", title: "Old kettles", page: 1, pages: 2, postCount: 12 });
  assert.deepEqual(facts.board, { id: "4", name: "Kettles" });
  assert.deepEqual(facts.parents, [{ id: "3", name: "Kitchen" }]);
  assert.deepEqual(facts.posts.map((post) => post.id), ["40", "41", "42", "43", "44", "45", "46", "47", "48", "49"]);
  assert.deepEqual(facts.posts[0].author, { name: "Mia & co", id: "7", joined: { text: "01 Feb 2009, 09:00" } });
  assert.equal(facts.posts[1].author.name, "Passing Guest");
  assert.equal(facts.posts[1].author.guest, true);
  assert.deepEqual(facts.posts[1].at, { text: "Sat Mar 11, 2012 9:41 am" });
  assert.equal(said(facts.posts[3]), "Kettle number 3");
});

test("what people type is never taken for the forum's own", () => {
  const trap = `Look <a class="postlink" href="./ucp.php?mode=logout">here</a>
    <blockquote><div><cite><a href="./memberlist.php?mode=viewprofile&amp;u=8">Bo</a> wrote: <a href="./viewtopic.php?p=12#p12" data-post-id="12">↑</a></cite>
    <a name="99"></a>Last edited by Zed on Sat Jan 01, 2000 1:00 am, edited 3 times in total.</div></blockquote>end`;
  const facts = at("viewtopic.php?t=9", page3(HEAD + post3({ id: 50, by: user(7, "Mia"), when: "Mon Apr 02, 2012 8:00 pm", text: trap })));
  assert.equal(facts.signedIn, false);
  assert.equal(facts.posts.length, 1);
  assert.equal(facts.posts[0].author.name, "Mia");
  assert.equal(facts.posts[0].edited, undefined);
  assert.deepEqual(facts.posts[0].quotes, ["12"]);
  assert.match(said(facts.posts[0]), /end$/);
});

test("edits, signatures and files are told apart from the message", () => {
  const facts = at("viewtopic.php?t=9", page3(HEAD + post3({
    id: 50, by: user(7, "Mia"), when: "Mon Apr 02, 2012 8:00 pm",
    text: `See: <div class="inline-attachment"><dl class="file"><dt><img src="./download/file.php?id=3" alt="kettle.png"></dt><dd>kettle.png (12 KiB) Viewed 5 times</dd></dl></div> nice`,
    more: `<dl class="attachbox"><dt>Attachments</dt><dd><a href="./download/file.php?id=4&amp;sid=ab">lid.zip</a> (1 KiB)</dd></dl>
      <div class="notice">Last edited by ${user(7, "Mia")} on Tue Apr 03, 2012 7:15 am, edited 2 times in total.</div><div id="sig50" class="signature">my signature</div>`,
  })));
  const [post] = facts.posts;
  assert.equal(said(post), "See: nice");
  assert.deepEqual(post.edited, { text: "Tue Apr 03, 2012 7:15 am" });
  assert.deepEqual(plain(post.attachments), [
    { id: "3", name: "kettle.png", url: `${SITE}download/file.php?id=3`, image: true },
    { id: "4", name: "lid.zip", url: `${SITE}download/file.php?id=4`, image: false },
  ]);
});

test("3.2 and later: the time element wins, a fresh date stays in words", () => {
  const facts = at("viewtopic.php?t=9", page3(HEAD
    + post3({ id: 50, by: user(7, "Mia"), when: `<time datetime="2012-04-02T20:00:00+00:00">Mon Apr 02, 2012 8:00 pm</time>`, text: "a" })));
  assert.deepEqual(facts.posts[0].at, { text: "Mon Apr 02, 2012 8:00 pm", iso: "2012-04-02T20:00:00+00:00" });
  const wordy = at("viewtopic.php?t=9", page3(HEAD
    + post3({ id: 50, by: user(7, "Mia"), when: `<time datetime="Mon Apr 02, 2012 8:00 pm">years ago</time>`, text: "a" })));
  assert.deepEqual(wordy.posts[0].at, { text: "Mon Apr 02, 2012 8:00 pm" });
  const fresh = at("viewtopic.php?t=9", page3(HEAD
    + post3({ id: 50, by: user(7, "Mia"), when: "Mon Apr 02, 2012 8:00 pm", text: "a" }) + post3({ id: 51, by: user(8, "Bo"), when: "20 minutes ago", text: "b" })));
  assert.equal(fresh.posts[1].at.text, "20 minutes ago");
});

test("a theme without any known class is read by its build", () => {
  const post = (id, name, when, text) => `<section id="p${id}"><header><b><a href="./memberlist.php?mode=viewprofile&amp;u=${id}">${name}</a></b><small>${when}</small></header><div><p>Posts: 3</p></div><article>${text}</article></section>`;
  const facts = at("viewtopic.php?t=9", page3(`<h2>Old kettles</h2><a href="./posting.php?mode=reply&amp;t=9">+</a>
    ${post(60, "Mia", "2012-04-02 20:00", "The first one says something about kettles.")}${post(61, "Bo", "2012-04-03 09:30", "Short.")}${post(62, "Kim", "2012-04-04 10:30", "The third is about lids, and only lids.")}`));
  assert.deepEqual(facts.posts.map(said), ["The first one says something about kettles.", "Short.", "The third is about lids, and only lids."]);
  assert.deepEqual(facts.posts.map((x) => x.author.name), ["Mia", "Bo", "Kim"]);
  assert.deepEqual(facts.posts.map((x) => x.at.text), ["2012-04-02 20:00", "2012-04-03 09:30", "2012-04-04 10:30"]);
});

test("names are found where guests see no profile links", () => {
  const facts = at("viewtopic.php?t=9", page3(HEAD + post3({ id: 50, by: `<span class="username">Mia</span>`, when: "Mon Apr 02, 2012 8:00 pm", text: "a" })));
  assert.equal(facts.posts[0].author.name, "Mia");
  // A guest or a member? The page doesn't say.
  assert.equal(facts.posts[0].author.guest, undefined);
});

test("p=N pages say which topic and page they are", () => {
  const pages = `<div><a href="./viewtopic.php?t=9">1</a> <strong>2</strong> <a href="./viewtopic.php?t=9&amp;start=4">3</a></div>`;
  const facts = at("viewtopic.php?p=52", page3(HEAD + pages
    + post3({ id: 52, by: user(7, "Mia"), when: "Mon Apr 02, 2012 8:00 pm", text: "a" }) + post3({ id: 53, by: user(8, "Bo"), when: "Mon Apr 02, 2012 9:00 pm", text: "b" })));
  assert.equal(facts.topic.id, "9");
  assert.equal(facts.topic.page, 2);
  assert.equal(facts.topic.pages, 3);
});

test("polls and locks", () => {
  const facts = at("viewtopic.php?t=9", page3(`<h2><a href="./viewtopic.php?t=9">Old kettles</a></h2><div class="locked-icon"><a href="./posting.php?mode=reply&amp;t=9">Closed</a></div>
    <div class="panel"><div class="content"><h2>Which lid?</h2><fieldset class="polls"><dl><dt>Red</dt><dd class="resultbar">2</dd></dl></fieldset></div></div>
    ${post3({ id: 50, by: user(7, "Mia"), when: "Mon Apr 02, 2012 8:00 pm", text: "a" })}`));
  assert.equal(facts.topic.locked, true);
  assert.equal(facts.topic.poll, "Which lid?");
});

test("the print view has posts with a place and no id, and counts as private", () => {
  const facts = at("viewtopic.php?t=9&start=10&view=print", `<title>Kettle Forum • View topic - Old kettles</title><body id="phpbb"><h1>Kettle Forum</h1><h2>Old kettles</h2><p>Page <strong>2</strong> of <strong>2</strong></p>
    <div class="post"><h3>Re: Old kettles</h3><div class="date">Posted: <strong>Mon Apr 02, 2012 8:00 pm</strong></div><div class="author">by <strong>Mia</strong></div><div class="content">Printed</div></div><hr></body>`);
  assert.equal(facts.kind, "topic");
  assert.equal(facts.signedIn, true);
  assert.deepEqual([facts.topic.page, facts.topic.pages], [2, 2]);
  const [post] = facts.posts;
  assert.equal(post.id, undefined);
  assert.equal(post.number, 11);
  assert.equal(post.author.name, "Mia");
  assert.equal(said(post), "Printed");
});

const row2 = (id, name, when, text) => `<tr><td><span class="name"><a name="${id}"></a><b>${name}</b></span><br>Joined: 04 May 2008<br>Posts: 12</td>
  <td><table><tr><td><a href="viewtopic.php?p=${id}#${id}"><img src="post.gif"></a><span class="postdetails">Posted: ${when}<span> </span>Post subject: Old kettles</span></td><td><a href="posting.php?mode=quote&amp;p=${id}">Quote</a></td></tr>
  <tr><td colspan="2"><span class="postbody">${text}</span></td></tr></table></td></tr><tr><td><a href="#top">Back to top</a></td><td>${name === "Mia" ? `<a href="profile.php?mode=viewprofile&amp;u=7">Profile</a>` : ""}</td></tr>`;

test("2.0: table rows, name anchors, the signature after its line of underscores", () => {
  const facts = at("viewtopic.php?t=9", `<html><head><title>Kettle Forum :: View topic - Old kettles</title></head><body>
    <a href="profile.php?mode=register">Register</a> <a href="login.php">Log in</a>
    <a href="viewtopic.php?t=9">Old kettles</a> <a href="posting.php?mode=reply&amp;t=9">Reply</a><p><a href="index.php">Kettle Forum Forum Index</a> -> <a href="viewforum.php?f=4">Kettles</a></p>
    <table>${row2(70, "Mia", "Mon Dec 15, 2003 9:01 pm", "A first post<br />_________________<br />my signature")}${row2(71, "Passing Guest", "Tue Dec 16, 2003 2:53 am", "Two lines<br />_______________<br />and it goes on<br />_________________<br />other signature")}</table>
    Page <b>1</b> of <b>1</b> All times are GMT + 1 Hour</body></html>`);
  assert.equal(facts.signedIn, false);
  assert.deepEqual(facts.posts.map((x) => x.id), ["70", "71"]);
  assert.deepEqual(facts.posts.map((x) => x.author.name), ["Mia", "Passing Guest"]);
  assert.equal(facts.posts[0].author.id, "7");
  assert.deepEqual(facts.posts.map((x) => x.at.text), ["Mon Dec 15, 2003 9:01 pm", "Tue Dec 16, 2003 2:53 am"]);
  assert.equal(said(facts.posts[0]), "A first post");
  assert.match(said(facts.posts[1]), /and it goes on$/);
  assert.equal(facts.board.id, "4");
  assert.match(facts.zone, /GMT \+ 1 Hour/);
});

const topicRow = (id, name, { icon = "topic_read", before = "", extra = "", replies = 4, last = 90 } = {}) => `<li class="row"><dl class="row-item ${icon}"><dt>${before}<a href="./viewtopic.php?f=4&amp;t=${id}" class="topictitle">${name}</a> by ${user(7, "Mia")}${extra}</dt>
  <dd class="posts">${replies} <dfn>Replies</dfn></dd><dd class="views">321 <dfn>Views</dfn></dd><dd><a href="./viewtopic.php?f=4&amp;t=${id}&amp;p=${last}#p${last}">last</a></dd></dl></li>`;

test("a board page gives its topics with their signs, and the boards below it", () => {
  const facts = at("viewforum.php?f=4", page3(`<h2><a href="./viewforum.php?f=4">Kettles</a></h2><a href="./posting.php?mode=post&amp;f=4">New topic</a>
    <ul><li class="row"><a href="./viewforum.php?f=6" class="forumtitle">Copper ones</a><dd class="topics">3</dd><dd class="posts">14</dd></li></ul>
    <ul>${topicRow(9, "Old kettles", { icon: "sticky_read" })}${topicRow(10, "Closed lids", { icon: "topic_read_locked", replies: 0 })}${topicRow(11, "Gone elsewhere", { icon: "topic_moved" })}${topicRow(12, "Plain", { replies: "1,204" })}</ul>`, { title: "Kettles - Kettle Forum" }));
  assert.equal(facts.kind, "board");
  assert.deepEqual(facts.board, { id: "4", name: "Kettles" });
  assert.deepEqual(facts.parents, [{ id: "3", name: "Kitchen" }]);
  assert.deepEqual(facts.boards, [{ id: "6", name: "Copper ones", topicCount: 3, postCount: 14, parentId: "4" }]);
  assert.deepEqual(facts.topics, [
    { id: "9", title: "Old kettles", boardId: "4", pinned: true, postCount: 5, author: "Mia", lastPostId: "90" },
    { id: "10", title: "Closed lids", boardId: "4", locked: true, postCount: 1, author: "Mia", lastPostId: "90" },
    { id: "11", title: "Gone elsewhere", boardId: "4", movedTo: "11", postCount: 5, author: "Mia", lastPostId: "90" },
    { id: "12", title: "Plain", boardId: "4", postCount: 1205, author: "Mia", lastPostId: "90" },
  ]);
});

test("views before replies aren't taken for them", () => {
  const facts = at("viewforum.php?f=4", page3(`<a href="./posting.php?mode=post&amp;f=4">New</a><div><h3><a href="./viewtopic.php?t=9">Old kettles</a></h3><span>321 <dfn>Views</dfn></span><span>4 <dfn>Replies</dfn></span></div>
    <div><h3><a href="./viewtopic.php?t=10">New kettles</a></h3><span>21 <dfn>Views</dfn></span><span>0 <dfn>Replies</dfn></span></div>`, { title: "Kettles - Kettle Forum" }));
  assert.deepEqual(facts.topics.map((x) => x.postCount), [5, 1]);
});

test("the index gives boards under their category, by class or by build", () => {
  const board = (id, name, cls) => `<li><a href="./viewforum.php?f=${id}"${cls}>${name}</a><p>about it: <a href="./viewforum.php?f=${id}5">Small ${name}</a></p><i>3</i><i>14</i></li>`;
  for (const cls of [` class="forumtitle"`, ""]) {
    const facts = at("index.php", page3(`<div><h2><a href="./viewforum.php?f=3">Kitchen</a></h2><ul>${board(4, "Kettles", cls)}${board(5, "Lids", cls)}</ul></div>`, { title: "Kettle Forum - Index page", way: "" }));
    assert.equal(facts.kind, "index");
    assert.deepEqual(facts.boards, [
      { id: "3", name: "Kitchen" },
      { id: "4", name: "Kettles", parentId: "3", topicCount: 3, postCount: 14 }, { id: "45", name: "Small Kettles", parentId: "4" },
      { id: "5", name: "Lids", parentId: "3", topicCount: 3, postCount: 14 }, { id: "55", name: "Small Lids", parentId: "5" },
    ]);
  }
});

test("a page that a member saved says so, and one that says nothing counts as such", () => {
  const body = HEAD + post3({ id: 50, by: user(7, "Mia"), when: "Mon Apr 02, 2012 8:00 pm", text: "a" });
  const signedIn = (who, more = "") => at("viewtopic.php?t=9", page3(more + body, { who })).signedIn;
  assert.equal(signedIn(GUEST), false);
  assert.equal(signedIn(MEMBER), true);
  assert.equal(signedIn(""), true);
  assert.equal(signedIn(`<a href="./login.php?logout=true&amp;sid=1">Log out</a>`), true);
  assert.equal(signedIn(GUEST, `<a href="./posting.php?mode=edit&amp;f=4&amp;p=50">Edit</a>`), true);
  // Some themes show guests the way to the inbox too.
  assert.equal(signedIn(`${GUEST}<a href="./ucp.php?i=pm&amp;folder=inbox">Messages</a>`), false);
  assert.equal(signedIn(`<form action="./ucp.php?mode=login"><input name="username"><input type="password" name="password"></form>`), false);
});

test("walls: a login or a password in place of the page", () => {
  const wall = (form) => page3(`<h2>Login</h2><p>You have to sign in to read this.</p>${form}`, { title: "Kettle Forum - Login", way: "" });
  const login = `<form action="./ucp.php?mode=login" method="post"><input name="username"><input type="password" name="password"><input type="checkbox" name="viewonline"><input type="hidden" name="redirect" value="x"></form>`;
  const secret = `<form name="login_forum" method="post"><input type="password" name="password"></form>`;
  assert.deepEqual(at("viewtopic.php?f=4&t=9", wall(login)).closed, { what: "topic", id: "9" });
  assert.deepEqual(at("viewforum.php?f=4", wall(login)).closed, { what: "board", id: "4" });
  assert.deepEqual(at("viewforum.php?f=4", wall(secret)).closed, { what: "board", id: "4" });
  assert.deepEqual(at("login.php?redirect=viewtopic.php&t=9", wall(login)).closed, { what: "topic", id: "9" });
  // The small login form of an empty board's page is no wall.
  const empty = at("viewforum.php?f=4", page3(`${login}<h2><a href="./viewforum.php?f=4">Kettles</a></h2><a href="./posting.php?mode=post&amp;f=4">New topic</a><p>No topics here.</p>`, { title: "Kettles - Kettle Forum" }));
  assert.equal(empty.kind, "board");
  assert.deepEqual(empty.topics, []);
  assert.equal(at("viewtopic.php?t=9", page3("<p>The requested topic does not exist.</p>", { way: "" })).kind, "other");
});

test("readLink: plain, wget, archive and pretty addresses", () => {
  const link = (href, base = `${SITE}index.php`) => { const l = readLink(href, base); return l && [l.script, Object.fromEntries(l.q), l.hash]; };
  assert.deepEqual(link("./viewtopic.php?f=4&t=9&start=20#p31"), ["viewtopic", { f: "4", t: "9", start: "20" }, "p31"]);
  assert.deepEqual(link("viewtopic.php@t=9.html"), ["viewtopic", { t: "9" }, ""]);
  assert.deepEqual(link("viewtopic.php%3Ft=9.html"), ["viewtopic", { t: "9" }, ""]);
  assert.deepEqual(link("old-kettles-t9-20.html"), ["viewtopic", { t: "9", start: "20" }, ""]);
  assert.deepEqual(link("kettles-f4/"), ["viewforum", { f: "4" }, ""]);
  assert.deepEqual(link("post31.html#p31"), ["viewtopic", { p: "31" }, "p31"]);
  assert.equal(link("https://other.example/viewtopic.php?t=9"), null);
  assert.equal(link("javascript:void(0)"), null);
  assert.equal(link("https://other.example/", ""), null);
});

test("detect knows phpBB pages and leaves other forums alone", () => {
  const topic = page3(HEAD + post3({ id: 50, by: user(7, "Mia"), when: "Mon Apr 02, 2012 8:00 pm", text: "a" }));
  assert.ok(detect({ url: `${SITE}viewtopic.php?t=9`, html: topic }) > 0.8);
  assert.ok(detect({ url: "", html: topic }) > 0.8);
  const other = `<body><a href="showthread.php?t=9">Old kettles</a> <a href="member.php?u=7">Mia</a> <a href="forumdisplay.php?f=4">Kettles</a></body>`;
  assert.equal(detect({ url: `${SITE}showthread.php?t=9`, html: other }), 0);
});

test("broken and hostile pages give an answer, quickly", () => {
  const start = Date.now();
  for (const html of ["", "<", `<a name="1">`, `<div id="p1">`, "<div>".repeat(5000) + `<a name="1"></a>x`, `<title>${"a - ".repeat(20000)}</title><a name="1"></a>`,
    Array.from({ length: 1500 }, (_, i) => `<li><a href="viewforum.php?f=${i}">b${i}</a></li>`).join("")]) {
    for (const path of ["viewtopic.php?t=9", "viewforum.php?f=4", "index.php", ""]) assert.ok(at(path, html));
  }
  assert.ok(Date.now() - start < 20_000);
});

test("a mobile look: the button box is not a guest's name, the page's heading is not the forum's", () => {
  const box = (id, name) => `<div id="p${id}" class="post"><div class="post-author"><a href="javascript:void(0);">&nbsp;</a><ul><li><a href="./posting.php?mode=quote&amp;f=4&amp;p=${id}">Reply with quote</a></li></ul></div>
    <div class="post-author">${name}</div><p class="post-time">Sat Aug 22, 2009 11:21 am</p><div class="postbody">Tea ${id}</div></div>`;
  const facts = at("viewtopic.php?f=4&t=9", page3(HEAD + box(41, user(7, "Mia")) + box(42, "Passing Guest"), { title: "Kettle Forum • View topic - Old kettles" }));
  assert.deepEqual(plain(facts.posts.map((post) => post.author.name)), ["Mia", "Passing Guest"]);
  const index = at("index.php", `<html><head><title>Kettle Forum • Index page</title></head><body id="phpbb"><h1>Index page</h1>${GUEST}<ul><li><a href="./viewforum.php?f=3" class="forumtitle">Kitchen</a></li></ul></body></html>`);
  assert.deepEqual([index.kind, index.siteName], ["index", "Kettle Forum"]);
});

test("arrows drawn by an icon font don't cut the way to the board, and the box to jump is no way", () => {
  const icon = (word) => `<span class="material-symbols-outlined">${word}</span>`;
  const step = (f, name) => `<span>${icon("chevron_right")}<a href="./viewforum.php?f=${f}"><span>${name}</span></a></span>`;
  const way = `<ul><li><a href="./index.php">${icon("home")}Board index</a>${step(3, "Kitchen")}${step(4, "Kettles")}</li></ul>`;
  const jump = `<details id="jumpbox"><summary>Jump to</summary>${[5, 6].map((f) => `<a href="./viewforum.php?f=${f}">${icon("subdirectory_arrow_right")}<span>Board ${f}</span></a>`).join("")}<b>More</b>
    <a href="./viewforum.php?f=8"><span>Attic</span></a><a href="./viewforum.php?f=9"><span>Cellar</span></a></details>`;
  const facts = at("viewtopic.php?t=9", page3(`<h2><a href="./viewtopic.php?t=9">Old kettles</a></h2>${post3({ id: 40, by: user(7, "Mia"), when: "Sat Mar 10, 2012 9:40 am", text: "Hi" })}${jump}`, { way }));
  assert.deepEqual([facts.board, facts.parents], [{ id: "4", name: "Kettles" }, [{ id: "3", name: "Kitchen" }]]);
});
