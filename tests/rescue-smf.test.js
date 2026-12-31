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

// Saved pages of Simple Machines Forum 1.1, 2.0 and 2.1
// (public/js/import-readers/pages/engines/smf.js). Every page here is written
// by hand: the shape is SMF's, the people and words are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHtml } from "../public/js/import-readers/pages/html-tree.js";
import smf from "../public/js/import-readers/pages/engines/smf.js";

const SITE = "http://old.example/forum/index.php";
const page = (query, html, more = {}) => ({ url: query === null ? "" : SITE + query, html, at: null, from: "x.html", tree: parseHtml(html), ...more });
const read = (query, html, more) => smf.read(page(query, html, more));
const plain = (post) => ({ ...post, body: post.body.text, ...(post.memberOnly ? { memberOnly: post.memberOnly.length } : {}) });

const GUEST = `<script>var smf_theme_url = "x";</script><a href="${SITE}?action=login">In</a><a href="${SITE}?action=register">New</a>`;
const MEMBER = `<script>var smf_theme_url = "x";</script><a href="${SITE}?action=profile">Me</a><a href="${SITE}?action=logout;sesc=abc">Out</a>`;
const TRAIL = `<ul><li><a href="${SITE}"><span>Tin Boats</span></a> &raquo;</li><li><a href="${SITE}#c2">Water</a></li>
  <li><a href="${SITE}?board=2.0">Lakes &amp; Ponds</a></li><li><a href="${SITE}?board=5.0">Sails</a> (Moderator: <a href="${SITE}?action=profile;u=9">Reed</a>)</li>`;
const TOPIC_TRAIL = `${TRAIL}<li><a href="${SITE}?topic=12.0">Old rope?</a></li></ul>`;

// ---- 2.0 ----

const post20 = ({ id, n, poster, body, edited = "", foot = "", subject = "Re: Old rope?", when = `March 0${id % 9 + 1}, 2009, 10:41:07 pm` }) => `
  <a id="msg${id}"></a><div class="windowbg"><div class="post_wrapper">
    <div class="poster"><h4>${poster}</h4><ul id="msg_${id}_extra_info"><li>Posts: 77</li></ul></div>
    <div class="postarea"><div class="keyinfo"><h5 id="subject_${id}"><a href="${SITE}?topic=12.msg${id}#msg${id}" rel="nofollow">${subject}</a></h5>
      <div class="smalltext">&#171; <strong>${n ? `Reply #${n}` : ""} on:</strong> ${when} &#187;</div></div>
      <div class="post"><div class="inner" id="msg_${id}">${body}</div></div>${foot}</div>
    <div class="moderatorbar"><div class="smalltext modified" id="modified_${id}">${edited}</div><div class="signature">bye <a href="${SITE}?action=profile;u=3">sig</a></div></div>
  </div></div>`;
const MOSS = `<img alt="Offline" src="x.gif" /> <a href="${SITE}?action=profile;u=4" title="View the profile of Moss">Moss</a>`;

const topic20 = `${GUEST}${TOPIC_TRAIL}
  <div class="pagelinks">Pages: <a class="navPages" href="${SITE}?topic=12.0">1</a> [<strong>2</strong>] <a class="navPages" href="${SITE}?topic=12.30">3</a></div>
  <a href="${SITE}?topic=12.0;prev_next=prev#new">previous</a>
  <h3><img src="http://old.example/Themes/x/images/topic/hot_poll_locked_sticky.gif" alt="" /> Topic: Old rope?</h3>
  <div id="poll"><h4 id="pollquestion">Which knot?</h4></div>
  <form action="${SITE}?action=quickmod2;topic=12.15" id="quickModForm">
  ${post20({ id: 101, n: 15, poster: MOSS, body: "First. <a href=\"" + SITE + "?topic=99.45\">see</a>", edited: "&#171; <em>Last Edit: March 04, 2009, 08:00:01 am by Moss</em> &#187;" })}
  ${post20({ id: 107, n: 16, poster: "Passing Guest", when: "<strong>Today</strong> at 05:13:22 pm", body: `<div class="quoteheader"><div class="topslice_quote"><a href="${SITE}?topic=12.msg101#msg101">Quote from: Moss on March 01</a></div></div><blockquote class="bbc_standard_quote">First.</blockquote>Second.`,
    foot: `<div id="msg_107_footer"><a href="${SITE}?action=dlattach;topic=12.0;attach=8;image" id="link_8"><img src="${SITE}?action=dlattach;topic=12.0;attach=9;image" id="thumb_8" /></a><br />
      <a href="${SITE}?action=dlattach;topic=12.0;attach=8"><img src="clip.gif" />&nbsp;my boat.png</a> (3 kB, 10x10)<br /><a href="${SITE}?action=dlattach;topic=12.0;attach=10"><img src="clip.gif" />&nbsp;plan.txt</a></div>` })}
  </form><a href="http://www.simplemachines.org/">SMF 2.0.15</a>`;

test("a 2.0 topic page: place, page numbers, poll, state and posts", () => {
  const facts = read("?topic=12.15", topic20);
  assert.equal(facts.engine, "smf");
  assert.equal(facts.kind, "topic");
  assert.equal(facts.signedIn, false);
  assert.equal(facts.siteName, "Tin Boats");
  assert.deepEqual(facts.parents, [{ id: "2", name: "Lakes & Ponds" }]);
  assert.deepEqual(facts.board, { id: "5", name: "Sails" });
  assert.deepEqual(facts.topic, { id: "12", title: "Old rope?", page: 2, pages: 3, pinned: true, locked: true, poll: "Which knot?" });
  assert.deepEqual(facts.posts.map(plain), [
    { id: "101", number: 16, author: { id: "4", name: "Moss" }, at: { text: "March 03, 2009, 10:41:07 pm" }, edited: { text: "March 04, 2009, 08:00:01 am" }, body: "First. see" },
    { id: "107", number: 17, author: { name: "Passing Guest", guest: true }, at: { text: "Today at 05:13:22 pm" }, body: "Quote from: Moss on March 01 First. Second.", quotes: ["101"],
      attachments: [{ id: "8", name: "my boat.png", url: `${SITE}?action=dlattach;topic=12.0;attach=8`, image: true }, { id: "10", name: "plan.txt", url: `${SITE}?action=dlattach;topic=12.0;attach=10`, image: false }] },
  ]);
});

test("the same page is read without its address, and by a link to one post", () => {
  for (const query of [null, "?topic=12.msg107", "?topic=12.msg107#msg107", "?PHPSESSID=abc123&topic=12.15"]) {
    const facts = read(query, topic20);
    assert.deepEqual([facts.kind, facts.topic.id, facts.topic.page, facts.topic.pages, facts.posts.length], ["topic", "12", 2, 3, 2], String(query));
  }
});

// ---- 1.1: no id on the text for guests, no post number on the first ----

const topic11 = (user, last = "") => `${user}<b><a href="${SITE}" class="nav">Tin Boats</a></b> <b><a href="${SITE}#2" class="nav">Water</a></b> <b><a href="${SITE}?board=5.0" class="nav">Sails</a></b> <b><a href="${SITE}?topic=12.0" class="nav">Old rope?</a></b>
  <table><tr><td>Pages: [<b>1</b>]</td></tr></table><img src="/images/topic/normal_post.gif" />
  <form action="${SITE}?action=quickmod2;topic=12.0" name="quickModForm"><table>
  <tr><td><table><tr><td><table><tr><td><b><a href="${SITE}?action=profile;u=4">Moss</a></b><div class="smalltext">Posts: 5 <a href="mailto:moss@mail.example">mail</a></div></td>
    <td><table><tr><td><a href="${SITE}?topic=12.msg1#msg1"><img src="xx.gif" /></a></td><td><div id="subject_1"><a href="${SITE}?topic=12.msg1#msg1">Old rope?</a></div><div class="smalltext">&#171; <b> on:</b> May 04, 2007, 09:03:00 am &#187;</div></td></tr></table><hr /><div class="post">One.</div></td></tr>
    <tr><td><table><tr><td id="modified_1"></td></tr></table><div class="signature">my sig</div></td></tr></table></td></tr></table></td></tr>
  <tr><td><a name="msg2"></a><table><tr><td><table><tr><td><b>Gone Gull</b><div class="smalltext">Guest</div></td>
    <td><table><tr><td><a href="${SITE}?topic=12.msg2#msg2"><img src="xx.gif" /></a></td><td><div id="subject_2"><a href="${SITE}?topic=12.msg2#msg2">Part #9</a></div><div class="smalltext">&#171; <b>Reply #1 on:</b> <b>Yesterday</b> at 09:03:00 am &#187;</div></td></tr></table><hr /><div class="post">Two.</div></td></tr>
    <tr><td><table><tr><td id="modified_2"></td></tr></table></td></tr></table></td></tr></table></td></tr></table></form>${last}`;

test("a 1.1 topic page, where only the theme's class marks the text", () => {
  const facts = read("?topic=12.0", topic11(GUEST));
  assert.deepEqual(facts.topic, { id: "12", title: "Old rope?", page: 1, pages: 1, pinned: false, locked: false });
  assert.deepEqual(facts.posts.map(plain), [
    { id: "1", number: 1, author: { id: "4", name: "Moss" }, at: { text: "May 04, 2007, 09:03:00 am" }, body: "One." },
    { id: "2", number: 2, author: { name: "Gone Gull", guest: true }, at: { text: "Yesterday at 09:03:00 am" }, body: "Two." },
  ]);
});

test("who saved the page: a log-out link says a member, nothing at all counts as one too", () => {
  assert.equal(read("?topic=12.0", topic11(MEMBER)).signedIn, true);
  assert.equal(read("?topic=12.0", topic11(GUEST)).signedIn, false);
  assert.equal(read("?topic=12.0", topic11("")).signedIn, true);
  // Some themes show guests a member's menu.
  assert.equal(read("?topic=12.0", topic11(`${GUEST}<a href="${SITE}?action=profile">Me</a><a href="${SITE}?action=pm">Mail</a>`)).signedIn, false);
  // A link somebody typed in a post says nothing.
  const typed = topic11("").replace("One.", `<a href="${SITE}?action=login">One.</a>`);
  assert.equal(read("?topic=12.0", typed).signedIn, true);
  const typedOut = topic11(GUEST).replace("One.", `<a href="${SITE}?action=logout">One.</a>`);
  assert.equal(read("?topic=12.0", typedOut).signedIn, false);
});

test("a 1.1 poll has no id: its question stands beside a bold label", () => {
  const poll = `<table><tr><td>Poll</td></tr><tr><td><b>Question:</b></td><td> Which knot &amp; why? <table><tr><td>Bowline</td><td>3 (60%)</td></tr></table></td></tr></table>`;
  assert.equal(read("?topic=12.0", topic11(GUEST).replace("<form", `${poll}<form`)).topic.poll, "Which knot & why?");
});

// ---- 2.1 ----

const topic21 = (posts) => `${GUEST}<div class="navigate_section">${TOPIC_TRAIL}</div>
  <div id="display_head"><h2><span id="top_subject">Old rope?</span><span class="main_icons lock"></span></h2></div>
  <div id="forumposts"><form action="${SITE}?action=quickmod2;topic=12.0" id="quickModForm">${posts}</form></div>`;
const post21 = (id, poster, body, cls = "windowbg", n = "") => `<div class="${cls}" id="msg${id}"><div class="post_wrapper"><div class="poster"><h4>${poster}</h4><ul class="user_info"><li class="poster_ip">Logged</li></ul></div>
  <div class="postarea"><div class="keyinfo"><div id="subject_${id}" class="subject_title subject_hidden"><a href="${SITE}?msg=${id}" rel="nofollow">Old rope?</a></div>${n && `<span class="page_number floatright">#${n}</span>`}
  <div class="postinfo"><a href="${SITE}?msg=${id}" rel="nofollow" title="Old rope?" class="smalltext">Mar 04, 2019, 08:12 PM</a><span class="smalltext modified mvisible" id="modified_${id}"><span class="lastedit">Last Edit</span>: Mar 05, 2019, 09:00 AM by Moss</span></div><div id="msg_${id}_quick_mod"></div></div>
  <div class="post"><div class="inner" data-msgid="${id}" id="msg_${id}">${body}</div></div></div></div></div>`;

test("a 2.1 topic page, and a post still waiting for approval", () => {
  const quote = `<blockquote class="bbc_standard_quote"><cite><a href="${SITE}?msg=31">Quote from: Moss</a></cite>Hey<blockquote><cite><a href="${SITE}?topic=3.msg20#msg20">Quote</a></cite>x</blockquote></blockquote>Yes.`;
  const facts = read("?topic=12.0", topic21(post21(31, `<a href="${SITE}?action=profile;u=4">Moss</a>`, "Hey") + post21(32, "1234", quote, "windowbg", 1) + post21(33, "Reed", "Mine", "approvebg", 2)));
  assert.equal(facts.topic.locked, true);
  assert.deepEqual(facts.posts.map(plain), [
    { id: "31", number: 1, author: { id: "4", name: "Moss" }, at: { text: "Mar 04, 2019, 08:12 PM" }, edited: { text: "Mar 05, 2019, 09:00 AM" }, body: "Hey" },
    { id: "32", number: 2, author: { name: "1234", guest: true }, at: { text: "Mar 04, 2019, 08:12 PM" }, edited: { text: "Mar 05, 2019, 09:00 AM" }, body: "Quote from: MossHey Quotex Yes.", quotes: ["31", "20"] },
    { id: "33", number: 3, author: { name: "Reed", guest: true }, at: { text: "Mar 04, 2019, 08:12 PM" }, edited: { text: "Mar 05, 2019, 09:00 AM" }, body: "Mine", memberOnly: 1 },
  ]);
});

test("a topic that was moved says where to", () => {
  const facts = read("?topic=12.0", topic21(post21(31, "Reed", `This topic has been moved to <a href="${SITE}?board=2.0">Lakes</a>. <a href="${SITE}?topic=77.0">x</a>`).replace("<div class=\"postinfo\">", "<div class=\"postinfo\"><img src=\"/images/post/moved.png\">")));
  assert.equal(facts.topic.movedTo, "77");
});

// ---- boards ----

const row20 = (t, first, title, starter, replies, last, icons = "normal_post", more = "") => `<tr><td class="icon1"><img src="/images/topic/${icons}.gif" /></td><td class="subject"><div><span id="msg_${first}"><a href="${SITE}?topic=${t}.0">${title}</a></span><p>Started by ${starter} <small id="pages${first}">${more}</small></p></div></td>
  <td class="stats">${replies} Replies<br />1,310 Views</td><td class="lastpost"><a href="${SITE}?topic=${t}.msg${last}#new"><img src="last_post.gif" /></a> <strong>Today</strong> at 09:12:55 am<br />by <a href="${SITE}?action=profile;u=6">Newt</a></td></tr>`;
const board20 = (user, rows) => `${user}${TRAIL}</ul>
  <div id="board_5_childboards"><table><tr><td><a href="${SITE}?action=unread;board=8.0;children"><img src="off.gif" /></a></td><td><a class="subject" href="${SITE}?board=8.0" name="b8">Masts 2007</a><p>All about 2007</p></td><td><p>40 Posts <br />3 Topics</p></td><td><p>Last post by <a href="${SITE}?action=profile;u=6">Newt</a> in <a href="${SITE}?topic=70.msg400#new">Pole</a> on May 04, 2007, 09:03:00 am</p></td></tr></table></div>
  <div>Pages: [<strong>1</strong>] <a class="navPages" href="${SITE}?board=5.20">2</a></div><table>${rows}</table>`;

test("a board page: its topics, their counters and its child boards", () => {
  const facts = read("?board=5.0", board20(GUEST, row20(12, 101, "Old rope?", `<a href="${SITE}?action=profile;u=4">Moss</a>`, 44, 390, "hot_poll_locked_sticky", `&#171; <a href="${SITE}?topic=12.0">1</a> <a href="${SITE}?topic=12.15">2</a> <a href="${SITE}?topic=12.30">3</a> &#187;`)
    + row20(13, 140, "1984", "Passing 2", "1,204", 377, "normal_post", `<a href="${SITE}?topic=13.0">1</a> ... <a href="${SITE}?topic=13.1200">81</a>`)));
  assert.equal(facts.kind, "board");
  assert.deepEqual(facts.board, { id: "5", name: "Sails" });
  assert.deepEqual(facts.parents, [{ id: "2", name: "Lakes & Ponds" }]);
  assert.deepEqual(facts.topics, [
    { id: "12", title: "Old rope?", boardId: "5", postCount: 45, pinned: true, locked: true, author: { id: "4", name: "Moss" }, lastPostId: "390" },
    { id: "13", title: "1984", boardId: "5", postCount: 1205, pinned: false, locked: false, lastPostId: "377" },
  ]);
  assert.deepEqual(facts.boards, [{ id: "8", name: "Masts 2007", parentId: "5", topicCount: 3, postCount: 40 }]);
});

test("a theme that marks neither rows nor boards nor last posts is read by its links and counters", () => {
  const row = (t, title, by, replies) => `<tr><td><img src="/images/topic/normal_post.gif" /></td><td><a href="${SITE}?topic=${t}.0">${title}</a> <a href="${SITE}?topic=${t}.0">1</a></td><td>${by}</td><td>${replies}</td><td>33</td><td><span>July 24, 2015, 09:08:36 pm<br />by guest 2</span></td></tr>`;
  const facts = read("?board=5.0", `${GUEST}${TRAIL}</ul><table><tr><td><a href="${SITE}?board=5.0;sort=subject">Subject</a></td></tr>${row(12, "Old rope?", "Moss", 4)}${row(13, "New rope", "Newt", 0)}</table><a href="${SITE}?topic=99.0">Read this first</a>`);
  assert.deepEqual(facts.topics.map((t) => [t.id, t.title, t.postCount]), [["12", "Old rope?", 5], ["13", "New rope", 1]]);
  const index = read("", `${GUEST}<table><tr><td><a name="b2"></a><b><a href="${SITE}?board=2.0">Lakes</a></b><br />Wet<i><br />Child Boards: <a href="${SITE}?board=5.0">Sails</a></i></td><td>3</td><td>14</td><td>July 24, 2015, 09:08:36 pm<br />in <a href="${SITE}?topic=70.0#new">Pole</a></td></tr></table>`);
  assert.deepEqual(index.boards, [{ id: "2", name: "Lakes", topicCount: 3, postCount: 14 }, { id: "5", name: "Sails", parentId: "2" }]);
});

test("counters in another order are told apart by the page links", () => {
  const row = (t, views, replies, pages) => `<ul><li><a href="${SITE}?topic=${t}.0">Topic ${t}</a></li><li>${views} Views</li><li><a href="${SITE}?action=profile;u=6">Newt</a> in <a href="${SITE}?topic=${t}.0#msg${t}0">Re</a> July 24, 2015, 09:08:36 pm</li><li>${replies} Replies ${pages}</li></ul>`;
  const topics = (rows) => read("?board=5.0", `${GUEST}${TRAIL}</ul>${rows}`).topics.map((t) => [t.id, t.postCount, t.author, t.lastPostId]);
  assert.deepEqual(topics(row(12, 40, 16, `<a href="${SITE}?topic=12.15">2</a>`) + row(13, 40, 3, "")), [["12", 17, undefined, "120"], ["13", 4, undefined, "130"]]);
  assert.deepEqual(topics(row(12, 14, 9, "") + row(13, 4, 3, "")), [["12", undefined, undefined, "120"], ["13", undefined, undefined, "130"]]);
});

test("a breadcrumb without links still names the board", () => {
  const bare = `${GUEST}<link rel="index" href="${SITE}?board=5.0"><ul class="linktree"><li><span>Tin Boats</span> &gt;</li><li><span>Sails</span> &gt;</li><li><span>Old rope?</span></li></ul>`;
  const facts = read("?topic=12.0", topic20.slice(topic20.indexOf('<div class="pagelinks">')).replace(/^/, bare));
  assert.deepEqual([facts.board, facts.topic.title], [{ id: "5", name: "Sails" }, "Old rope?"]);
});

test("a drawn avatar's one letter is no name", () => {
  const row = (t, u, letter, last) => `<ul><li><a class="no_avatar" href="${SITE}?action=profile;u=${u}">${letter}</a></li><li><a href="${SITE}?topic=${t}.0">Topic ${t}</a></li><li>${last} in <a href="${SITE}?topic=${t}.0#msg${t}0">Re</a> July 24, 2015, 09:08:36 pm</li><li>3 Replies</li></ul>`;
  const facts = read("?board=5.0", `${GUEST}${TRAIL}</ul>${row(12, 6, "N", `<a href="${SITE}?action=profile;u=6">Newt</a>`)}${row(13, 7, "O", "Passing 2")}`);
  assert.deepEqual(facts.topics.map((t) => t.author), [{ id: "6", name: "Newt" }, { id: "7" }]);
});

test("a board without topics is a board, and a topic waiting for approval isn't listed", () => {
  const empty = read("?board=5.0", `${GUEST}${TRAIL}</ul><h3>No topics</h3>`);
  assert.deepEqual([empty.kind, empty.board.id, empty.topics], ["board", "5", []]);
  const waiting = row20(14, 150, "Not yet", "Moss", 0, 150).replace("class=\"icon1\"", "class=\"icon1 approvetbg\"");
  assert.deepEqual(read("?board=5.0", board20(MEMBER, waiting)).topics, []);
});

test("the front page lists boards and the ones inside them", () => {
  const kid = (id, name) => `<a href="${SITE}?board=${id}.0" title="No New Posts (Topics: 3, Posts: 1,209)">${name}</a>`;
  const facts = read("", `${GUEST}<a href="${SITE}">Tin Boats</a><table><tr id="board_2"><td><a class="subject" href="${SITE}?board=2.0" name="b2">Lakes</a><p>Wet &amp; 3 deep</p></td><td>2,300 Posts<br />19 Topics</td><td>Last post by Newt in <a href="${SITE}?topic=70.msg400#new">Pole</a></td></tr>
    <tr id="board_2_children"><td><strong>Child Boards</strong>: ${kid(5, "Sails")}, ${kid(8, "Masts")}</td></tr></table>
    <dl id="ic_recentposts"><dt><a href="${SITE}?topic=70.msg400;topicseen#new">Pole</a> (<a href="${SITE}?board=30.0">Not a new one</a>)</dt></dl>`);
  assert.equal(facts.kind, "index");
  assert.deepEqual(facts.boards, [
    { id: "2", name: "Lakes", topicCount: 19, postCount: 2300 },
    { id: "5", name: "Sails", parentId: "2", topicCount: 3, postCount: 1209 },
    { id: "8", name: "Masts", parentId: "2", topicCount: 3, postCount: 1209 },
  ]);
});

// ---- addresses, closed pages, print pages ----

test("search-friendly addresses and names given by a mirror tool are read too", () => {
  const pretty = (html) => html.replace(/index\.php\?(topic|board)[=,](\d+)\.(msg)?(\d+)/g, "index.php/$1,$2.$3$4.html");
  for (const url of ["http://old.example/forum/index.php/topic,12.15.html", "http://old.example/forum/index.php/topic,12.15.html?PHPSESSID=ab"]) {
    const facts = smf.read({ ...page(null, pretty(topic20)), url });
    assert.deepEqual([facts.topic.id, facts.topic.page, facts.topic.pages, facts.board.id, facts.posts[1].quotes], ["12", 2, 3, "5", ["101"]]);
  }
  const mirrored = topic20.replaceAll(`${SITE}?`, "index.php%3F");
  const facts = smf.read({ ...page(null, mirrored), url: "file:///backup/index.php%3Ftopic=12.15.html" });
  assert.deepEqual([facts.topic.id, facts.topic.page, facts.topic.pages, facts.posts.length], ["12", 2, 3, 2]);
});

test("a login wall closes what its address asked for, maintenance closes nothing", () => {
  const wall = `${GUEST}<a href="${SITE}">Tin Boats</a><form action="${SITE}?action=login2" name="frmLogin"><input type="password" name="passwrd"></form>`;
  assert.deepEqual(read("?topic=12.0", wall).closed, { what: "topic", id: "12" });
  assert.deepEqual(read("?board=5.0", wall).closed, { what: "board", id: "5" });
  assert.deepEqual(read("", wall).closed, { what: "site" });
  assert.equal(read("?topic=12.0", wall).kind, "closed");
  assert.equal(read("?action=login", wall).kind, "other");
  assert.equal(read(null, wall).kind, "other");
  assert.equal(read("?topic=12.0", wall.replace(' name="frmLogin"', "")).kind, "other");
});

test("other pages say so", () => {
  assert.equal(read("?action=profile;u=4", `${GUEST}<div id="msg_4">x</div>`).kind, "other");
  assert.equal(read("?action=recent", `${GUEST}<a href="${SITE}?topic=1.msg2#msg2">x</a>`).kind, "other");
});

test("a print page has every text but no post ids, and can't say who saved it", () => {
  const print = `<h1 id="title">Tin Boats</h1><h2 id="linktree">Water => Sails</h2><dl id="posts"><dt class="postheader">Title: <strong>Old rope?</strong><br />Post by: <strong>Moss</strong> on <strong>May 04, 2007, 09:03:00 am</strong></dt><dd class="postbody">One.</dd>
    <dt class="postheader">Title: <strong>Re: Old rope?</strong><br />Post by: <strong>Gull</strong> on <strong><strong>Today</strong> at 09:03:00 am</strong></dt><dd class="postbody">Two <b>x</b>.</dd></dl>`;
  const print11 = `<h1 class="largetext">Tin Boats</h1><table><tr><td><br /><hr />Title: <b>Old rope?</b><br />Post by: <b>Moss</b> on <b>May 04, 2007, 09:03:00 am</b><hr /><div style="margin: 0 5ex;">One.</div><br /><hr />
    Title: <b>Re: Old rope?</b><br />Post by: <b>Gull</b> on <b><b>Today</b> at 09:03:00 am</b><hr /><div style="margin: 0 5ex;">Two <b>x</b>.</div></td></tr></table>`;
  for (const html of [print, print11]) {
    const facts = read("?action=printpage;topic=12.0", html);
    assert.deepEqual([facts.kind, facts.signedIn, facts.print], ["topic", true, true]);
    assert.deepEqual(facts.topic, { id: "12", title: "Old rope?", page: 1, pages: 1 });
    assert.deepEqual(facts.posts.map(plain), [
      { number: 1, author: { name: "Moss" }, at: { text: "May 04, 2007, 09:03:00 am" }, body: "One." },
      { number: 2, author: { name: "Gull" }, at: { text: "Today at 09:03:00 am" }, body: "Two x." },
    ]);
  }
});

test("the clock in the header gives the time zone, when the moment of saving is known", () => {
  const at = Date.UTC(2011, 4, 4, 21, 30, 12) / 1000;
  const clock = (text) => topic11(GUEST).replace("<table>", `<span class="smalltext">${text}</span><table>`);
  assert.equal(read("?topic=12.0", clock("May 04, 2011, 11:30:10 pm"), { at }).zone, "UTC+02:00");
  assert.equal(read("?topic=12.0", clock("May 04, 2011, 04:00:12 pm"), { at }).zone, "UTC-05:30");
  assert.equal(read("?topic=12.0", clock("May 05, 2011, 12:30:12 am"), { at }).zone, "UTC+03:00");
  assert.equal(read("?topic=12.0", clock("May 04, 2011, 11:37:10 pm"), { at }).zone, undefined);
  assert.equal(read("?topic=12.0", clock("May 14, 2011, 11:30:10 pm"), { at }).zone, undefined);
  assert.equal(read("?topic=12.0", clock("May 04, 2011, 11:30:10 pm")).zone, undefined);
  const exact = `<time datetime="2011-05-04T21:30:12Z">May 04, 2011, 11:30 PM</time>`;
  assert.equal(read("?topic=12.0", topic11(GUEST).replace("<table>", `${exact}<table>`)).zone, "UTC+02:00");
});

test("detect knows SMF by its scripts and links, not by its name in a post", () => {
  assert.ok(smf.detect(page("?topic=12.15", topic20)) >= 0.9);
  assert.ok(smf.detect(page("?topic=12.0", topic11("").replace(/<script.*?<\/script>/, ""))) >= 0.5);
  assert.equal(smf.detect(page(null, "<p>we moved here from SMF, see http://www.simplemachines.org</p>")), 0);
  assert.equal(smf.detect(page(null, `<div id="p12" class="post"><a href="viewtopic.php?p=12#p12">x</a></div>`)), 0);
});

test("broken pages are read as far as they go", () => {
  for (let cut = 0; cut < topic20.length; cut += 97) assert.doesNotThrow(() => read("?topic=12.15", topic20.slice(0, cut)));
  assert.equal(read("?topic=12.15", ""), null);
});

test("a theme that puts the name and the date in the subject's line", () => {
  const post = (id, name) => `<div class="bwgrid"><div class="bwcell14"><h4 class="titlebg" id="subject_${id}">${name}&nbsp;<span class="smalltext greytext">25 May 2017, 14:32:13 </span></h4>
    <div class="post"><div class="inner" id="msg_${id}">Words ${id}</div></div><div class="smalltext"><span class="icon-connection"></span> Logged</div></div></div>`;
  const facts = read("?topic=12.0", `${GUEST}${TOPIC_TRAIL}<div id="forumposts"><form action="${SITE}?action=quickmod2;topic=12.0" id="quickModForm">
    ${post(101, `<a href="${SITE}?action=profile;u=4">Moss</a>`)}<hr />${post(102, "Passing Guest")}<hr />${post(103, `<a href="${SITE}?action=profile;u=0">Another Guest</a>`)}<hr /></form></div>`);
  assert.deepEqual(facts.posts.map(({ author, at }) => [author.name, author.id, at.text]), [["Moss", "4", "25 May 2017, 14:32:13"], ["Passing Guest", undefined, "25 May 2017, 14:32:13"], ["Another Guest", undefined, "25 May 2017, 14:32:13"]]);
  assert.equal(facts.posts[2].author.guest, true, "number 0 is every guest, not one person");
});

test("a date with dots is no clock, and ElkArte's own time stamp is exact", () => {
  const dots = read("?topic=12.0", `${GUEST}${TOPIC_TRAIL}<form action="${SITE}?action=quickmod2;topic=12.0">${post20({ id: 101, n: 0, poster: MOSS, body: "a", when: "06.10.2006, 06:40" })}${post20({ id: 102, n: 1, poster: MOSS, body: "b", when: "06.10.06 06:41" })}</form>`);
  assert.deepEqual(dots.posts.map((post) => post.at), [{ text: "06.10.2006, 06:40" }, { text: "06.10.06 06:41" }]);
  const elk = read("?topic=12.0", `${GUEST}${TOPIC_TRAIL}<form action="${SITE}?action=quickmod2;topic=12.0">${post20({ id: 101, n: 0, poster: MOSS, body: `a <time data-timestamp="1">x</time>`, when: `<time title="Last post" datetime="2006-10-06 06:40" data-timestamp="1160082632">06.10.2006, 06:40</time>` })}</form>`);
  assert.deepEqual(elk.posts[0].at, { unix: 1160082632 });
});
