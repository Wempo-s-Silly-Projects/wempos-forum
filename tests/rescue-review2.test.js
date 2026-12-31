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

// What a review tried on the rescue of closing forums, each as somebody would:
// private words through a mix of saves, dodged leave-out requests, addresses
// in odd spellings, files made to stall it, and a crawl nobody allowed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { showsCode } from "../api/import/crawl.js";
import { coverage, rescuedBatches, surveyPages } from "../public/js/import-readers/pages/assemble.js";
import { crawl, newCrawl } from "../public/js/import-readers/pages/crawl.js";
import { frameHead } from "../public/js/import-readers/pages/crawl-rules.js";
import * as phpbb from "../public/js/import-readers/pages/engines/phpbb.js";
import * as vbulletin from "../public/js/import-readers/pages/engines/vbulletin.js";
import { parseHtml } from "../public/js/import-readers/pages/html-tree.js";
import { EMAIL_GONE, scrubPost } from "../public/js/import-readers/pages/private.js";
import { openSaved, openSavedMedia, savedMediaIn } from "../public/js/import-readers/pages/sources.js";
import { importWorld, row } from "./helpers/import.js";

// ---- a made-up phpBB 3 ----

const SITE = "https://old.example/";
const SAVED = 1_400_000_000;
const DOOR = {
  guest: '<a href="ucp.php?mode=login">Login</a><a href="ucp.php?mode=register">Register</a>',
  member: '<a href="ucp.php?mode=logout&amp;sid=1">Logout</a>',
};
const post = (id, [uid, name], text, extra = "") => `<div id="p${id}" class="post bg1"><div class="inner"><div class="postbody">${extra}<h3><a href="viewtopic.php?p=${id}#p${id}">Re</a></h3>
  <p class="author"><a href="viewtopic.php?p=${id}#p${id}">Post</a> by <strong><a href="memberlist.php?mode=viewprofile&amp;u=${uid}" class="username">${name}</a></strong> &raquo; Wed Mar 03, 2010 7:${10 + (id % 40)} pm</p>
  <div class="content">${text}</div></div><dl class="postprofile" id="profile${id}"><dt><a href="memberlist.php?mode=viewprofile&amp;u=${uid}">${name}</a></dt></dl></div></div>`;
const topic = ({ t = 11, f = 1, board = "Tea", title = "Kettles", as = "guest", at = 0, above = "" }, ...posts) => ({
  url: `${SITE}viewtopic.php?f=${f}&t=${t}`, at: SAVED + at, from: "x",
  html: `<html><head><title>Lab • View topic - ${title}</title></head><body id="phpbb" class="section-viewtopic"><div id="page-header"><ul class="linklist navlinks"><li class="icon-home"><a href="index.php">Board index</a> ${above} <strong>&#8249;</strong> <a href="viewforum.php?f=${f}">${board}</a></li></ul>
    <ul class="linklist rightside">${DOOR[as] ?? ""}</ul></div><div id="page-body"><h2><a href="viewtopic.php?f=${f}&amp;t=${t}">${title}</a></h2>${posts.join("")}</div></body></html>`,
});
const quote = (name, href = "") => `<blockquote><div><cite>${href ? `<a href="${href}">${name}</a>` : name} wrote:</cite>quoted words</div></blockquote>me too`;
const ANN = [5, "Ann"];
const BOB = [6, "Bob"];

async function rescue(pages, options = {}) {
  const open = async function* () { for (const page of pages) yield { ...page }; };
  const all = await surveyPages(open, options);
  const got = { posts: [], members: [], places: [], missing: [] };
  for await (const batch of rescuedBatches(open, all, options)) for (const kind of Object.keys(got)) got[kind].push(...batch[kind]);
  return { ...got, sum: coverage(all), ids: got.posts.map(({ sourceId }) => sourceId) };
}

// ---- private words ----

test("a topic that moved to a board no visitor was shown waits for the owner, title and all", async () => {
  const pages = [topic({}, post(101, ANN, "hello")), topic({ f: 9, board: "Staff", title: "Firing Bob", as: "member", at: 9000 }, post(101, ANN, "hello"), post(102, BOB, "staff words"))];
  const { posts, places, sum } = await rescue(pages);
  assert.deepEqual([posts, places], [[], []]);
  assert.equal(sum.waiting, 2);
  assert.deepEqual((await rescue(pages, { openBoards: ["9"] })).ids, ["101", "102"]);
});

test("vBulletin: a print page that gives only the board's name doesn't move the topic", async () => {
  const site = "http://rods.example/";
  const head = (more) => `<html><head><meta name="generator" content="vBulletin 3.8.4">${more}</head><body>`;
  const visited = {
    url: `${site}tips/77-glue.html`, at: SAVED, from: "x",
    html: `${head('<script>var SECURITYTOKEN = "guest"; var threadid = "77";</script><title>Glue - Rod Board</title>')}<table><tr><td><span class="navbar"><a href="index.php">Rod Board</a></span> <span class="navbar">&gt; <a href="forumdisplay.php?f=3">Tips</a></span></td></tr><tr><td class="navbar"><strong>Glue</strong></td></tr></table>
      <div id="posts"><div id="edit345"><table id="post345"><tr><td class="thead"><a name="post345"></a> 01-02-2008, 03:04 PM</td><td class="thead">#<a href="showthread.php?p=345" id="postcount345" name="1"><strong>1</strong></a></td></tr>
      <tr><td class="alt2"><div id="postmenu_345"><a class="bigusername" href="member.php?u=5">Kim</a></div></td></tr><tr><td class="alt1" id="td_post_345"><div id="post_message_345">words</div></td></tr></table></div><div id="lastpost"></div></div></body></html>`,
  };
  const print = {
    url: `${site}printthread.php?t=77&pp=40`, at: SAVED + 9000, from: "x",
    html: `${head("<title>Rod Board - Glue</title>")}<a href="index.php">Rod Board</a><a href="${site}tips/">Tips</a><a href="${site}tips/77-glue.html"><strong>Glue</strong></a><table><tr><td class="page"><table><tr><td style="font-size:14pt">Kim</td><td class="smallfont">01-02-2008 03:04 PM</td></tr></table><hr><div>words</div></td></tr></table></body></html>`,
  };
  for (const pages of [[visited, print], [print, visited]]) {
    const { posts, places, sum } = await rescue(pages);
    assert.deepEqual([posts.length, places.map(({ name }) => name), sum.waiting], [1, ["Tips"], 0]);
  }
});

test("the names visitors saw win over the ones members did, and a category only members saw isn't named", async () => {
  const above = '<strong>&#8249;</strong> <a href="viewforum.php?f=8">Secret society</a>';
  const { posts, places } = await rescue([topic({}, post(101, ANN, "hello")), topic({ as: "member", at: 9000, title: "Kettles [reported: Bob]", board: "Tea (3 waiting)", above }, post(101, ANN, "hello"))]);
  assert.match(posts[0].body, /^\*\*Kettles\*\*/);
  assert.deepEqual(places.map(({ name, category }) => [name, category]), [["Tea", undefined]]);
});

test("a post that a moderator's later page shows deleted stays out, though a visitor once read it", async () => {
  const gone = '<div class="post_deleted_msg">deleted</div><a href="mcp.php?mode=restore">restore</a>';
  const { ids } = await rescue([topic({}, post(101, ANN, "hello"), post(102, BOB, "sorry I wrote this")), topic({ as: "member", at: 9000 }, post(101, ANN, "hello"), post(102, BOB, "sorry I wrote this", gone))]);
  assert.deepEqual(ids, ["101"]);
});

test("phpBB: a post that waits for approval is on a moderator's page only", async () => {
  for (const sign of [
    '<form method="post" class="mcp_approve" action="mcp.php?i=queue"><p class="post-notice unapproved"><strong>not visible</strong></p></form>',
    '<p class="rules"><a href="mcp.php?i=queue&amp;mode=approve_details&amp;f=1&amp;p=102">waiting</a></p>',
  ]) {
    const { ids, sum } = await rescue([topic({}, post(101, ANN, "hello")), topic({ as: "member", at: 9000 }, post(101, ANN, "hello"), post(102, BOB, "buy pills", sign))]);
    assert.deepEqual([ids, sum.closed], [["101"], 1]);
  }
});

test("phpBB: a login link somebody posted doesn't make a member's page a visitor's", () => {
  const page = topic({ as: "none" }, post(101, ANN, 'sign up <a href="ucp.php?mode=register">here</a> or <a href="ucp.php?mode=login">there</a>'));
  assert.equal(phpbb.read({ ...page, tree: parseHtml(page.html) }).signedIn, true);
});

test("vBulletin: what only staff see on a page is hidden, words and all", () => {
  const read = (icon, name = "") => {
    const html = `<html><head><meta name="generator" content="vBulletin 3.8"><title>A - Lab</title></head><body><a href="login.php?do=logout">out</a><div id="posts"><table id="post5" class="tborder ${name}">
      <tr><td class="thead">${icon} 03-01-2010, 07:12 PM</td></tr><tr><td><div id="postmenu_5"><a class="bigusername" href="member.php?u=1">Ann</a></div></td><td><div id="post_message_5">hello</div></td></tr></table></div></body></html>`;
    return vbulletin.read({ url: `${SITE}showthread.php?t=1`, html, at: SAVED, tree: parseHtml(html) }).posts[0].hidden;
  };
  assert.equal(read('<img src="images/statusicon/post_old.gif">'), undefined);
  assert.equal(read('<img src="images/misc/moderated.gif">'), true);
  assert.equal(read('<img src="images/statusicon/trashcan.gif">'), true);
  assert.equal(read("", "deleted"), true);
});

test("a member who is told no closes a board too: no visitor could read more", async () => {
  const wall = { url: `${SITE}viewforum.php?f=1`, at: SAVED + 9000, from: "x", html: `<html><head><title>Login</title></head><body id="phpbb">${DOOR.member}<form action="ucp.php?mode=login"><input type="password" name="password"></form></body></html>` };
  const { ids } = await rescue([topic({}, post(101, ANN, "hello")), wall]);
  assert.deepEqual(ids, []);
});

// ---- people who ask to be left out ----

test("whoever asks to be left out goes under every name they had, however it's written", async () => {
  const pages = [
    topic({}, post(101, [5, "OldAnn"], "mine"), post(102, BOB, quote("OldAnn"))),
    topic({ t: 13, at: 5000 }, post(301, [5, "New Ann"], "mine"), post(302, BOB, quote("New Ann")), post(303, BOB, quote("new\u00a0ANN")), post(304, BOB, quote("Ne\u2060w  Ann")), post(305, BOB, quote("Ｎew Ann"))),
  ];
  for (const leaveOut of [{ members: ["5"] }, { names: ["oldann"] }, { names: ["NEW  ANN "] }]) {
    const { posts, members, ids } = await rescue(pages, { leaveOut });
    assert.deepEqual(ids, ["102", "302", "303", "304", "305"], JSON.stringify(leaveOut));
    assert.doesNotMatch(JSON.stringify([posts, members]), /quoted words|mine|Ann/i);
  }
});

test("somebody else who took over a name of theirs stays", async () => {
  const { ids } = await rescue([topic({}, post(101, [5, "Max"], "a")), topic({ t: 12, at: 5000 }, post(201, [5, "Ann"], "b"), post(202, [8, "Max"], "c"))], { leaveOut: { members: ["5"] } });
  assert.deepEqual(ids, ["202"]);
});

test("a quote of theirs goes too when the post itself was taken down", async () => {
  const words = post(103, BOB, quote("Annie", "viewtopic.php?p=102#p102"));
  const { posts, sum } = await rescue([topic({}, post(101, BOB, "x"), post(102, ANN, "y"), words), topic({ at: 9000 }, post(101, BOB, "x"), words)], { leaveOut: { members: ["5"] } });
  assert.equal(sum.asked, 1);
  assert.doesNotMatch(JSON.stringify(posts), /quoted words/);
});

// ---- email addresses ----

test("addresses go in the spellings that got through", () => {
  for (const spelled of [
    "zed\u2063@quux.org", "zed\ufe0f@quux.org", "\u2068zed\u2069@\u2068quux.org\u2069", "ze\u034fd@qu\u2064ux.org", "zed\n@quux.org", "zed@\nquux.org", "zed @ quux . org", "zed%2540quux.org", "zed%EF%BC%A0quux.org",
    "zed -at- quux -dot- org", "zed _at_ quux.org", "zed *at* quux.org", "zed*at*quux.org", "zed \"at\" quux.org", "zed 'at' quux dot org", "zed|at|quux|dot|org", "zed#at#quux.org", "zed (Klammeraffe) quux.org", "zed(arobase)quux.org",
    "zed ät quux dot org", "zed \u24d0 quux.org", "zed@quux,org", "zed((at))quux((dot))org", "zed@[192.0.2.7]", "zed@192.0.2.7", '"zed smith"@quux.org', "zed@quux\uff61org", "zed\\@quux.org", "zed@quux\\.org",
    "zed@http://quux.org/", "zed@[quux.org](http://quux.org/)",
  ]) assert.ok(scrubPost(`write ${spelled} ok`).text.startsWith(`write ${EMAIL_GONE}`), JSON.stringify(scrubPost(`write ${spelled} ok`).text));
  for (const fine of ["thanks\n@ann.lee", "look *at* me", "node@20.1.0", "5 apples @ 2.50, ok", "he was 'at' work", "git@v1.2", "me @ work. in the evening"]) assert.equal(scrubPost(fine).text, fine);
  assert.equal(parseHtml("zed&commat;quux&period;org &num &plus x").text, "zed@quux.org &num &plus x");
});

test("a picture whose address holds an email address is listed, not stored", async () => {
  const { posts, missing } = await rescue([topic({}, post(101, ANN, `<img src="http://i.example/zed@quux.org/a.png">`))], { takeFile: () => true });
  assert.deepEqual(posts[0].images, []);
  assert.doesNotMatch(JSON.stringify([posts, missing]), /zed/);
});

// ---- pictures out of a member's archive ----

const PNG = (n) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, n]);
const latin = (bytes) => String.fromCharCode(...bytes);
const bytesOf = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const record = (url, type, body, status = 200) => {
  const http = `HTTP/1.1 ${status} X\r\nContent-Type: ${type}\r\n\r\n${body}`;
  return `WARC/1.0\r\nWARC-Type: response\r\nWARC-Target-URI: ${url}\r\nWARC-Date: 2015-01-01T00:00:00Z\r\nContent-Type: application/http\r\nContent-Length: ${http.length}\r\n\r\n${http}\r\n\r\n`;
};

test("a picture only members were shown isn't taken from their archive", async () => {
  const url = `${SITE}download/file.php?id=5`;
  const picture = record(url, "image/png", latin(PNG(1)));
  const files = (...records) => records.map((text, i) => new File([bytesOf(text)], `${i}.warc`));
  assert.equal((await savedMediaIn(files(picture)))(url), true);
  for (const no of [record(url, "text/html", "<html>please log in"), record(url, "text/plain", "no", 403)]) {
    assert.equal((await savedMediaIn(files(picture, no)))(url), false);
    assert.equal((await savedMediaIn(files(no, picture)))(url), false);
  }
  const shown = '<img src="http://i.example/a.png">';
  const { posts } = await rescue([topic({}, post(101, ANN, "hello")), topic({ t: 12, as: "member" }, post(201, ANN, shown))], { takeFile: () => true });
  assert.deepEqual(posts.map(({ images }) => images.length), [0, 0], "nothing shows that visitors saw pictures");
});

test("two saves of one page name their pictures alike: a different one is never taken for it", async () => {
  const named = (path, n) => { const file = new File([PNG(n)], "file.png"); Object.defineProperty(file, "webkitRelativePath", { value: path }); return file; };
  const url = `${SITE}Topic_files/file.png`;
  const other = [named("member/Topic_files/file.png", 1), named("guest/Topic_files/file.png", 2)];
  assert.equal((await savedMediaIn(other))(url), false);
  const got = [];
  for await (const one of openSavedMedia(other, new Set([url]))) got.push(one);
  assert.deepEqual(got, []);
  assert.equal((await savedMediaIn([named("a/Topic_files/file.png", 1), named("b/Topic_files/file.png", 1)]))(url), true);
});

// ---- files made to stall ----

const quick = async (what, work, most = 6000) => {
  const before = process.cpuUsage();
  const answer = await work();
  const { user, system } = process.cpuUsage(before);
  assert.ok(user + system < most * 1000, `${what} took ${Math.round((user + system) / 1000)} ms`);
  return answer;
};

test("an archive of thousands of broken records ends", async () => {
  for (const [name, text] of Object.entries({
    "no end of headers": "WARC/1.0\r\n".repeat(100_000),
    "no length": "WARC/1.0\r\nx: 1\r\n\r\n".repeat(100_000),
    "all claim the rest of the file": `WARC/1.0\r\nWARC-Type: response\r\nWARC-Target-URI: ${SITE}\r\nContent-Type: application/http\r\nContent-Length: 999999999999999\r\n\r\nHTTP/1.1 200 OK\r\n\r\n`.repeat(20_000),
  })) await quick(name, async () => { for await (const page of openSaved([new File([text], "a.warc")])) assert.fail(page.url); });
});

test("a page of millions of tags is no page, and takes no gigabytes", async () => {
  const tree = await quick("the page", () => parseHtml("<p>".repeat(4_000_000)));
  assert.deepEqual(tree.kids, []);
});

test("vBulletin: a title of a thousand dashes stays quick", async () => {
  const html = `<html><head><meta name="generator" content="vBulletin 3.8"><title>${"- ".repeat(30_000)}</title></head><body><div id="posts"><table id="post1"><tr><td><div id="post_message_1">a</div></td></tr></table></div></body></html>`;
  await quick("the title", () => vbulletin.read({ url: `${SITE}showthread.php?t=1`, html, at: SAVED, tree: parseHtml(html) }), 1500);
});

// ---- the crawl ----

test("a topic's title in another tag can't spell the owner's proof", () => {
  const code = "wempos-rescue-abc";
  for (const head of [
    `<meta name="description" content="x name=WemposForumRescue ${code}">`, `<meta name="description" content=" name='WemposForumRescue' content=${code}">`,
    `<meta name="WemposForumRescue" content="not ${code}">`, `<title><meta name="WemposForumRescue" content="${code}"></title>`, `<script>"<meta name='WemposForumRescue' content='${code}'>"</script>`, `<!-- <meta name="WemposForumRescue" content="${code}"> -->`,
  ]) assert.equal(showsCode(`<html><head>${head}</head><body>`, code), false, head);
  assert.equal(showsCode(`<html><head><meta content="${code}" name="WemposForumRescue"/></head><body>`, code), true);
});

test("starting over with another forum doesn't start the day's requests over", async () => {
  const w = await importWorld();
  const start = (address) => w.post("crawl/start", { address, consent: { ownerOfForum: true, membersTold: true } });
  const permit = () => JSON.parse(row(w.env, "SELECT value FROM site_settings WHERE key = 'import.crawl'").value);
  assert.equal((await start("https://one.example/")).status, 201);
  row(w.env, "UPDATE site_settings SET value = json_set(value, '$.day', '2026-12-31', '$.used', 19999) WHERE key = 'import.crawl'");
  assert.equal((await start("https://two.example/")).status, 201);
  const { base, day, used, provenAt } = permit();
  assert.deepEqual([base, day, used, provenAt], ["https://two.example/", "2026-12-31", 19999, 0]);
});

test("a topic called __proto__ changes nothing but itself", async () => {
  const pages = { [SITE]: '<a href="Thread-__proto__">a</a><a href="Thread-constructor">b</a>' };
  const io = {
    now: () => 0, sleep: async () => {},
    pages: async ({ urls }) => new ReadableStream({
      start(controller) {
        for (const url of urls) {
          const bytes = new TextEncoder().encode(`<html><body>${pages[url] ?? "x"}</body></html>`);
          controller.enqueue(frameHead({ asked: url, url, status: 200, type: "text/html", at: 1, size: bytes.length }));
          controller.enqueue(bytes);
        }
        controller.close();
      },
    }),
  };
  const state = newCrawl({ base: SITE });
  const came = [];
  for await (const { url } of crawl({ state, readers: [], io })) came.push(url);
  assert.equal(came.length, 3);
  assert.equal({}.got, undefined);
  assert.equal(Object.got, undefined);
  assert.equal(Object.getOwnPropertyDescriptor(state.topics, "constructor").value.got, 1);
});
