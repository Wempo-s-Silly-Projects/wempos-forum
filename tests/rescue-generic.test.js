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

// The reader of last resort (public/js/import-readers/pages/engines/generic.js)
// on small made-up forums: no software is behind these pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coverage, surveyPages } from "../public/js/import-readers/pages/assemble.js";
import * as phpbb from "../public/js/import-readers/pages/engines/phpbb.js";
import { GenericReader, detect, id, read } from "../public/js/import-readers/pages/engines/generic.js";
import { readAddress } from "../public/js/import-readers/pages/engines/generic-address.js";
import { findDate } from "../public/js/import-readers/pages/engines/generic-date.js";

const NAMES = ["Tilda", "Mossby", "Old Gable", "Pim"];
const WORDS = "kettle lantern orchard pepper saddle thimble velvet wagon yarn zipper anchor bucket candle drawer engine feather goblet hammer island jacket".split(" ");
const text = (n) => `Post words${String.fromCharCode(97 + (n % 26), 97 + ((n * 7) % 26), 97 + ((n * 3) % 26))}q ${WORDS[n % 20]} ${WORDS[(n * 3) % 20]} and then ${WORDS[(n * 7) % 20]} ${WORDS[(n * 11) % 20]} once more.`;
const TITLES = ["Blue kettle", "Wagon wheels", "A yarn shop", "Candle night", "Island trip", "Tin drawer"];
const LOGIN = '<a href="/enter.php?do=login">Log in</a>';

/** Six topics of three posts on two boards, drawn by a theme. */
function forum({ post, wrap = (posts) => posts.join(""), door = LOGIN, topicAt = (t) => `/talk.php?topic=${t}`, boardAt = (b) => `/list.php?board=${b}` }) {
  const page = (url, title, body) => ({ url: `http://forum.example.test${url}`, html: `<html><head><title>${title} - Tin Club</title></head><body><div class="top"><a href="/">Tin Club</a> ${door}</div>${body}</body></html>` });
  const all = [];
  const row = (t) => `<tr><td><a href="${topicAt(t)}">${TITLES[t - 40]}</a></td><td>${NAMES[t % 4]}</td><td>2</td></tr>`;
  all.push(page("/", "Welcome", `<ul><li><a href="${boardAt(7)}">Workshop</a> tools and such</li><li><a href="${boardAt(8)}">Kitchen</a> food and such</li></ul>`));
  for (const b of [7, 8]) all.push(page(boardAt(b), b === 7 ? "Workshop" : "Kitchen", `<h1>${b === 7 ? "Workshop" : "Kitchen"}</h1><table>${TITLES.map((_, i) => 40 + i).filter((t) => (t % 2 === 0) === (b === 7)).map(row).join("")}</table>`));
  TITLES.forEach((title, i) => {
    const posts = [0, 1, 2].map((k) => ({ id: 501 + i * 3 + k, who: (i + k) % 4, date: `${k + 3} March 2009, 1${k}:2${i}`, text: text(i * 3 + k) }));
    const b = i % 2 === 0 ? 7 : 8;
    all.push(page(topicAt(40 + i), title, `<p><a href="${boardAt(b)}">${b === 7 ? "Workshop" : "Kitchen"}</a></p><h1>${title}</h1>${wrap(posts.map((p) => post(p)))}`));
  });
  return all;
}

const learned = (pages) => { const site = new GenericReader(); for (const page of pages) site.learn(page); return site; };

/** Every topic page says exactly what was put into it. */
function checkTopics(pages, { ids = true } = {}) {
  const site = learned(pages);
  pages.slice(3).forEach((page, i) => {
    const facts = read(page, site);
    assert.equal(facts.kind, "topic", page.url);
    assert.equal(facts.topic.id, String(40 + i));
    assert.equal(facts.topic.title, TITLES[i]);
    assert.equal(facts.board?.id, i % 2 === 0 ? "7" : "8");
    assert.deepEqual(facts.posts.map((post) => post.id), [501, 502, 503].map((n) => String(n + i * 3)));
    facts.posts.forEach((post, k) => {
      assert.equal(post.author.name, NAMES[(i + k) % 4]);
      if (ids) assert.equal(post.author.id, String(11 + ((i + k) % 4)));
      assert.equal(post.at.text, `${k + 3} March 2009, 1${k}:2${i}`);
      assert.ok(post.body.text.includes(text(i * 3 + k)), post.body.text);
      assert.ok(!post.body.text.includes("March 2009"));
    });
  });
  return site;
}

const nested = (p) => `<div class="msg" id="m${p.id}"><div class="who"><a href="/member.php?u=${11 + p.who}">${NAMES[p.who]}</a></div><div class="when">${p.date}</div><div class="words">${p.text}</div></div>`;

test("posts in nested boxes: number, name, date, text, topic and board", () => {
  const pages = forum({ post: nested });
  const site = checkTopics(pages);
  const index = read(pages[0], site);
  assert.equal(index.kind, "index");
  assert.deepEqual(index.boards.map(({ id: b, name }) => [b, name]), [["7", "Workshop"], ["8", "Kitchen"]]);
  const board = read(pages[1], site);
  assert.equal(board.kind, "board");
  assert.deepEqual(board.board, { id: "7", name: "Workshop" });
  assert.deepEqual(board.topics.map(({ id: t, title, postCount }) => [t, title, postCount]), [["40", "Blue kettle", 3], ["42", "A yarn shop", 3], ["44", "Island trip", 3]]);
  assert.equal(index.siteName, "Tin Club");
});

test("a sentence with GMT in it is no time zone, the page's own line is", () => {
  const zoneWith = (line) => {
    const pages = forum({ post: nested }).map((page) => ({ ...page, html: page.html.replace("</div>", `</div><p>${line}</p>`) }));
    return read(pages[1], learned(pages)).zone;
  };
  assert.equal(zoneWith("we close at noon GMT, 5 people stay"), undefined);
  for (const line of ["All times are GMT -5", "All times are GMT +2", "All times are UTC \u2212 3"]) assert.ok(zoneWith(line)?.includes(line), line);
});

test("posts that are two rows of one table, their number in a link", () => {
  checkTopics(forum({
    wrap: (posts) => `<table>${posts.join("")}</table>`,
    post: (p) => `<tr class="head"><td><a href="/people/${11 + p.who}">${NAMES[p.who]}</a></td><td>${p.date} <a href="/goto.php?post=${p.id}">#</a></td></tr><tr class="body"><td>Tinker</td><td class="say">${p.text}</td></tr>`,
  }));
});

test("posts that are tables with line breaks between, tags left open, no classes", () => {
  checkTopics(forum({
    post: (p) => `<br><table id=${p.id}><tr><td><a href=/member.php?u=${11 + p.who}>${NAMES[p.who]}</a><td><table><tr><td>Posted on ${p.date}<td><a href="/talk.php?post=${p.id}#${p.id}">Link</a></table><tr><td>Tinker<br>Posts: 4<td>${p.text}</table>`,
  }));
});

test("member links under an unknown key don't make the posts a list of topics", () => {
  checkTopics(forum({ post: (p) => `<div><a name="p${p.id}"></a><b><a href="/x.php?mid=${11 + p.who}">${NAMES[p.who]}</a></b> <i>${p.date}</i><div>${p.text}</div></div>` }));
});

test("only pages saved under a post's address: the links on them name the topic", () => {
  const pages = forum({ post: nested }).slice(3).map((page, i) => ({ url: `http://forum.example.test/talk.php?post=${502 + i * 3}`, html: page.html.replace("<h1>", `<a href="/talk.php?topic=${40 + i}">${TITLES[i]}</a><h1>`) }));
  const site = learned(pages);
  pages.forEach((page, i) => assert.equal(read(page, site).topic.id, String(40 + i)));
});

test("a guest has a name and no number", () => {
  const pages = forum({ post: (p) => (p.who === 3 ? nested(p).replace(/<a [^>]*>(Pim)<\/a>/, "$1") : nested(p)) });
  const site = learned(pages);
  const guest = read(pages[4], site).posts.find(({ author }) => author.name === "Pim");
  assert.deepEqual(guest.author, { name: "Pim", guest: true });
});

test("a name that is a link for members and bare for visitors is still the name, not the heading above it", () => {
  const view = (who, door) => forum({ door, post: (p) => nested(p).replace('<div class="who">', `<div class="top"><h1>${TITLES[Math.floor((p.id - 501) / 3)]} (Tins)</h1></div><div class="who">`).replace(/<a href="\/member[^>]*>([^<]*)<\/a>/, `by ${who} <i>(${p.id * 7} days ago)</i>`) });
  const visitor = view("<b>$1</b>", LOGIN);
  const pages = [...visitor, ...visitor, ...view("$&", '<a href="/enter.php?do=logout">Log out</a>')];
  const site = learned(pages);
  for (const page of [pages[4], pages[22]]) assert.deepEqual(read(page, site).posts.map(({ author }) => author.name), ["Mossby", "Old Gable", "Pim"]);
});

test("a signature and the line about an edit are set apart from the text", () => {
  const pages = forum({ post: (p) => nested(p).replace(/<\/div><\/div>$/, `${p.id === 502 ? `<p>Last edited by ${NAMES[p.who]} on 9 March 2009, 18:00</p>` : ""}${p.who === 0 ? '<div class="signature">Tilda was here</div>' : ""}</div></div>`) });
  const site = learned(pages);
  const [first, second] = read(pages[3], site).posts;
  assert.equal(first.drop.map((el) => el.text).join(), "Tilda was here");
  assert.equal(second.edited.text, "9 March 2009, 18:00");
});

test("who was signed in: a way out says yes, a way in says no, neither is unsure", () => {
  const one = (door) => { const pages = forum({ post: nested, door }); const { signedIn, signedInUnsure } = read(pages[3], learned(pages)); return [signedIn, signedInUnsure ?? false]; };
  assert.deepEqual(one(LOGIN), [false, false]);
  assert.deepEqual(one('<a href="/enter.php?do=logout&k=1">Uitgang</a>'), [true, false]);
  assert.deepEqual(one('<a href="/x.php?a=9">Abmelden</a>'), [true, false]);
  assert.deepEqual(one(""), [false, true]);
});

test("a page with nothing sure on it is other, and a shut topic is closed", () => {
  const pages = forum({ post: nested });
  const shut = { url: "http://forum.example.test/talk.php?topic=99", html: `<html><body>${LOGIN}<p>You must sign in to read this.</p></body></html>` };
  const help = { url: "http://forum.example.test/help.html", html: `<html><body>${LOGIN}<h1>Help</h1><p>Written on 3 March 2009 by nobody at all.</p></body></html>` };
  const profile = { url: "http://forum.example.test/member.php?u=11", html: `<html><body>${LOGIN}${nested({ id: 501, who: 0, date: "3 March 2009, 10:20", text: text(0) })}${nested({ id: 505, who: 0, date: "4 March 2009, 10:20", text: text(4) })}</body></html>` };
  const site = learned([...pages, shut, help, profile]);
  assert.deepEqual(read(shut, site).closed, { what: "topic", id: "99" });
  assert.equal(read(help, site).kind, "other");
  assert.equal(read(profile, site).kind, "other");
  assert.equal(read({ url: "", html: "" }).kind, "other");
});

test("search results with posts of several topics are no topic", () => {
  const pages = forum({ post: nested });
  const mixed = { url: "http://forum.example.test/find.php?words=kettle", html: `<html><body>${LOGIN}${[501, 505, 509].map((n, i) => nested({ id: n, who: i, date: `${i + 3} March 2009, 10:20`, text: text(n - 501) })).join("")}</body></html>` };
  assert.equal(read(mixed, learned([...pages, mixed])).kind, "other");
});

test("one page alone is read too, and detect never beats a real reader", () => {
  const pages = forum({ post: nested });
  const facts = read(pages[3]);
  assert.equal(facts.topic.id, "40");
  assert.deepEqual(facts.posts.map((post) => post.id), ["501", "502", "503"]);
  assert.equal(id, "generic");
  assert.equal(detect(pages[3]), 0.3);
  for (const page of [...pages, { url: "", html: "<p>hi</p>" }]) assert.ok(detect(page) <= 0.3);
  assert.equal(detect({ url: "", html: "<p>hi</p>" }), 0);
});

test("addresses: the numbers and what stands around them", () => {
  const slots = (href) => readAddress(href, "http://a.example.test/x/")?.slots.map(({ value }) => value);
  assert.deepEqual(slots("viewtopic.php?t=51&start=20&sid=0123456789abcdef0123"), ["20", "51"]);
  assert.deepEqual(slots("/topic/51-top-10-cats/"), ["51"]);
  assert.deepEqual(slots("read.php?21,301,page=2"), ["21", "301", "2"]);
  assert.deepEqual(slots("index.php?action=info&user=14"), ["14"]);
  assert.equal(readAddress("mailto:pim@example.test", "http://a.example.test/"), null);
  assert.equal(readAddress("http://b.example.test/1", "http://a.example.test/").local, false);
  assert.equal(readAddress("http://www.a.example.test/1", "http://a.example.test/").local, true);
});

test("dates: found as they stand, whatever the order", () => {
  for (const date of ["3 March 2009, 10:20", "2009-03-04 11:12:13", "03/04/2009 11:12 AM", "04.03.2009, 11:12", "Mar 4th, 2009 11:12 pm", "03-23-07 02:27 PM"]) assert.equal(findDate(`Posted: ${date} by`)?.text, date);
  assert.equal(findDate("call 555 1234 or see part 3 of 12"), null);
});

test("hostile pages end quickly", () => {
  const started = performance.now();
  read({ url: "http://a.example.test/?t=1", html: "<div id=p1>".repeat(3000) + "1 March 2009 ".repeat(3000) });
  read({ url: "http://a.example.test/?t=1", html: Array.from({ length: 4000 }, (_, i) => `<a id=p${i} href="?p=${i}">x${i} 1.1.2009</a>`).join("") });
  assert.ok(performance.now() - started < 20000);
});

test("addresses like phpBB's don't make it phpBB", async () => {
  const pages = forum({ post: nested, boardAt: (b) => `/viewforum.php?f=${b}`, topicAt: (t) => `/viewtopic.php?id=${t}` });
  assert.ok(pages.some((page) => phpbb.detect(page) >= 0.5), "one page alone looks like it");
  const sum = coverage(await surveyPages(async function* () { yield* pages.map((page) => ({ ...page, at: 1_300_000_000, status: 200 })); }));
  assert.deepEqual([sum.engine, sum.posts, sum.topics], ["generic", 18, 6]);
});
