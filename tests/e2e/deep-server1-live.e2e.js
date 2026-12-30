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

// The live connection's own words: what a hello has in it, who hears which
// reply, who sees whom on the list, and what a chatty page gets.
/* global location */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser } from "./browser.js";
import { asks, now, putPosts } from "./deep-read-kit.js";
import { firstAnswer, together } from "./deep-server1-kit.js";
import { eventually, replyAs, unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

// A second line next to the page's own one; answers its hello.
const openLine = (person, watch = 0) => person.page.evaluate((post) => new Promise((resolve, reject) => {
  const line = new WebSocket(location.origin.replace("http", "ws") + "/api/live");
  globalThis.testLine = line;
  globalThis.testNews = [];
  line.onerror = () => { reject(new Error("no live line")); };
  line.onclose = ({ code }) => { globalThis.testNews.push({ t: "closed", code }); };
  line.onmessage = ({ data }) => {
    const news = JSON.parse(data);
    globalThis.testNews.push(news);
    if (news.t !== "hello") return;
    if (post) line.send(JSON.stringify({ watch: post }));
    resolve(news);
  };
}), watch);
const newsOf = (person, kind) => person.page.evaluate((wanted) => globalThis.testNews.filter(({ t }) => t === wanted), kind);
// Waits for a piece of news and answers it.
async function hears(person, kind, isIt, what) {
  let news;
  await eventually(`${person.name} hears ${what}`, async () => (news = (await newsOf(person, kind)).find(isIt)));
  return news;
}
const heard = (person, id) => hears(person, "reply", (news) => news.id === id, `of reply ${id}`);

const onThePage = (prefixes, label, body) => together(prefixes, label, async (...people) => {
  for (const { person } of people) await person.goto("/about");
  await body(...people);
});

test("a hello has your unread count and yourself on the list, unless you hide; only a live line may use the address", () => onThePage(["shello", "sunseen"], "deep-server1-hello", async (me, hiding) => {
  const plain = await firstAnswer(`${BASE_URL}/api/live`);
  assert.equal(plain.status, 426, "an ordinary request is told to upgrade");
  await changeRows(["DELETE FROM presence WHERE user_id = ?", me.id]);
  const hello = await openLine(me.person);
  assert.equal(typeof hello.unread, "number", JSON.stringify(hello).slice(0, 300));
  assert.ok(hello.online.some(({ id, username, role }) => id === me.id && username === me.username && role === "member"), "you're on your own list");
  const [{ rows: [here] }] = await changeRows(["SELECT last_seen FROM presence WHERE user_id = ?", me.id]);
  assert.ok(Number(here?.last_seen) > now() - 60, "being connected is being here");
  await asks(hiding.person, "POST", "/api/presence", { invisible: true });
  assert.ok(!(await openLine(hiding.person)).online.some(({ id }) => id === hiding.id), "who hides isn't on the list, not even on their own");
}));

test("who watches a post hears of answers to its answers, how many are watching, and nothing about a hidden one", () => onThePage(["swatch", "swatch2"], "deep-server1-watching", async (me, other) => {
  const [post] = await putPosts([{ by: me.id, body: unique("watched") }]);
  const [first] = await putPosts([{ by: me.id, body: "an answer", under: post }]);
  await openLine(me.person, post);
  await openLine(other.person, post);
  // Each line has said what it watches before it hears its own first news.
  const second = await replyAs(other.person, post, "a first one to hear");
  for (const { person } of [me, other]) await heard(person, second);
  const [hidden] = await putPosts([{ by: other.id, body: "nobody reads this", under: post, hidden: true }]);
  const deep = await replyAs(other.person, first, "an answer to the answer");
  const news = await heard(me.person, deep);
  assert.deepEqual([news.parent, news.root], [first, post]);
  assert.ok(news.n >= 2, `two people are watching, it says ${news.n}`);
  assert.deepEqual((await newsOf(me.person, "reply")).filter(({ id }) => id === hidden), [], "a hidden reply is no news");
}));

test("somebody you're apart from never comes onto your list, others do", () => onThePage(["sapart", "sblocked", "sfriend"], "deep-server1-apart", async (me, blocked, friend) => {
  for (const { person } of [blocked, friend]) await asks(person, "POST", "/api/presence", { invisible: true });
  await asks(me.person, "POST", `/api/users/${blocked.id}/block`);
  const hello = await openLine(me.person);
  assert.ok(!hello.online.some(({ id }) => id === blocked.id));
  await asks(blocked.person, "POST", "/api/presence", { invisible: false });
  await asks(friend.person, "POST", "/api/presence", { invisible: false });
  await hears(me.person, "roster", ({ online }) => online.some(({ id }) => id === friend.id), "that the friend came");
  const seen = (await newsOf(me.person, "roster")).filter(({ online }) => online.some(({ id }) => id === blocked.id));
  assert.equal(seen.length, 0, "the one you blocked was on a list");
}));

test("a page that never stops talking is cut off", () => onThePage(["schatty"], "deep-server1-chatty", async (me) => {
  await openLine(me.person);
  // More than twice a minute's worth: a new minute halfway changes nothing.
  await me.person.page.evaluate(() => { for (let i = 0; i < 130; i += 1) globalThis.testLine.send('{"watch":0}'); });
  const closed = await hears(me.person, "closed", () => true, "that the line is closed");
  assert.equal(closed.code, 1008);
}));
