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

// Saved Vanilla pages (public/js/import-readers/pages/engines/vanilla.js). The
// pages are written by hand in the shapes Vanilla 2.0 to 2025 uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rescuedBatches, surveyPages } from "../public/js/import-readers/pages/assemble.js";
import { bodyToMarkup } from "../public/js/import-readers/pages/body.js";
import { detect, read, readLink } from "../public/js/import-readers/pages/engines/vanilla.js";
import { parseHtml } from "../public/js/import-readers/pages/html-tree.js";

const SITE = "http://old.example/";
const page = (path, html) => ({ url: path === null ? "" : SITE + path, html, at: null, tree: parseHtml(html) });
const readPage = (path, html) => read(page(path, html));

const meta = (signedIn) => `<script>gdn=window.gdn||{};gdn.meta={"DiscussionID": "12","SignedIn": ${signedIn},"note": "}; \\"SignedIn\\": 1"};</script>`;
const SIGN_IN = '<a href="/entry/signin?Target=discussion%2F12%2Fplum" class="SignInPopup">x</a>';
const crumbs = '<span class="Breadcrumbs"><span class="CrumbLabel HomeCrumb"><a href="http://old.example/">Home</a></span> <span class="CrumbLabel"><a href="//old.example/categories/kitchen">Kitchen</a></span> <span class="CrumbLabel Last"><a href="//old.example/categories/cakes-pies">Cakes &amp; Pies</a></span></span>';
const wrap = (inner, { path = "discussion/12/plum", head = meta(0) + SIGN_IN } = {}) => `<html><head><title>Plum cake - Tea Room</title><link rel="canonical" href="${SITE}${path}"><meta property="og:site_name" content="Tea Room"></head><body id="vanilla_discussion_index" class="Vanilla Discussion">${head}${crumbs}<div id="Content">${inner}</div><div id="Foot"><a class="PoweredByVanilla" href="http://vanillaforums.org">x</a></div></body></html>`;

/** 2.1 to 2023: the opening post in a box of its own, comments in a list. */
const post = ({ comment, topic, name = "Ida Loaf", at = "2015-04-17T07:53:09+00:00", text, more = "", metaMore = "", cls = "", userId }) => `<${comment ? "li" : "div"} id="${comment ? `Comment_${comment}` : `Discussion_${topic}`}" class="Item ${comment ? "ItemComment" : "ItemDiscussion"} ${cls}"><div class="Comment"><div class="Item-Header"><span class="Author"><a title="${name}" href="/profile/${name}" class="PhotoWrap"><img src="/u.png" alt="${name}"></a><a href="/profile/${name}" class="Username js-userCard"${userId ? ` data-userid="${userId}"` : ""}>${name}</a></span><span class="AuthorInfo"><span class="MItem AuthorTitle">Baker</span></span>
<div class="Meta"><span class="MItem DateCreated"><a href="/discussion/comment/${comment ?? ""}" class="Permalink" name="Item_1"><time title="April 17, 2015 7:53AM" datetime="${at}">April 2015</time></a></span>${metaMore}</div></div>
<div class="Item-Body"><div class="Message userContent">${text}</div>${more}</div></div></${comment ? "li" : "div"}>`;
const topicPage = (start, comments, foot = "") => `<div class="MessageList Discussion"><div id="Item_0" class="PageTitle"><h1>Plum: cake</h1></div>${start}</div><ul class="MessageList DataList Comments">${comments}</ul>${foot}`;
const textOf = (one) => bodyToMarkup(one.body, { drop: one.drop, engine: "vanilla", pageUrl: `${SITE}discussion/12/plum` }).text;

test("a topic page of Vanilla 2.1 to 2023", () => {
  const edited = '<span class="MItem"><span title="Edited April 24, 2015 1:04PM by Moder." class="DateUpdated">edited April 2015</span></span>';
  const file = '<div class="editor-upload-saved"><div class="editor-file-preview" id="media-id-5"><a class="filename" data-type="image/png" href="/uploads/a.png" data-width="40">jam.png</a></div><div class="editor-file-preview in-body" id="media-id-6"><a class="filename" href="/uploads/b.png">b.png</a></div></div>';
  const facts = readPage("discussion/12/plum", wrap(topicPage(
    post({ topic: 12, text: "one", more: file, metaMore: `${edited}<span class="MItem Category">in <a href="/categories/cakes-pies">Cakes &amp; Pies</a></span>`, userId: 7 }),
    post({ comment: 51, name: "Ole", text: "two", more: '<div class="Signature UserSignature">sig</div>', at: "2015-04-18T09:00:00+02:00" }),
    '<div id="PagerAfter" class="Pager NumberedPager"><a href="/discussion/12/plum/p1" class="Highlight">1</a><a href="/discussion/12/plum/p3">3</a></div><div class="Foot Closed"><div class="Note Closed SignInOrRegister"><a href="/entry/signin">x</a></div></div>',
  )));
  assert.deepEqual([facts.engine, facts.kind, facts.signedIn, facts.siteName], ["vanilla", "topic", false, "Tea Room"]);
  assert.deepEqual(facts.board, { id: "cakes-pies", name: "Cakes & Pies" });
  assert.deepEqual(facts.parents, [{ id: "kitchen", name: "Kitchen" }]);
  assert.deepEqual(facts.topic, { id: "12", title: "Plum: cake", page: 1, pages: 3 }, "the way in under a topic doesn't make it closed");
  const [a, b] = facts.posts;
  assert.deepEqual([a.id, a.author, a.at.unix, a.edited.text], ["d-12", { id: "7", name: "Ida Loaf" }, Date.UTC(2015, 3, 17, 7, 53, 9) / 1000, "April 24, 2015 1:04PM"]);
  assert.deepEqual(a.attachments, [{ id: "5", name: "jam.png", url: `${SITE}uploads/a.png`, image: true }]);
  assert.deepEqual([b.id, b.author.name, b.at.unix, b.body.text], ["51", "Ole", Date.UTC(2015, 3, 18, 7) / 1000, "two"]);
});

test("page two has no opening post, and a closed topic says so", () => {
  const facts = readPage("discussion/comment/80", wrap(topicPage("", post({ comment: 80, text: "x" }), '<div class="Foot Closed"><div class="Note Closed">x</div></div>'), { path: "discussion/12/plum/p2" }));
  assert.deepEqual(facts.topic, { id: "12", title: "Plum: cake", page: 2, pages: 2, locked: true });
  assert.deepEqual(facts.posts.map(({ id }) => id), ["80"]);
});

test("what people type is never taken for the forum's own", () => {
  const typed = '<a href="/entry/signout">bye</a><div id="Comment_1" class="Item"><div class="Message">fake</div></div><span class="DateCreated"><time datetime="2001-01-01T00:00:00+00:00"></time></span><a class="Username" href="/profile/Fake">Fake</a>';
  const facts = readPage("discussion/12/plum", wrap(topicPage(post({ topic: 12, text: typed }), post({ comment: 51, text: "two" }))));
  assert.equal(facts.signedIn, false);
  assert.deepEqual(facts.posts.map(({ id, author }) => [id, author.name]), [["d-12", "Ida Loaf"], ["51", "Ida Loaf"]]);
  assert.equal(new Date(facts.posts[0].at.unix * 1000).getUTCFullYear(), 2015);
});

test("signed in or not: private wins when a page says both or nothing", () => {
  const says = (head) => readPage("discussion/12/plum", wrap(topicPage(post({ topic: 12, text: "x" }), ""), { head })).signedIn;
  assert.equal(says(meta(0)), false);
  assert.equal(says(meta(1)), true);
  assert.equal(says(meta(2)), true, "a moderator");
  assert.equal(says(meta(0) + '<a href="/entry/signout?TransientKey=x">x</a>'), true);
  assert.equal(says('<div id="Definitions"><input type="hidden" id="SignedIn" value="0"></div>'), false);
  assert.equal(says('<div id="Definitions"><input type="hidden" id="SignedIn" value="1"></div>' + SIGN_IN), true);
  assert.equal(says(SIGN_IN), false);
  assert.equal(says(""), true);
  assert.equal(says(`<script>window['__ACTIONS__'] = [{"type":"@@users\\/GET_ME_DONE","payload":{"params":[],"result":{"userID":0}}}];</script>`), false);
  assert.equal(says(`<script>window['__ACTIONS__'] = [{"type":"@@users\\/GET_ME_DONE","payload":{"params":[],"result":{"userID":4}}}];</script>` + SIGN_IN), true);
});

test("whispers are hidden, and a best answer shown twice comes once", () => {
  const best = `<div class="DataBox DataBox-AcceptedAnswers"><ul class="MessageList DataList AcceptedAnswers">${post({ comment: 53, text: "best" })}${post({ comment: 99, text: "on another page" })}</ul></div>`;
  const facts = readPage("discussion/12/plum", wrap(topicPage(post({ topic: 12, text: "x" }) + best, post({ comment: 51, text: "a" }) + post({ comment: "w7", text: "psst", cls: "Whisper" }) + post({ comment: 53, text: "best" }))));
  assert.deepEqual(facts.posts.map(({ id, hidden }) => [id, hidden]), [["d-12", undefined], ["51", undefined], ["w7", true], ["53", undefined]]);
});

test("comments sorted by votes are marked, so nothing between them counts as taken down", () => {
  const facts = readPage("discussion/12/plum", wrap(topicPage(post({ topic: 12, text: "x" }), post({ comment: 90, text: "a" }) + post({ comment: 51, text: "b" }))));
  assert.equal(facts.topic.unordered, true);
});

test("quotes: a name in rel, a label, a typed one, and the editor's, which is JSON", () => {
  const quote = { embedType: "quote", recordID: 51, recordType: "comment", body: "<p>old words</p>", insertUser: { userID: 3, name: "Ole" }, url: `${SITE}discussion/comment/51#Comment_51` };
  const file = { embedType: "file", mediaID: 8, name: "notes.pdf", type: "application/pdf", url: `${SITE}uploads/notes.pdf` };
  const attr = (o) => JSON.stringify(o).replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  const facts = readPage("discussion/12/plum", wrap(topicPage(post({ topic: 12, text: '<blockquote class="Quote" rel="Ida Loaf">first</blockquote>mine' }), [
    post({ comment: 51, text: '<blockquote class="Quote"><div class="QuoteAuthor"><a href="/profile/3/Ole">Ole</a> said:</div><div class="QuoteText">second</div></blockquote>mine' }),
    post({ comment: 52, text: '<blockquote>\n<p><a href="/profile/Ida">@Ida</a> Loaf said:<br> third</p></blockquote><p>mine</p>' }),
    post({ comment: 53, text: `<div class="js-embed embedResponsive" data-embedJson="${attr(quote)}"><a href="${quote.url}">${quote.url}</a></div><p>mine</p><div class="js-embed" data-embedjson="${attr(file)}"><a href="${file.url}">notes.pdf</a></div>` }),
  ].join(""))));
  const [a, b, c, d] = facts.posts;
  assert.match(textOf(a), /Ida Loaf[^]*first[^]*mine/);
  assert.match(textOf(b), /Ole[^]*second[^]*mine/);
  assert.match(textOf(c), /Ida Loaf[^]*third[^]*mine/);
  assert.doesNotMatch(textOf(c), /@Ida/);
  assert.match(textOf(d), /Ole[^]*old words[^]*mine/);
  assert.doesNotMatch(textOf(d), /notes\.pdf|discussion\/comment/);
  assert.deepEqual(d.quotes, ["51"]);
  assert.deepEqual(d.attachments, [{ id: "8", name: "notes.pdf", url: file.url, image: false }]);
});

test("Vanilla 2.0: one list for all, the date only in words", () => {
  const row = (elId, n, who, at, cls) => `<li class="Item Comment ${cls}" id="${elId}"><div class="Comment"><div class="Meta"><span class="Author"><a title="${who}" href="/profile/4/${who}"><img src="u.png"></a><a href="/profile/4/${who}">${who}</a></span> <span class="DateCreated"><a href="/discussion/12/plum/p1" class="Permalink" name="Item_${n}">${at}</a></span></div><div class="Message">text ${n}</div></div></li>`;
  const facts = readPage("discussion/12/plum", `<html><body id="vanilla_discussion_index" class="Vanilla"><a href="/entry/signin">x</a><div class="Tabs"><ul><li><a href="/categories/cakes" class="TabLink">Cakes</a></li></ul><div class="SubTab">Plum: cake</div></div><ul class="DataList MessageList Discussion FirstPage">${row("Discussion_12", 1, "Ida", "April 2011", "FirstComment")}${row("Comment_51", 2, "Ole", "June 3", "Alt")}</ul><div class="Foot Closed"><div class="Note Closed">x</div></div></body></html>`);
  assert.deepEqual([facts.signedIn, facts.board, facts.topic], [false, { id: "cakes", name: "Cakes" }, { id: "12", title: "Plum: cake", page: 1, pages: 1, locked: true }]);
  assert.deepEqual(facts.posts.map((one) => [one.id, one.number, one.author, one.at.text]), [["d-12", 1, { id: "4", name: "Ida" }, "April 2011"], ["51", 2, { id: "4", name: "Ole" }, "June 3"]]);
});

const listed = '<li id="Discussion_12" class="Item Announcement ItemDiscussion"><div class="ItemContent Discussion"><div class="Title"><a href="/discussion/12/plum">Plum</a></div><div class="Meta"><span class="Tag Tag-Closed">x</span><span class="MItem CommentCount"><span title="1,204 comments" class="Number">1.2K</span> comments</span><span class="MItem Category"><a href="/categories/cakes-pies">Cakes</a></span></div></div></li>';

test("a board's page: topics as a list or a table, boards under it, its place", () => {
  const facts = readPage("categories/cakes-pies/p2", wrap(`<h1 class="H HomepageTitle">Cakes &amp; Pies</h1><ul class="DataList CategoryList"><li id="Category_9" class="Item Category-tarts Depth3"><div class="ItemContent Category"><a class="Title" href="/categories/tarts">Tarts</a></div></li></ul><ul class="DataList Discussions">${listed}</ul>
    <table class="DataTable DiscussionsTable"><tr id="Discussion_13" class="Item"><td class="DiscussionName"><div class="Wrap"><a href="/discussion/13/fig" class="Title">Fig</a></div></td><td class="BigCount CountComments"><div class="Wrap"><span title="2 comments" class="Number">2</span></div></td></tr></table>
    <div class="Panel PanelColumn"><ul><li class="Depth1"><a href="/categories/soups">12 Soups</a></li><li><div class="Title"><a href="/discussion/99/side">Side</a></div></li></ul></div>`, { path: "categories/cakes-pies/p2" }));
  assert.equal(facts.kind, "board");
  assert.deepEqual(facts.board, { id: "cakes-pies", name: "Cakes & Pies", page: 2, pages: 2 });
  assert.deepEqual(facts.parents, [{ id: "kitchen", name: "Kitchen" }]);
  assert.deepEqual(facts.boards, [{ id: "tarts", name: "Tarts", parentId: "cakes-pies" }]);
  assert.deepEqual(facts.topics, [
    { id: "12", title: "Plum", boardId: "cakes-pies", postCount: 1205, pinned: true, locked: true },
    { id: "13", title: "Fig", postCount: 3, pinned: false, locked: false },
  ]);
});

test("the list of categories, nested by depth or by the box around a table", () => {
  const item = (depth, slug, name) => `<li id="Category_${depth}" class="Item Category-${slug} Depth${depth}"><div class="ItemContent Category"><a href="/categories/${slug}" class="Title">${name}</a><div class="Meta"><span class="MItem DiscussionCount"><span title="3 discussions">3</span></span><span class="MItem CommentCount"><span title="9 comments">9</span></span><div class="ChildCategories"><b>x</b> <a href="/categories/${slug}-kid">Kid</a></div></div></div></li>`;
  const list = readPage("categories", wrap(`<ul class="DataList CategoryList"><li id="Category_1" class="CategoryHeading Item Category-kchen Item-Category-küchen Depth1"><div class="ItemContent Category"><div class="Options"></div>Küchen</div></li>${item(2, "cakes", "Cakes")}${item(1, "loose", "Loose")}</ul>`, { path: "categories" }));
  assert.equal(list.kind, "index");
  assert.deepEqual(list.boards.map(({ id, name, parentId }) => [id, name, parentId]), [["küchen", "Küchen", undefined], ["cakes", "Cakes", "küchen"], ["cakes-kid", "Kid", "cakes"], ["loose", "Loose", undefined], ["loose-kid", "Kid", "loose"]]);
  assert.deepEqual([list.boards[1].topicCount, list.boards[1].postCount], [3, 12]);
  const table = readPage("categories", wrap(`<div id="CategoryGroup-kitchen" class="CategoryGroup"><h2 class="H">Kitchen</h2><table class="DataTable CategoryTable"><tr class="Item Depth2 Category-cakes"><td class="CategoryName"><h3><a href="/categories/cakes">Cakes</a></h3></td><td class="LatestPost"><a href="/discussion/12/plum">Plum</a></td></tr></table></div>`, { path: "categories" }));
  assert.deepEqual(table.boards, [{ id: "kitchen", name: "Kitchen" }, { id: "cakes", name: "Cakes", parentId: "kitchen" }]);
  assert.deepEqual(table.topics, []);
});

test("the sign-in page names nothing as closed: an open page's own link leads there too", () => {
  const wall = (target) => readPage(`entry/signin?Target=${target}`, wrap("<h1>Sign In</h1>", { path: "entry/signin" }));
  assert.deepEqual([wall("discussion%2F12%2Fplum").kind, wall("discussion%2F12%2Fplum").closed], ["closed", { what: "topic" }]);
  assert.deepEqual(wall("categories%2Fcakes").closed, { what: "board" });
  assert.equal(wall("activity").kind, "other");
  const gone = readPage("discussion/12/plum", wrap('<div class="Center SplashInfo"><h1>x</h1></div>', { path: "" }));
  assert.deepEqual([gone.kind, gone.closed], ["closed", { what: "topic", id: "12" }]);
});

test("addresses: tidy or in ?p=, in a folder or a part of the site", () => {
  assert.deepEqual(readLink("/discussion/12/plum/p3"), { to: "topic", tid: "12", page: 3 });
  assert.deepEqual(readLink("http://old.example/forum/index.php?p=/discussion/12/plum/p3"), { to: "topic", tid: "12", page: 3 });
  assert.deepEqual(readLink("/en/discussion/comment/51#Comment_51"), { to: "post", pid: "51" });
  assert.deepEqual(readLink("/discussion/12/p2"), { to: "topic", tid: "12" }, "a topic called p2");
  assert.deepEqual(readLink("/categories/k%C3%BCchen/p2"), { to: "board", slug: "küchen", page: 2 });
  assert.deepEqual(readLink("/categories/discussion"), { to: "board", slug: "discussion" });
  assert.deepEqual(readLink("/profile/12/Ida"), { to: "user", uid: "12" });
  assert.deepEqual(readLink("javascript:void(0)"), {});
  assert.deepEqual(readLink("/shop/12"), {});
});

// ---- the layout pages of 2022 and later, whose text is JSON ----

const script = (data, me = 0) => `<script>window['vanillaInitialLayout'] = ${JSON.stringify({ query: {}, data }).replaceAll("/", "\\/")};window['__ACTIONS__'] = ${JSON.stringify([{ type: "@@users/GET_ME_DONE", payload: { params: [], result: { userID: me } } }])};</script>`;
const layoutPage = (data, me) => `<html><head><meta property="og:site_name" content="Tea Room">${script(data, me)}</head><body><div id="fallbackPageContent"><h1>Plum</h1></div></body></html>`;
const CAKES = { categoryID: 4, name: "Cakes", url: `${SITE}categories/cakes`, parentCategoryID: 1 };
const user = (userID, name) => ({ userID, name, url: `${SITE}profile/${name}` });
const start = { discussionID: 12, name: "Plum", body: "<p>one; window['x'] = {\"}\"</p>", dateInserted: "2024-04-17T07:53:09+00:00", dateUpdated: null, insertUser: user(7, "Ida"), categoryID: 4, category: CAKES, closed: true, pinned: false, countComments: 2, type: "discussion" };
const reply = (commentID, more = {}) => ({ commentID, discussionID: 12, parentRecordType: "discussion", parentRecordID: 12, body: `<p>reply ${commentID}</p>`, dateInserted: "2024-04-18T07:00:00Z", insertUser: user(8, "Ole"), ...more });
const trail = { breadcrumbs: [{ name: "Home", url: SITE }, { name: "Kitchen", url: `${SITE}categories/kitchen` }, { name: "Cakes", url: `${SITE}categories/cakes` }] };

test("a layout page: the topic comes from the page's own JSON", () => {
  const facts = readPage("discussion/12/plum/p2", layoutPage({ layout: [
    { $reactComponent: "Breadcrumbs", $reactProps: trail }, { $reactComponent: "OriginalPostAsset", $reactProps: { discussion: start } },
    { $reactComponent: "CommentsAsset", $reactProps: { discussion: start, comments: { paging: { page: 2, pageCount: 3 }, data: [reply(61), reply(62, { insertUser: user(0, "Passer") }), reply(63, { parentRecordID: 99, discussionID: 99 })] }, apiParams: { sort: "dateInserted" } } },
    { $reactComponent: "DiscussionsWidget", $reactProps: { discussions: [{ discussionID: 40, name: "Fig", categoryID: 4, countComments: 3, pinned: true, closed: false }, { discussionID: 41, name: "Moved", type: "redirect", categoryID: 4, countComments: 0 }] } },
  ] }));
  assert.deepEqual([facts.kind, facts.signedIn, facts.siteName], ["topic", false, "Tea Room"]);
  assert.deepEqual([facts.board, facts.parents], [{ id: "cakes", name: "Cakes" }, [{ id: "kitchen", name: "Kitchen" }]]);
  assert.deepEqual(facts.topic, { id: "12", title: "Plum", page: 2, pages: 3, postCount: 3, pinned: false, locked: true });
  assert.deepEqual(facts.posts.map((one) => [one.id, one.author, one.at.unix]), [
    ["d-12", { id: "7", name: "Ida" }, Date.UTC(2024, 3, 17, 7, 53, 9) / 1000], ["61", { id: "8", name: "Ole" }, Date.UTC(2024, 3, 18, 7) / 1000], ["62", { name: "Passer", guest: true }, Date.UTC(2024, 3, 18, 7) / 1000]]);
  assert.equal(facts.posts[1].body.text, "reply 61");
  assert.deepEqual(facts.topics, [{ id: "40", title: "Fig", boardId: "cakes", postCount: 4, pinned: true, locked: false }, { id: "41", title: "Moved", boardId: "cakes", postCount: 1, pinned: false, locked: false, movedTo: "" }]);
});

test("a layout page with answers under answers, saved by a member", () => {
  const thread = { paging: { page: 1, pageCount: 1 }, data: { threadStructure: [{ type: "comment", commentID: 61 }], commentsByID: { 61: reply(61), 70: reply(70, { parentCommentID: 61 }) } } };
  const facts = readPage("discussion/12/plum", layoutPage({ layout: [{ $reactProps: { discussion: start } }, { $reactProps: { threadStyle: "nested", commentsThread: thread, comments: { data: Object.values(thread.data.commentsByID), paging: [] }, discussion: start } }] }, 5));
  assert.equal(facts.signedIn, true);
  assert.equal(facts.topic.unordered, true);
  assert.deepEqual(facts.posts.map(({ id }) => id), ["d-12", "61", "70"]);
});

test("a layout page of a board, and the list of boards", () => {
  const board = readPage("categories/cakes", layoutPage({ layout: [{ $reactProps: trail }, { $reactProps: { discussions: [{ discussionID: 40, name: "Fig", category: CAKES, categoryID: 4, countComments: 0 }] } }] }));
  assert.deepEqual([board.kind, board.board.id, board.board.name, board.topics.length, board.parents], ["board", "cakes", "Cakes", 1, [{ id: "kitchen", name: "Kitchen" }]]);
  const index = readPage("categories", layoutPage({ layout: [{ $reactProps: { itemData: [{ to: `${SITE}categories/kitchen`, name: "Kitchen", categoryID: 1, parentCategoryID: -1, counts: [], children: [{ to: `${SITE}categories/cakes`, name: "Cakes", categoryID: 4, parentCategoryID: 1, counts: [{ labelCode: "discussions", count: 3 }, { labelCode: "posts", count: 12 }] }] }] } }] }));
  assert.deepEqual([index.kind, index.boards], ["index", [{ id: "kitchen", name: "Kitchen" }, { id: "cakes", name: "Cakes", topicCount: 3, postCount: 12, parentId: "kitchen" }]]);
});

test("themes of 2021 to 2023 hand their lists to a script, in an attribute", () => {
  const props = (o) => `<div data-react="x" data-props="${JSON.stringify(o).replaceAll('"', "&quot;")}"></div>`;
  const facts = readPage("categories", wrap(props({ itemData: [{ to: `${SITE}categories/tarts`, name: "Tarts", counts: [{ labelCode: "discussions", count: 2 }, { labelCode: "Comments", count: 5 }] }] })
    + props({ discussions: [{ discussionID: 40, name: "Fig", categoryID: 4, category: CAKES, countComments: 0, closed: false, pinned: false }] }), { path: "categories" }));
  assert.deepEqual(facts.boards, [{ id: "tarts", name: "Tarts", topicCount: 2, postCount: 7 }, { id: "cakes", name: "Cakes" }]);
  assert.deepEqual(facts.topics, [{ id: "40", title: "Fig", boardId: "cakes", postCount: 1, pinned: false, locked: false }]);
});

test("detect: any of its own signs, but not an address like it alone", () => {
  assert.ok(detect(page("discussion/12/plum", wrap(topicPage(post({ topic: 12, text: "x" }), "")))) > 0.5);
  assert.ok(detect(page("discussion/12/plum", layoutPage({ layout: [] }))) > 0.5);
  assert.ok(detect(page("discussion/12", '<a href="/discussion/13">x</a><a href="/categories/a">x</a>')) < 0.5);
  assert.equal(readPage("viewtopic.php?t=1", '<a href="viewtopic.php?t=2">x</a>'), null);
});

test("a set of pages: old addresses, and what a later save no longer has", async () => {
  const save = (at, comments, path = "discussion/12/plum") => ({ ...page(path, wrap(topicPage(path.endsWith("p2") ? "" : post({ topic: 12, text: "start" }), comments), { path })), at });
  const pages = [save(1_600_000_000, post({ comment: 51, text: "gone later" }) + post({ comment: 52, text: "stays" })), save(1_700_000_000, post({ comment: 52, text: "stays" }) + post({ comment: 53, text: "new" }))];
  const open = async function* () { for (const one of pages) yield { ...one }; };
  const all = await surveyPages(open);
  const posts = [];
  for await (const batch of rescuedBatches(open, all)) posts.push(...batch.posts);
  assert.equal(all.engine, "vanilla");
  assert.deepEqual(posts.map(({ sourceId, placeId }) => [sourceId, placeId]), [["d-12", "cakes-pies"], ["52", "cakes-pies"], ["53", "cakes-pies"]]);
  assert.deepEqual(posts[0].oldPaths, ["/discussion/12"]);
  assert.deepEqual(posts[1].oldPaths, ["/discussion/comment/52"]);
});
