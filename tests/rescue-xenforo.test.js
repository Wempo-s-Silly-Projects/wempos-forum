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

// Saved XenForo pages (public/js/import-readers/pages/engines/xenforo.js).
// Every page here is hand-written: made-up people, and only the marks that
// XenForo's own scripts need.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHtml } from "../public/js/import-readers/pages/html-tree.js";
import * as xenforo from "../public/js/import-readers/pages/engines/xenforo.js";

const page = (url, html) => ({ url, html, at: 1700000000, from: "x.html", tree: parseHtml(html) });
const read = (url, html) => xenforo.read(page(url, html));

const post1 = (id, name, more = {}) => `<li id="post-${id}" class="message ${more.cls ?? ""}" data-author="${name}">
  <div class="messageUserInfo"><h3 class="userText">${more.guest ? `<span class="username">${name}</span>` : `<a href="members/x.${more.user ?? 7}/" class="username">${name}</a>`}</h3>
  <div class="extraUserInfo"><dl class="pairsJustified"><dt>Dabei seit:</dt><dd>3. Mai 2011</dd></dl><dl><dt>Beiträge:</dt><dd>2.013</dd></dl></div></div>
  <div class="messageInfo primaryContent"><div class="messageContent"><article><blockquote class="messageText SelectQuoteContainer">${more.body ?? `words ${id}`}<div class="messageTextEndMarker">&nbsp;</div></blockquote></article></div>
  <div class="baseHtml signature messageText"><aside>my signature</aside></div>
  ${more.after ?? ""}
  <div class="messageMeta"><a href="threads/some-title.31/#post-${id}" class="datePermalink">${more.date ?? '<abbr class="DateTime" data-time="1300000000" data-datestring="13. März 2011" data-timestring="08:06">13. März 2011 um 08:06</abbr>'}</a>
  <a href="threads/some-title.31/#post-${id}" class="postNumber hashPermalink">#${more.number ?? 1}</a></div></div></li>`;

const topic1 = (posts, { cls = "LoggedOut", top = "" } = {}) => `<!DOCTYPE html><html id="XenForo" lang="de" class="Public NoJs ${cls} Sidebar"><head><base href="http://old.example/forum/"><title>Ein Titel | Seite 2 | Altes Forum</title>
<link rel="canonical" href="http://old.example/forum/threads/some-title.31/page-2"><meta property="og:site_name" content="Altes Forum"></head><body class="node4 node2">
<fieldset class="breadcrumb"><span class="crumbs"><span class="crust"><a href="http://old.example/forum/" class="crumb">Start</a></span><span class="crust"><a href="http://old.example/forum/forums/#allgemein.2" class="crumb">Allgemein</a></span><span class="crust"><a href="http://old.example/forum/forums/plaudern.4/" class="crumb">Plaudern</a></span></span></fieldset>
<div class="titleBar"><h1><span class="prefix prefixGreen">Frage</span> Ein Titel</h1></div>${top}
<div class="PageNav" data-page="2" data-range="2" data-last="5" data-baseurl="threads/some-title.31/page-{{sentinel}}"></div>
<ol class="messageList" id="messageList">${posts}</ol></body></html>`;

test("1.x: a topic page, its place, its pages and its posts", () => {
  const facts = read("http://old.example/forum/threads/some-title.31/page-2", topic1(
    post1(812, "Ada Moss", { user: 5, number: 21, body: '<div class="bbCodeBlock bbCodeQuote" data-author="Bo"><aside><div class="attribution type">Bo sagte: <a href="goto/post?id=790#post-790" class="AttributionLink">^</a></div><blockquote class="quoteContainer"><div class="quote">old</div><div class="quoteExpand">mehr</div></blockquote></aside></div>new words', after: '<div class="editDate">Zuletzt: <span class="DateTime" title="14. März 2011 um 09:00">14. März 2011</span></div>' })
    + '<li class="message sponsored"><div class="messageText">buy</div></li>'
    + post1(815, "Zed", { guest: true, number: 22, date: '<span class="DateTime" title="15. März 2011 um 10:30">15. März 2011</span>' }),
    { top: '<div class="section"><dl class="threadAlerts secondaryContent"><dd class="lockedAlert"><span class="icon"></span>zu</dd></dl></div>' }));
  assert.equal(facts.engine, "xenforo");
  assert.equal(facts.kind, "topic");
  assert.equal(facts.signedIn, false);
  assert.equal(facts.siteName, "Altes Forum");
  assert.deepEqual(facts.board, { id: "4", name: "Plaudern" });
  assert.deepEqual(facts.parents, [{ id: "2", name: "Allgemein" }]);
  assert.deepEqual(facts.topic, { id: "31", title: "Ein Titel", page: 2, pages: 5, locked: true });
  assert.deepEqual(facts.posts.map((p) => p.id), ["812", "815"]);
  const [a, b] = facts.posts;
  assert.deepEqual(a.author, { id: "5", name: "Ada Moss", joined: { text: "3. Mai 2011" } });
  assert.deepEqual(a.at, { text: "13. März 2011 um 08:06", unix: 1300000000 });
  assert.deepEqual(a.edited, { text: "14. März 2011 um 09:00" });
  assert.equal(a.number, 21);
  assert.deepEqual(a.quotes, ["790"]);
  assert.match(a.body.text, /new words/);
  assert.doesNotMatch(a.body.text, /signature/);
  assert.ok(a.drop.some((el) => el.hasClass("quoteExpand")) && a.drop.some((el) => el.hasClass("messageTextEndMarker")));
  assert.deepEqual(b.author, { name: "Zed", guest: true, joined: { text: "3. Mai 2011" } });
  assert.deepEqual(b.at, { text: "15. März 2011 um 10:30" });
});

test("1.x: signed in, deleted stubs, attachments", () => {
  const facts = read("http://old.example/forum/threads/some-title.31/", topic1(
    '<li id="post-9" class="message deleted placeholder" data-author="Cy"><div class="messageInfo">gone <a class="username" href="members/cy.8/">Cy</a></div></li>'
    + post1(10, "Bo", { after: '<div class="attachedFiles"><ul class="attachmentList"><li class="attachment image" title="cat.jpg"><div class="thumbnail"><a href="attachments/cat-jpg.77/"><img src="data/attachments/0/77-ab.jpg" alt="cat.jpg"></a></div><div class="attachmentInfo"><h6 class="filename"><a href="attachments/cat-jpg.77/">cat.jpg</a></h6></div></li><li class="attachment" title="a.zip"><h6 class="filename"><a href="attachments/a-zip.78/">a.zip</a></h6></li></ul></div>' }),
    { cls: "LoggedIn" }));
  assert.equal(facts.signedIn, true);
  assert.equal(facts.posts[0].deleted, true);
  assert.equal(facts.posts[0].author.name, "Cy");
  assert.deepEqual(facts.posts[1].attachments, [
    { id: "77", name: "cat.jpg", url: "http://old.example/forum/attachments/cat-jpg.77/", image: true },
    { id: "78", name: "a.zip", url: "http://old.example/forum/attachments/a-zip.78/", image: false },
  ]);
});

const time2 = (unix, iso) => `<time class="u-dt" dir="auto" datetime="${iso}" data-time="${unix}" data-date-string="x" title="4 Oca 2019, 10:00">4 Oca 2019</time>`;
const post2 = (id, name, more = {}) => `<article class="message message--post js-post js-inlineModContainer ${more.cls ?? ""}" data-author="${name}" data-content="post-${id}" id="js-post-${id}">
  <span class="u-anchorTarget" id="post-${id}"></span><div class="message-inner">
  <div class="message-cell message-cell--user"><section class="message-user"><h4 class="message-name">${more.guest ? `<span class="username" data-user-id="0">${name}</span>` : `<a href="/uyeler/x.${more.user ?? 7}/" class="username" data-user-id="${more.user ?? 7}">${name}</a>`}</h4></section></div>
  <div class="message-cell message-cell--main"><header class="message-attribution"><ul class="message-attribution-main"><li><a href="/konular/baslik.31/post-${id}">${more.date ?? time2(1546596000, "2019-01-04T10:00:00+0000")}</a></li></ul>
  <ul class="message-attribution-opposite"><li><a href="/konular/baslik.31/post-${id}">#${more.number ?? 1}</a></li></ul></header>
  ${more.notice ?? ""}<div class="message-content"><div class="message-userContent" data-lb-id="post-${id}"><article class="message-body js-selectToQuote"><div class="bbWrapper">${more.body ?? `words ${id}`}</div><div class="js-selectToQuoteEnd">&nbsp;</div></article>${more.after ?? ""}</div>
  <aside class="message-signature"><div class="bbWrapper">sig</div></aside></div></div></div></article>`;
const page2 = ({ template = "thread_view", keys = 'data-container-key="node-4" data-content-key="thread-31"', signedIn = "false", head = "", main = "" }) => `<!DOCTYPE html><html id="XF" lang="tr" dir="LTR" data-xf="2.2" data-app="public" data-template="${template}" ${keys} data-logged-in="${signedIn}" data-cookie-prefix="xf_"><head><meta property="og:site_name" content="Eski Forum">${head}</head><body>
<nav><a href="/konular/99.99/">menu</a></nav><ul class="p-breadcrumbs"><li itemprop="itemListElement"><a href="/" itemprop="item"><span itemprop="name">Ana sayfa</span></a></li><li><a href="/kategoriler/genel.2/" itemprop="item"><span itemprop="name">Genel</span></a></li><li><a href="/forumlar/sohbet.4/" itemprop="item"><span itemprop="name">Sohbet</span></a></li></ul>
<h1 class="p-title-value"><span class="label label--red">Soru</span><span class="label-append">&nbsp;</span>Bir başlık</h1>${main}</body></html>`;
const nav2 = '<nav class="pageNavWrapper"><ul class="pageNav-main"><li class="pageNav-page"><a href="/konular/baslik.31/">1</a></li><li class="pageNav-page pageNav-page--current"><a href="/konular/baslik.31/page-3">3</a></li><li class="pageNav-page"><a href="/konular/baslik.31/page-12">12</a></li></ul></nav>';

test("2.x: renamed addresses, another language, a pinned question and similar threads", () => {
  const facts = read("https://eski.example/konular/baslik.31/page-3", page2({
    template: "thread_view_type_question",
    main: `<div class="block js-pollContainer-6"><h2 class="block-header">Hangisi?<span class="block-desc">3 oy</span></h2></div>${nav2}
    <div class="block"><div class="js-replyNewMessageContainer">${post2(100, "Ada", { user: 5, number: 1 })}</div></div>
    <div class="block" data-lb-id="thread-31">${post2(140, "Bo", { number: "1.041", body: '<blockquote class="bbCodeBlock bbCodeBlock--quote" data-quote="Ada" data-source="post: 100"><a href="/goto/post?id=100" class="bbCodeBlock-sourceJump" data-content-selector="#post-100">Ada</a><div class="bbCodeBlock-expandLink">more</div></blockquote>see <a href="/konular/baslik.31/page-99">this</a>' })}${post2(141, "Gast", { guest: true, number: "1.042" })}</div>
    <dl class="blockStatus"><dd class="blockStatus-message blockStatus-message--locked">Kapalı</dd></dl>
    <div class="block" data-widget-key="similar"><div class="structItem structItem--thread js-threadListItem-77" data-author="Eve"><div class="structItem-title"><a href="/konular/x.77/">other</a></div></div></div>`,
  }));
  assert.equal(facts.kind, "topic");
  assert.deepEqual(facts.board, { id: "4", name: "Sohbet" });
  assert.deepEqual(facts.parents, [{ id: "2", name: "Genel" }]);
  assert.deepEqual(facts.topic, { id: "31", title: "Bir başlık", page: 3, pages: 12, locked: true, poll: "Hangisi?" });
  assert.deepEqual(facts.posts.map((p) => [p.id, p.number]), [["100", 1], ["140", 1041], ["141", 1042]]);
  assert.deepEqual(facts.posts[0].at, { text: "4 Oca 2019, 10:00", iso: "2019-01-04T10:00:00+0000", unix: 1546596000 });
  assert.deepEqual(facts.posts[0].author, { id: "5", name: "Ada" });
  assert.deepEqual(facts.posts[1].quotes, ["100"]);
  assert.deepEqual(facts.posts[2].author, { name: "Gast", guest: true });
  assert.equal(facts.topics, undefined);
});

test("2.3: the new date marks, and a solution shown twice is one post, in its own place", () => {
  const date = '<time class="u-dt" datetime="2024-05-06T07:08:09+0200" data-timestamp="1714972089" data-date="May 6, 2024" data-time="7:08 AM" title="May 6, 2024 at 7:08 AM">May 6</time>';
  const facts = read("https://eski.example/konular/baslik.31/", page2({
    main: `${post2(3, "Cy", { number: 3, date, cls: "message--solution" })}<div>${post2(1, "Ada", { date })}${post2(2, "Bo", { number: 2, date })}${post2(3, "Cy", { number: 3, date })}</div>`,
  }));
  assert.deepEqual(facts.posts.map((p) => p.id), ["1", "2", "3"]);
  assert.deepEqual(facts.posts[0].at, { text: "May 6, 2024 at 7:08 AM", iso: "2024-05-06T07:08:09+0200", unix: 1714972089 });
  assert.deepEqual([facts.topic.page, facts.topic.pages], [1, 1]);
});

test("what only some may read is marked: hidden parts, posts awaiting approval, stubs", () => {
  const facts = read("https://eski.example/konular/baslik.31/", page2({
    signedIn: "true",
    main: post2(1, "Ada", { body: 'open <div class="bbCodeBlock bbCodeBlock--hidden"><div class="bbCodeBlock-content">secret</div></div><span class="messageHide messageHide--link">log in</span>' })
      + post2(2, "Bo", { notice: '<div class="messageNotice messageNotice--moderated">waiting</div>' })
      + '<div class="message message--deleted message--post js-post" data-author="Cy" data-content="post-3" id="js-post-3"><div class="messageNotice messageNotice--deleted">gone</div></div>'
      + '<article class="message message--post is-ignored js-post" data-author="Di" data-content="post-4" id="js-post-4"><div class="messageNotice">hidden by you</div></article>'
      + post2(5, "Eve", { cls: "is-ignored" }),
  }));
  assert.equal(facts.signedIn, true);
  const [a, b, c, d, e] = facts.posts;
  assert.deepEqual(a.memberOnly.map((el) => el.text), ["secret", "log in"]);
  assert.deepEqual(b.memberOnly, [b.body]);
  assert.equal(c.deleted, true);
  assert.equal(d.ignored, true);
  assert.equal(e.ignored, undefined, "the whole post is on the page");
  assert.match(e.body.text, /words 5/);
});

test("2.x: a page without names or dates in its posts is filled from its JSON-LD", () => {
  const ld = { "@context": "https://schema.org", "@type": "DiscussionForumPosting", "@id": "https://eski.example/konular/baslik.31/", headline: "Bir başlık", datePublished: "2020-01-02T03:04:05+00:00",
    author: { "@type": "Person", "@id": "https://eski.example/uyeler/ada.5/", name: "Ada" }, interactionStatistic: [{ "@type": "InteractionCounter", interactionType: "https://schema.org/CommentAction", userInteractionCount: 7 }],
    comment: [{ "@type": "Comment", "@id": "https://eski.example/konular/baslik.31/post-52", datePublished: "2020-01-03T03:04:05+00:00", author: { "@type": "Person", name: "Bo" } }] };
  const bare = (id) => `<div id="js-post-${id}"><div class="message-body"><div class="bbWrapper">words</div></div></div>`;
  const facts = read("https://eski.example/konular/baslik.31/", page2({ head: `<script type="application/ld+json">${JSON.stringify(ld)}</script>`, main: bare(51) + bare(52) }));
  assert.deepEqual(facts.posts.map((p) => [p.author.name, p.author.id, p.at.iso]), [["Ada", "5", "2020-01-02T03:04:05+00:00"], ["Bo", undefined, "2020-01-03T03:04:05+00:00"]]);
  assert.equal(facts.topic.postCount, 8);
});

test("board pages of both, with counts only where the page gives the whole number", () => {
  const row1 = (id, cls, replies, link = `threads/t.${id}/`) => `<li id="thread-${id}" class="discussionListItem visible ${cls}" data-author="Ada"><h3 class="title"><a href="forums/plaudern.4/?prefix_id=1" class="prefixLink"><span class="prefix">P</span></a> <a href="${link}" class="PreviewTooltip" data-previewurl="threads/t.${id}/preview">Topic ${id}</a></h3><div class="listBlock stats"><dl class="major"><dt>Antworten:</dt><dd>${replies}</dd></dl><dl><dt>Views</dt><dd>999</dd></dl></div><div class="listBlock lastPost"><a href="posts/55/"><span class="DateTime">x</span></a></div></li>`;
  const one = read("http://old.example/forum/forums/plaudern.4/", `<html id="XenForo" class="LoggedOut"><head><base href="http://old.example/forum/"><link rel="canonical" href="http://old.example/forum/forums/plaudern.4/"></head><body><span class="crumbs"><a class="crumb" href="http://old.example/forum/forums/allgemein.2/">Allgemein</a></span><div class="titleBar"><h1>Plaudern</h1></div>
    <ol class="nodeList"><li class="node forum level_1 node_9"><h3 class="nodeTitle"><a href="forums/unter.9/">Unter</a></h3><div class="nodeStats"><dl><dt>Themen</dt><dd>12</dd></dl><dl><dt>Beiträge</dt><dd>1.204</dd></dl></div></li></ol>
    <ol class="discussionListItems">${row1(31, "sticky locked", "1.041")}${row1(32, "redirect", "", "threads/t.31/")}${row1(33, "deleted", "0")}</ol></body></html>`);
  assert.equal(one.kind, "board");
  assert.deepEqual(one.board, { id: "4", name: "Plaudern" });
  assert.deepEqual(one.boards, [{ id: "9", name: "Unter", parentId: "4", topicCount: 12, postCount: 1204 }]);
  assert.deepEqual(one.topics[0], { id: "31", title: "Topic 31", boardId: "4", postCount: 1042, pinned: true, locked: true, author: "Ada", lastPostId: "55" });
  assert.equal(one.topics[1].movedTo, "31");
  assert.equal(one.topics[2].deleted, true);

  const row2 = (id, status, replies, cls = "") => `<div class="structItem structItem--thread ${cls} js-inlineModContainer js-threadListItem-${id}" data-author="Bo"><ul class="structItem-statuses"><li><i class="structItem-status structItem-status--${status}"></i></li></ul><div class="structItem-title"><a href="/forumlar/sohbet.4/?prefix_id=2" class="labelLink"><span class="label">L</span></a><a href="/konular/t.${id}/" data-tp-primary="on" data-preview-url="/konular/t.${id}/preview">Topic ${id}</a></div><div class="structItem-cell structItem-cell--meta"><dl><dt>Cevap</dt><dd>${replies}</dd></dl></div></div>`;
  const two = read("https://eski.example/forumlar/sohbet.4/", page2({ template: "forum_view", keys: 'data-container-key="node-4"', main: row2(1, "sticky", "3") + row2(2, "locked", "1.2K") + row2(3, "redirect", "–") + row2(4, "x", "0", "is-moderated") })
    .replace('<li><a href="/forumlar/sohbet.4/" itemprop="item"><span itemprop="name">Sohbet</span></a></li>', "").replace("Bir başlık", "Sohbet"));
  assert.deepEqual(two.board, { id: "4", name: "Sohbet" });
  assert.deepEqual(two.parents, [{ id: "2", name: "Genel" }]);
  assert.deepEqual(two.topics[0], { id: "1", title: "Topic 1", boardId: "4", postCount: 4, pinned: true, author: "Bo" });
  assert.equal(two.topics[1].postCount, undefined);
  assert.equal(two.topics[2].movedTo, "");
  assert.equal(two.topics[3].memberOnly, true);
});

test("the front page: categories, nested boards, links", () => {
  const facts = read("https://eski.example/", page2({ template: "forum_list", keys: "", main: `
    <div class="block block--category block--category2"><span class="u-anchorTarget" id="genel.2"></span><h2 class="block-header"><a href="/kategoriler/genel.2/">Genel</a></h2>
    <div class="node node--id4 node--depth2 node--forum"><h3 class="node-title"><a href="/forumlar/sohbet.4/" data-shortcut="node-description">Sohbet</a></h3>
      <div class="node-stats"><dl><dt>K</dt><dd>40</dd></dl><dl><dt>M</dt><dd>1.2K</dd></dl></div><ol class="node-subNodeFlatList"><li><a href="/forumlar/alt.6/" class="subNodeLink subNodeLink--forum">Alt</a></li></ol><div class="node-extra"><a href="/konular/x.31/">last</a></div></div>
    <div class="node node--id8 node--depth2 node--link"><h3 class="node-title"><a href="/link-forums/wiki.8/">Wiki</a></h3></div></div>` }));
  assert.equal(facts.kind, "index");
  assert.deepEqual(facts.boards, [
    { id: "2", name: "Genel" },
    { id: "4", name: "Sohbet", parentId: "2", topicCount: 40 },
    { id: "6", name: "Alt", parentId: "4" },
    { id: "8", name: "Wiki", parentId: "2", link: "https://eski.example/link-forums/wiki.8/" },
  ]);
});

test("a login wall or an error closes what was asked for", () => {
  const wall = page2({ template: "login", keys: "", main: '<form action="/login/login" method="post"><input name="login"><input name="password" type="password"></form>' });
  assert.deepEqual(read("https://eski.example/threads/gizli.55/", wall).closed, { what: "topic", id: "55" });
  assert.deepEqual(read("https://eski.example/index.php?forums/gizli.9/", wall).closed, { what: "board", id: "9" });
  assert.deepEqual(read("https://eski.example/", wall).closed, { what: "site" });
  assert.equal(read("https://eski.example/login/", wall).kind, "other");
  const old = '<html id="XenForo" class="LoggedOut"><head><base href="http://old.example/"></head><body><div class="errorOverlay">no</div><form action="login/login" id="pageLogin"><input name="login"></form></body></html>';
  assert.deepEqual(read("http://old.example/threads/x.12/page-2", old).closed, { what: "topic", id: "12" });
});

test("pages that are no part of the forum's talk stay out", () => {
  const mail = page2({ template: "conversation_view", keys: "", signedIn: "true", main: '<article class="message js-message" data-author="A" data-content="message-5" id="js-message-5"><div class="bbWrapper">psst</div></article>' });
  assert.equal(read("https://eski.example/conversations/x.3/", mail).kind, "other");
  const wallPosts = '<html id="XenForo" class="LoggedIn"><body><ol class="messageSimpleList"><li id="profile-post-3" class="messageSimple" data-author="A"><blockquote>hi</blockquote></li></ol></body></html>';
  assert.equal(read("http://old.example/members/a.3/", wallPosts).kind, "other");
  const search = '<html id="XenForo" class="LoggedOut"><body><ol><li id="post-3" class="searchResult post" data-author="A"><blockquote class="snippet"><a href="posts/3/">hi</a></blockquote></li></ol></body></html>';
  assert.equal(read("http://old.example/search/9/", search).kind, "other");
});

test("addresses in the query, an unknown address, and who is signed in without the mark", () => {
  const html = topic1(post1(1, "Ada")).replace(/<link rel="canonical"[^>]*>/, "").replace('<base href="http://old.example/forum/">', "").replaceAll("threads/some-title.31/", "index.php?threads/31/").replaceAll("forums/plaudern.4/", "index.php?forums/4/");
  const facts = read("", html);
  assert.equal(facts.topic.id, "31");
  assert.equal(facts.board.id, "4");
  assert.equal(facts.signedIn, false);
  const bare = (more) => read("", html.replace('id="XenForo"', "").replace("LoggedOut", "").replace("</body>", `${more}</body>`)).signedIn;
  assert.equal(bare('<a href="index.php?login/">x</a>'), false);
  assert.equal(bare('<a href="index.php?logout/&amp;_xfToken=5,x">x</a>'), true);
  assert.equal(bare(""), true, "nobody can tell, so it counts as signed in");
});

test("detect knows both, and nothing else", () => {
  assert.equal(xenforo.id, "xenforo");
  assert.equal(xenforo.detect(page("", topic1(""))), 1);
  assert.equal(xenforo.detect(page("", page2({}))), 1);
  assert.ok(xenforo.detect(page("", page2({}).replace(/<html[^>]*>/, "<html>"))) >= 0.5);
  assert.equal(xenforo.detect(page("", '<html><body id="phpbb"><div id="p12" class="post"><div class="content">x</div></div></body></html>')), 0);
  assert.equal(xenforo.read(page("", "<html><body>hi</body></html>")), null);
});

test("broken and hostile pages end in an answer, not a crash", () => {
  const whole = page2({ main: post2(1, "Ada") + post2(2, "Bo") });
  for (let cut = 0; cut < whole.length; cut += 97) xenforo.read(page("https://eski.example/konular/baslik.31/", whole.slice(0, cut)));
  xenforo.read(page("not an address", page2({ head: '<script type="application/ld+json">{"@graph":[null,{"@type":"Comment"},5]}</script><script type="application/ld+json">{oops</script>', main: post2(1, "Ada").replaceAll("/konular/", "http://[bad/%zz") })));
  xenforo.read(page("", `<html id="XF">${"<div class='structItem'>".repeat(5000)}`));
});

test("a theme that lost a mark: right or silent, never somebody else's name", () => {
  const stub = '<div class="message message--deleted js-post" data-content="post-3" id="js-post-3"><div class="messageNotice messageNotice--deleted">removed by <a href="/uyeler/mod.1/" class="username" data-user-id="1">Mod</a></div>';
  const unnamed = read("https://eski.example/konular/baslik.31/", page2({ main: `${stub}</div>` }));
  assert.deepEqual(unnamed.posts[0].author, { name: "" });
  const beside = read("https://eski.example/konular/baslik.31/", page2({ main: `${stub}<div class="message-attribution"><a class="username" href="/uyeler/cy.8/">Cy</a></div></div>` }));
  assert.deepEqual(beside.posts[0].author, { id: "8", name: "Cy" });

  const plainDate = read("http://old.example/forum/threads/some-title.31/", topic1(post1(5, "Ada", { date: "13. März 2011 um 08:06" }).replace("messageText Select", "txt Select")));
  assert.deepEqual(plainDate.posts[0].at, { text: "13. März 2011 um 08:06" });
  assert.match(plainDate.posts[0].body.text, /words 5/);
  assert.doesNotMatch(plainDate.posts[0].body.text, /signature/);

  const noIds = (html) => html.replace(/ data-content="[^"]*"| id="js-post-\d+"/g, "");
  const anchors = read("https://eski.example/konular/baslik.31/", page2({ main: noIds(`${post2(1, "Ada")}<div class="message message--deleted" data-author="Cy"><span class="u-anchorTarget" id="post-3"></span>gone</div>`) }));
  assert.deepEqual(anchors.posts.map((p) => [p.id, p.deleted]), [["1", undefined], ["3", true]]);
});

test("a 1.x board page without its marks or its address is still a board", () => {
  const html = '<html><body><div class="titleBar"><h1>Plaudern</h1></div><ol class="nodeList"><li class="node forum node_9"><h3 class="nodeTitle"><a href="forums/unter.9/">Unter</a></h3></li></ol><div class="discussionList"><ol><li id="thread-31" class="discussionListItem" data-author="Ada"><h3><a href="threads/t.31/" class="PreviewTooltip">T</a></h3></li></ol></div>PAGER</body></html>';
  const lost = read("", html);
  assert.equal(lost.kind, "board");
  assert.equal(lost.board, undefined);
  assert.equal(lost.topics[0].id, "31");
  const paged = read("", html.replace("PAGER", '<div class="PageNav" data-page="1" data-last="2" data-baseurl="forums/plaudern.4/page-{{sentinel}}"></div>'));
  assert.deepEqual(paged.board, { id: "4", name: "Plaudern" });
});
