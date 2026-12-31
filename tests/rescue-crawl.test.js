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


// A guest-only crawl of an old forum that is still open: the Worker's half
// (api/import/crawl.js) against a made-up forum on fetch, attacks included, and
// the browser's half (pages/crawl.js) on top of the real Worker.
import { test } from "node:test";
import assert from "node:assert/strict";
import { crawlBase, showsCode } from "../api/import/crawl.js";
import { CrawlStopped, crawl, crawlProgress, decodePage, newCrawl, shortTopics } from "../public/js/import-readers/pages/crawl.js";
import { CRAWL_ENGINES, crawlable, frameHead, readAddress, readFrames, readRobots, robotsAllow } from "../public/js/import-readers/pages/crawl-rules.js";
import { ORIGIN, all, call, count, importWorld, makeEnv, row, seedUser, session, switchImport } from "./helpers/import.js";

const HOST = "https://old.example";
const BASE = `${HOST}/forum/`;
const CONSENT = { ownerOfForum: true, membersTold: true };
const SIGN = (code) => `<meta name="WemposForumRescue" content="${code}">`;
const HTML = { "Content-Type": "text/html; charset=utf-8" };
const html = (body, { head = "", ...init } = {}) => new Response(`<!doctype html><html><head><title>Teapots</title>${head}</head><body>${body}</body></html>`, { ...init, headers: { ...HTML, ...init.headers } });

// ---- a made-up phpBB ----

const PER_PAGE = 10;
const TOPICS_PER_PAGE = 5;

/** Boards: { id: { name, topics: { id: posts }, private? } }. `special[path]` answers before the forum does. */
function fakeForum(boards, { robots = null, special = {} } = {}) {
  const forum = { asked: [], headers: [], sign: "", shout: "", file: null, robots, special, down: false, running: 0, most: 0 };
  const paging = (address, total, per) => Array.from({ length: Math.ceil(total / per) }, (_, i) => `<a href="${address}${i ? `&amp;start=${i * per}` : ""}&amp;sid=abc123">${i + 1}</a>`).join("");
  const front = () => html(`<p>${forum.shout}</p><a href="./ucp.php?mode=login">Log in</a><a href="./search.php">Search</a><a href="./index.php?mark=forums">Mark read</a>${
    Object.entries(boards).map(([id, { name, topics }]) => `<div class="board" data-id="${id}" data-topics="${Object.keys(topics).length}"><a href="./viewforum.php?f=${id}&amp;sid=abc123">${name}</a></div>`).join("")}`, { head: forum.sign });
  const board = (id, start) => {
    const { topics, isPrivate } = boards[id] ?? {};
    if (!topics) return html("no such board", { status: 404 });
    if (isPrivate) return new Response(null, { status: 302, headers: { Location: "./ucp.php?mode=login&redirect=x" } });
    const list = Object.entries(topics);
    return html(`${paging(`./viewforum.php?f=${id}`, list.length, TOPICS_PER_PAGE)}<a href="./posting.php?mode=post&amp;f=${id}">New topic</a>${
      list.slice(start, start + TOPICS_PER_PAGE).map(([topic, posts]) => `<div class="topic" data-id="${topic}" data-posts="${posts}"><a href="./viewtopic.php?f=${id}&amp;t=${topic}">T${topic}</a><a href="./viewtopic.php?t=${topic}&amp;view=unread#unread">new</a><a href="./memberlist.php?mode=viewprofile&amp;u=7">Pip</a></div>`).join("")}`);
  };
  const topic = (id, start) => {
    const posts = Object.values(boards).flatMap(({ topics }) => Object.entries(topics)).find(([other]) => other === id)?.[1];
    if (!posts) return html("no such topic", { status: 404 });
    const pages = Math.ceil(posts / PER_PAGE);
    return html(`<h1 data-topic="${id}" data-pages="${pages}">T${id}</h1>${paging(`./viewtopic.php?t=${id}`, posts, PER_PAGE)}<a href="./posting.php?mode=reply&amp;t=${id}">Reply</a>${
      Array.from({ length: Math.min(PER_PAGE, posts - start) }, (_, i) => `<div class="post">word${id}x${start + i}<a href="./viewtopic.php?t=999">elsewhere</a></div>`).join("")}`);
  };
  const answer = (url, init) => {
    const own = forum.special[url.href] ?? forum.special[url.pathname];
    if (own) return own(url, init);
    if (forum.down) return new Response("busy", { status: 503 });
    if (url.pathname === "/robots.txt") return forum.robots === null ? new Response("none", { status: 404 }) : new Response(forum.robots);
    const start = Number(url.searchParams.get("start") ?? 0);
    if (url.pathname === "/forum/" || url.pathname === "/forum/index.php") return front();
    if (url.pathname === "/forum/viewforum.php") return board(url.searchParams.get("f"), start);
    if (url.pathname === "/forum/viewtopic.php") return topic(url.searchParams.get("t"), start);
    if (forum.file && url.pathname === forum.file.path) return new Response(forum.file.text);
    // Like many a server: a page for everything it doesn't have, with the address in it.
    return html(`<p>${url.pathname} is not here</p>`, { status: 200 });
  };
  forum.fetch = async (input, init = {}) => {
    const url = new URL(String(input?.url ?? input));
    // A self-hosted forum looks up first whether the old forum is on the public internet.
    if (url.hostname === "cloudflare-dns.com") return Response.json({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] });
    forum.asked.push(url.href);
    forum.headers.push(new Headers(init.headers));
    assert.equal(init.redirect, "manual", "redirects are never followed blindly");
    assert.equal(init.method ?? "GET", "GET");
    forum.running += 1;
    forum.most = Math.max(forum.most, forum.running);
    await new Promise((resume) => { setImmediate(resume); });
    forum.running -= 1;
    return answer(url, init);
  };
  return forum;
}

const BOARDS = { 1: { name: "Kettles", topics: { 11: 3, 12: 25, 13: 1 } }, 2: { name: "Cups", topics: { 21: 10, 22: 11, 23: 2, 24: 2, 25: 2, 26: 2, 27: 31 } } };

/** A reader for the made-up forum, shaped like the real ones. */
const READER = {
  id: "phpbb",
  detect: (page) => (page.tree.first(".board, .topic, .post") ? 1 : 0),
  read({ tree }) {
    const heading = tree.first("h1");
    return {
      engine: "phpbb", kind: heading ? "topic" : tree.first(".board") ? "index" : tree.first(".login") ? "closed" : "board", signedIn: false,
      boards: tree.all(".board").map((el) => ({ id: el.attr("data-id"), name: el.text.trim(), topicCount: Number(el.attr("data-topics")) })),
      topics: tree.all(".topic").map((el) => ({ id: el.attr("data-id"), title: "t", postCount: Number(el.attr("data-posts")) })),
      ...(heading ? { topic: { id: heading.attr("data-topic"), title: "t", page: 1, pages: Number(heading.attr("data-pages")) }, posts: tree.all(".post") } : {}),
    };
  },
};

/** Real waits would take minutes: the Worker's own sleep runs at once, and the clock with it. */
function fastClock(t) {
  let ahead = 0;
  const { now } = Date;
  const { setTimeout: later } = globalThis;
  t.mock.method(Date, "now", () => now.call(Date) + ahead);
  t.mock.method(globalThis, "setTimeout", (work, ms = 0, ...rest) => {
    if (ms > 0 && ms <= 30_000) {
      const until = Date.now() + ms;
      return later(() => { ahead += Math.max(0, until - Date.now()); work(...rest); }, 0);
    }
    return later(work, ms, ...rest);
  });
  return { skip: (ms) => { ahead += ms; } };
}

async function world(t, forum = fakeForum(BOARDS), more = {}) {
  const clock = fastClock(t);
  const it = await importWorld();
  Object.assign(it.env, more);
  t.mock.method(globalThis, "fetch", forum.fetch);
  const ask = (path, body) => it.post(`crawl/${path}`, body);
  const code = async (response) => (await response.json()).code;
  const start = async (address = BASE) => (await ask("start", { address, consent: CONSENT })).json();
  const prove = async () => {
    const begun = await start();
    forum.sign = SIGN(begun.code);
    const answer = await ask("verify");
    assert.equal(answer.status, 200, await answer.clone().text());
    forum.asked.length = 0;
    forum.headers.length = 0;
    return { ...begun, ...await answer.json() };
  };
  const pages = async (urls, engine = "phpbb") => {
    const response = await ask("pages", { urls, engine });
    assert.equal(response.status, 200, response.status === 200 ? "" : await response.clone().text());
    const frames = [];
    for await (const frame of readFrames(response.body)) frames.push({ ...frame.head, text: new TextDecoder().decode(frame.bytes) });
    return frames;
  };
  /** What the import page will hand to crawl(). */
  const io = {
    now: () => Date.now(),
    slept: [],
    async sleep(ms) { io.slept.push(ms); clock.skip(ms); },
    async pages(body) {
      const response = await ask("pages", body);
      if (!response.ok) throw Object.assign(new Error("no"), await response.json(), { status: response.status });
      return response.body;
    },
  };
  return { ...it, forum, clock, ask, code, start, prove, pages, io };
}

async function collect(state, w, options = {}) {
  const got = new Map();
  for await (const page of crawl({ state, readers: [READER], io: w.io, ...options })) got.set(page.url, page);
  return got;
}

const T = (id, start) => `${BASE}viewtopic.php?t=${id}${start ? `&start=${start}` : ""}`;
const F = (id, start) => `${BASE}viewforum.php?f=${id}${start ? `&start=${start}` : ""}`;

// ---- which addresses ----

test("each software's boards, topics and pictures may be asked for, in one shape", () => {
  const one = (engine, path) => {
    const found = readAddress(BASE + path, engine, BASE);
    return found && [found.kind, found.id, found.place, found.url.slice(BASE.length)];
  };
  const cases = [
    ["phpbb", "viewtopic.php?f=2&t=5&sid=0a1b&start=0&hilit=tea", ["topic", "5", "", "viewtopic.php?t=5"]],
    ["phpbb", "viewtopic.php?start=15&t=5&sk=t&sd=a", ["topic", "5", "15", "viewtopic.php?t=5&start=15"]],
    ["phpbb", "viewforum.php?f=3&start=25", ["board", "3", "25", "viewforum.php?f=3&start=25"]],
    ["phpbb", "download/file.php?id=9&mode=view", ["image", "9", "", "download/file.php?id=9;mode=view"]],
    ["phpbb", "a-nice-cup-t12-15.html", ["topic", "12", "15", "a-nice-cup-t12-15.html"]],
    ["vbulletin", "showthread.php?t=5&page=1&s=99", ["topic", "5", "", "showthread.php?t=5"]],
    ["vbulletin", "showthread.php?5-Nice-Cup/page3&highlight=x", ["topic", "5", "3", "showthread.php?5-Nice-Cup/page3"]],
    ["vbulletin", "threads/5-Nice-Cup/page3", ["topic", "5", "3", "threads/5-Nice-Cup/page3"]],
    ["vbulletin", "forumdisplay.php?f=2&page=2&order=desc", ["board", "2", "2", "forumdisplay.php?f=2&page=2&daysprune=-1"]],
    ["vbulletin", "forum/main-forum/teas/77-green-tea/page2", ["topic", "77", "2", "forum/main-forum/teas/77-green-tea/page2"]],
    ["smf", "index.php?PHPSESSID=abc&topic=12.30", ["topic", "12", "30", "index.php?topic=12.30"]],
    ["smf", "index.php?topic=12.msg99;topicseen#new", ["topic", "12", "", "index.php?topic=12.0"]],
    ["smf", "index.php/topic,12.0.html", ["topic", "12", "", "index.php/topic,12.0.html"]],
    ["smf", "index.php?board=4.0", ["board", "4", "", "index.php?board=4.0"]],
    ["smf", "index.php?action=dlattach;topic=12.0;attach=3;image", ["image", "3", "", "index.php?attach=3;action=dlattach;topic=12.0;image"]],
    ["invision", "topic/12-nice-cup/?page=2&tab=comments#comment-9", ["topic", "12", "2", "topic/12-nice-cup/?page=2"]],
    ["invision", "index.php?/topic/12-nice-cup/page/2/", ["topic", "12", "2", "index.php?/topic/12-nice-cup/page/2/"]],
    ["invision", "index.php?showtopic=12&st=20", ["topic", "12", "20", "index.php?showtopic=12&st=20"]],
    ["xenforo", "threads/nice-cup.12/page-2?order=x", ["topic", "12", "2", "threads/nice-cup.12/page-2"]],
    ["xenforo", "index.php?threads/nice-cup.12/", ["topic", "12", "", "index.php?threads/nice-cup.12/"]],
    ["vanilla", "discussion/12/nice-cup?utm=x", ["topic", "12", "", "discussion/12/nice-cup"]],
    ["vanilla", "discussion/12/nice-cup/p1", ["topic", "12", "", "discussion/12/nice-cup"]],
    ["vanilla", "discussion/12/nice-cup/p3#latest", ["topic", "12", "3", "discussion/12/nice-cup/p3"]],
    ["vanilla", "categories/tea-cups/p2", ["board", "tea-cups", "2", "categories/tea-cups/p2"]],
    ["vanilla", "categories/p1", ["board", "p1", "", "categories/p1"]],
    ["xenforo", "forums/calendar/", ["board", "calendar", "", "forums/calendar/"]],
    ["mybb", "thread-12-page-1.html", ["topic", "12", "", "thread-12.html"]],
    ["mybb", "Thread-nice-cup?page=2", ["topic", "nice-cup", "2", "Thread-nice-cup?page=2"]],
    ["mybb", "forumdisplay.php?fid=2&sortby=views", ["board", "2", "", "forumdisplay.php?fid=2&datecut=9999"]],
    ["generic", "viewtopic.php?id=5&p=2", ["topic", "5", "2", "viewtopic.php?id=5&p=2"]],
    ["phpbb", "images/cup.JPG", ["image", "images/cup.JPG", "", "images/cup.JPG"]],
    ["phpbb", "index.php?sid=5", ["index", "", "", ""]],
    ["phpbb", "phpbb/index.php", ["index", "", "", "phpbb/"]],
    ["phpbb", "phpbb/viewtopic.php?t=5", ["topic", "5", "", "phpbb/viewtopic.php?t=5"]],
  ];
  for (const [engine, path, wanted] of cases) assert.deepEqual(one(engine, path), wanted, `${engine} ${path}`);
  // Asking for the tidy address again changes nothing.
  for (const [engine, path] of cases) {
    const { url, key } = readAddress(BASE + path, engine, BASE);
    assert.deepEqual([readAddress(url, engine, BASE)?.url, readAddress(url, engine, BASE)?.key], [url, key], url);
  }
});

test("signing in, posting, searching, profiles, messages and 'mark read' are never asked for", () => {
  const never = [
    "ucp.php?mode=login", "ucp.php?i=pm&folder=inbox", "posting.php?mode=reply&t=5", "search.php?keywords=tea", "memberlist.php?mode=viewprofile&u=2",
    "viewtopic.php?t=5&watch=topic&hash=1", "viewtopic.php?t=5&bookmark=1", "viewforum.php?f=2&mark=topics&hash=1", "index.php?mark=forums", "viewtopic.php?p=99",
    "login.php", "member.php?u=5", "member.php?action=profile&uid=2", "private.php", "newreply.php?do=newreply&t=5", "showthread.php?t=5&do=newpost", "forumdisplay.php?do=markread&f=2",
    "search.php?do=getnew", "misc.php?do=whoposted&t=5", "usercp.php", "admincp/index.php", "attachment.php?u=5",
    "index.php?action=login", "index.php?action=markasread;sa=all", "index.php?action=post;topic=12.0", "index.php?topic=12.0;action=post", "index.php?action=profile;u=1", "index.php?action=pm",
    "login/", "profile/5-pip/", "messenger/", "search/?q=tea", "topic/12-x/?do=reportComment&comment=3", "forum/3-x/?do=markRead", "index.php?app=core&module=global&section=login", "register/",
    "login/login", "threads/nice-cup.12/reply", "threads/nice-cup.12/add-reply", "threads/nice-cup.12/latest", "threads/nice-cup.12/watch", "members/pip.5/", "conversations/", "whats-new/", "forums/-/mark-read", "account/", "posts/99/",
    "showthread.php?tid=5&action=lastpost", "showthread.php?tid=5&action=threaded", "thread-5-lastpost.html", "private.php?action=read", "usercp2.php?action=addsubscription",
    "discussion/bookmark/12/abc", "discussion/comment/5", "discussion/12/cup/p2/x", "categories/markread/tea/x", "categories/tea?action=x", "entry/signin", "entry/signout/abc", "messages/inbox", "post/discussion", "post/comment/12",
    "sub%2f..%2fviewtopic.php?t=5", "wp-login.php", "config.php", "avatars/pip.png",
  ];
  for (const engine of CRAWL_ENGINES) for (const path of never) assert.equal(crawlable(BASE + path, engine, BASE), false, `${engine} ${path}`);
  assert.equal(crawlable(BASE + "viewtopic.php?t=5", "nonsense", BASE), false);
  assert.equal(crawlable(BASE + "viewtopic.php?t=5", "constructor", BASE), false);
});

test("nothing outside the proven host and folder", () => {
  for (const url of [
    "https://other.example/forum/viewtopic.php?t=5", "https://old.example.evil.example/forum/viewtopic.php?t=5", "https://old.example@evil.example/forum/viewtopic.php?t=5",
    "https://old.example:8443/forum/viewtopic.php?t=5", "http://old.example:443/forum/viewtopic.php?t=5", "https://pip:pw@old.example/forum/viewtopic.php?t=5", "https://old.example./forum/viewtopic.php?t=5",
    "https://old.example/viewtopic.php?t=5", "https://old.example/forum/../viewtopic.php?t=5", "https://old.example/forum/%2e%2e/viewtopic.php?t=5", "https://old.example/forum2/viewtopic.php?t=5",
    "ftp://old.example/forum/viewtopic.php?t=5", "file:///forum/viewtopic.php?t=5", "//old.example/forum/viewtopic.php?t=5", "javascript:alert(1)", "", null, 5, `${T(5)}&x=${"a".repeat(3000)}`,
  ]) assert.equal(readAddress(url, "phpbb", BASE), null, String(url));
  assert.equal(readAddress("http://old.example/forum/viewtopic.php?t=5", "phpbb", BASE).url, T(5), "a link with http is asked for over https");
});

test("a page made to be slow to read stays quick", () => {
  const started = performance.now();
  for (const nasty of ["-t1".repeat(600), "a/".repeat(900), "-".repeat(1900), "1".repeat(1900), "forum/" + "a-/".repeat(600), "=;&".repeat(600)]) {
    for (const engine of CRAWL_ENGINES) for (const mark of ["", "?", "index.php?"]) readAddress(BASE + mark + nasty, engine, BASE);
  }
  readRobots("Disallow: /*\n".repeat(40_000));
  robotsAllow([[false, "/" + "*a".repeat(5000) + "$"]], `${HOST}/${"a".repeat(2000)}`);
  assert.ok(performance.now() - started < 1500, `${performance.now() - started} ms`);
});

// ---- robots.txt ----

test("robots.txt: our own group beats everybody's, the longest rule wins, allow wins a draw", () => {
  const read = readRobots("# hi\nUser-agent: *\nDisallow: /\nCrawl-delay: 5\n\nUser-Agent: otherbot\nUser-agent: wemposforumrescue\nDisallow: /forum/viewforum.php?f=2 # cups\nAllow: /forum/viewforum.php?f=2$\nDisallow: /*print\nDisallow:\n");
  assert.equal(read.delay, 0);
  assert.equal(robotsAllow(read.rules, T(1)), true);
  assert.equal(robotsAllow(read.rules, F(2)), true);
  assert.equal(robotsAllow(read.rules, F(2, 25)), false);
  assert.equal(robotsAllow(read.rules, `${T(1)}&print`), false);
  const everybody = readRobots("User-agent: *\r\nCrawl-delay: 2.5\r\nDisallow: /forum/viewtopic.php\r\nAllow: /forum/viewtopic.php");
  assert.deepEqual([everybody.delay, robotsAllow(everybody.rules, T(1))], [2.5, true]);
  assert.equal(robotsAllow(readRobots("").rules, T(1)), true);
  assert.equal(robotsAllow([[false, "/*.php$"]], `${HOST}/a.php.php`), false);
  assert.equal(robotsAllow([[false, "/a*bc*c$"]], `${HOST}/abc`), true, "one letter can't be used twice");
});

// ---- the code that proves whose forum it is ----

test("the forum's address is tidied, and only a public web address will do", () => {
  for (const [typed, base] of [[" https://old.example/forum/index.php?x=1 ", BASE], ["https://OLD.example/forum", BASE], ["http://old.example", "http://old.example/"], ["https://old.example:443/", `${HOST}/`]]) assert.equal(crawlBase(typed), base);
  for (const bad of ["", null, {}, "old.example", "https://127.0.0.1/", "https://2130706433/", "https://0x7f.1/", "https://0177.0.0.1/", "https://169.254.169.254/latest/", "https://169.254.169.254./", "https://[::1]/", "https://[::ffff:7f00:1]/",
    "https://localhost/", "https://localhost./", "https://forum.localhost/", "https://db.internal/", "https://nas.local/", "https://router.home.arpa/", "https://old.example:8080/", "https://a:b@old.example/", "ftp://old.example/", "https://old.example/a%2fb/"]) assert.equal(crawlBase(bad), null, String(bad));
});

test("a code in a link, a title or a name isn't the owner's word", () => {
  const code = "wempos-rescue-abc";
  const own = `<meta name="WemposForumRescue" content="${code}">`;
  for (const page of [own, `<head>${own}</head><body>`, `<META content-type NAME='wemposforumrescue' CONTENT='${code}'>`]) assert.equal(showsCode(page, code), true, page);
  for (const page of [
    "", `<body>${own}`, `<p>${code}</p>`, `<!-- ${code} -->`, `<title>${code}</title>`, `<meta property="og:title" content="${code}">`, `<a href="x">${code}</a>`, `<img alt="${code}">`,
    own.replace("abc", "ab"),
  ]) assert.equal(showsCode(page, code), false, page);
});

test("the code on the front page, in a file or in a meta tag opens the crawl; nothing else does", async (t) => {
  const w = await world(t);
  const begun = await w.start();
  assert.match(begun.code, /^wempos-rescue-[a-z0-9]{24}$/);
  assert.equal(w.forum.asked.length, 0, "starting asks nobody");
  assert.equal((await w.start()).code, begun.code, "asking again keeps the code");
  assert.equal(await w.code(await w.ask("pages", { urls: [T(11)], engine: "phpbb" })), "import_crawl_unproven");
  assert.equal(await w.code(await w.ask("verify")), "import_crawl_no_code", "an error page that repeats the file's address is no proof");
  w.forum.shout = `${begun.code} <a href="./viewtopic.php?t=5">${begun.code}</a>`;
  assert.equal(await w.code(await w.ask("verify")), "import_crawl_no_code", "a topic or a shout anybody can write is no proof");
  w.forum.sign = SIGN(begun.code);
  assert.equal((await (await w.ask("verify")).json()).how, "page");
  w.forum.sign = "";
  w.forum.file = { path: `/forum/${begun.code}.txt`, text: `${begun.code}\n` };
  const seen = await (await w.ask("verify")).json();
  assert.deepEqual(seen, { ok: true, how: "file", base: BASE, robots: { rules: [], delay: 0 }, gapMs: 1000, pagesPerCall: 6, dailyRequests: 20000 });
  assert.notEqual((await w.start("https://elsewhere.example/")).code, begun.code, "another forum needs its own code");
  assert.equal(await w.code(await w.ask("pages", { urls: [T(11)], engine: "phpbb" })), "import_crawl_unproven");
});

test("start wants a yes and a real address; verify says what is wrong with the forum", async (t) => {
  const w = await world(t);
  assert.equal(await w.code(await w.ask("verify")), "import_crawl_none");
  assert.equal(await w.code(await w.ask("start", { address: BASE })), "import_consent_required");
  assert.equal(await w.code(await w.ask("start", { address: "https://169.254.169.254/", consent: CONSENT })), "import_crawl_address");
  const { code } = await w.start();
  w.forum.sign = SIGN(code);
  const says = async () => w.code(await w.ask("verify"));
  w.forum.robots = "User-agent: *\nDisallow: /";
  assert.equal(await says(), "import_crawl_robots");
  assert.deepEqual(w.forum.asked, [`${HOST}/robots.txt`], "robots.txt comes first");
  w.forum.robots = `User-agent: *\n${"Disallow: /x\n".repeat(501)}`;
  assert.equal(await says(), "import_crawl_robots");
  w.forum.robots = null;
  w.forum.special["/robots.txt"] = () => new Response("", { status: 500 });
  assert.equal(await says(), "import_crawl_down", "a robots.txt we can't get means no");
  delete w.forum.special["/robots.txt"];
  w.forum.special["/forum/"] = () => new Response(null, { status: 301, headers: { Location: "https://www.old.example/forum/" } });
  assert.equal(await says(), "import_crawl_moved");
  w.forum.special["/forum/"] = () => new Response(null, { status: 302, headers: { Location: "http://169.254.169.254/latest/meta-data/" } });
  assert.equal(await says(), "import_crawl_moved");
  assert.ok(!w.forum.asked.some((url) => url.includes("169.254")));
});

test("http that moves to https: the crawl starts at https", async (t) => {
  const w = await world(t);
  const { code } = await w.start("http://old.example/forum/");
  w.forum.special["http://old.example/forum/"] = () => new Response(null, { status: 301, headers: { Location: BASE } });
  w.forum.sign = SIGN(code);
  assert.equal((await (await w.ask("verify")).json()).base, BASE);
});

test("only the owner, only with the switch on, only from the forum's own page", async (t) => {
  const forum = fakeForum(BOARDS);
  t.mock.method(globalThis, "fetch", forum.fetch);
  const env = makeEnv();
  const owner = await session(env, seedUser(env, { username: "owner", role: "admin" }));
  const admin = await session(env, seedUser(env, { username: "helper", role: "moderator" }));
  const member = await session(env, seedUser(env, { username: "pip" }));
  for (const path of ["start", "verify", "pages"]) {
    const ask = (as) => call(env, `/api/admin/import/crawl/${path}`, { method: "POST", as, body: { address: BASE, consent: CONSENT, urls: [T(11)], engine: "phpbb" } });
    for (const as of [{}, member, admin, { ...owner, "X-CSRF-Token": "no" }]) assert.ok([401, 403].includes((await ask(as)).status), path);
  }
  switchImport(env, false);
  assert.ok((await call(env, "/api/admin/import/crawl/start", { method: "POST", as: owner, body: { address: BASE, consent: CONSENT } })).status >= 400);
  assert.deepEqual([forum.asked.length, count(env, "SELECT COUNT(*) AS n FROM site_settings WHERE key = 'import.crawl'")], [0, 0]);
});

// ---- passing pages on ----

test("pages come through as they are, as a guest, and nothing is kept", async (t) => {
  const w = await world(t);
  await w.prove();
  const response = await w.ask("pages", { urls: [`${T(12, 10)}&sid=zz`, F(1)], engine: "phpbb" });
  assert.equal(response.headers.get("content-type"), "application/octet-stream");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  const frames = [];
  for await (const { head, bytes } of readFrames(response.body)) frames.push({ head, text: new TextDecoder().decode(bytes) });
  assert.deepEqual(frames.map(({ head }) => [head.asked, head.url, head.status, head.type]), [[`${T(12, 10)}&sid=zz`, T(12, 10), 200, "text/html; charset=utf-8"], [F(1), F(1), 200, "text/html; charset=utf-8"]]);
  assert.match(frames[0].text, /word12x10/);
  assert.deepEqual(w.forum.asked, [T(12, 10), F(1)]);
  for (const headers of w.forum.headers) {
    assert.deepEqual([...headers.keys()].sort(), ["accept", "user-agent"], "no cookie, no login");
    assert.match(headers.get("user-agent"), /^WemposForumRescue\/1 \(\+https:\/\/github\.com\/Wempo-s-Silly-Projects\/wempos-forum;/);
  }
  assert.ok(!JSON.stringify(all(w.env, "SELECT * FROM site_settings")).includes("word12"));
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM import_jobs"), 0);
});

test("a request for anything else is refused whole, before anybody is asked", async (t) => {
  const w = await world(t);
  await w.prove();
  const bad = [
    {}, { urls: [], engine: "phpbb" }, { urls: "x", engine: "phpbb" }, { urls: [T(1)] }, { urls: [T(1)], engine: "x" }, { urls: Array(7).fill(T(1)), engine: "phpbb" }, { urls: [null], engine: "phpbb" }, { urls: [{ toString: 1 }], engine: "phpbb" },
    ...["https://evil.example/forum/viewtopic.php?t=1", "http://169.254.169.254/forum/viewtopic.php?t=1", `${BASE}ucp.php?mode=login`, `${HOST}/viewtopic.php?t=1`, `${BASE}viewtopic.php?t=1&watch=topic`].map((url) => ({ urls: [T(1), url], engine: "phpbb" })),
  ];
  for (const body of bad) {
    w.clock.skip(60_000);
    assert.equal(await w.code(await w.ask("pages", body)), "import_crawl_pages", JSON.stringify(body));
  }
  assert.equal(w.forum.asked.length, 0);
});

test("redirects are looked at one by one: never inside, elsewhere, or to a sign-in page", async (t) => {
  const w = await world(t);
  await w.prove();
  const to = (Location, status = 302) => () => new Response(null, { status, headers: { Location, "Set-Cookie": "sid=1" } });
  Object.assign(w.forum.special, {
    [T(1)]: to("http://169.254.169.254/latest/meta-data/"), [T(2)]: to("https://evil.example/forum/viewtopic.php?t=2"), [T(3)]: to("./ucp.php?mode=login"),
    [T(4)]: to("./viewtopic.php?t=11&sid=5", 301), [T(5)]: to("//old.example:8080/forum/viewtopic.php?t=5"), [T(6)]: to("http://old.example/forum/viewtopic.php?t=6"),
  });
  const heads = await w.pages([1, 2, 3, 4, 5, 6].map((id) => T(id)));
  const by = Object.fromEntries(heads.map((head) => [head.asked, head.error ?? head.url]));
  assert.deepEqual(by, { [T(1)]: "moved", [T(2)]: "moved", [T(3)]: "closed", [T(4)]: T(11), [T(5)]: "closed", [T(6)]: "moved" });
  assert.deepEqual([...new Set(w.forum.asked.map((url) => new URL(url).origin))], [HOST]);
  for (const id of [31, 32, 33, 34, 35]) w.forum.special[T(id)] = to(T(id + 1));
  assert.equal((await w.pages([T(31)]))[0].error, "moved", "a long chain ends");
  assert.ok(!w.forum.asked.includes(T(35)));
  assert.ok(w.forum.headers.every((headers) => !headers.has("cookie")));
});

test("no redirect leads inside or to our own forum: not from robots.txt, the front page, the proof file or a page", async (t) => {
  const ours = { SITE_ORIGIN: "https://new.example", ADMIN_ORIGIN: "https://admin.new.example" };
  const inside = [
    "http://127.0.0.1/", "http://10.0.0.8/", "http://192.168.1.1/", "http://169.254.169.254/latest/meta-data/", "http://2130706433/", "http://[::1]/", "http://[::ffff:7f00:1]/", "http://[fd00::1]/",
    "http://localhost/", "https://db.internal/", "https://nas.local/", `${ORIGIN}/api/me`, "https://new.example/api/me", "https://admin.new.example/admin", "//new.example/forum/viewtopic.php?t=1", `${HOST}:8443/forum/`,
  ];
  for (const Location of inside) {
    await t.test(Location, async (t2) => {
      const w = await world(t2, fakeForum(BOARDS), ours);
      const away = () => new Response(null, { status: 302, headers: { Location } });
      const { code } = await w.start();
      w.forum.sign = SIGN(code);
      const verify = async () => w.code(await w.ask("verify"));
      for (const path of ["/robots.txt", "/forum/"]) {
        w.forum.special[path] = away;
        assert.equal(await verify(), "import_crawl_moved", path);
        delete w.forum.special[path];
      }
      w.forum.sign = "";
      w.forum.special[`/forum/${code}.txt`] = away;
      assert.equal(await verify(), "import_crawl_no_code");
      w.forum.sign = SIGN(code);
      assert.equal((await w.ask("verify")).status, 200);
      w.forum.special[T(11)] = away;
      const [head] = await w.pages([T(11)]);
      assert.ok(["moved", "closed"].includes(head.error), head.error);
      assert.deepEqual([...new Set(w.forum.asked.map((url) => new URL(url).origin))], [HOST], "only the old forum was ever asked");
    });
  }
});

test("our own forum isn't an old forum: its addresses are refused before anybody is asked", async (t) => {
  const w = await world(t, fakeForum(BOARDS), { SITE_ORIGIN: "https://new.example", ADMIN_ORIGIN: "https://admin.new.example" });
  for (const own of [`${ORIGIN}/`, "https://new.example/forum/", "http://NEW.example/", "https://admin.new.example/"]) {
    assert.equal(await w.code(await w.ask("start", { address: own, consent: CONSENT })), "import_crawl_address", own);
  }
  assert.equal((await w.start("https://old.new.example/")).ok, true, "an old forum next door is fine");
  assert.deepEqual(w.forum.asked, []);
});

test("a self-hosted forum looks up the name first: a public name for a private machine gets nothing", async (t) => {
  const forum = fakeForum(BOARDS);
  let address = "93.184.216.34";
  const { fetch } = forum;
  forum.fetch = async (input, init) => (String(input).startsWith("https://cloudflare-dns.com/")
    ? Response.json({ Status: 0, Answer: String(input).includes("type=AAAA") ? [] : [{ type: 1, data: address }] }) : fetch(input, init));
  const w = await world(t, forum, { SELF_HOSTED: "true" });
  await w.prove();
  assert.equal((await w.pages([T(11)]))[0].status, 200);
  forum.asked.length = 0;
  address = "127.0.0.1";
  assert.equal((await w.pages([T(12)]))[0].error, "down");
  assert.equal(await w.code(await w.ask("verify")), "import_crawl_down");
  assert.deepEqual(forum.asked, []);
});

test("too big, not a page, gone, broken and 'are you human' come back as a word", async (t) => {
  const w = await world(t);
  await w.prove();
  const big = new Uint8Array(1024 * 1024).fill(97);
  let sent = 0;
  const endless = () => new Response(new ReadableStream({ pull(controller) { sent += 1; controller.enqueue(big); } }), { headers: HTML });
  Object.assign(w.forum.special, {
    [T(1)]: endless, [T(2)]: () => new Response("x", { headers: { ...HTML, "Content-Length": String(3 * 1024 * 1024) } }), [T(3)]: () => new Response("PK", { headers: { "Content-Type": "application/zip" } }),
    [T(4)]: () => html("gone", { status: 404 }), [T(5)]: () => { throw new TypeError("no route"); }, [T(6)]: () => html("prove it", { status: 403, headers: { "cf-mitigated": "challenge" } }),
  });
  const heads = await w.pages([1, 2, 3, 4, 5, 6].map((id) => T(id)));
  assert.deepEqual(Object.fromEntries(heads.map(({ asked, error, size }) => [asked, `${error} ${size}`])), {
    [T(1)]: "too_big 0", [T(2)]: "too_big 0", [T(3)]: "type 0", [T(4)]: "gone 0", [T(5)]: "down 0", [T(6)]: "guard 0",
  });
  assert.ok(sent <= 5, `an endless page is cut off, not read (${sent} MB)`);
  w.forum.special[`${BASE}download/file.php?id=9`] = () => new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "image/png" } });
  w.forum.special[`${BASE}download/file.php?id=8`] = () => new Response("<svg/>", { headers: { "Content-Type": "image/svg+xml" } });
  const [picture, drawing] = await w.pages([`${BASE}download/file.php?id=9`, `${BASE}download/file.php?id=8`]);
  assert.deepEqual([picture.type, picture.size, drawing.error], ["image/png", 3, "type"]);
});

test("about a page a second, two at a time, and robots.txt can make it slower", async (t) => {
  const w = await world(t);
  await w.prove();
  const at = Date.now();
  await w.pages([11, 12, 13, 21, 22, 23].map((id) => T(id)));
  await w.pages([T(24)]);
  assert.ok(Date.now() - at >= 5900, `${Date.now() - at} ms for seven pages`);
  assert.ok(w.forum.most <= 2);
  w.forum.robots = "User-agent: *\nCrawl-delay: 10\nDisallow: /forum/viewtopic.php?t=13";
  const seen = await (await w.ask("verify")).json();
  assert.equal(seen.gapMs, 10_000);
  w.clock.skip(60_000);
  w.forum.asked.length = 0;
  const heads = await w.pages([13, 11, 12, 21, 22].map((id) => T(id)));
  assert.deepEqual(heads.map(({ error }) => error ?? "ok").sort(), ["later", "later", "ok", "ok", "robots"]);
  assert.deepEqual(w.forum.asked, [T(11), T(12)]);
});

test("a break the forum asks for is kept, also by the next call", async (t) => {
  const w = await world(t);
  await w.prove();
  w.forum.special[T(11)] = () => new Response("slow down", { status: 429, headers: { "Retry-After": "120" } });
  const heads = await w.pages([T(11), T(12), T(13), T(21)]);
  assert.equal(heads.find(({ asked }) => asked === T(11)).wait, 120);
  // T(12) may already be on its way when the answer comes. Nothing starts after it.
  for (const url of [T(13), T(21)]) assert.equal(heads.find(({ asked }) => asked === url).error, "later");
  assert.ok(!w.forum.asked.some((url) => [T(13), T(21)].includes(url)));
  w.forum.asked.length = 0;
  const refused = await w.ask("pages", { urls: [T(12)], engine: "phpbb" });
  assert.equal(refused.status, 429);
  const body = await refused.json();
  assert.equal(body.code, "import_crawl_wait");
  assert.ok(body.waitSeconds > 100 && body.waitSeconds <= 120);
  assert.equal(refused.headers.get("retry-after"), String(body.waitSeconds));
  assert.equal(w.forum.asked.length, 0);
});

test("the crawl leaves the forum its own requests, and starts again the next day", async (t) => {
  const w = await world(t, fakeForum(BOARDS), { RESCUE_DAILY_REQUESTS: "2" });
  await w.prove();
  await w.pages([T(11)]);
  await w.pages([T(12)]);
  const spent = await w.ask("pages", { urls: [T(13)], engine: "phpbb" });
  const { code, waitSeconds } = await spent.json();
  assert.deepEqual([spent.status, code], [429, "import_crawl_budget"]);
  w.clock.skip(waitSeconds * 1000 + 1000);
  assert.equal((await w.pages([T(13)]))[0].status, 200);
});

test("taking the code down ends the crawl within the hour; an old forum that naps doesn't", async (t) => {
  const w = await world(t);
  await w.prove();
  const { sign } = w.forum;
  w.forum.sign = "";
  assert.equal((await w.pages([T(11)]))[0].status, 200);
  w.clock.skip(3_600_000);
  w.forum.down = true;
  assert.equal(await w.code(await w.ask("pages", { urls: [T(11)], engine: "phpbb" })), "import_crawl_down");
  w.forum.down = false;
  assert.equal(await w.code(await w.ask("pages", { urls: [T(11)], engine: "phpbb" })), "import_crawl_code_gone");
  w.forum.sign = sign;
  assert.equal(await w.code(await w.ask("pages", { urls: [T(11)], engine: "phpbb" })), "import_crawl_unproven", "it stays closed until the owner checks again");
  assert.equal((await w.ask("verify")).status, 200);
  assert.equal((await w.pages([T(11)]))[0].status, 200);
});

test("two tabs can't spend the same second", async (t) => {
  const w = await world(t);
  await w.prove();
  const both = await Promise.all([T(11), T(12)].map((url) => w.ask("pages", { urls: [url], engine: "phpbb" })));
  await Promise.all(both.map((response) => response.arrayBuffer()));
  const statuses = both.map(({ status }) => status).sort();
  assert.ok(statuses[0] === 200 && [200, 409].includes(statuses[1]));
  assert.equal(JSON.parse(row(w.env, "SELECT value FROM site_settings WHERE key = 'import.crawl'").value).used, statuses.filter((status) => status === 200).length);
});

test("frames come apart anywhere, and a cut-off end is left out", async () => {
  const enc = new TextEncoder();
  const parts = [frameHead({ asked: "a", size: 5 }), enc.encode("hello"), frameHead({ asked: "b", size: 0 }), frameHead({ asked: "c", size: 9 }), enc.encode("cut")];
  const whole = new Uint8Array(await new Blob(parts).arrayBuffer());
  for (const step of [1, 3, 7, 1000]) {
    const stream = new ReadableStream({ start(controller) { for (let i = 0; i < whole.length; i += step) controller.enqueue(whole.slice(i, i + step)); controller.close(); } });
    const got = [];
    for await (const { head, bytes } of readFrames(stream)) got.push([head.asked, new TextDecoder().decode(bytes)]);
    assert.deepEqual(got, [["a", "hello"], ["b", ""]]);
  }
});

// ---- the whole crawl ----

test("a whole forum: every page of every topic, each address once, shortest topics first", async (t) => {
  const w = await world(t);
  const state = newCrawl(await w.prove());
  const progress = [];
  const got = await collect(state, w, { onProgress: (now) => progress.push(now) });
  const words = [...got.values()].flatMap(({ html: page }) => page.match(/word\d+x\d+/g) ?? []);
  assert.equal(new Set(words).size, 89, "all 89 posts");
  assert.equal(words.length, 89);
  assert.equal(new Set(w.forum.asked).size, w.forum.asked.length, "nothing twice");
  assert.equal(got.size, 1 + 1 + 2 + 3 + 4 + 2 + 1 + 1 + 1 + 1 + 1 + 1 + 1);
  const topics = w.forum.asked.filter((url) => url.includes("viewtopic"));
  assert.equal(topics[0], T(13));
  assert.ok(topics.findIndex((url) => url === T(27)) > topics.findIndex((url) => url === T(11)));
  assert.ok(!w.forum.asked.some((url) => /sid=|ucp|posting|search|memberlist|t=999/.test(url)));
  assert.deepEqual([state.isOver, state.closed, state.blocked, state.failed, shortTopics(state)], [true, [], [], [], []]);
  assert.equal(state.engine, "phpbb");
  const last = progress.at(-1);
  assert.deepEqual([last.pages, last.pagesLeft, last.secondsLeft, last.topics], [20, 0, 0, 10]);
  assert.ok(progress[0].pagesLeft >= 12 && progress[0].secondsLeft >= 12, JSON.stringify(progress[0]));
  assert.doesNotThrow(() => structuredClone(state));
  const page = got.get(T(11));
  assert.deepEqual([page.from, page.status, typeof page.at, page.tree.first("h1").text], ["crawl", 200, "number", "T11"]);
});

test("stopped halfway it goes on where it was, and the page being read is asked again", async (t) => {
  const w = await world(t);
  let state = newCrawl(await w.prove());
  const got = new Map();
  for (const stopAfter of [1, 5, 3, 100]) {
    let seen = 0;
    for await (const page of crawl({ state, readers: [READER], io: w.io })) {
      seen += 1;
      if (seen > stopAfter) break; // this one was not kept
      got.set(page.url, page);
    }
    state = structuredClone(state);
  }
  assert.equal(new Set([...got.values()].flatMap(({ html: page }) => page.match(/word\d+x\d+/g) ?? [])).size, 89);
  assert.deepEqual([state.isOver, shortTopics(state)], [true, []]);
  assert.ok(w.forum.asked.length < 20 + 3 * 6 + 1, `${w.forum.asked.length} requests`);
});

test("what a guest can't read, what robots.txt blocks and what is gone is listed by name", async (t) => {
  const boards = { ...BOARDS, 3: { name: "Staff", isPrivate: true, topics: { 31: 5 } }, 4: { name: "Spoons", topics: { 41: 2 } }, 5: { name: "Wall", topics: { 51: 2 } } };
  const w = await world(t, fakeForum(boards, { robots: "User-agent: *\nDisallow: /forum/viewforum.php?f=4" }));
  w.forum.special[F(5)] = () => html('<form class="login board-login">please sign in</form>');
  w.forum.special[T(21)] = () => html("gone", { status: 410 });
  const reader = { ...READER, detect: () => 1 };
  const state = newCrawl(await w.prove());
  const got = await collect(state, w, { readers: [reader] });
  assert.deepEqual(state.closed.map(({ kind, id }) => [kind, id]).sort(), [["board", "3"], ["board", "5"]]);
  assert.deepEqual(state.blocked, [{ url: F(4), kind: "board", id: "4", name: "Spoons" }]);
  assert.deepEqual(state.failed.map(({ id, why }) => [id, why]), [["21", "gone"]]);
  assert.deepEqual(shortTopics(state), [{ id: "21", pages: 1, got: 0 }]);
  assert.ok(got.has(F(5)), "the login wall itself is handed over: it says the board is closed");
  assert.ok(!w.forum.asked.includes(F(4)));
});

test("a forum that chokes gets doubling breaks and then its pages; one page that always breaks is given up", async (t) => {
  const w = await world(t);
  const state = newCrawl(await w.prove());
  let choked = 0;
  w.forum.special[F(1)] = () => { choked += 1; if (choked === 3) delete w.forum.special[F(1)]; return new Response("", { status: 503, headers: choked === 1 ? { "Retry-After": "40" } : {} }); };
  w.forum.special[T(27)] = () => new Response("", { status: 500 });
  await collect(state, w);
  assert.deepEqual(w.io.slept.slice(0, 1), [40_000]);
  assert.deepEqual(state.failed.map(({ id, why }) => [id, why]), [["27", "down"]]);
  assert.deepEqual(shortTopics(state).map(({ id }) => id), ["27"]);
});

test("a forum that dies stops the crawl without losing a page, and it goes on when it's back", async (t) => {
  const w = await world(t);
  const state = newCrawl(await w.prove());
  const got = new Map();
  const run = async () => {
    for await (const page of crawl({ state, readers: [READER], io: w.io })) {
      got.set(page.url, page);
      if (got.size === 6) w.forum.down = true;
    }
  };
  await assert.rejects(run(), (error) => error instanceof CrawlStopped && ["slow", "down"].includes(error.code));
  assert.deepEqual(w.io.slept.slice(0, 4), [5000, 10_000, 20_000, 40_000]);
  assert.equal(w.io.slept.length, 8);
  assert.deepEqual(state.failed, []);
  w.forum.down = false;
  await run().catch(() => {});
  assert.equal(new Set([...got.values()].flatMap(({ html: page }) => page.match(/word\d+x\d+/g) ?? [])).size, 89);
});

test("the day's budget, a removed code and a human check stop it with their own word", async (t) => {
  const w = await world(t, fakeForum(BOARDS), { RESCUE_DAILY_REQUESTS: "1" });
  const state = newCrawl(await w.prove());
  await assert.rejects(collect(state, w), (error) => error.code === "budget" && error.waitMs > 0);
  w.env.RESCUE_DAILY_REQUESTS = "1000";
  w.clock.skip(3_600_000);
  const { sign } = w.forum;
  w.forum.sign = "";
  await assert.rejects(collect(state, w), (error) => error.code === "import_crawl_code_gone");
  w.forum.sign = sign;
  await w.ask("verify");
  const { fetch } = w.forum;
  t.mock.method(globalThis, "fetch", async (...args) => { const usual = await fetch(...args); return String(args[0]).includes("dns-query") ? usual : html("human?", { status: 403, headers: { "cf-mitigated": "challenge" } }); });
  await assert.rejects(collect(state, w), (error) => error.code === "guard");
  assert.deepEqual(state.failed, []);
});

test("a mistake in a reader keeps the page and says so; a mistake elsewhere isn't swallowed", async (t) => {
  const w = await world(t);
  const state = newCrawl(await w.prove());
  const broken = { ...READER, read: (page) => { if (page.url === T(11)) throw new Error("oops"); return READER.read(page); } };
  const got = await collect(state, w, { readers: [broken] });
  assert.ok(got.has(T(11)));
  assert.deepEqual(state.failed.map(({ id, why }) => [id, why]), [["11", "unreadable"]]);
  w.io.pages = async () => { throw new RangeError("ours"); };
  await assert.rejects(collect(newCrawl({ base: BASE }), w), RangeError);
});

test("without a reader that knows the forum, the links still lead everywhere", async (t) => {
  const w = await world(t);
  const state = newCrawl(await w.prove());
  const got = await collect(state, w, { readers: [], order: "new" });
  assert.equal(new Set([...got.values()].flatMap(({ html: page }) => page.match(/word\d+x\d+/g) ?? [])).size, 89);
  assert.equal(crawlProgress(state).pagesLeft, 0);
});

test("old letters are read the way the page was written", () => {
  const latin = Uint8Array.from([0x63, 0x61, 0x66, 0xe9, 0x80]);
  assert.equal(decodePage(latin, "text/html; charset=iso-8859-1"), "café€");
  assert.equal(decodePage(latin), "café€");
  assert.equal(decodePage(new TextEncoder().encode("café")), "café");
  assert.equal(decodePage(Uint8Array.from([...new TextEncoder().encode('<meta charset="windows-1251">'), 0xcf])).at(-1), "П");
  assert.equal(decodePage(latin, "text/html; charset=nonsense"), "café€");
});
