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

// MyBB 1.8 reader (public/js/import-readers/mybb.js) on a made-up phpMyAdmin dump
// in tests/fixtures/import-mybb/. Same invariants as the phpBB/XenForo
// readers: every post row comes out as exactly one ImportPost or one
// MissingItem of kind 'post', and a topic's start comes before its replies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canSignIn, dumpTable, EARLIER, insertRows, LATER, NOW } from "./helpers/old-forum.js";
import { bcrypt, hex, signsIn } from "./helpers/old-hashes.js";
import { convertMybbText, mybbPasswordHash, readMybb } from "../public/js/import-readers/mybb.js";
import { rows } from "../public/js/import-readers/sql-dump.js";

const FIXTURE = readFileSync(new URL("./fixtures/import-mybb/mybb18-phpmyadmin.sql", import.meta.url), "utf8");

function source(text, size = 97) {
  return async function* () {
    for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
  };
}

async function run(text, options = {}, size) {
  const batches = [];
  for await (const b of readMybb(source(text, size), options)) batches.push(b);
  return {
    batches,
    posts: batches.flatMap((b) => b.posts),
    missing: batches.flatMap((b) => b.missing),
    members: batches.flatMap((b) => b.members),
    places: batches.flatMap((b) => b.places),
  };
}

async function postRowCount(text, table) {
  let n = 0;
  for await (const r of rows(source(text)(), new Set([table]))) n += r.table === table ? 1 : 0;
  return n;
}

function assertAccounted(r, rowCount) {
  const ids = [...r.posts.map((p) => p.sourceId), ...r.missing.filter((m) => m.kind === "post").map((m) => m.sourceId)];
  assert.equal(ids.length, rowCount, "imported + missing posts = rows in the dump");
  assert.equal(new Set(ids).size, ids.length, "no post counted twice");
}

function assertOrdered(r) {
  // Topic starts keep the old topic id, or old topic links can't redirect.
  assert.ok(r.posts.every((p) => (p.topicId === null) === (typeof p.sourceTopicId === "string" && p.sourceTopicId !== "")));
  const started = new Set();
  const members = new Set();
  const places = new Set();
  for (const b of r.batches) {
    b.members.forEach((m) => members.add(m.sourceId));
    b.places.forEach((p) => places.add(p.sourceId));
    for (const p of b.posts) {
      if (p.topicId === null) started.add(p.sourceId);
      else assert.ok(started.has(p.topicId), `reply ${p.sourceId} before its topic ${p.topicId}`);
      assert.ok(members.has(p.authorId), `author ${p.authorId} of ${p.sourceId} not sent first`);
      assert.ok(places.has(p.placeId), `place ${p.placeId} of ${p.sourceId} not sent first`);
    }
  }
}

const byId = (r, id) => {
  const p = r.posts.find((x) => x.sourceId === id);
  assert.ok(p, `post ${id}`);
  return p;
};

test("MyBB fixture lists its tables alphabetically (posts before threads and users)", () => {
  const tables = [...FIXTURE.matchAll(/CREATE TABLE `([^`]+)`/g)].map((m) => m[1] ?? "");
  assert.deepEqual(tables, [...tables].sort());
  assert.ok(tables.indexOf("mybb_posts") < tables.indexOf("mybb_threads"));
});

test("MyBB 1.8: every post accounted for, in order", async () => {
  const r = await run(FIXTURE, { oldSiteUrl: "https://old.example/" });
  assertAccounted(r, await postRowCount(FIXTURE, "mybb_posts"));
  assertOrdered(r);
  assert.deepEqual(r.posts.map((p) => p.sourceId), ["1", "2", "3", "4", "9"]);
  const missingPosts = Object.fromEntries(r.missing.filter((m) => m.kind === "post").map((m) => [m.sourceId, [m.reason, m.detail]]));
  assert.deepEqual(missingPosts, {
    5: ["empty_message", undefined],
    6: ["unsupported", "topic hidden on old forum"],
    7: ["unsupported", "hidden on old forum"],
    8: ["unsupported", "hidden on old forum"],
    10: ["unsupported", "topic missing from backup"],
  });
});

test("MyBB: MyCode, titles, pinned, edits, old paths", async () => {
  const r = await run(FIXTURE, { oldSiteUrl: "https://old.example" });
  const first = byId(r, "1");
  assert.equal(first.body, "**Hello world**\n\n**Welcome** to [the site](https://example.org)\n\n- one\n- two");
  assert.equal(first.pinned, true);
  assert.equal(first.editedAt, 1700000500);
  assert.deepEqual(first.oldPaths, ["/showthread.php?tid=1", "/thread-1.html", "/showthread.php?pid=1", "/post-1.html"]);
  assert.equal(byId(r, "2").body, "> **Admin** wrote:\n> Welcome\n\nthanks *a lot* https://img.example.org/x.png");
  assert.deepEqual(byId(r, "2").oldPaths, ["/showthread.php?pid=2", "/post-2.html"]);
  assert.equal(byId(r, "3").body, "> **Bob** wrote:\n> thanks\n\n~~me~~ too\nhttps://www.youtube.com/watch?v=abc123");
  assert.equal(byId(r, "4").body, "**Big news**\n\nBig day centred\n\n```\nx < y\n```");
  assert.equal(byId(r, "4").pinned, undefined);
  assert.ok(r.missing.some((m) => m.kind === "image" && m.reason === "unsupported" && m.sourceId === "2"));
  assert.ok(r.missing.some((m) => m.kind === "embed" && m.sourceId === "3" && m.detail === "https://www.youtube.com/watch?v=abc123"));
});

test("MyBB: a thread whose first post is hidden starts at its first visible reply", async () => {
  const r = await run(FIXTURE);
  const nine = byId(r, "9");
  assert.equal(nine.topicId, null);
  assert.equal(nine.body, "**Waiting room**\n\nreply survives");
  assert.deepEqual(nine.oldPaths?.slice(0, 2), ["/showthread.php?tid=5", "/thread-5.html"]);
});

test("MyBB: replies map from replyto, or the quoted pid", async () => {
  const r = await run(FIXTURE);
  assert.equal(byId(r, "2").replyToId, undefined, "answering the first post is just a reply");
  assert.equal(byId(r, "2").topicId, "1");
  assert.equal(byId(r, "3").replyToId, "2", "replyto points at the first post, the [quote pid] says 2");
  assert.equal(byId(r, "1").replyToId, undefined);
});

test("MyBB: members, banned members, guests, password hashes, places", async () => {
  const r = await run(FIXTURE);
  const m = Object.fromEntries(r.members.map((x) => [x.sourceId, x]));
  assert.deepEqual(m["1"]?.passwordHash, { scheme: "mybb-md5", hash: "0123456789abcdef0123456789abcdef", salt: "Ab3dEf7h" });
  assert.equal(m["1"]?.joinedAt, 1600000000);
  assert.deepEqual(m["2"]?.passwordHash, { scheme: "bcrypt", hash: "$2y$10$fake-test-hash-abcdef" });
  assert.equal(m["3"]?.displayName, "Banned Bert", "banned members still come");
  assert.equal(byId(r, "4").authorId, "3");
  assert.equal(m["guest:Drive-by"]?.passwordHash, undefined);
  assert.equal(byId(r, "3").authorId, "guest:Drive-by");
  assert.equal(m["4"], undefined, "members who never posted are not sent");
  assert.equal(new Set(r.members.map((x) => x.sourceId)).size, r.members.length);
  assert.deepEqual(r.places, [
    { sourceId: "2", name: "Chit Chat", kind: "forum", category: "General & Stuff" },
    { sourceId: "3", name: "News", kind: "announcements", category: "General & Stuff" },
  ]);
});

test("MyBB: attachments, hidden attachments, polls", async () => {
  const withUrl = await run(FIXTURE, { oldSiteUrl: "https://old.example/forum/" });
  assert.deepEqual(byId(withUrl, "4").images, [
    { sourceId: "1", url: "https://old.example/forum/attachment.php?aid=1", filename: "chart.png", size: 2048, contentType: "image/png" },
  ]);
  assert.ok(withUrl.missing.some((m) => m.kind === "file" && m.reason === "file_not_image" && m.detail === "data.zip"));
  assert.ok(withUrl.missing.some((m) => m.kind === "file" && m.sourceId === "2" && m.detail === "secret.jpg (hidden on old forum)"));
  assert.ok(!JSON.stringify(withUrl).includes("never-posted"), "orphan attachments are ignored");
  assert.deepEqual(withUrl.missing.filter((m) => m.reason === "poll"), [
    { kind: "other", reason: "poll", sourceId: "4", place: "News", detail: "Do you like it?" },
  ]);
  const without = await run(FIXTURE);
  assert.deepEqual(byId(without, "4").images, []);
  assert.deepEqual(without.missing.filter((m) => m.reason === "image_fetch_failed").map((m) => [m.sourceId, m.detail]), [["4", "old site address not given"]]);
});

test("MyBB: small batches and chunks keep every invariant", async () => {
  const r = await run(FIXTURE, { batchSize: 1 }, 13);
  assert.ok(r.batches.length >= 4);
  assertAccounted(r, await postRowCount(FIXTURE, "mybb_posts"));
  assertOrdered(r);
});

test("MyBB: prefix found, wrong prefix fails clearly", async () => {
  const renamed = FIXTURE.replaceAll("`mybb_", "`board_");
  const r = await run(renamed);
  assert.equal(r.posts.length, 5);
  await assert.rejects(run(FIXTURE, { prefix: "nope_" }), /nope_posts/);
  await assert.rejects(run("CREATE TABLE `x` (`a` int);"), /MyBB tables/);
});

test("MyBB text and hash units", () => {
  assert.equal(convertMybbText("[b]a[/b]\r\n[i]b[/i]").text, "**a**\n*b*");
  assert.equal(convertMybbText("[video=dailymotion]x7abc[/video]").embeds[0], "dailymotion:x7abc");
  assert.equal(convertMybbText("[quote='Ann' pid='12' dateline='1']hi[/quote] yo").quotedPid, "12");
  assert.equal(convertMybbText("[spoiler]boo[/spoiler]").text, "||boo||");
  assert.equal(mybbPasswordHash({ password: "" }), undefined);
  assert.equal(mybbPasswordHash({ password: "abc", salt: "s", password_algorithm: "bcrypt" }), undefined, "no hash anybody can check");
});

test("MyBB: members sign in with their old password", async () => {
  const text = FIXTURE.replace("0123456789abcdef0123456789abcdef", hex("md5", hex("md5", "Ab3dEf7h") + hex("md5", "pony")))
    .replace("$2y$10$fake-test-hash-abcdef", () => bcrypt("pony"));
  const { members } = await run(text);
  for (const [id, name] of [["1", "Admin"], ["2", "Bob"]]) {
    const member = members.find((m) => m.sourceId === id);
    assert.equal(member.sourceUsername, name);
    assert.equal(await signsIn(member, "pony"), true);
    assert.equal(await signsIn(member, "Pony"), false);
  }
});

test("MyBB: the empty post keeps its place, and pages their length", async () => {
  const settings = "\nCREATE TABLE `mybb_settings` (`name` varchar(120), `value` text);\nINSERT INTO `mybb_settings` VALUES ('postsperpage','15');\n";
  const r = await run(FIXTURE + settings);
  assert.deepEqual(r.batches.flatMap((b) => b.holes ?? []).map((h) => [h.topic, h.sourceId]), [["2", "5"]]);
  assert.equal(r.batches.find((b) => b.perPage)?.perPage, 15);
});

test("MyBB: banned members don't sign in with their old password, waiting ones do as they did", async () => {
  const people = [
    ["ann", 2], ["waiting", 5], ["parent has to agree", 5, 1], ["banned", 7], ["banned for now", 7], ["ban ran out", 7], ["ran out, but banned before", 7], ["banned group", 7], ["second group", 2, 0, "4,7"],
    ["let back in by hand", 2],
  ].map(([username, usergroup, coppauser = 0, additionalgroups = ""], i) => ({
    uid: 50 + i, username, password: "0123456789abcdef0123456789abcdef", salt: "abc", usergroup, additionalgroups, coppauser, regdate: 1,
  }));
  const id = (name) => people.find((p) => p.username === name).uid;
  const posts = people.map(({ uid, username }) => ({ pid: uid, tid: 1, replyto: 0, fid: 2, uid, username, dateline: 1, message: "hi", visible: 1 }));
  const groups = dumpTable("mybb_usergroups", [[1, 0], [2, 0], [5, 0], [7, 1]].map(([gid, isbannedgroup]) => ({ gid, canview: 1, canviewthreads: 1, isbannedgroup })));
  const ban = (name, lifted, oldgroup = 2) => ({ uid: id(name), gid: 7, oldgroup, oldadditionalgroups: "", lifted });
  const bans = dumpTable("mybb_banned", [ban("banned", 0), ban("banned for now", LATER), ban("ban ran out", EARLIER), ban("ran out, but banned before", EARLIER, 7), ban("let back in by hand", 0)]);
  const forum = FIXTURE + insertRows("mybb_users", people) + insertRows("mybb_posts", posts);
  const mine = (r) => canSignIn(r).filter((name) => people.some((p) => p.username === name));
  const r = await run(forum + groups + bans, { now: NOW * 1000 });
  assert.deepEqual(mine(r), ["ann", "ban ran out", "let back in by hand", "waiting"]);
  assert.ok(people.every(({ uid, username }) => byId(r, String(uid)) && r.members.some((m) => m.displayName === username)));
  assert.equal(mine(await run(forum + bans, { now: NOW * 1000 })).includes("banned"), false, "no word on which groups are banned: the row counts");
  assert.deepEqual(mine(await run(forum)), people.map((p) => p.username).filter((name) => name !== "parent has to agree").sort(), "nothing about bans, nobody banned");
});
