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

// NodeBB backup reader (public/js/import-readers/nodebb.js) on a made-up forum
// packed the way MongoDB, Postgres and Redis write it: all of them must give
// the same result, only what a guest could read may come, and a cut-off or
// hostile file ends in an error.
import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { UNLISTED_ADDONS, UnknownAddonsError } from "../public/js/import-readers/addons.js";
import { readNodebb } from "../public/js/import-readers/nodebb.js";
import { nodebbRecords } from "../public/js/import-readers/nodebb-dump.js";
import { convertNodebbText } from "../public/js/import-readers/nodebb-markup.js";
import { runUpload } from "../public/js/import-readers/upload-run.js";
import { chunked, tarArchive } from "./fixtures/import-discourse/helpers.js";
import { bson, lzfRepeat, mongoArchive, mongoDocuments, mongoFolder, pgDump, redisDump } from "./fixtures/import-nodebb-backup/helpers.js";
import { fileOf } from "./helpers/import.js";
import { canSignIn, EARLIER, LATER, NOW } from "./helpers/old-forum.js";
import { bcrypt, hex, signsIn } from "./helpers/old-hashes.js";

const T0 = Date.UTC(2024, 2, 1, 9);
const at = (minutes) => T0 + minutes * 60_000;
const SITE = "https://old.example/forum";
const OPEN = ["find", "read", "topics:read"];
const rights = (cid, names, members = ["registered-users", "guests", "spiders"]) =>
  Object.fromEntries(names.map((name) => [`group:cid:${cid}:privileges:groups:${name}:members`, members]));
const post = (pid, tid, uid, minutes, content, more = {}) => ({ [`post:${pid}`]: { pid, tid, uid, timestamp: at(minutes), content, ...more } });
const topic = (tid, cid, mainPid, title, more = {}) => ({ [`topic:${tid}`]: { tid, cid, mainPid, title, slug: `${tid}/${title.toLowerCase().replaceAll(" ", "-")}`, timestamp: at(0), uid: 1, ...more } });
const category = (cid, name, parentCid = 0, more = {}) => ({ [`category:${cid}`]: { cid, name, parentCid, disabled: 0, link: "", ...more } });

const FORUM = {
  hash: {
    config: { title: "Test", allowGuestHandles: 1 },
    "user:1": { uid: 1, username: "Zoë Pony", userslug: "zoë-pony", fullname: "Real Name", email: "zoe@example.invalid", joindate: at(-1000), password: bcrypt(hex("sha512", "pöny")), "password:shaWrapped": 1 },
    "user:2": { uid: 2, username: "bob", joindate: at(-900), password: bcrypt("pony", "2a") },
    "user:3": { uid: 3, username: "carol", joindate: at(-800) },
    ...category(1, "General"), ...category(2, "Hilfe & Fragen 🐎", 1), ...category(3, "Staff"), ...category(4, "Under staff", 3), ...category(5, "Off", 0, { disabled: 1 }),
    ...category(6, "Titles only"), ...category(7, "Masked"), ...category(8, "Announcements"), ...category(9, "Elsewhere", 0, { link: "https://example.org" }),
    ...topic(10, 2, 100, "Hallo Wölt", { pinned: 1, locked: 1, thumbs: JSON.stringify(["/files/thumb.png", "/files/cat.png"]) }),
    ...topic(11, 1, 110, "Pin ran out", { pinned: 1, pinExpiry: at(5) }), ...topic(12, 1, 120, "Deleted", { deleted: 1 }), ...topic(13, 1, 130, "Later", { pinned: 1 }),
    ...topic(14, 3, 140, "Staff talk"), ...topic(15, 4, 150, "Under"), ...topic(16, 5, 160, "In off"), ...topic(17, 6, 170, "No topics"), ...topic(18, 7, 180, "Masked one"),
    ...topic(19, 99, 190, "Category gone"), ...topic(20, 1, 200, "First post deleted"), ...topic(21, 1, 210, "Far ahead", { timestamp: 4e12 }),
    // As a database hands them out: in no order at all.
    ...post(103, 10, 3, 30, "answers bob", { toPid: 101 }), ...post(101, 10, 2, 10, "hi @zoë-pony\n\n> quote\n\n`![x](/assets/uploads/a.png)`", { toPid: 100, edited: at(11), upvotes: 3 }),
    ...post(100, 10, 1, 0, "first **post** 🐎\n![cat](/forum/assets/uploads/files/cat.png) ![far](https://img.example/far.png)\n[notes.pdf](/assets/uploads/files/notes.pdf)"),
    ...post(102, 10, 2, 20, "SECRET deleted", { deleted: 1 }), ...post(104, 10, 0, 40, "as a guest", { handle: "Drive-by" }), ...post(105, 10, 77, 50, "by a deleted user"),
    ...post(106, 10, 2, 60, "   "),
    "post:https://social.example/1": { pid: "https://social.example/1", tid: 10, uid: "https://social.example/u", timestamp: at(70), content: "SECRET toot" },
    ...post(110, 11, 1, 1, "one"), ...post(120, 12, 1, 1, "SECRET 120"), ...post(130, 13, 1, 1, "SECRET 130"), ...post(140, 14, 1, 1, "SECRET 140"), ...post(150, 15, 1, 1, "SECRET 150"),
    ...post(160, 16, 1, 1, "SECRET 160"), ...post(170, 17, 1, 1, "SECRET 170"), ...post(180, 18, 1, 1, "SECRET 180"), ...post(190, 19, 1, 1, "SECRET 190"),
    ...post(200, 20, 1, 1, "SECRET 200", { deleted: 1 }), ...post(202, 20, 2, 3, "later"), ...post(201, 20, 2, 2, "now the first"), ...post(210, 21, 1, 1, "SECRET 210"),
    ...post(220, 999, 1, 1, "SECRET 220"),
    "message:1": { content: "SECRET chat", fromuid: 1 }, "message:2": { content: "SECRET chat 2", fromuid: 2 }, "chat:room:1": { owner: 1 },
    "post:queue:abc": { id: "abc", uid: 3, data: "{\"content\":\"SECRET queued\"}" },
  },
  zset: {
    ...rights(1, OPEN), ...rights(2, OPEN), ...rights(3, OPEN, ["administrators"]), ...rights(4, OPEN), ...rights(5, OPEN), ...rights(6, ["find", "read"]), ...rights(7, OPEN),
    ...rights(8, OPEN), ...rights(9, OPEN), ...rights(99, OPEN),
    "plugins:active": ["nodebb-plugin-markdown", "nodebb-theme-harmony"], "topics:scheduled": ["13"], "post:queue": ["abc"], "users:joindate": ["1", "2", "3"],
  },
  set: { "cid:7:privilegeMask": ["topics:read"], "pid:101:upvote": ["1", "3"] },
  list: { "post:101:diffs": ["1709283600000"] },
};
const POSTS = Object.keys(FORUM.hash).filter((key) => /^post:(\d|http)/.test(key));

const CONTAINERS = {
  "mongodump --archive": () => mongoArchive({ nodebb: FORUM }),
  "mongodump --archive --gzip": () => gzipSync(mongoArchive({ nodebb: FORUM })),
  "mongodump folder, .tar.gz": () => mongoFolder(FORUM),
  "mongodump --gzip folder, .tar.gz": () => mongoFolder(FORUM, { gzip: true }),
  "mongodump folder, .tar": () => tarArchive([{ name: "nodebb/objects.bson", data: Buffer.concat(mongoDocuments(FORUM)) }]),
  "objects.bson on its own": () => Buffer.concat(mongoDocuments(FORUM)),
  "pg_dump": () => Buffer.from(pgDump(FORUM)),
  "pg_dump .sql.gz": () => gzipSync(pgDump(FORUM)),
  "pg_dump in a .tar.gz": () => gzipSync(tarArchive([{ name: "backup/nodebb.sql", data: pgDump(FORUM) }])),
  "Redis 7 dump.rdb": () => redisDump(FORUM),
  "Redis 6 dump.rdb": () => redisDump(FORUM, { packed: "ziplist", version: 9 }),
  "Redis dump.rdb, big values": () => redisDump(FORUM, { packed: "plain", version: 12, db: 3 }),
  "dump.rdb in a .tar": () => tarArchive([{ name: "redis/dump.rdb", data: redisDump(FORUM) }]),
};

async function read(bytes, options = {}, chunk = 777) {
  const batches = [];
  for await (const batch of readNodebb(() => chunked(new Uint8Array(bytes), chunk), { oldSiteUrl: SITE, ...options })) batches.push(batch);
  return { batches, ...Object.fromEntries(["posts", "missing", "members", "places"].map((name) => [name, batches.flatMap((batch) => batch[name])])) };
}
const changed = (more) => ({ ...FORUM, hash: { ...FORUM.hash, ...more.hash }, zset: { ...FORUM.zset, ...more.zset } });
const readForum = (forum, options) => read(Buffer.from(pgDump(forum)), options);
const byId = (list, id) => list.find((item) => item.sourceId === id);
const EXPECTED = await read(CONTAINERS.pg_dump());

for (const [name, make] of Object.entries(CONTAINERS)) {
  test(`${name}: the same forum comes out`, async () => {
    const { posts, members, places, missing } = await read(make());
    const sorted = (list) => list.map((item) => JSON.stringify(item)).sort();
    assert.deepEqual(posts.toSorted((a, b) => a.sourceId - b.sourceId), EXPECTED.posts.toSorted((a, b) => a.sourceId - b.sourceId));
    assert.deepEqual(sorted(members), sorted(EXPECTED.members));
    assert.deepEqual(sorted(places), sorted(EXPECTED.places));
    assert.deepEqual(sorted(missing), sorted(EXPECTED.missing));
  });
}

test("every post is imported or listed, once, and nothing private is in either", () => {
  const { posts, missing, batches } = EXPECTED;
  const ids = [...posts, ...missing.filter((item) => item.kind === "post")].map((item) => `post:${item.sourceId}`);
  assert.deepEqual(ids.sort(), POSTS.toSorted());
  assert.ok(!JSON.stringify(batches).includes("SECRET"));
  assert.ok(!JSON.stringify(batches).includes("example.invalid"), "no email addresses");
  assert.ok(!JSON.stringify(batches).includes("Real Name"));
  assert.deepEqual(Object.fromEntries(missing.filter((item) => item.kind === "post").map((item) => [item.sourceId, item.detail ?? item.reason])), {
    102: "hidden on old forum", 106: "empty_message", 120: "topic hidden on old forum", 130: "topic hidden on old forum", 210: "topic hidden on old forum", 200: "hidden on old forum",
    140: "guests could not read this board", 150: "guests could not read this board", 160: "guests could not read this board", 170: "guests could not read this board",
    180: "guests could not read this board", 190: "guests could not read this board", 220: "topic missing from backup", "https://social.example/1": "written on another server (fediverse)",
  });
});

test("only categories a guest could open, with the closed ones listed", () => {
  assert.deepEqual(EXPECTED.places, [
    { sourceId: "1", name: "General", kind: "forum" }, { sourceId: "2", name: "Hilfe & Fragen 🐎", kind: "forum", category: "General" },
    { sourceId: "8", name: "Announcements", kind: "announcements" },
  ]);
  assert.deepEqual(EXPECTED.missing.filter((item) => item.kind === "place").map((item) => [item.sourceId, item.reason]), ["3", "4", "5", "6", "7"].map((id) => [id, "private_place"]));
  assert.ok(EXPECTED.missing.some((item) => item.sourceId === "queued:abc" && item.reason === "unsupported"));
  assert.ok(EXPECTED.missing.some((item) => item.detail === "private messages: 2"));
});

test("topics: order, title, pinned, locked, replies, old addresses", () => {
  const { posts } = EXPECTED;
  assert.deepEqual(posts.filter((p) => p.sourceId === "100" || p.topicId === "100").map((p) => p.sourceId), ["100", "101", "103", "104", "105"], "oldest first");
  const first = byId(posts, "100");
  assert.equal(first.topicId, null);
  assert.equal(first.sourceTopicId, "10");
  assert.equal(first.body, "**Hallo Wölt**\n\nfirst **post** 🐎\n [far](https://img.example/far.png)\nnotes.pdf");
  assert.deepEqual([first.pinned, first.locked, first.createdAt], [true, true, T0 / 1000]);
  assert.deepEqual(first.oldPaths, ["/topic/10/hallo-wölt", "/topic/10", "/post/100"]);
  assert.equal(byId(posts, "101").replyToId, undefined, "answering the first post is just a reply");
  assert.equal(byId(posts, "103").replyToId, "101");
  assert.equal(byId(posts, "101").editedAt, at(11) / 1000);
  assert.equal(byId(posts, "101").body, "hi @zoë-pony\n\n> quote\n\n`![x](/assets/uploads/a.png)`");
  assert.equal(byId(posts, "110").pinned, undefined, "the pin had run out");
  assert.equal(byId(posts, "201").sourceTopicId, "20", "the first post was deleted, so the oldest answer starts it");
  assert.equal(byId(posts, "202").topicId, "201");
});

test("members, guests, people who are gone, and signing in with the old password", async () => {
  const { posts, members } = EXPECTED;
  const zoe = byId(members, "1");
  assert.deepEqual([zoe.displayName, zoe.sourceUsername, zoe.joinedAt], ["Zoë Pony", "Zoë Pony", at(-1000) / 1000]);
  assert.equal(zoe.passwordHash.scheme, "nodebb-bcrypt");
  assert.equal(await signsIn(zoe, "pöny"), true);
  assert.equal(await signsIn(zoe, "pony"), false);
  const bob = byId(members, "2");
  assert.equal(bob.passwordHash.scheme, "bcrypt", "from before NodeBB wrapped them");
  assert.equal(await signsIn(bob, "pony"), true);
  assert.equal(byId(members, "3").passwordHash, undefined);
  assert.equal(byId(posts, "104").authorId, "guest:Drive-by");
  assert.equal(byId(members, "deleted").displayName, "former member");
  const { members: unnamed } = await readForum(changed({ hash: { config: { allowGuestHandles: 0 } } }));
  assert.equal(byId(unnamed, "guest").displayName, "Guest", "the name was never shown");
});

test("pictures: own ones attached, others linked, members-only ones listed", async () => {
  const url = (name) => `${SITE}/assets/uploads/files/${name}`;
  assert.deepEqual(byId(EXPECTED.posts, "100").images.map((image) => [image.url, image.contentType]), [[url("cat.png"), "image/png"], [url("thumb.png"), "image/png"]]);
  const about = EXPECTED.missing.filter((item) => item.sourceId === "100").map((item) => [item.kind, item.reason, item.detail]);
  assert.deepEqual(about, [["file", "file_not_image", "notes.pdf"], ["image", "unsupported", "https://img.example/far.png"]]);
  const closed = await readForum(changed({ hash: { config: { privateUploads: 1 } } }));
  assert.deepEqual(byId(closed.posts, "100").images, []);
  assert.equal(closed.missing.filter((item) => item.kind === "file" && item.reason === "private_place").length, 3);
  const pdfs = await readForum(changed({ hash: { config: { privateUploads: "1", privateUploadsExtensions: "pdf, ZIP" } } }));
  assert.equal(byId(pdfs.posts, "100").images.length, 2);
  const nowhere = await readForum(FORUM, { oldSiteUrl: "" });
  assert.equal(nowhere.missing.filter((item) => item.reason === "image_fetch_failed").length, 2);
});

test("markdown: code stays, odd brackets stay, hostile text is quick", () => {
  const text = (markdown) => convertNodebbText(markdown, "https://old.example").text;
  for (const same of ["```\n![a](/assets/uploads/a.png)\n```", "~~~js\n[x](/assets/uploads/a.zip)\n~~~", "``a ` ![b](/uploads/b.png)``", "\\![a](b)", "[a](https://b.example/c_(d))", "![", "[x][1]", "a ` b"]) assert.equal(text(same), same);
  assert.equal(text("[![a](https://x.example/a.png)](https://y.example)"), "[a](https://x.example/a.png)");
  assert.equal(text("![x](javascript:alert) ![y](data:image/png;base64,aa)"), "x y");
  assert.deepEqual(convertNodebbText("![a](https://else.example/assets/uploads/a.png)", "https://old.example").attachments, []);
  const started = performance.now();
  for (const piece of ["[", "![", "`", "[a](", "![a](b(", "\\", "[a]", "```\n", "`a``b"]) text(piece.repeat(100_000));
  assert.ok(performance.now() - started < 5000);
});

test("only a backup that says who could read what is taken", async () => {
  const noRights = { ...FORUM, zset: Object.fromEntries(Object.entries(FORUM.zset).filter(([key]) => !key.startsWith("group:"))) };
  await assert.rejects(readForum(noRights), /private categories can't be told/);
  const closed = { ...FORUM, zset: Object.fromEntries(Object.entries(FORUM.zset).map(([key, members]) => [key, members.filter((name) => name !== "guests")])) };
  const { posts, places } = await readForum(closed);
  assert.deepEqual([posts, places], [[], []]);
  await assert.rejects(readForum({ hash: { "user:1": { username: "a" } } }), /no NodeBB categories/);
});

test("two databases in one file: the NodeBB is found, two of them are refused", async () => {
  const other = { hash: { config: { privateUploads: 1 }, "user:1": { username: "SECRET" }, "post:100": { tid: 10, content: "SECRET", timestamp: 1 } } };
  const { posts } = await read(mongoArchive({ admin: other, nodebb: FORUM }));
  assert.deepEqual(posts.length, EXPECTED.posts.length);
  assert.ok(!JSON.stringify(posts).includes("SECRET"));
  await assert.rejects(read(mongoArchive({ one: FORUM, two: FORUM })), /more than one NodeBB/);
});

test("a cut-off file is an error wherever it stops, never half a forum", async () => {
  // A bare .bson has no end mark, so it can only be noticed inside a document.
  for (const name of Object.keys(CONTAINERS).filter((key) => key !== "objects.bson on its own")) {
    const whole = CONTAINERS[name]();
    const isTar = name.endsWith(".tar");
    for (let part = 1; part < 12; part += 1) {
      const cut = whole.subarray(0, Math.floor((isTar ? 0.8 : 1) * whole.length * part / 12));
      await assert.rejects(read(cut), (error) => error instanceof Error && /cut short|damaged|NodeBB|tar/.test(error.message), `${name} cut at ${part}/12`);
    }
  }
  const archive = mongoArchive({ nodebb: FORUM });
  for (const less of [1, 4, 5, 60, 200]) await assert.rejects(read(archive.subarray(0, -less)), /cut short/, `${less} bytes less`);
  await assert.rejects(read(CONTAINERS["objects.bson on its own"]().subarray(0, -3)), /cut short/);
});

test("hostile files end in an error", async () => {
  const garbage = Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 7919 + 13) % 256));
  const rdb = (...parts) => Buffer.concat([Buffer.from("REDIS0011"), ...parts.map((part) => Buffer.from(part))]);
  for (const bytes of [
    Buffer.alloc(0), garbage, Buffer.from("hello"), Buffer.from("PGDMP\u0001\u000e"), gzipSync(garbage), Buffer.from("REDIS0099"), Buffer.from("REDISabcd"),
    rdb([0x81, 255]), rdb([4, 6], "user:1", [0x81, 0, 0, 0, 255, 255, 255, 255, 255]), rdb([7, 1, 97]), rdb([13, 6], "user:1", [12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x3f]),
    rdb([16, 6], "user:1", [7, 0, 0, 0, 0, 0, 0, 1]), rdb([4, 6], "user:1", [1, 0xc3, 3, 9, 0xe0, 200, 5]),
    Buffer.concat([mongoArchive({ nodebb: FORUM }).subarray(0, 400), garbage]), Buffer.from([20, 0, 0, 0, 3, 97, 0, 255, 255, 255, 127, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    Buffer.from([5, 0, 0, 0, 9]), tarArchive([{ name: "readme.txt", data: "hi" }]), Buffer.from("COPY public.legacy_hash (_key, data) FROM stdin;\nuser:1\t{\"a\n"),
  ]) await assert.rejects(read(bytes), (error) => error.constructor === Error, bytes.subarray(0, 12).toString("latin1"));
  await assert.rejects(read(Buffer.from("PGDMP\u0001\u000e")), /--format=plain/);
  await assert.rejects(read(tarArchive([{ name: "toc.dat", data: "PGDMP" }, { name: "restore.sql", data: "--" }])), /--format=plain/);
  const odd = bson({ _key: "topic:10", __proto__: null, constructor: "x", members: [1, null, [2]] });
  assert.ok(odd.length > 0);
  await assert.rejects(read(odd), /no NodeBB/);
});

test("Redis packs a long text", async () => {
  const bytes = Buffer.concat([Buffer.from("REDIS0009"), Buffer.from([4, 6]), Buffer.from("post:7"), Buffer.from([1, 7]), Buffer.from("content"), lzfRepeat("a", 200), Buffer.from([255]), Buffer.alloc(8)]);
  const found = [];
  for await (const record of nodebbRecords(() => chunked(new Uint8Array(bytes), 5), () => true)) found.push(record);
  assert.deepEqual(found, [{ db: "0", key: "post:7", fields: { content: "a".repeat(200) } }]);
});

test("small batches and single bytes give the same", async () => {
  const { batches, posts } = await read(CONTAINERS["mongodump --archive"](), { batchSize: 1 }, 61);
  assert.ok(batches.length > 2);
  assert.equal(posts.length, EXPECTED.posts.length);
  const seen = new Set();
  for (const batch of batches) {
    for (const { sourceId } of [...batch.members, ...batch.places]) seen.add(sourceId);
    for (const item of batch.posts) assert.ok(seen.has(item.authorId) && seen.has(item.placeId));
  }
});

test("the owner is asked about plugins nobody here has read", async () => {
  const request = { source: "nodebb", communityName: "Old", consent: {}, sampleMatches: true };
  const sent = [];
  const io = { json: async (path) => { sent.push(path); return { jobId: 1 }; }, put: async (path) => { sent.push(path); } };
  const upload = (forum, more = {}) => runUpload(fileOf(mongoArchive({ nodebb: forum })), { ...request, ...more }, io);
  await upload(FORUM);
  assert.ok(sent.some((path) => path.includes("kind=records")));
  const isAsked = (id) => (error) => error instanceof UnknownAddonsError && error.addons.some((addon) => addon.id === id);
  await assert.rejects(upload(changed({ zset: { "plugins:active": ["nodebb-plugin-hide-things"] } })), isAsked("nodebb-plugin-hide-things"));
  const noList = { ...FORUM, zset: { ...FORUM.zset } };
  delete noList.zset["plugins:active"];
  await assert.rejects(upload(noList), isAsked(UNLISTED_ADDONS));
});

test("members keep their address, pages their length, and the empty post its place", async () => {
  const r = await readForum(changed({ hash: { config: { ...FORUM.hash.config, postsPerPage: 25 } } }));
  assert.deepEqual([byId(r.members, "1").handle, byId(r.members, "2").handle], ["zoë-pony", undefined]);
  assert.equal(r.batches.find((b) => b.perPage)?.perPage, 25);
  assert.deepEqual(r.batches.flatMap((b) => b.holes ?? []), [{ topic: "10", sourceId: "106", createdAt: at(60) / 1000 }]);
});

test("NodeBB: banned members don't sign in with their old password", async () => {
  const people = [["ann"], ["banned", { banned: 1, "banned:expire": 0 }], ["banned for now", { banned: 1, "banned:expire": LATER * 1000 }], ["ban ran out", { banned: 1, "banned:expire": EARLIER * 1000 }], ["listed only"]];
  const hash = Object.assign({}, ...people.map(([username, more], i) => ({
    [`user:${50 + i}`]: { uid: 50 + i, username, joindate: at(-900), password: bcrypt("pony", "2a"), ...more }, ...post(500 + i, 10, 50 + i, 80 + i, "hi"),
  })));
  const mine = (r) => canSignIn(r).filter((name) => people.some(([known]) => known === name));
  const r = await readForum(changed({ hash, zset: { "users:banned": ["51", "52", "53", "54"] } }), { now: NOW * 1000 });
  assert.deepEqual(mine(r), ["ann", "ban ran out"]);
  assert.ok(people.every(([name], i) => byId(r.posts, String(500 + i)) && r.members.some((m) => m.displayName === name)));
  assert.deepEqual(mine(await readForum(changed({ hash }), { now: NOW * 1000 })), ["ann", "ban ran out", "listed only"]);
  const allowed = { "group:cid:0:privileges:groups:local:login:members": ["registered-users", "banned-users"] };
  assert.equal(mine(await readForum(changed({ hash, zset: allowed }), { now: NOW * 1000 })).length, people.length, "this forum let banned members in");
});
