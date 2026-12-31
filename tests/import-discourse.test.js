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

// Discourse backup reader (public/js/import-readers/discourse.js) on a made-up
// backup built in the test: a .tar.gz with dump.sql.gz and two images, and
// the same dump as a bare .sql.gz. Checks private / PM / whisper / deleted
// handling, replies, topic order, images, and that every post row comes
// out exactly once (as a post or as a missing post).
import { test } from "node:test";
import assert from "node:assert/strict";
import { pbkdf2Sync } from "node:crypto";
import { gzipSync } from "node:zlib";
import { canSignIn, EARLIER, LATER, NOW } from "./helpers/old-forum.js";
import { signsIn } from "./helpers/old-hashes.js";
import { BACKUP_FILE_PREFIX, NO_UPLOADS_DETAIL, pgTime, readDiscourse } from "../public/js/import-readers/discourse.js";
import { base62FromSha1 } from "../public/js/import-readers/discourse-markup.js";
import { chunked, copyBlock, tarArchive } from "./fixtures/import-discourse/helpers.js";

const SHA_A = "1111111111111111111111111111111111111111";
const SHA_B = "00000000000000000000000000000000000000bb";
const SHA_C = "cccccccccccccccccccccccccccccccccccccccc";
const SHA_D = "dddddddddddddddddddddddddddddddddddddddd";
const PATH_A = `uploads/default/original/1X/${SHA_A}.png`;
const PATH_D = `uploads/${"a-long-multisite-name-".repeat(4)}/original/2X/${SHA_D}.gif`;
const T = (s) => `2024-03-0${s}`;

const POST_COLS = ["id", "user_id", "topic_id", "post_number", "raw", "cooked", "created_at", "updated_at",
  "reply_to_post_number", "deleted_at", "hidden", "post_type"];
const POSTS = [
  // Replies listed before their topic start, like a real table can be.
  [1001, 2, 100, 2, `nice!\n\n![pic|690x388](upload://${base62FromSha1(SHA_A)}.png)\n\n[quote="alice, post:1, topic:100"]\nhi all\n[/quote]`, T("2 10:00:00.5"), T("2 10:00:00.5"), 1, null, false, 1],
  [1000, 1, 100, 1, `first **post**\n![](upload://${base62FromSha1(SHA_B)}.jpg)\n[notes.pdf|attachment](upload://${base62FromSha1(SHA_C)}.pdf)\n![far](https://img.example/far.png)\n[poll]\n* a\n* b\n[/poll]`, T("1 09:00:00.123456"), T("1 12:00:00"), null, null, false, 1],
  [1002, 3, 100, 3, "whisper to staff", T("2 11:00:00"), T("2 11:00:00"), null, null, false, 4],
  [1003, 1, 100, 4, "closed", T("2 11:30:00"), T("2 11:30:00"), null, null, false, 3],
  [1004, 2, 100, 5, "deleted one", T("2 12:00:00"), T("2 12:00:00"), null, T("3 00:00:00"), false, 1],
  [1005, 3, 100, 6, "flagged", T("2 12:30:00"), T("2 12:30:00"), null, null, true, 1],
  [1006, 1, 100, 7, "   ", T("2 13:00:00"), T("2 13:00:00"), null, null, false, 1],
  [1007, 3, 100, 8, `tab\there\nline two \\ back é <img src="/${PATH_D}">`, T("2 14:00:00+00"), T("2 14:00:00+00"), 2, null, false, 1],
  [1010, 1, 101, 1, "a private message", T("1 01:00:00"), T("1 01:00:00"), null, null, false, 1],
  [1020, 1, 102, 1, "staff only", T("1 02:00:00"), T("1 02:00:00"), null, null, false, 1],
  [1030, 1, 103, 1, "in a deleted topic", T("1 03:00:00"), T("1 03:00:00"), null, null, false, 1],
  [1041, 2, 104, 2, "real news reply", T("1 05:00:00"), T("1 05:00:00"), null, null, false, 1],
  [1040, -1, 104, 1, "Welcome to the category (system)", T("1 04:00:00"), T("1 04:00:00"), null, null, false, 1],
  [1050, 1, 105, 1, "sub of staff", T("1 06:00:00"), T("1 06:00:00"), null, null, false, 1],
  [1060, null, 106, 1, "by a deleted user", T("1 07:00:00"), T("1 07:00:00"), null, null, false, 1],
  [1061, -2, 106, 2, "hi from the bot", T("1 08:00:00"), T("1 08:00:00"), null, null, false, 1],
  [1062, 1, 106, 3, "a word from the staff", T("1 09:00:00"), T("1 09:00:00"), null, null, false, 2],
  [1070, 1, 999, 1, "topic gone", T("1 08:00:00"), T("1 08:00:00"), null, null, false, 1],
];

function dumpSql(loginRequired = false) {
  const posts = POSTS.map(([id, user, topic, num, raw, created, updated, reply, deleted, hidden, type]) =>
    [id, user, topic, num, raw, `<p>${raw}</p>`, created, updated, reply, deleted, hidden, type]);
  return [
    "--\n-- PostgreSQL database dump\n--\n\nSET statement_timeout = 0;\n",
    "CREATE TABLE public.posts (\n    id integer NOT NULL\n);\n\n",
    copyBlock("posts", POST_COLS, posts),
    copyBlock("categories", ["id", "name", "slug", "parent_category_id", "read_restricted"], [
      [10, "General", "general", null, false],
      [11, "Announcements", "announcements", null, false],
      [12, "Staff", "staff", null, true],
      [13, "Staff notes", "staff-notes", 12, false],
      [14, "Help", "help", 10, false],
      [15, "Deep notes", "deep-notes", 13, false],
    ]),
    copyBlock("topics", ["id", "title", "slug", "category_id", "archetype", "visible", "deleted_at", "pinned_at", "closed", "archived"], [
      [100, "Hello world", "hello-world", 10, "regular", true, null, T("1 00:00:00"), true, false],
      [101, "Secret chat", "secret-chat", null, "private_message", true, null, null, false, false],
      [102, "Staff stuff", "staff-stuff", 12, "regular", true, null, null, false, false],
      [103, "Gone topic", "gone-topic", 10, "regular", true, T("3 00:00:00"), null, false, false],
      [104, "Big news", "big-news", 11, "regular", true, null, null, false, true],
      [105, "Notes", "notes", 13, "regular", true, null, null, false, false],
      [106, "Loose topic", "", null, "regular", true, null, null, false, false],
    ]),
    copyBlock("uploads", ["id", "user_id", "original_filename", "filesize", "url", "sha1", "extension"], [
      [1, 2, "cat.png", 1234, `/${PATH_A}`, SHA_A, "png"],
      [2, 1, "missing.jpg", 99, `/uploads/default/original/1X/${SHA_B}.jpg`, SHA_B, "jpg"],
      [3, 1, "notes.pdf", 5000, `/uploads/default/original/1X/${SHA_C}.pdf`, SHA_C, "pdf"],
      [4, 3, "dance", 77, `/${PATH_D}`, SHA_D, "gif"],
    ]),
    copyBlock("users", ["id", "username", "name", "created_at", "staged", "active"], [
      [-2, "discobot", "discobot", T("1 00:00:00"), false, true],
      [-1, "system", "system", T("1 00:00:00"), false, true],
      [1, "alice", "Alice A", T("1 00:00:01"), false, true],
      [2, "bob", null, T("1 00:00:02"), false, true],
      [3, "carol", "Carol", T("1 00:00:03"), false, true],
    ]),
    copyBlock("site_settings", ["id", "name", "data_type", "value"], [[1, "title", 1, "Test"], ...(loginRequired ? [[2, "login_required", 5, "t"]] : [])]),
    copyBlock("permalinks", ["id", "url", "topic_id", "post_id", "category_id"], [[1, "archive/topic/900", 100, null, null], [2, "viewtopic.php?p=7", null, 1001, null], [3, "c/old", null, null, 10]]),
    copyBlock("reviewables", ["id", "type", "status", "payload"], [[7, "ReviewableQueuedPost", 0, "words"], [8, "ReviewableQueuedPost", 1, "words"], [9, "ReviewableFlaggedPost", 0, "words"]]),
    copyBlock("queued_posts", ["id", "state", "raw"], [[4, 1, "words"], [5, 3, "words"]]),
    "CREATE INDEX idx ON public.posts USING btree (id);\n",
  ].join("");
}

function backupTarGz() {
  return gzipSync(tarArchive([
    { name: "meta.json", data: '{"version":"1"}' },
    { name: "dump.sql.gz", data: gzipSync(Buffer.from(dumpSql())), format: "pax" },
    { name: "uploads/default/", data: "", type: "5" },
    { name: PATH_A, data: "fake png bytes" },
    { name: PATH_D, data: "fake gif bytes", format: "gnu" },
  ]));
}

async function readAll(bytes, batchSize = 500, chunk = 777) {
  const out = [];
  for await (const b of readDiscourse(() => chunked(bytes, chunk), { batchSize })) out.push(b);
  return out;
}

function flat(batches) {
  return {
    members: batches.flatMap((b) => b.members),
    places: batches.flatMap((b) => b.places),
    posts: batches.flatMap((b) => b.posts),
    missing: batches.flatMap((b) => b.missing),
  };
}

const byId = (posts, id) => posts.find((p) => p.sourceId === id);
const missingFor = (missing, id) => missing.filter((m) => m.sourceId === id);

test("pgTime reads Postgres timestamps as UTC", () => {
  assert.equal(pgTime("2024-03-01 09:00:00.123456"), Date.UTC(2024, 2, 1, 9) / 1000);
  assert.equal(pgTime("2024-03-01 09:00:00+02"), Date.UTC(2024, 2, 1, 7) / 1000);
  assert.equal(pgTime("2024-03-01 09:00:00-0130"), Date.UTC(2024, 2, 1, 10, 30) / 1000);
  assert.equal(pgTime(null), 0);
  assert.equal(pgTime("yesterday"), 0);
});

test("every post row comes out exactly once, as a post or a missing post", async () => {
  for (const batchSize of [1, 2, 500]) {
    const { posts, missing } = flat(await readAll(backupTarGz(), batchSize));
    const seen = [...posts.map((p) => p.sourceId), ...missing.filter((m) => m.kind === "post").map((m) => m.sourceId)];
    assert.deepEqual([...seen].sort(), POSTS.map((p) => String(p[0])).filter((id) => id !== "1010").sort(), `batch ${batchSize}`);
  }
});

test("topic starts come before their replies, with title, pin and old paths", async () => {
  const batches = await readAll(backupTarGz(), 1);
  const { posts, members, places } = flat(batches);
  const order = posts.map((p) => p.sourceId);
  assert.deepEqual(order.filter((id) => ["1000", "1001", "1007"].includes(id)), ["1000", "1001", "1007"]);
  const start = byId(posts, "1000");
  assert.ok(start);
  assert.equal(start.topicId, null);
  assert.equal(start.pinned, true);
  assert.deepEqual(posts.filter((p) => "locked" in p).map((p) => [p.sourceId, p.locked]), [["1000", true], ["1040", true]], "a closed topic and an archived one");
  assert.equal(start.placeId, "10");
  assert.match(start.body, /^\*\*Hello world\*\*\n\nfirst \*\*post\*\*/);
  assert.deepEqual(start.oldPaths, ["/t/hello-world/100", "/t/100", "/t/hello-world/100/1"]);
  assert.equal(start.createdAt, Date.UTC(2024, 2, 1, 9) / 1000);
  assert.equal(start.editedAt, Date.UTC(2024, 2, 1, 12) / 1000);
  // Each member and place is sent before (or with) the first post using it.
  const firstSeen = (pred) => batches.findIndex(pred);
  for (const p of posts) {
    const at = firstSeen((b) => b.posts.includes(p));
    assert.ok(firstSeen((b) => b.members.some((m) => m.sourceId === p.authorId)) <= at, `member ${p.authorId}`);
    assert.ok(firstSeen((b) => b.places.some((pl) => pl.sourceId === p.placeId)) <= at, `place ${p.placeId}`);
  }
  assert.equal(new Set(members.map((m) => m.sourceId)).size, members.length, "members sent once");
  assert.deepEqual(places.map((p) => [p.sourceId, p.name, p.kind, p.category]), [
    ["10", "General", "forum", undefined],
    ["11", "Announcements", "announcements", undefined],
    ["14", "Help", "forum", "General"],
    ["uncategorized", "Uncategorized", "forum", undefined],
  ]);
});

test("replies, bodies, members and a topic started by the system user", async () => {
  const { posts, members } = flat(await readAll(backupTarGz()));
  const reply = byId(posts, "1001");
  assert.equal(reply?.topicId, "1000");
  assert.equal(reply?.replyToId, "1000");
  assert.equal(reply?.body, "nice!\n\n> @alice: hi all");
  const late = byId(posts, "1007");
  assert.equal(late?.replyToId, "1001");
  assert.equal(late?.body, "tab\there\nline two \\ back é");
  // The system user's own post is a post like any other.
  const news = byId(posts, "1040");
  assert.equal(news?.topicId, null);
  assert.equal(news?.body, "**Big news**\n\nWelcome to the category (system)");
  assert.equal(news?.authorId, "-1");
  assert.equal(byId(posts, "1041")?.topicId, "1040");
  assert.deepEqual(byId(posts, "1000")?.sourceTopicAliases, ["path:archive/topic/900", "path:viewtopic.php?p=7"]);
  const loose = byId(posts, "1060");
  assert.equal(loose?.placeId, "uncategorized");
  assert.equal(loose?.authorId, "deleted");
  assert.deepEqual(loose?.oldPaths, ["/t/topic/106", "/t/106", "/t/topic/106/1"]);
  assert.equal(byId(posts, "1061")?.authorId, "-2");
  assert.equal(byId(posts, "1062")?.body, "a word from the staff", "staff-coloured posts are written posts");
  const m = new Map(members.map((x) => [x.sourceId, x]));
  assert.equal(m.get("1")?.displayName, "Alice A");
  assert.equal(m.get("2")?.displayName, "bob", "empty name falls back to the username");
  assert.equal(m.get("1")?.joinedAt, Date.UTC(2024, 2, 1, 0, 0, 1) / 1000);
  assert.equal(m.get("-2")?.isBot, true);
  assert.equal(m.get("deleted")?.displayName, "former member");
  assert.equal(m.get("-1")?.isBot, true);
});

test("private, PM, whisper, deleted, hidden, waiting and empty posts are listed with the right reason", async () => {
  const { missing } = flat(await readAll(backupTarGz()));
  const post = (id) => missingFor(missing, id).filter((x) => x.kind === "post").map((x) => [x.reason, x.place, x.detail]);
  assert.deepEqual(post("1010"), []);
  assert.equal(missing.find((x) => x.sourceId === "pm:*")?.detail, "private messages: 1");
  assert.deepEqual(post("1020"), [["private_place", "Staff", undefined]]);
  assert.deepEqual(post("1050"), [["private_place", "Staff notes", undefined]], "a sub-category of a closed one is closed");
  assert.deepEqual(post("1002"), [["private_place", "General", undefined]]);
  assert.deepEqual(post("1003"), [["system_message", "General", undefined]]);
  assert.deepEqual(missing.filter((x) => x.sourceId.startsWith("reviewable:")).map((x) => [x.sourceId, x.detail]), [["reviewable:7", "waiting for approval on old forum"]]);
  assert.deepEqual(post("1004"), [["unsupported", "General", "hidden on old forum"]]);
  assert.deepEqual(post("1005"), [["unsupported", "General", "hidden on old forum"]]);
  assert.deepEqual(post("1030"), [["unsupported", "General", "topic hidden on old forum"]]);
  assert.deepEqual(post("1006"), [["empty_message", "General", undefined]]);
  assert.deepEqual(post("1070"), [["unsupported", undefined, "topic missing from backup"]]);
  const places = missing.filter((x) => x.kind === "place").map((x) => [x.sourceId, x.reason, x.place]);
  assert.deepEqual(places, [["12", "private_place", "Staff"], ["13", "private_place", "Staff notes"], ["15", "private_place", "Deep notes"]]);
});

test("a flagged post stays behind even when the site showed those to every member", async () => {
  // Discourse's guardian says no to visitors whatever the group list says.
  const sql = dumpSql().replace("1\ttitle\t1\tTest\n", "1\ttitle\t1\tTest\n9\thidden_post_visible_groups\t20\t0\n");
  assert.ok(sql.includes("hidden_post_visible_groups"));
  assert.ok(!flat(await readAll(Buffer.from(sql))).posts.some((p) => p.sourceId === "1005"));
});

test("a site for members only has nothing public, and a dump that does not say is refused", async () => {
  const { posts, places, missing } = flat(await readAll(Buffer.from(dumpSql(true))));
  assert.deepEqual([posts, places], [[], []]);
  assert.equal(missing.filter((x) => x.kind === "post").length, POSTS.length - 1, "all but the private message, which is only counted");
  await assert.rejects(readAll(Buffer.from(dumpSql().replace("COPY public.site_settings", "COPY public.other_settings"))), /Discourse permission tables \(site_settings\)/);
});

test("images: from the tar as backup-file: links; missing ones, files, remote pictures and polls listed", async () => {
  const { posts, missing } = flat(await readAll(backupTarGz()));
  assert.deepEqual(byId(posts, "1001")?.images, [
    { sourceId: "1", url: `${BACKUP_FILE_PREFIX}${PATH_A}`, filename: "cat.png", size: 1234, contentType: "image/png" },
  ]);
  assert.deepEqual(byId(posts, "1007")?.images, [
    { sourceId: "4", url: `${BACKUP_FILE_PREFIX}${PATH_D}`, filename: "dance.gif", size: 77, contentType: "image/gif" },
  ]);
  const start = missingFor(missing, "1000").map((x) => [x.kind, x.reason, x.detail]);
  assert.deepEqual(start, [
    ["image", "image_fetch_failed", "file missing from backup: missing.jpg"],
    ["file", "file_not_image", "notes.pdf"],
    ["image", "unsupported", "https://img.example/far.png"],
    ["other", "poll", undefined],
  ]);
  assert.deepEqual(byId(posts, "1000")?.images, []);
});

test("a bare .sql.gz (no uploads) imports the same posts and lists every image as not in the backup", async () => {
  const sqlGz = gzipSync(Buffer.from(dumpSql()));
  const tarred = flat(await readAll(backupTarGz()));
  const bare = flat(await readAll(sqlGz, 3, 64));
  assert.deepEqual(bare.posts.map((p) => p.sourceId).sort(), tarred.posts.map((p) => p.sourceId).sort());
  assert.ok(bare.posts.every((p) => p.images.length === 0));
  const lost = bare.missing.filter((m) => m.reason === "image_fetch_failed").map((m) => [m.sourceId, m.detail]);
  assert.deepEqual(lost, [
    ["1001", `${NO_UPLOADS_DETAIL}: cat.png`],
    ["1000", `${NO_UPLOADS_DETAIL}: missing.jpg`],
    ["1007", `${NO_UPLOADS_DETAIL}: dance.gif`],
  ]);
  // A plain, uncompressed .sql works too.
  assert.equal(flat(await readAll(Buffer.from(dumpSql()))).posts.length, tarred.posts.length);
});

test("files that are not a Discourse backup are refused with a clear message", async () => {
  await assert.rejects(readAll(Buffer.from("COPY public.other (id) FROM stdin;\n1\n\\.\n")), /Discourse tables \(posts, topics, users\)/);
  await assert.rejects(readAll(gzipSync(tarArchive([{ name: "readme.txt", data: "hi" }]))), /no dump\.sql\.gz/);
});

test("a post still waiting in the old queued_posts table is listed, a refused one is not", async () => {
  const { missing } = flat(await readAll(backupTarGz()));
  assert.equal(missingFor(missing, "queued:4").length, 1);
  assert.equal(missingFor(missing, "queued:5").length, 0);
});

test("a plugin nobody here has read: what it calls private or hidden stays behind", async () => {
  const more = [
    copyBlock("topic_custom_fields", ["id", "topic_id", "name", "value"], [[1, 104, "private_replies", "t"], [2, 106, "colour", "red"], [3, 100, "private_replies", "f"]]),
    copyBlock("zz_vault_posts", ["id", "post_id", "secret"], [[1, 1001, true], [2, 1000, false]]),
    copyBlock("zz_parties", ["id", "post_id", "deleted_at"], [[1, 1007, T("1 00:00:00")]]),
    copyBlock("post_custom_fields", ["id", "post_id", "name", "value"], [[1, 1060, "is_hidden", "true"]]),
  ].join("");
  const ids = async (sql) => flat(await readAll(new TextEncoder().encode(sql)));
  const before = await ids(dumpSql());
  const after = await ids(dumpSql() + more);
  const kept = after.posts.map((p) => p.sourceId);
  const gone = before.posts.map((p) => p.sourceId).filter((id) => !kept.includes(id)).sort();
  const own = POSTS.filter(([id, , topic]) => (topic === 104 || id === 1001 || id === 1060) && byId(before.posts, String(id))).map(([id]) => String(id)).sort();
  assert.deepEqual(gone, own);
  for (const id of gone) assert.equal(missingFor(after.missing, id).filter((m) => m.kind === "post").length, 1, `${id} is listed`);
});

test("members sign in with their old password, wherever the version kept it", async () => {
  const salt = "00ff".repeat(8);
  const hash = (rounds) => pbkdf2Sync("pony", salt, rounds, 32, "sha256").toString("hex");
  const settings = "$pbkdf2-sha256$i=9000,l=32$";
  const users = (cols, row) => copyBlock("users", ["id", "username", "name", "created_at", ...cols], [[1, "alice", "Alice A", T("1 00:00:01"), ...row]]);
  const passwords = (expired) => copyBlock("user_passwords", ["id", "user_id", "password_algorithm", "password_expired_at", "password_hash", "password_salt"], [[1, 1, settings, expired, hash(9000), salt]]);
  const alice = async (more) => flat(await readAll(new TextEncoder().encode(dumpSql() + more))).members.find((m) => m.sourceId === "1");
  for (const more of [
    users(["password_hash", "salt"], [hash(64_000), salt]),
    users(["password_hash", "salt", "password_algorithm"], [hash(9000), salt, settings]),
    passwords(null),
  ]) {
    const member = await alice(more);
    assert.equal(member.sourceUsername, "alice");
    assert.equal(await signsIn(member, "pony"), true);
    assert.equal(await signsIn(member, "Pony"), false);
  }
  assert.equal((await alice("")).passwordHash, undefined);
  assert.equal((await alice(passwords(T("1 00:00:00")))).passwordHash, undefined, "an expired password opened nothing there either");
});

test("Discourse: posts keep their number, members their address, categories their words", async () => {
  const { posts, members, places } = flat(await readAll(backupTarGz()));
  assert.deepEqual(["1000", "1001", "1007"].map((id) => byId(posts, id).position), [1, 2, 8]);
  assert.equal(members.find((m) => m.sourceId === "1").handle, "alice");
  assert.deepEqual(places.find((p) => p.sourceId === "14").slugs, ["general/help", "help"]);
  assert.deepEqual(places.find((p) => p.sourceId === "10").slugs, ["general"]);
});

test("Discourse: suspended members and those never let in don't sign in with their old password", async () => {
  const time = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 19).replace("T", " ");
  // name, suspended_till, active, approved, admin, silenced_till
  const people = [
    ["ann", null, true, true], ["suspended", LATER, true, true], ["suspension-ran-out", EARLIER, true, true], ["not-active", null, false, true], ["not-approved", null, true, false],
    ["admin", null, true, false, true], ["silenced", null, true, true, false, LATER],
  ];
  const columns = ["id", "username", "created_at", "suspended_till", "active", "approved", "admin", "silenced_till"];
  const users = copyBlock("users", columns, people.map(([name, until, active, approved, admin = false, silenced = null], i) => [50 + i, name, T("1 00:00:00"), until && time(until), active, approved, admin, silenced && time(silenced)]));
  const posts = copyBlock("posts", POST_COLS, people.map((_, i) => [2000 + i, 50 + i, 100, 20 + i, "hi", "<p>hi</p>", T("2 15:00:00"), T("2 15:00:00"), null, null, false, 1]));
  const passwords = copyBlock("user_passwords", ["id", "user_id", "password_algorithm", "password_expired_at", "password_hash", "password_salt"], people.map((_, i) => [i, 50 + i, "$pbkdf2-sha256$i=9000,l=32$", null, "ab".repeat(32), "00ff".repeat(8)]));
  const read = async (settings) => {
    const batches = [];
    for await (const b of readDiscourse(() => chunked(new TextEncoder().encode(dumpSql() + posts + users + passwords + copyBlock("site_settings", ["id", "name", "data_type", "value"], settings)), 500), { now: NOW * 1000 })) batches.push(b);
    return flat(batches);
  };
  const r = await read([[9, "must_approve_users", 5, "t"]]);
  assert.deepEqual(canSignIn(r), ["admin", "ann", "silenced", "suspension-ran-out"]);
  assert.ok(people.every(([name], i) => byId(r.posts, String(2000 + i)) && r.members.some((m) => m.displayName === name)));
  assert.deepEqual(canSignIn(await read([])), ["admin", "ann", "not-approved", "silenced", "suspension-ran-out"], "approval counts only where the forum asked for it");
});
