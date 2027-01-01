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

// Flarum reader (public/js/import-readers/flarum.js, flarum-markup.js) on made-up
// dumps in tests/fixtures/import-flarum/: a Flarum 1.8 mysqldump with no
// prefix, and a Flarum 2 phpMyAdmin export with a "flarum_" prefix. Every
// post row comes out as exactly one ImportPost or one MissingItem of kind
// 'post', and a discussion's start comes before its replies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canSignIn, EARLIER, insertRows, LATER, NOW } from "./helpers/old-forum.js";
import { bcrypt, signsIn } from "./helpers/old-hashes.js";
import { readFlarum } from "../public/js/import-readers/flarum.js";
import { convertFlarumText, flarumTime } from "../public/js/import-readers/flarum-markup.js";
import { rows } from "../public/js/import-readers/sql-dump.js";

const fixture = (name) => readFileSync(new URL(`./fixtures/import-flarum/${name}`, import.meta.url), "utf8");
const V1 = fixture("flarum1-mysqldump.sql");
const V2 = fixture("flarum2-phpmyadmin.sql");

function source(text, size = 97) {
  return async function* () {
    for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
  };
}

async function run(text, options = {}, size) {
  const batches = [];
  for await (const b of readFlarum(source(text, size), options)) batches.push(b);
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

test("Flarum fixtures list their tables alphabetically (posts before users)", () => {
  for (const text of [V1, V2]) {
    const tables = [...text.matchAll(/CREATE TABLE `([^`]+)`/g)].map((m) => m[1] ?? "");
    assert.deepEqual(tables, [...tables].sort());
  }
});

// ------------------------------------------------------------------ Flarum 1.x

test("Flarum 1.x: every post accounted for, in order", async () => {
  const r = await run(V1, { oldSiteUrl: "https://flarum.example" });
  assertAccounted(r, await postRowCount(V1, "posts"));
  assertOrdered(r);
  assert.deepEqual(r.posts.map((p) => p.sourceId), ["1", "2", "4", "9", "11", "13"]);
  const missingPosts = Object.fromEntries(r.missing.filter((m) => m.kind === "post").map((m) => [m.sourceId, [m.reason, m.detail]]));
  assert.deepEqual(missingPosts, {
    3: ["system_message", "discussionRenamed"],
    5: ["unsupported", "hidden on old forum"],
    6: ["private_place", "restricted tag"],
    7: ["unsupported", "topic hidden on old forum"],
    8: ["unsupported", "topic hidden on old forum"],
    10: ["private_place", "private discussion"],
    12: ["unsupported", "hidden on old forum"],
    14: ["empty_message", undefined],
  });
});

test("Flarum 1.x: s9e markdown, titles, pinned, edits, old paths", async () => {
  const r = await run(V1);
  const first = byId(r, "1");
  assert.equal(first.body, "**Hello Flarum**\n\n**Welcome** to [the site](https://example.org)\n\n- one\n- two");
  assert.equal(first.pinned, true);
  assert.equal(first.createdAt, Date.UTC(2024, 0, 1, 10) / 1000);
  assert.equal(first.editedAt, Date.UTC(2024, 0, 1, 11) / 1000);
  assert.deepEqual(first.oldPaths, ["/d/1-hello-flarum", "/d/1", "/d/1/1"]);
  assert.equal(byId(r, "2").body, "@The Admin thanks *a lot* `code`");
  assert.deepEqual(byId(r, "2").oldPaths, ["/d/1/2"]);
  assert.equal(byId(r, "4").body, "**Release notes**\n\n## Version 2\n\nSee @bob https://img.example.org/p.png\n\n> quoted & kept");
  assert.equal(byId(r, "13").body, "**Mixed tags**\n\n```js\nif (a < b) go();\n```");
  assert.deepEqual(byId(r, "13").oldPaths, ["/d/8", "/d/8/1"], "no slug, no slug path");
  assert.ok(r.missing.some((m) => m.kind === "image" && m.reason === "unsupported" && m.detail === "https://img.example.org/p.png"));
});

test("Flarum 1.x: post mentions become replies, other discussions do not", async () => {
  const r = await run(V1);
  assert.equal(byId(r, "2").replyToId, "1");
  assert.equal(byId(r, "2").topicId, "1");
  assert.equal(byId(r, "11").replyToId, "2");
  assert.equal(byId(r, "11").body, "@bob old style @zed #General");
});

test("Flarum 1.x: tags to places, restricted tags and private discussions left out", async () => {
  const r = await run(V1);
  assert.deepEqual(r.places, [
    { sourceId: "tag:1", name: "General", kind: "forum", slugs: ["general"] },
    { sourceId: "tag:2", name: "Help", kind: "forum", category: "General", slugs: ["help"] },
    { sourceId: "tag:4", name: "Announcements", kind: "announcements", slugs: ["announcements"] },
    { sourceId: "tag:5", name: "Misc", kind: "forum", slugs: ["misc"] },
    { sourceId: "untagged", name: "General", kind: "forum" },
  ]);
  assert.equal(byId(r, "1").placeId, "tag:2", "the child tag wins");
  assert.equal(byId(r, "9").placeId, "untagged");
  assert.equal(byId(r, "13").placeId, "tag:5");
  assert.deepEqual(r.missing.filter((m) => m.kind === "place"), [
    { kind: "place", reason: "private_place", sourceId: "tag:3", place: "Staff", detail: "restricted tag" },
  ]);
  assert.ok(!JSON.stringify(r.posts).includes("staff stuff"));
  assert.ok(!JSON.stringify(r.posts).includes("just us"));
});

test("Flarum 1.x: members, nicknames, deleted users, password hashes", async () => {
  const r = await run(V1);
  const m = Object.fromEntries(r.members.map((x) => [x.sourceId, x]));
  assert.equal(m["1"]?.displayName, "The Admin");
  assert.equal(m["1"]?.sourceUsername, "admin");
  assert.equal(m["1"]?.joinedAt, Date.UTC(2023, 0, 1) / 1000);
  assert.deepEqual(m["1"]?.passwordHash, { scheme: "bcrypt", hash: "$2y$10$fake-test-hash-admina" });
  assert.equal(m["3"]?.displayName, "carol", "empty nickname falls back to username");
  assert.equal(m["3"]?.passwordHash, undefined);
  assert.equal(byId(r, "9").authorId, "deleted");
  assert.equal(m.deleted?.displayName, "former member");
  assert.equal(new Set(r.members.map((x) => x.sourceId)).size, r.members.length);
});

test("Flarum: members sign in with their old password", async () => {
  const r = await run(V1.replace("$2y$10$fake-test-hash-admina", () => bcrypt("pöny")));
  const admin = r.members.find((m) => m.sourceId === "1");
  assert.equal(admin.sourceUsername, "admin", "the name they signed in with, not the nickname");
  assert.equal(await signsIn(admin, "pöny"), true);
  assert.equal(await signsIn(admin, "pony"), false);
});

test("Flarum 1.x: fof/upload files and fof/polls", async () => {
  const r = await run(V1);
  assert.deepEqual(byId(r, "4").images, [
    { sourceId: "1", url: "https://cdn.example.org/files/a.png", filename: "a.png", size: 1234, contentType: "image/png" },
  ]);
  assert.ok(r.missing.some((m) => m.kind === "file" && m.reason === "file_not_image" && m.detail === "b.pdf"));
  assert.ok(!JSON.stringify(r).includes("never.png"), "unattached uploads are ignored");
  assert.deepEqual(r.missing.filter((m) => m.reason === "poll"), [{ kind: "other", reason: "poll", sourceId: "4", detail: "Ship it?" }]);
});

test("Flarum: small batches and chunks keep every invariant", async () => {
  for (const [text, table] of [[V1, "posts"], [V2, "flarum_posts"]]) {
    const r = await run(text, { batchSize: 1, oldSiteUrl: "https://two.example" }, 13);
    assertAccounted(r, await postRowCount(text, table));
    assertOrdered(r);
  }
});

// ------------------------------------------------------------------ Flarum 2.x

test("Flarum 2: prefix found, every post accounted for, reply listed first waits", async () => {
  const r = await run(V2, { oldSiteUrl: "https://two.example/" });
  assertAccounted(r, await postRowCount(V2, "flarum_posts"));
  assertOrdered(r);
  assert.deepEqual(r.posts.map((p) => p.sourceId), ["1", "2"]);
  assert.deepEqual(r.missing.filter((m) => m.kind === "post").map((m) => [m.sourceId, m.reason, m.detail]), [["3", "system_message", "discussionStickied"]]);
  assert.equal(byId(r, "1").body, "**Two point oh**\n\nFirst in **two**\n\nhttps://elsewhere.example/z.png");
  assert.equal(byId(r, "2").body, "@ann nice ~~old~~ ||secret||");
  assert.equal(byId(r, "2").replyToId, "1");
  assert.deepEqual(byId(r, "1").oldPaths, ["/d/1-two-point-oh", "/d/1", "/d/1/1"]);
  assert.deepEqual(r.places, [{ sourceId: "tag:1", name: "Lounge", kind: "forum", slugs: ["lounge"] }]);
  assert.equal(r.members.find((x) => x.sourceId === "1")?.displayName, "ann", "no nicknames column");
  assert.equal(r.members.find((x) => x.sourceId === "2")?.passwordHash?.scheme, "bcrypt");
});

test("Flarum 2: link-table uploads with relative urls, polls by post id", async () => {
  const r = await run(V2, { oldSiteUrl: "https://two.example/" });
  assert.deepEqual(byId(r, "2").images, [
    { sourceId: "1", url: "https://two.example/assets/files/2026-01-01/c.jpg", filename: "c.jpg", size: 4321, contentType: "image/jpeg" },
  ]);
  assert.ok(r.missing.some((m) => m.kind === "image" && m.sourceId === "1" && m.detail === "https://elsewhere.example/z.png"));
  assert.deepEqual(r.missing.filter((m) => m.reason === "poll"), [{ kind: "other", reason: "poll", sourceId: "1", detail: "Best version?" }]);
  const without = await run(V2);
  assert.deepEqual(byId(without, "2").images, []);
  assert.ok(without.missing.some((m) => m.reason === "image_fetch_failed" && m.sourceId === "2"));
});

test("Flarum: explicit prefix must fit; other dumps fail clearly", async () => {
  const r = await run(V2, { prefix: "flarum_" });
  assert.equal(r.posts.length, 2);
  await assert.rejects(run(V1, { prefix: "flarum_" }), /flarum_posts/);
  await assert.rejects(run("CREATE TABLE `x` (`a` int);"), /Flarum tables/);
});

test("Flarum markup and time units", () => {
  assert.equal(convertFlarumText("<r><H1><s># </s>Big</H1></r>").text, "# Big");
  assert.equal(convertFlarumText('<r><POSTMENTION id="7" number="2">@carl#7</POSTMENTION> hi</r>', { discussionId: "3" }).replyToId, "7");
  assert.equal(convertFlarumText('<r><POSTMENTION id="7" number="2">@carl#7</POSTMENTION> hi</r>').text, "@carl hi");
  assert.equal(convertFlarumText('<r><USERMENTION id="2">@"Dee Dee"#2</USERMENTION></r>').text, "@Dee Dee");
  assert.equal(convertFlarumText("just text").text, "just text");
  assert.equal(flarumTime("2024-01-01 00:00:00"), Date.UTC(2024, 0, 1) / 1000);
  assert.equal(flarumTime(""), undefined);
  assert.equal(flarumTime("0000-00-00 00:00:00"), undefined);
});

test("Flarum: posts keep their number and members their address", async () => {
  const r = await run(V1);
  assert.deepEqual(["1", "2"].map((id) => byId(r, id).position), [1, 2]);
  assert.equal(r.members.find((m) => m.sourceId === "1").handle, r.members.find((m) => m.sourceId === "1").sourceUsername);
});

test("Flarum: suspended members and unconfirmed ones don't sign in with their old password", async () => {
  const time = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 19).replace("T", " ");
  const people = [["ann"], ["suspended", LATER], ["suspension ran out", EARLIER], ["waiting", null, 0]].map(([username, until = null, is_email_confirmed = 1], i) => ({
    id: 50 + i, username, email: "x@example.invalid", is_email_confirmed, password: bcrypt("pony"), joined_at: "2023-01-01 00:00:00", suspended_until: until && time(until),
  }));
  const posts = people.map(({ id }) => ({ id, discussion_id: 1, number: id, created_at: "2024-01-09 10:00:00", user_id: id, type: "comment", content: "<t>hi</t>", hidden_at: null, is_private: 0, is_approved: 1 }));
  const mine = (r) => canSignIn(r).filter((name) => people.some((p) => p.username === name));
  const r = await run(V1 + insertRows("posts", posts) + insertRows("users", people), { now: NOW * 1000 });
  assert.deepEqual(mine(r), ["ann", "suspension ran out"]);
  assert.ok(people.every(({ id, username }) => byId(r, String(id)) && r.members.some((m) => m.displayName === username)));
  const bare = people.map(({ id, username, password }) => ({ id, username, password }));
  assert.equal(mine(await run(V1 + insertRows("posts", posts) + insertRows("users", bare))).length, people.length, "no such columns, nobody shut out");
});
