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

// The pictures of an old forum kept in packs: they come in slowly after it
// opened, through the same checks as every import's, and show, wake and go
// with their posts.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { beforeEach, test } from "node:test";
import { runMediaTick } from "../api/media-tick.js";
import { flushR2Usage, resetR2UsageForTests } from "../api/core/media-store.js";
import { cleanPacks } from "../api/packed/clean.js";
import { DAILY_PICTURE_ROWS, runPackedPictureTick } from "../api/packed/picture-job.js";
import { scanStoredPictures } from "../api/image-scan-job.js";
import { runScheduledJobs } from "../api/scheduled.js";
import { UNLISTED_ADDONS } from "../public/js/import-readers/addons.js";
import { readForum } from "../public/js/import-readers/pack-forum.js";
import { sendPictureFiles } from "../public/js/import-readers/pack-pictures.js";
import { MAX_UPLOAD_PIECE_BYTES } from "../public/js/import-readers/upload-format.js";
import { runPackedUpload, sendForum } from "../public/js/import-readers/upload-run.js";
import { openLines } from "../public/js/shared/thread-pack.js";
import { copyBlock, tarArchive } from "./fixtures/import-discourse/helpers.js";
import { NOW_MS, all, answer, call, count, fileOf, importWorld, row, seedUser, session } from "./helpers/import.js";
import { fakeBucket } from "./helpers/media.js";
import { png } from "./helpers/png.js";

const OLD_SITE = "https://old.example.com";
const REQUEST = {
  source: "phpbb", communityName: "old place", oldSiteUrl: OLD_SITE, harmlessAddons: [UNLISTED_ADDONS], sampleMatches: true, fileBytes: 1,
  consent: { ownerOfForum: true, membersTold: true },
};
const PEOPLE = ["ann", "ben", "cat"];
const START = 1_200_000_000;
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const SCANNER = Object.freeze({
  IMAGE_SCAN: "on", IMAGE_SCAN_USERNAME: "user", IMAGE_SCAN_PASSWORD: "made up",
  IMAGE_SCAN_ALERT_EMAILS: "adult@example.com", RESEND_API_KEY: "made up", MAIL_FROM: "forum@example.com",
  MAIL_FETCH: async () => Response.json({ id: "made up" }),
});

beforeEach(() => resetR2UsageForTests());

const image = (name, more = {}) => ({ sourceId: `i-${name}`, url: `${OLD_SITE}/${name}.png`, filename: `${name}.png`, size: 100, contentType: "image/png", ...more });
/** A made-up picture for each name, and its own bytes. */
const shadeOf = (name) => createHash("sha256").update(name).digest()[0];
const pictureOf = (name) => png({ width: 2, height: 3, shade: shadeOf(name) });

/** Topics as [[author, images, answers which post (0 = the topic)], ...], the first one being the topic. */
async function* batchesOf(topics) {
  yield {
    places: [{ sourceId: "1", name: "Chatter", kind: "forum" }], missing: [], posts: [],
    members: PEOPLE.map((name, index) => ({ sourceId: String(index), displayName: name, sourceUsername: name, joinedAt: START, isBot: false, anonymise: false })),
  };
  const id = (topic, n) => String((topic + 1) * 1000 + n);
  yield {
    places: [], members: [], missing: [],
    posts: topics.flatMap((posts, topic) => posts.map(([author, images, to = 0], n) => ({
      sourceId: id(topic, n), placeId: "1", authorId: String(PEOPLE.indexOf(author)), createdAt: START + topic * 1000 + n, editedAt: null, reactions: [],
      images, body: `post ${topic}.${n}`, topicId: id(topic, 0), replyToId: n ? id(topic, to) : null, sourceTopicId: String(topic + 1), sourceTopicAliases: [],
    }))),
  };
}

async function around(made) {
  const { env, owner } = made;
  const as = await session(env, seedUser(env, { username: "newcomer" }));
  const asked = [];
  let nowMs = NOW_MS;
  /** One minute of the job. `serve(name)` answers for the old forum. */
  const minute = (serve = (name) => new Response(pictureOf(name))) => {
    nowMs += MINUTE_MS;
    return runPackedPictureTick(env, nowMs, { fetch: async (url, init) => { asked.push([url, init.redirect]); return serve(/([^/]+)\.png$/.exec(url)?.[1]); } });
  };
  const get = async (path, who = {}) => answer(await call(env, path, { as: who }));
  const picture = async (id, who = {}) => {
    const response = await call(env, `/api/attachments/${id}`, { as: who });
    return { status: response.status, cache: response.headers.get("Cache-Control"), bytes: new Uint8Array(await response.arrayBuffer()) };
  };
  return {
    ...made, as, asked, minute, get, picture,
    minutes: async (n, serve) => { for (let at = 0; at < n; at += 1) await minute(serve); },
    send: (path, body = {}, who = as, method = "POST") => call(env, path, { method, as: who, body }),
    nextDay: () => { nowMs += DAY_MS; },
    first: Number(row(env, "SELECT first_post FROM packed_forums").first_post),
    status: async () => (await get("/api/admin/import/packed/status", owner)).forums[0].pictures,
  };
}
async function pictureWorld(topics, bindings = {}) {
  const made = await importWorld();
  Object.assign(made.env, bindings);
  // Member numbers far from post numbers, so a request about one never wakes the other.
  row(made.env, "UPDATE sqlite_sequence SET seq = 5000 WHERE name = 'users'");
  await sendForum(await readForum(batchesOf(topics)), REQUEST, made.io);
  return around(made);
}
const stored = (env) => count(env, "SELECT COUNT(*) AS n FROM packed_pictures WHERE id IS NOT NULL");
const reasonsOf = (post) => (post.missingPictures ?? []).map(({ reason }) => reason);
const equalBytes = (one, other) => assert.deepEqual(Buffer.from(one).toString("hex"), Buffer.from(other).toString("hex"));

const FAMILY = [[["ann", [image("a"), image("b")]], ["ben", [image("c")]], ["cat", [], 1]], [["cat", []]]];

test("no picture shows before it passed, and then guests see it in its post", async () => {
  const { env, first, get, minutes, picture, asked, status } = await pictureWorld(FAMILY);
  const before = await get(`/api/posts/${first}`);
  assert.deepEqual([before.attachments, reasonsOf(before), reasonsOf(before.replies[0])], [[], ["waiting", "waiting"], ["waiting"]]);
  assert.equal("missingPictures" in (await get("/api/posts")).posts[0], false);

  await minutes(2);
  row(env, "UPDATE guest_cache_gen SET gen = gen + 1");
  const after = await get(`/api/posts/${first}`);
  assert.deepEqual([after.attachments.length, reasonsOf(after), after.replies[0].attachments.length], [2, [], 1]);
  assert.deepEqual(Object.keys(after.attachments[0]).sort(), ["awaiting", "height", "id", "mime", "status", "version", "width"]);
  assert.deepEqual([after.attachments[0].width, after.attachments[0].height], [2, 3]);
  const shown = await picture(after.attachments[0].id);
  assert.equal(shown.status, 200);
  equalBytes(shown.bytes, pictureOf("a"));
  equalBytes((await picture(after.attachments[1].id)).bytes, pictureOf("b"));
  assert.deepEqual(asked, ["a", "b", "c"].map((name) => [`${OLD_SITE}/${name}.png`, "manual"]));
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM posts"), 0, "nothing woke up for it");
  const list = await get("/api/posts");
  assert.deepEqual(list.posts.map(({ attachments }) => attachments.length), [0, 2]);

  assert.deepEqual(await status(), { total: 3, tried: 3, brought: 3, missing: {}, waitingForScanner: false, done: true });
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_picture_sources"), 0, "where they came from isn't kept");
});

test("a picture that doesn't pass is listed with the reason", async () => {
  const bad = [
    image("gone"), image("web"), image("elsewhere", { url: "https://other.example.com/x.png" }), image("inside", { url: "http://127.0.0.1/x.png" }),
    image("huge", { size: 11 * 1024 * 1024 }), image("staged", { url: "stage-image:1" }), image("pdf", { contentType: "application/pdf" }), image("fine"),
  ];
  const { first, get, minutes, asked, status } = await pictureWorld([[["ann", bad]]]);
  await minutes(5, (name) => (name === "gone" ? new Response("", { status: 404 }) : new Response(name === "web" ? "<html>not a picture</html>" : pictureOf(name))));
  const post = await get(`/api/posts/${first}`);
  assert.equal(post.attachments.length, 1);
  assert.deepEqual(reasonsOf(post), [
    "image_fetch_failed", "file_not_image", "image_fetch_failed", "image_fetch_failed", "image_too_big", "image_fetch_failed", "file_not_image",
  ]);
  assert.deepEqual(asked.map(([url]) => url), ["gone", "web", "fine"].map((name) => `${OLD_SITE}/${name}.png`));
  assert.deepEqual((await status()).missing, { image_fetch_failed: 4, file_not_image: 2, image_too_big: 1 });
});

test("pictures wait while the scanner is down, and a match never shows", async () => {
  const w = await pictureWorld([[["ann", [image("a"), image("b")]]]], SCANNER);
  let verdict = null;
  w.env.IMAGE_SCAN_FETCH = async (_url, { body }) => (verdict
    ? Response.json({ sha256_hex: createHash("sha256").update(body).digest("hex"), classification: verdict }) : new Response("", { status: 503 }));
  await w.minutes(8);
  assert.deepEqual([stored(w.env), (await w.status()).tried, (await w.status()).waitingForScanner], [0, 0, true]);
  assert.deepEqual(reasonsOf(await w.get(`/api/posts/${w.first}`)), ["waiting", "waiting"]);
  verdict = "csam";
  await w.minute();
  const post = await w.get(`/api/posts/${w.first}`, w.as);
  assert.deepEqual([stored(w.env), post.attachments, reasonsOf(post)], [0, [], ["unsupported", "unsupported"]]);
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM image_scan_holds"), 2);
});

test("a picture that was shut out before doesn't come in, and one shut out later goes", async () => {
  const hash = createHash("sha256").update(pictureOf("a")).digest("hex");
  for (const table of ["revoked_attachment_hashes (hash, revoked_at)", "ncii_hashes (hash, created_at)"]) {
    const shutOut = ({ env }) => row(env, `INSERT INTO ${table} VALUES (?, 1)`, hash);
    const early = await pictureWorld([[["ann", [image("a")]]]]);
    shutOut(early);
    await early.minute();
    assert.equal(stored(early.env), 0, table);
    const late = await pictureWorld([[["ann", [image("a"), image("b")]]]]);
    await late.minute();
    const [{ id }] = (await late.get(`/api/posts/${late.first}`)).attachments;
    shutOut(late);
    assert.equal((await late.picture(id)).status, 404, table);
    const post = await late.get(`/api/posts/${late.first}`);
    assert.deepEqual([post.attachments.length, reasonsOf(post)], [1, ["removed"]], table);
    assert.equal(count(late.env, "SELECT COUNT(*) AS n FROM packed_picture_chunks WHERE picture_id = ?", id), 0, table);
  }
});

test("pictures stop at the size budget", async () => {
  const w = await pictureWorld([[["ann", [image("a")]]]]);
  await w.minute();
  assert.equal(stored(w.env), 1);
  const full = await pictureWorld([[["ann", [image("a")]]]]);
  const prepare = full.env.FORUM_DB.prepare.bind(full.env.FORUM_DB);
  full.env.FORUM_DB.prepare = (sql) => prepare(sql.includes("pragma_page_count") ? `SELECT ${450 * 1024 * 1024} AS bytes` : sql);
  await full.minute();
  assert.deepEqual(reasonsOf(await full.get(`/api/posts/${full.first}`)), ["over_size_budget"]);
});

test("a post that wakes keeps its pictures, and one that is awake still gets them", async () => {
  const topics = [[["ann", [image("a"), image("b")]], ["ben", [image("c"), image("d")]]]];
  const { env, first, get, minutes, picture, send } = await pictureWorld(topics);
  await minutes(1); // two of the four
  const before = await get(`/api/posts/${first}`);
  const woke = await send(`/api/posts/${first}/bookmark`, {}, undefined, "PUT");
  assert.ok(woke.ok, await woke.clone().text());
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM attachments"), 2);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_pictures"), 0);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_picture_chunks"), 0);
  const after = await get(`/api/posts/${first}`);
  assert.deepEqual(after.attachments, before.attachments);
  equalBytes((await picture(after.attachments[0].id)).bytes, pictureOf("a"));
  await minutes(2);
  assert.equal((await get(`/api/posts/${first + 1}`)).attachments.length, 2);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM attachments WHERE created_by = (SELECT id FROM users WHERE username = 'ben')"), 2);
});

test("a removed post's pictures go, those under a removed topic too", async () => {
  const { env, first, get, minutes, picture, send } = await pictureWorld(FAMILY);
  await minutes(2);
  const { attachments, replies } = await get(`/api/posts/${first}`);
  const ids = [...attachments, ...replies[0].attachments].map(({ id }) => id);
  await send(`/api/posts/${first}/bookmark`, {}, undefined, "PUT");
  row(env, "DELETE FROM posts WHERE id = ?", first + 1);
  assert.deepEqual(await Promise.all(ids.map(async (id) => (await picture(id)).status)), [200, 200, 404]);
  row(env, "DELETE FROM posts WHERE id = ?", first);
  for (const id of ids) assert.equal((await picture(id)).status, 404);
  assert.equal(count(env, "SELECT (SELECT COUNT(*) FROM attachments) + (SELECT COUNT(*) FROM packed_pictures) + (SELECT COUNT(*) FROM packed_picture_chunks) AS n"), 0);
});

test("an erased member's pictures go, and the ones still to come never do", async () => {
  const { env, first, get, minute, minutes, picture, asked } = await pictureWorld([[["ann", []], ["ben", [image("a"), image("b"), image("c"), image("d")]]]]);
  await minute();
  const [reply] = (await get(`/api/posts/${first}`)).replies;
  row(env, "INSERT INTO packed_erased (member_id) VALUES (?)", reply.author.id);
  assert.equal((await picture(reply.attachments[0].id)).status, 404);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_pictures"), 0);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_picture_chunks"), 0);
  await minutes(2);
  assert.deepEqual([stored(env), asked.length], [0, 2]);
});

const cleaned = async (env) => {
  for (let at = 0; at < 60; at += 1) await cleanPacks(env);
};
const UNDER_BEN = [[["ann", []], ["ben", []], ["cat", [image("cats")], 1]]];

test("a reply that goes because of what it answered takes its pictures along", async () => {
  const { env, first, get, minutes } = await pictureWorld(UNDER_BEN);
  await minutes(2);
  assert.equal(stored(env), 1);
  const [reply] = (await get(`/api/posts/${first}`)).replies;
  row(env, "INSERT INTO packed_erased (member_id) VALUES (?)", reply.author.id);
  await cleaned(env);
  assert.equal(count(env, "SELECT (SELECT COUNT(*) FROM packed_pictures) + (SELECT COUNT(*) FROM packed_picture_chunks) AS n"), 0);
});

test("and one that was still to come is never fetched, before the cleaning or after", async () => {
  for (const isCleaned of [false, true]) {
    const { env, first, get, minutes, asked } = await pictureWorld(UNDER_BEN);
    const [reply] = (await get(`/api/posts/${first}`)).replies;
    row(env, "INSERT INTO packed_erased (member_id) VALUES (?)", reply.author.id);
    if (isCleaned) await cleaned(env);
    await minutes(3);
    assert.deepEqual([stored(env), asked.length], [0, 0]);
  }
});

test("where an erased member's pictures would have come from is forgotten, the others stay", async () => {
  const { env, first, get } = await pictureWorld([[["ann", [image("anns")]], ["ben", [image("bens")]]]]);
  const [reply] = (await get(`/api/posts/${first}`)).replies;
  row(env, "INSERT INTO packed_erased (member_id) VALUES (?)", reply.author.id);
  await cleaned(env);
  const pack = await openLines(Buffer.from(row(env, "SELECT hex(data) AS data FROM packed_picture_sources").data, "hex"));
  assert.deepEqual(pack.parts.map(([n]) => pack.line(n).value.name), ["anns.png"]);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_clean_work"), 0);
});

test("a picture obeys what its post obeys", async () => {
  const { env, owner, as, first, get, minutes, picture, send } = await pictureWorld(FAMILY);
  await minutes(2);
  const [reply] = (await get(`/api/posts/${first}`)).replies;
  const [{ id }] = reply.attachments;
  const open = await picture(id);
  assert.deepEqual([open.status, /immutable/.test(open.cache)], [200, true]);
  const banned = await send(`/api/admin/users/${reply.author.id}/bans`, { reason: "spam from 2009" }, owner);
  assert.equal(banned.status, 201, await banned.clone().text());
  assert.equal((await picture(id)).status, 404);
  assert.equal((await picture(id, as)).status, 404);
  const forStaff = await picture(id, owner);
  assert.deepEqual([forStaff.status, forStaff.cache], [200, "private, no-store"]);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM attachments"), 0);
});

test("a day of pictures stays inside its rows, and the next day goes on", async () => {
  const w = await pictureWorld([[["ann", Array.from({ length: 9 }, (_, n) => image(`p${n}`))]]]);
  await w.minute();
  assert.equal(stored(w.env), 2);
  const { used } = row(w.env, "SELECT used FROM packed_picture_jobs");
  assert.ok(used >= 2 * 4 && used < 100, `used ${used}`);
  row(w.env, "UPDATE packed_picture_jobs SET used = ?", DAILY_PICTURE_ROWS - 10);
  const before = row(w.env, "SELECT * FROM packed_picture_jobs");
  await w.minutes(3);
  assert.equal(stored(w.env), 2);
  assert.deepEqual(row(w.env, "SELECT * FROM packed_picture_jobs"), before, "waiting writes nothing");
  w.nextDay();
  await w.minute();
  assert.equal(stored(w.env), 4);
});

test("a picture that keeps breaking the run is given up on", async () => {
  const w = await pictureWorld([[["ann", [image("a"), image("b")]]]]);
  const breaks = { ...w.env, FORUM_DB: { prepare: (sql) => w.env.FORUM_DB.prepare(sql), batch: async () => { throw new Error("killed"); } } };
  for (let n = 1; n <= 5; n += 1) {
    await runPackedPictureTick(breaks, NOW_MS + n * 10 * MINUTE_MS, { fetch: async () => new Response(pictureOf("a")) }).catch(() => {});
  }
  assert.equal(stored(w.env), 0);
  await runPackedPictureTick(w.env, NOW_MS + DAY_MS, { fetch: async (url) => new Response(pictureOf(url)) });
  const post = await w.get(`/api/posts/${w.first}`);
  assert.deepEqual([post.attachments.length, reasonsOf(post)], [1, ["unsupported"]]);
});

test("a forum without pictures in its packs pays nothing", async () => {
  const { env, minute } = await pictureWorld([[["ann", []]]]);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_picture_jobs"), 0);
  assert.deepEqual(await minute(), { ran: false });
  const made = await importWorld();
  const asked = [];
  const prepare = made.env.FORUM_DB.prepare.bind(made.env.FORUM_DB);
  made.env.FORUM_DB.prepare = (sql) => { asked.push(sql); return prepare(sql); };
  await runScheduledJobs("* * * * *", made.env, async () => new Response("ok"), new Date(NOW_MS));
  assert.deepEqual(asked.filter((sql) => /packed_picture/.test(sql) && !/EXISTS \(SELECT 1 FROM import_jobs/.test(sql)), []);
});

test("the pictures inside a Discourse backup come along, one file for two posts", async () => {
  const at = "2024-03-01 09:00:00";
  const names = ["1", "2"].map((n) => n.repeat(40));
  const pathOf = (sha) => `uploads/default/original/1X/${sha}.png`;
  const words = (sha) => [`hi <img src="/${pathOf(sha)}">`, `<p>hi <img src="/${pathOf(sha)}"></p>`];
  const sql = [
    copyBlock("posts", ["id", "user_id", "topic_id", "post_number", "raw", "cooked", "created_at", "updated_at", "reply_to_post_number", "deleted_at", "hidden", "post_type"], [
      [1000, 1, 100, 1, ...words(names[0]), at, at, null, null, false, 1], [1001, 2, 100, 2, ...words(names[1]), at, at, null, null, false, 1],
      [1002, 2, 100, 3, ...words(names[0]), at, at, null, null, false, 1],
    ]),
    copyBlock("categories", ["id", "name", "slug", "parent_category_id", "read_restricted"], [[10, "General", "general", null, false]]),
    copyBlock("site_settings", ["id", "name", "data_type", "value"], [[1, "title", 1, "Test"]]),
    copyBlock("topics", ["id", "title", "slug", "category_id", "archetype", "visible", "deleted_at", "pinned_at"], [[100, "Hello", "hello", 10, "regular", true, null, null]]),
    copyBlock("uploads", ["id", "user_id", "original_filename", "filesize", "url", "sha1", "extension"],
      names.map((sha, n) => [n + 1, 1, `pic${n}.png`, pictureOf(sha).length, `/${pathOf(sha)}`, sha, "png"])),
    copyBlock("users", ["id", "username", "name", "created_at", "staged", "active"], [[1, "ann", "Ann", at, false, true], [2, "ben", null, at, false, true]]),
  ].join("\n");
  const backup = tarArchive([{ name: "dump.sql", data: Buffer.from(sql) }, ...names.map((sha) => ({ name: pathOf(sha), data: pictureOf(sha) }))]);
  const made = await importWorld();
  await runPackedUpload(fileOf(backup), { ...REQUEST, source: "discourse" }, made.io);
  const w = await around(made);
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM packed_picture_files"), 1, "small ones share a row");
  await w.minutes(2);
  const post = await w.get(`/api/posts/${w.first}`);
  const shown = [post, ...post.replies].map(({ attachments }) => attachments);
  assert.deepEqual(shown.map(({ length }) => length), [1, 1, 1]);
  for (const [index, sha] of [names[0], names[1], names[0]].entries()) equalBytes((await w.picture(shown[index][0].id)).bytes, pictureOf(sha));
  assert.equal(w.asked.length, 0);
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM packed_picture_files"), 0);
});

test("with the bucket on, the bytes live there and go from there", async () => {
  const bucket = fakeBucket();
  const w = await pictureWorld([[["ann", [image("a"), image("b")]]]], { MEDIA: bucket, MEDIA_STEP: "4" });
  await w.minute();
  assert.deepEqual(all(w.env, "SELECT length(data) AS n FROM packed_picture_chunks").map(({ n }) => n), [0, 0]);
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM r2_deletions"), 0);
  const { attachments: [one, two] } = await w.get(`/api/posts/${w.first}`);
  equalBytes((await w.picture(one.id)).bytes, pictureOf("a"));
  row(w.env, "INSERT INTO ncii_hashes (hash, created_at) VALUES (?, 1)", createHash("sha256").update(pictureOf("a")).digest("hex"));
  await w.send(`/api/posts/${w.first}/bookmark`, {}, undefined, "PUT");
  equalBytes((await w.picture(two.id)).bytes, pictureOf("b"));
  await runMediaTick(w.env, new Date());
  await flushR2Usage(w.env);
  assert.deepEqual([...bucket.objects.keys()], [`attachments/${two.id}`]);
});

test("a finished page hears of a picture that came, and of one that went", async () => {
  const { env, first, minutes } = await pictureWorld([[["ann", [image("a")]]]]);
  const { top } = row(env, "SELECT COALESCE(MAX(id), 0) AS top FROM page_changes");
  const news = () => env.FORUM_DB.prepare("SELECT kind, ref, root, word, bumps FROM page_changes WHERE id > ? AND kind <> 'all'").bind(top).runSync().results;
  await minutes(1);
  assert.deepEqual(news().map(({ kind, ref, root }) => [kind, ref, root]), [["fresh", first, first]]);
  const { id } = row(env, "SELECT id FROM packed_pictures");
  const { gen } = row(env, "SELECT gen FROM guest_cache_gen");
  row(env, "INSERT INTO ncii_hashes (hash, created_at) VALUES (?, 1)", createHash("sha256").update(pictureOf("a")).digest("hex"));
  const went = news().slice(1).filter(({ word }) => word === id);
  assert.deepEqual(went.map((one) => ({ ...one })), [{ kind: "picture", ref: first, root: null, word: id, bumps: 1 }]);
  assert.equal(row(env, "SELECT gen FROM guest_cache_gen").gen - gen, news().reduce((sum, { bumps }) => sum + bumps, 0));
});

test("the scanner's round over stored pictures reaches the packed ones", async () => {
  const w = await pictureWorld([[["ann", [image("a")]]]]);
  await w.minute();
  assert.equal(stored(w.env), 1);
  Object.assign(w.env, SCANNER, {
    IMAGE_SCAN_FETCH: async (_url, { body }) => Response.json({ sha256_hex: createHash("sha256").update(body).digest("hex"), classification: "csam" }),
  });
  await scanStoredPictures(w.env, new Date(NOW_MS + MINUTE_MS));
  assert.deepEqual([stored(w.env), count(w.env, "SELECT COUNT(*) AS n FROM packed_picture_chunks")], [0, 0]);
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM image_scan_holds"), 1);
});

test("files fill pieces, and the ones without room are listed", async () => {
  const sizes = { a: 10, big: MAX_UPLOAD_PIECE_BYTES + 1, b: MAX_UPLOAD_PIECE_BYTES - 5, c: 7, unused: 3 };
  async function* entries() {
    for (const [name, size] of Object.entries(sizes)) yield { name, size, body: [new Uint8Array(size).fill(1)] };
  }
  const sent = [];
  const places = await sendPictureFiles(new Set(["a", "b", "big", "c"]), entries(), async (seq, bytes) => { sent.push([seq, bytes.length]); return seq < 2; });
  assert.deepEqual(sent, [[1, 10], [2, sizes.b]]);
  assert.deepEqual(Object.fromEntries(places), { a: { file: [1, 0, 10] }, big: { left: "image_too_big" }, b: { left: "over_size_budget" }, c: { left: "over_size_budget" } });
});

test("cancelling an import takes its pictures along", async () => {
  const { env, io, minute } = await pictureWorld(FAMILY);
  await minute();
  const { id } = row(env, "SELECT id FROM packed_forums");
  while ((await io.json("/api/admin/import/packed/remove", { id })).left);
  for (const table of ["packed_pictures", "packed_picture_chunks", "packed_picture_sources", "packed_picture_files", "packed_picture_jobs"]) {
    assert.equal(count(env, `SELECT COUNT(*) AS n FROM ${table}`), 0, table);
  }
});
