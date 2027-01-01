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
// One ready-made page: what every guest gets, and nothing that is one guest's.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import worker from "../worker.js";
import { buildFurther, buildReady, buildWhole } from "../api/ready/build.js";
import { memberMention, mentionsOf, wordMention } from "../api/ready/mentions.js";
import { ANN, BLOCKED, BOB, forum } from "./helpers/forum.js";

const INDEX = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const ENGLISH = readFileSync(new URL("../public/locales/en.json", import.meta.url), "utf8");

async function readyForum() {
  const f = await forum();
  f.env.ASSETS = { fetch: async (request) => (new URL(request.url).pathname.startsWith("/locales/")
    ? new Response(ENGLISH, { headers: { "Content-Type": "application/json" } })
    : new Response(INDEX, { headers: { "Content-Type": "text/html; charset=utf-8" } })) };
  const later = [];
  const answer = (request) => worker.fetch(request, f.env, { waitUntil: (task) => later.push(task) });
  // How many questions each run asked the database.
  const asked = [];
  const { prepare } = f.env.FORUM_DB;
  f.env.FORUM_DB.prepare = function counted(...args) {
    asked[asked.length - 1] += 1;
    return prepare.apply(this, args);
  };
  const run = (make) => (what) => { asked.push(0); return make(what, f.env, answer, 1000); };
  return { ...f, asked, build: (address) => buildWhole(address, { page: run(buildReady), further: run(buildFurther) }), settle: () => Promise.all(later) };
}
const bootOf = (body) => JSON.parse(/id="boot-data">([\s\S]*?)<\/script>/.exec(body)[1]);

test("a thread's file has the shared answers, no session of anyone, no counts", async () => {
  const f = await readyForum();
  f.post(10, ANN, { body: "a title\nand <b>text</b> </script>" });
  f.post(11, BOB, { parent: 10 });
  f.run("INSERT INTO reactions (user_id, post_id, value, created_at) VALUES (?, 10, 'like', 1)", BOB);
  const before = f.run("SELECT total_changes() AS n")[0].n;
  const { files, mentions } = await f.build("/posts/10");
  assert.deepEqual(files.map(({ path }) => path), ["/posts/10.html"]);
  const { body } = files[0];
  assert.match(body, /<meta name="ready" content="1000"><meta name="ready-path" content="\/posts\/10"><\/head>/);
  assert.match(body, /class="first-screen"/);
  const boot = bootOf(body);
  assert.deepEqual(JSON.parse(boot["/api/session"].b), { user: null, csrfToken: null });
  assert.equal(boot["/api/presence"], undefined);
  assert.equal(JSON.parse(boot["/api/posts/10"].b).replies[0].id, 11);
  for (const { b } of Object.values(boot)) assert.doesNotMatch(b, /"(?:likeCount|viewCount|dislikeCount)"/);
  for (const wanted of [10, 11, memberMention(ANN), memberMention(BOB), wordMention("Ann"), wordMention("bob")]) assert.ok(mentions.includes(wanted), String(wanted));
  assert.ok(!mentions.includes(wordMention("Blo")) && !mentions.includes(BLOCKED * 1000));
  await f.settle();
  assert.equal(f.run("SELECT total_changes() AS n")[0].n, before, "making a page writes nothing");
});

test("older replies and replies to replies come along in one more file", async () => {
  const f = await readyForum();
  f.post(10, ANN);
  for (let id = 11; id < 90; id += 1) f.post(id, BOB, { parent: 10 });
  f.post(100, ANN, { parent: 12, body: "deep one" });
  const { files, mentions } = await f.build("/posts/10");
  assert.match(files[0].body, /<meta name="ready-more" content="\/ready\/more\/10.json">/);
  const more = JSON.parse(files[1].body);
  const ids = [...Object.values(bootOf(files[0].body)), ...Object.values(more)].flatMap(({ b }) => (JSON.parse(b).replies ?? []).map(({ id }) => id));
  assert.equal(new Set(ids).size, 80);
  assert.ok(more["/api/posts/12/replies"] && mentions.includes(100));
});

test("a very long thread is made in several runs, none with more questions than a free Worker may ask", async () => {
  const f = await readyForum();
  f.post(10, ANN);
  for (let id = 11; id <= 410; id += 1) f.post(id, BOB, { parent: 10 });
  for (let id = 11; id <= 410; id += 10) f.post(id + 1000, ANN, { parent: id });
  const { files, mentions } = await f.build("/posts/10");
  const ids = [bootOf(files[0].body), JSON.parse(files[1].body)].flatMap((answers) => Object.values(answers)).flatMap(({ b }) => (JSON.parse(b).replies ?? []).map(({ id }) => id));
  assert.equal(new Set(ids).size, 440);
  assert.ok(mentions.includes(11) && mentions.includes(1401));
  assert.ok(f.asked.length > 3);
  assert.ok(Math.max(...f.asked) <= 45, f.asked.join());
});

test("an answer that failed isn't taken for a page that doesn't exist", async () => {
  const f = await readyForum();
  f.post(10, ANN);
  f.env.FORUM_DB.prepare = () => { throw new Error("D1 is down"); };
  await assert.rejects(f.build("/posts/10"));
});

test("nothing is made for what a guest can't open", async () => {
  const f = await readyForum();
  f.post(10, ANN, { visibility: "hidden" });
  f.post(20, 5);
  f.post(30, ANN);
  f.post(31, BOB, { parent: 30 });
  for (const address of ["/posts/10", "/posts/20", "/posts/31", "/posts/999", "/users/ban", "/nope"]) assert.equal(await f.build(address), null, address);
  assert.ok(await f.build("/posts/30"));
  f.setting("setting.login_required", "true");
  for (const address of ["/posts/30", "/", "/feed.xml"]) assert.equal(await f.build(address), null, address);
});

test("home, boards, profiles, feeds and the sitemap have files", async () => {
  const f = await readyForum();
  f.post(10, ANN);
  for (const [address, path] of [["/", "/index.html"], ["/c/general", "/c/general.html"], ["/users/Ann", "/users/Ann.html"], ["/rules", "/rules.html"], ["/feed.xml", "/feed.xml"], ["/c/general/feed.xml", "/c/general/feed.xml"], ["/sitemap.xml", "/sitemap.xml"]]) {
    const made = await f.build(address);
    assert.equal(made?.files[0].path, path, address);
    if (address !== "/rules") assert.ok(made.mentions.includes(address.startsWith("/users") ? ANN : 10), address);
  }
});

test("fediverse servers find their version of a page through a link", async () => {
  const f = await readyForum();
  f.post(10, ANN);
  assert.doesNotMatch((await f.build("/posts/10")).files[0].body, /activity\+json/);
  f.env.SITE_ORIGIN = "https://forum.example";
  f.switchOn("fediverse");
  f.run("INSERT INTO fedi_member_prefs (user_id, opt_out, updated_at) VALUES (?, 0, 1)", ANN);
  const linkOf = async (address) => /<link rel="alternate" type="application\/activity\+json" href="([^"]+)">/.exec((await f.build(address)).files[0].body)?.[1];
  assert.equal(await linkOf("/posts/10"), "https://forum.example/ap/p/10");
  assert.equal(await linkOf("/c/general"), "https://forum.example/ap/c/general");
  assert.equal(await linkOf("/users/Ann"), `https://forum.example/ap/u/${ANN}`);
  assert.equal(await linkOf("/"), undefined);
  const theirs = await worker.fetch(new Request("https://forum.example/ap/p/10", { headers: { Accept: "application/activity+json" } }), f.env, { waitUntil() {} });
  assert.equal(theirs.status, 200);
  assert.equal((await theirs.json()).id, "https://forum.example/ap/p/10");
});

test("a number counts as a member's unless it clearly isn't one", () => {
  const data = {
    posts: [{ id: 3, body: "hi", replyCount: 4, repliesCount: 5, subReplyCount: 6, author: { id: 7, publicLevel: 8, postsCount: 9 } }, { id: 13, excerpt: "hi" }, { id: 14, snippet: "hi" }],
    board: { id: 15, slug: "help", label: "Help" },
    member: { id: 16, username: "Cy", body: "about me" }, somethingNew: 17, list: [18], 19: 1,
  };
  const mentions = mentionsOf(data, '<a href="/posts/20"></a><img src="/api/avatars/21">');
  for (const id of [7, 16, 17, 18, 19, 21]) assert.ok(mentions.includes(memberMention(id)), `member ${id}`);
  for (const id of [3, 4, 5, 6, 8, 9, 13, 14, 15, 20]) assert.ok(!mentions.includes(memberMention(id)), `no member ${id}`);
  for (const id of [3, 7, 13, 14, 16, 17, 18, 19, 20, 21]) assert.ok(mentions.includes(id), `any ${id}`);
});
