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

// The 48-hour removal clock (api/removal-clock.js, removal-desk.js,
// removal-people.js, image-copies.js): alerts, second responders, the
// 24-hour safety hide, altered copies, and undoing all of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { makeEnv } from "./helpers/removal.js";
import { call, forgeSession, seedPost, seedUser } from "./helpers/removal.js";
import { fakeBucket, png as smallPng, sha } from "./helpers/media.js";
import { ALERT_HOURS, alertDue, alertWords, fileRemovalRequest, hideWaiting, nextAlertAt, readPlaces, runPictureSearch, runRemovalClock } from "../api/removal-clock.js";
import { SCALE_TIMEOUT_MS, deletePictureStatements, pictureWork, pruneOrphanPrints, readPicture, revokeStatements, scaledShape } from "../api/image-copies.js";
import { makePrint, sealPrint } from "../api/core/image-print.js";
import { db as forumDb } from "../api/core/db.js";
import { clockHolderId } from "../api/core/holds.js";
import { resetR2UsageForTests } from "../api/core/media-store.js";

const HOUR = 3600;
const START = 1_800_000_000;
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hash = (letter) => letter.repeat(64);

let counter = 0;
async function person(env, role) {
  counter += 1;
  const username = `clk${counter}`;
  const id = seedUser(env.sqlite, { username, role });
  return { id, username, session: forgeSession(env.sqlite, id) };
}

async function setup() {
  const mails = [];
  const env = makeEnv({
    CAPTCHA: "off", SITE_ORIGIN: "https://wempos-forum.com", ALERT_MAIL_FROM: "alerts@wempos-forum.com",
    ALERT_EMAIL: { send: async (mail) => { mails.push(mail); return { messageId: "1" }; } },
  });
  const owner = await person(env, "admin");
  env.sqlite.prepare("INSERT INTO removal_responders (user_id, alert_email, added_by, created_at) VALUES (?, 'owner@example.com', ?, 0)").run(owner.id, owner.id);
  return { env, mails, owner, member: await person(env, "member") };
}
const filing = (locations, more = {}) => ({
  locations, details: "", actingFor: "self", signature: "Sam Example", contact: "sam@example.com", source: "form", missing: [], mailKey: null, drill: false, ...more,
});
const attach = (env, n, postId, by, key) =>
  env.sqlite.prepare("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, source_kind, hash) VALUES (?, ?, ?, 0, 'image/png', 'v1', 'approved', 'upload', ?)").run(uuid(n), postId, by, key);
const value = (env, sql, ...args) => Object.values(env.sqlite.prepare(sql).get(...args) ?? {})[0];
const visibility = (env, id) => value(env, "SELECT visibility FROM posts WHERE id = ?", id);
const revoked = (env, key) => Number(value(env, "SELECT COUNT(*) FROM revoked_attachment_hashes WHERE hash = ?", key));
const act = (env, who, id, what, body = {}) =>
  call(env, `/api/admin/take-it-down/${id}/${what}`, { method: "POST", session: who.session, body });

const queue = async (env, who) => (await call(env, "/api/admin/take-it-down", { session: who.session })).json();

// A picture with enough going on to fingerprint: soft blobs, seeded.
function pixels(seed, width = 200, height = 150, gain = 1) {
  const wave = (n) => { const x = Math.sin(seed * 91.7 + n * 47.3) * 43758.5; return x - Math.floor(x); };
  const blobs = Array.from({ length: 60 }, (_, n) => ({ x: wave(n) * 200, y: wave(n + 100) * 150, r: 4 + wave(n + 200) * 14, v: wave(n + 300) * 200 - 100 }));
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const px = (x * 200) / width; const py = (y * 150) / height;
    const light = blobs.reduce((sum, b) => sum + b.v * Math.exp(-((px - b.x) ** 2 + (py - b.y) ** 2) / (b.r * b.r)), 128) * gain;
    rgba.fill(Math.max(0, Math.min(255, light)), (y * width + x) * 4, (y * width + x) * 4 + 3);
    rgba[(y * width + x) * 4 + 3] = 255;
  }
  return rgba;
}
const savePrint = (env, key, rgba, width = 200, height = 150) => {
  const print = makePrint(rgba, width, height);
  assert.ok(print);
  env.sqlite.prepare("INSERT OR REPLACE INTO image_prints (image_key, state, print, sealed, created_at) VALUES (?, 'done', ?, ?, 0)").run(key, print, sealPrint(print));
  env.sqlite.prepare("DELETE FROM print_queue WHERE image_key = ?").run(key);
};
async function work(env, now) {
  for (let i = 0; i < 30 && await pictureWork(env, now); i += 1);
}

test("links in free text: replies, pictures, profiles, and other sites are skipped", () => {
  const places = readPlaces(
    `look: https://wempos-forum.com/posts/15#reply-20, /posts/7 and https://evil.example/posts/99 https://wempos-forum.com/api/attachments/${uuid(3)}?v=1 https://www.wempos-forum.com/users/Sam%20B`,
    "https://wempos-forum.com",
  );
  assert.deepEqual(places.posts, [20, 7]);
  assert.deepEqual(places.attachments, [uuid(3)]);
  assert.deepEqual(places.names, ["sam b"]);
});

test("alerts get closer together near the deadline and never stop by themselves", () => {
  let at = START;
  const hours = [];
  for (let i = 0; i < ALERT_HOURS.length + 2; i += 1) { hours.push((at - START) / HOUR); at = nextAlertAt(START, at, false); }
  assert.deepEqual(hours, [...ALERT_HOURS, 50, 52]);
  assert.equal(nextAlertAt(START, START + HOUR, true), START + 24 * HOUR, "'i'm on it' only quiets the first day");
  assert.equal(nextAlertAt(START, START + 40 * HOUR, true), START + 42 * HOUR);
  const text = alertWords([{ open: true, dueAt: START + 3 * HOUR, held: true }], START);
  assert.match(text.title, /3 hours left/);
  assert.match(alertWords([{ open: true, dueAt: START - 1, held: false }], START).title, /OVERDUE/);
});

test("filing alerts people outside the forum at once, and a repeated email doesn't", async () => {
  const { env, mails, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "secret title" });
  const mail = filing(`/posts/${post}`, { source: "email", mailKey: "m1" });
  const first = await fileRemovalRequest(env, null, mail, START);
  assert.equal(first.dueAt, START + 48 * HOUR);
  assert.equal(mails.length, 1);
  assert.doesNotMatch(JSON.stringify(mails), /sam@|Sam Example|secret|posts\//, "nothing from the request leaves the forum");
  assert.equal(value(env, "SELECT first_alert_at FROM ncii_requests WHERE id = ?", first.id), START);
  assert.equal((await fileRemovalRequest(env, null, mail, START + 60)).duplicate, true);
  assert.equal(await alertDue(env, START + 60), 0);
  assert.equal(mails.length, 1);
  assert.equal(await alertDue(env, START + HOUR), 1);
  assert.equal(await alertDue(env, START + HOUR), 0, "claimed once");
  assert.equal(mails.length, 2);
});

test("an alert nobody took is tried again after 10 minutes", async () => {
  const { env } = await setup();
  let tries = 0;
  Object.assign(env, { ALERT_EMAIL: { send: async () => { tries += 1; throw new Error("refused"); } } });
  const { id } = await fileRemovalRequest(env, null, filing("somewhere"), START);
  assert.equal(value(env, "SELECT first_alert_at FROM ncii_requests WHERE id = ?", id), null);
  await alertDue(env, START + 9 * 60);
  assert.equal(tries, 1);
  await alertDue(env, START + 10 * 60);
  assert.equal(tries, 2);
});

test("a flood of requests doesn't become a flood of alerts", async () => {
  const { env, mails } = await setup();
  for (let i = 0; i < 30; i += 1) await fileRemovalRequest(env, null, filing(`somewhere ${i}`), START + i * 20);
  assert.ok(mails.length <= 7, String(mails.length));
  for (let minute = 10; minute < 40; minute += 1) await alertDue(env, START + minute * 60);
  assert.equal(value(env, "SELECT COUNT(*) FROM ncii_requests WHERE first_alert_at IS NULL"), 0, "but every one of them is alerted");
});

test("at 24 hours the forum hides what was reported, and declining puts it all back", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "pic" });
  const other = seedPost(env.sqlite, { authorId: member.id, body: "same pic" });
  const already = seedPost(env.sqlite, { authorId: member.id, body: "hidden before http://x" });
  attach(env, 1, post, member.id, hash("a"));
  attach(env, 2, other, member.id, hash("a"));
  env.sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(already);
  env.sqlite.prepare("INSERT INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) VALUES ('post', ?, 'staff', ?, 0)").run(already, owner.id);
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post} /posts/${already}`), START);
  assert.deepEqual(await hideWaiting(env, START + 24 * HOUR - 1), []);
  await runRemovalClock(env, START + 24 * HOUR);
  assert.equal(visibility(env, post), "hidden");
  assert.equal(revoked(env, hash("a")), 1, "the same picture elsewhere stops being served");
  assert.equal(value(env, "SELECT COUNT(*) FROM attachments"), 2, "nothing is deleted");
  assert.deepEqual(await hideWaiting(env, START + 25 * HOUR), [], "once");
  assert.equal((await act(env, owner, id, "decline")).status, 200);
  assert.equal(visibility(env, post), "public");
  assert.equal(visibility(env, already), "hidden", "somebody else's hold stays");
  assert.equal(revoked(env, hash("a")), 0);
  assert.equal(value(env, "SELECT COUNT(*) FROM mod_holds WHERE holder_id = ? AND released_at IS NULL", clockHolderId(id)), 0);
  assert.equal(value(env, "SELECT next_alert_at FROM ncii_requests WHERE id = ?", id), null);
});

test("declining one request keeps what another open one still hides", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "pic" });
  attach(env, 1, post, member.id, hash("a"));
  const one = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  const two = await fileRemovalRequest(env, null, filing(`/posts/${post} again`), START);
  await hideWaiting(env, START + 24 * HOUR);
  await act(env, owner, one.id, "decline");
  assert.equal(visibility(env, post), "hidden");
  assert.equal(revoked(env, hash("a")), 1);
  await act(env, owner, two.id, "decline");
  assert.equal(visibility(env, post), "public");
  assert.equal(revoked(env, hash("a")), 0);
});

test("an incomplete emailed request is never hidden by itself", async () => {
  const { env, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "http://pic" });
  await fileRemovalRequest(env, null, filing(`/posts/${post}`, { source: "email", mailKey: "x", missing: ["signature"] }), START);
  assert.deepEqual(await hideWaiting(env, START + 30 * HOUR), []);
  assert.equal(visibility(env, post), "public");
});

test("altered copies are found, shown to a person, and removed with the original", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "original" });
  const copy = seedPost(env.sqlite, { authorId: member.id, body: "smaller, darker" });
  const unrelated = seedPost(env.sqlite, { authorId: member.id, body: "something else" });
  attach(env, 1, post, member.id, hash("a"));
  attach(env, 2, copy, member.id, hash("b"));
  attach(env, 3, unrelated, member.id, hash("c"));
  savePrint(env, hash("a"), pixels(1));
  savePrint(env, hash("b"), pixels(1, 160, 120, 0.9), 160, 120);
  savePrint(env, hash("c"), pixels(2));
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  await work(env, START + 60);
  const before = await queue(env, owner);
  const request = before.requests[0];
  assert.deepEqual(request?.posts.map((row) => row.id), [post]);
  assert.deepEqual(request?.copies.map((row) => [row.key, row.verdict, row.places[0]?.url]), [[hash("b"), "copy", `/posts/${copy}`]]);
  assert.equal((await act(env, owner, id, "remove", { postIds: [post], pictures: [hash("c")] })).status, 400, "only pictures of this request");
  const done = await act(env, owner, id, "remove", { postIds: [post], pictures: [hash("b")] });
  assert.equal(done.status, 200);
  assert.deepEqual(env.sqlite.prepare("SELECT hash FROM attachments").all().map((row) => row.hash), [hash("c")]);

  assert.equal(value(env, "SELECT COUNT(*) FROM image_prints WHERE image_key IN (?, ?)", hash("a"), hash("b")), 0, "no thumbnail outlives a removed picture");
  assert.equal(value(env, "SELECT COUNT(*) FROM removal_targets WHERE print IS NOT NULL AND blocked = 1"), 2);

  // Another altered copy uploaded a week later wakes its people again.
  const late = seedPost(env.sqlite, { authorId: member.id, body: "back again" });
  attach(env, 4, late, member.id, hash("d"));
  await pruneOrphanPrints(env);
  savePrint(env, hash("d"), pixels(1, 180, 135), 180, 135);
  await work(env, START + 170 * HOUR);
  assert.equal(revoked(env, hash("d")), 1, "not served while a person looks");
  assert.equal(await alertDue(env, START + 170 * HOUR), 1);
  assert.equal((await act(env, owner, id, "copies", { keep: [hash("d")] })).status, 200);
  assert.equal(revoked(env, hash("d")), 0);
  assert.equal(value(env, "SELECT next_alert_at FROM ncii_requests WHERE id = ?", id), null);
});

test("undecided maybe-copies keep their reminder, and 'not a copy' frees a hidden one", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "original" });
  const near = seedPost(env.sqlite, { authorId: member.id, body: "near" });
  attach(env, 1, post, member.id, hash("a"));
  attach(env, 2, near, member.id, hash("b"));
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  env.sqlite.prepare("INSERT INTO removal_suspects (request_id, image_key, verdict, score, created_at) VALUES (?, ?, 'copy', 1, 0), (?, ?, 'maybe', 0.5, 0)").run(id, hash("b"), id, hash("e"));
  await hideWaiting(env, START + 24 * HOUR);
  assert.equal(revoked(env, hash("b")), 1);
  assert.equal((await act(env, owner, id, "remove", { postIds: [post], keep: [hash("b")] })).status, 200);
  assert.equal(revoked(env, hash("b")), 0);
  assert.ok(Number(value(env, "SELECT next_alert_at FROM ncii_requests WHERE id = ?", id)) > 0);
  assert.equal((await act(env, owner, id, "copies", { remove: [hash("e")] })).status, 200);
  assert.equal(value(env, "SELECT next_alert_at FROM ncii_requests WHERE id = ?", id), null);
});

test("only the owner names responders; a responder can work the queue but nothing else", async () => {
  const { env, owner, member } = await setup();
  const admin = await person(env, "moderator");
  const add = (who, body) => call(env, "/api/admin/removal-responders", { method: "POST", session: who.session, body });
  assert.equal((await call(env, "/api/admin/take-it-down", { session: admin.session })).status, 403);
  assert.equal((await add(admin, { username: admin.username })).status, 403);
  assert.equal((await add(owner, { username: member.username })).status, 400, "not an admin");
  env.sqlite.prepare("INSERT OR REPLACE INTO member_facts (user_id, age_bracket, updated_at) VALUES (?, '16-17', 0)").run(admin.id);
  assert.equal((await add(owner, { username: admin.username })).status, 400, "under 18");
  env.sqlite.prepare("INSERT OR REPLACE INTO member_facts (user_id, age_bracket, updated_at) VALUES (?, '18+', 0)").run(admin.id);
  assert.equal((await add(owner, { username: admin.username, email: "nope" })).status, 400);
  assert.equal((await add(owner, { username: admin.username, email: "second@example.com" })).status, 201);
  const { id } = await fileRemovalRequest(env, null, filing("x"), START);
  const seen = await queue(env, admin);
  assert.equal(seen.owner, false);
  assert.equal(seen.alerts.people.find((row) => row.userId === owner.id)?.email, null, "the owner's address stays private");
  assert.equal((await act(env, admin, id, "ack")).status, 200);
  assert.equal((await queue(env, owner)).requests[0]?.ackedBy, admin.username);
  assert.equal((await call(env, "/api/admin/legal-holds", { method: "POST", session: admin.session, body: { kind: "user", target: member.username } })).status, 403);
  assert.equal((await act(env, member, id, "decline")).status, 403);
  env.sqlite.prepare("UPDATE users SET role = 'member' WHERE id = ?").run(admin.id);
  assert.equal((await call(env, "/api/admin/take-it-down", { session: admin.session })).status, 403, "no longer an admin, no longer a responder");
});

test("picture previews: this request's only, never cached, never from private messages", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "original" });
  attach(env, 1, post, member.id, hash("a"));
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  env.sqlite.prepare("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, ?)").run(uuid(1), png);
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  env.sqlite.prepare("INSERT INTO removal_suspects (request_id, image_key, verdict, score, created_at) VALUES (?, ?, 'copy', 1, 0)").run(id, hash("f"));
  const show = (key, who = owner) => call(env, `/api/admin/take-it-down/${id}/picture?key=${key}`, { session: who.session });
  const shown = await show(hash("a"));
  assert.equal(shown.status, 200);
  assert.match(String(shown.headers.get("cache-control")), /no-store/);
  assert.equal(Buffer.from(await shown.arrayBuffer()).equals(png), true);
  assert.equal((await show(hash("b"))).status, 404);
  assert.equal((await show(hash("f"))).status, 403);
  assert.equal((await show(hash("a"), member)).status, 403);
});

test("a queued picture is fingerprinted through the Images binding, and a spent quota waits", async () => {
  const { env, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "x" });
  attach(env, 1, post, member.id, hash("a"));
  // Only the header matters to the forum: a 200 x 150 PNG.
  const header = Buffer.alloc(33);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(header);
  header.writeUInt32BE(200, 16); header.writeUInt32BE(150, 20);
  env.sqlite.prepare("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, ?)").run(uuid(1), header);
  let fail = true;
  const chain = { transform: () => chain, output: async () => { if (fail) throw new Error("9422: quota"); return { response: () => new Response(pixels(1)) }; } };
  Object.assign(env, { IMAGES: { input: () => chain } });
  assert.equal(await pictureWork(env, START), "retry");
  assert.equal(await pictureWork(env, START + HOUR), null, "waits hours, not minutes");
  fail = false;
  assert.equal(await pictureWork(env, START + 7 * HOUR), "done");
  assert.equal(value(env, "SELECT state FROM image_prints WHERE image_key = ?", hash("a")), "done");
  assert.deepEqual(scaledShape(256 * 192, 4000, 3000), { width: 256, height: 192 });
  assert.equal(scaledShape(12345, 4000, 3000), null);
});

// A picture whose bytes are only in R2: D1 keeps an empty marker (docs/r2-migration.md).
async function movedPictures() {
  resetR2UsageForTests();
  const world = await setup();
  const { env, member } = world;
  const bucketState = { down: false };
  const bucket = fakeBucket(bucketState);
  Object.assign(env, { MEDIA: bucket, MEDIA_STEP: "4" });
  const post = seedPost(env.sqlite, { authorId: member.id, body: "x" });
  const [photo, gif, face] = [smallPng(1), smallPng(2), smallPng(3)];
  env.sqlite.prepare("INSERT INTO gifs (id, uploader_id, mime, hash, created_at, status, version) VALUES (?, ?, 'image/png', ?, 1, 'approved', '1')").run(uuid(2), member.id, sha(gif));
  env.sqlite.prepare("INSERT INTO gif_chunks (gif_id, seq, data) VALUES (?, 0, x'')").run(uuid(2));
  env.sqlite.prepare("INSERT INTO r2_gif_objects (gif_id, size, sha256, stored_at) VALUES (?, ?, ?, 1)").run(uuid(2), gif.length, sha(gif));
  bucket.objects.set(`gifs/${uuid(2)}`, gif);
  attach(env, 1, post, member.id, sha(photo));
  env.sqlite.prepare("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, x'')").run(uuid(1));
  env.sqlite.prepare("INSERT INTO r2_attachment_objects (attachment_id, size, sha256, stored_at) VALUES (?, ?, ?, 1)").run(uuid(1), photo.length, sha(photo));
  bucket.objects.set(`attachments/${uuid(1)}`, photo);
  env.sqlite.prepare("UPDATE users SET avatar_data = x'', avatar_mime = 'image/png', avatar_updated_at = 1, avatar_version = '1', avatar_status = 'approved' WHERE id = ?").run(member.id);
  env.sqlite.prepare("INSERT INTO r2_avatar_objects (user_id, version, size, sha256, stored_at) VALUES (?, '1', ?, ?, 1)").run(member.id, face.length, sha(face));
  bucket.objects.set(`avatars/${member.id}/v/1`, face);
  return { ...world, bucket, bucketState, post, photo, gif, face, avatar: `avatar:${member.id}:1` };
}

test("pictures that live only in R2 are read from there", async () => {
  const { env, photo, gif, face, avatar } = await movedPictures();
  assert.deepEqual(await readPicture(env, sha(photo)), photo);
  assert.deepEqual(await readPicture(env, sha(gif)), gif);
  assert.deepEqual(await readPicture(env, avatar), face);
  assert.equal(await readPicture(env, hash("9")), null);
});

test("a picture R2 can't hand over right now stays in the search", async () => {
  const { env, bucketState, photo } = await movedPictures();
  const chain = { transform: () => chain, output: async () => { throw new Error("not reached"); } };
  Object.assign(env, { IMAGES: { input: () => chain } });
  env.sqlite.prepare("DELETE FROM print_queue WHERE image_key <> ?").run(sha(photo));
  bucketState.down = true;
  assert.equal(await pictureWork(env, START), "retry");
  assert.equal(value(env, "SELECT tries FROM print_queue WHERE image_key = ?", sha(photo)), 1);
});

test("a Polytoria world is taken down like a picture, but never fingerprinted or shown as one", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "x" });
  const world = new TextEncoder().encode('{"Objects":[]}');
  attach(env, 1, post, member.id, sha(world));
  env.sqlite.prepare("UPDATE attachments SET world = 1").run();
  env.sqlite.prepare("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, ?)").run(uuid(1), world);
  Object.assign(env, { IMAGES: { input: () => { throw new Error("nobody should be asked"); } } });
  assert.equal(await pictureWork(env, START), "gone");
  assert.equal(value(env, "SELECT COUNT(*) FROM print_queue"), 0);
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  assert.equal((await call(env, `/api/admin/take-it-down/${id}/picture?key=${sha(world)}`, { session: owner.session })).status, 404);
  assert.equal((await act(env, owner, id, "remove", { postIds: [post] })).status, 200);
  assert.equal(value(env, "SELECT COUNT(*) FROM attachments"), 0);
  assert.equal(value(env, "SELECT COUNT(*) FROM ncii_hashes WHERE hash = ?", sha(world)), 1);
});

test("a removed profile picture can't come back, even when R2 is away", async () => {
  const { env, owner, member, bucketState, face, avatar } = await movedPictures();
  const { id } = await fileRemovalRequest(env, null, filing(`/users/${member.username} /api/avatars/${member.id}`), START);
  bucketState.down = true;
  assert.equal((await act(env, owner, id, "remove", { pictures: [avatar] })).status, 200);
  assert.equal(value(env, "SELECT COUNT(*) FROM ncii_hashes WHERE hash = ?", sha(face)), 1);
  assert.equal(value(env, "SELECT COUNT(*) FROM r2_deletions WHERE key = ?", `avatars/${member.id}/v/1`), 1, "its copy in R2 is queued for deletion");
});

test("a legal hold keeps the row, but the picture is never served again", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "x" });
  attach(env, 1, post, member.id, hash("a"));
  env.sqlite.prepare("INSERT INTO legal_holds (target_kind, target_id, created_at, created_by) VALUES ('user', ?, 0, ?)").run(member.id, owner.id);
  const db = forumDb(env);
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  await db.batch(deletePictureStatements(db, [hash("a")], id, owner.id, START));
  assert.equal(value(env, "SELECT COUNT(*) FROM attachments"), 1);
  assert.equal(revoked(env, hash("a")), 1);
});

test("no query joins more than five parts with UNION (D1 refuses six; the test database doesn't)", () => {
  const dir = new URL("../api/", import.meta.url);
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".js"))) {
    for (const [, sql = ""] of readFileSync(new URL(name, dir), "utf8").matchAll(/prepare\(([\s\S]*?)\)\s*\.?(?:bind|all|first|run|,)/g)) {
      assert.ok((sql.match(/\bUNION\b/g) ?? []).length < 5, `${name}: ${sql.slice(0, 120)}`);
    }
  }
});

test("a removal with nothing picked doesn't stop the clock while a named picture is still up", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "x" });
  attach(env, 1, post, member.id, hash("a"));
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  assert.equal((await act(env, owner, id, "remove", { postIds: [] })).status, 400);
  assert.equal(value(env, "SELECT status FROM ncii_requests WHERE id = ?", id), "open");
});

const linkPost = (env, by) => seedPost(env.sqlite, { authorId: by, body: "https://example.com/x" });

test("a remove that a decline overtakes deletes nothing", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "x" });
  attach(env, 1, post, member.id, hash("a"));
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  const [removed, declined] = await Promise.all([act(env, owner, id, "remove", { postIds: [post] }), act(env, owner, id, "decline")]);
  assert.equal([removed.status, declined.status].filter((status) => status === 200).length, 1, "exactly one decision wins");
  const gone = Number(value(env, "SELECT COUNT(*) FROM attachments")) === 0;
  assert.equal(gone, removed.status === 200);
  assert.equal(value(env, "SELECT status FROM ncii_requests WHERE id = ?", id), removed.status === 200 ? "removed" : "declined");
});

test("somebody else's claim holds for a minute, and a dead one doesn't lock the request", async () => {
  const { env, owner, member } = await setup();
  const post = linkPost(env, member.id);
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  const real = Math.floor(Date.now() / 1000);
  env.sqlite.prepare("UPDATE ncii_requests SET deciding_at = ?").run(real);
  assert.equal((await act(env, owner, id, "remove", { postIds: [post] })).status, 409);
  assert.deepEqual([value(env, "SELECT visibility FROM posts WHERE id = ?", post), value(env, "SELECT status FROM ncii_requests")], ["public", "open"]);
  env.sqlite.prepare("UPDATE ncii_requests SET deciding_at = ?").run(real - 61);
  assert.equal((await act(env, owner, id, "remove", { postIds: [post] })).status, 200);
});

test("huge junk requests can't use up the room of a small one, and skipped ones don't block the line", async () => {
  const { env, member } = await setup();
  for (let round = 0; round < 6; round += 1) {
    const ids = Array.from({ length: 20 }, () => linkPost(env, member.id));
    await fileRemovalRequest(env, null, filing(ids.map((post) => `/posts/${post}`).join(" ")), START + round);
  }
  const real = await fileRemovalRequest(env, null, filing(`/posts/${linkPost(env, member.id)}`), START + 6);
  await alertDue(env, START + 11 * 60); // the flood's bundled alert
  for (let minute = 0; minute < 5; minute += 1) await hideWaiting(env, START + 25 * HOUR + minute * 60);
  assert.ok(value(env, "SELECT held_at FROM ncii_requests WHERE id = ?", real.id));
  assert.equal(value(env, "SELECT COUNT(*) FROM posts WHERE visibility = 'hidden'"), 61);
});

test("profile pictures count toward the daily limit, and an emoji waits for a person", async () => {
  const { env, member } = await setup();
  for (let round = 0; round < 4; round += 1) {
    const names = [];
    for (let n = 0; n < 20; n += 1) {
      const one = await person(env, "member");
      env.sqlite.prepare("UPDATE users SET avatar_data = x'00', avatar_mime = 'image/png', avatar_updated_at = 1, avatar_version = '1', avatar_status = 'approved' WHERE id = ?").run(one.id);
      names.push(`/users/${one.username}`);
    }
    await fileRemovalRequest(env, null, filing(names.join(" ")), START + round);
  }
  for (let minute = 0; minute < 5; minute += 1) await hideWaiting(env, START + 25 * HOUR + minute * 60);
  assert.equal(value(env, "SELECT COUNT(*) FROM revoked_attachment_hashes"), 60);
  env.sqlite.prepare("INSERT INTO community_emoji (id, name, mime, data, hash, version, uploader_id, created_at) VALUES (9, 'wave', 'image/png', x'00', ?, 'v1', ?, 0)").run(hash("c"), member.id);
  const emoji = await fileRemovalRequest(env, null, filing("/api/emoji/i/9"), START);
  await hideWaiting(env, START + 26 * HOUR);
  assert.deepEqual([value(env, "SELECT held_at FROM ncii_requests WHERE id = ?", emoji.id), value(env, "SELECT COUNT(*) FROM revoked_attachment_hashes WHERE hash = ?", hash("c"))], [null, 0]);
});

test("declining keeps a block staff put on the same picture", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "x" });
  attach(env, 1, post, member.id, hash("a"));
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  await hideWaiting(env, START + 25 * HOUR);
  env.sqlite.prepare("UPDATE revoked_attachment_hashes SET revoked_by = ?").run(owner.id);
  assert.equal((await act(env, owner, id, "decline")).status, 200);
  assert.equal(value(env, "SELECT COUNT(*) FROM revoked_attachment_hashes"), 1);
});

test("a real request behind a pile of junk is still listed, and rings with the pile", async () => {
  const { env, owner } = await setup();
  for (let n = 0; n < 60; n += 1) await fileRemovalRequest(env, null, filing("junk"), START + n);
  const real = await fileRemovalRequest(env, null, filing("the real one"), START + 100);

  const first = await (await call(env, "/api/admin/take-it-down", { session: owner.session })).json();
  assert.deepEqual([first.openCount, first.next, first.requests.length], [61, 50, 50]);
  const second = await (await call(env, "/api/admin/take-it-down?skip=50", { session: owner.session })).json();
  assert.deepEqual([second.next, second.requests.some((one) => one.id === real.id)], [null, true]);
  await alertDue(env, START + 13 * HOUR);
  assert.equal(value(env, "SELECT COUNT(*) FROM ncii_requests WHERE next_alert_at <= ?", START + 13 * HOUR), 0);
});

test("a removed profile picture can't be uploaded again as the same file", async () => {
  const { env, owner, member } = await setup();
  env.sqlite.prepare("UPDATE users SET avatar_data = x'0102', avatar_mime = 'image/png', avatar_updated_at = 1, avatar_version = '1', avatar_status = 'approved' WHERE id = ?").run(member.id);
  const { id } = await fileRemovalRequest(env, null, filing(`/users/${member.username}`), START);
  assert.equal((await act(env, owner, id, "remove", { pictures: [`avatar:${member.id}:1`] })).status, 200);
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array([1, 2])))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  assert.equal(value(env, "SELECT COUNT(*) FROM ncii_hashes WHERE hash = ?", digest), 1);
});

test("a long run of made-up site names is read quickly, and other sites still don't count", () => {
  const started = performance.now();
  const hostile = readPlaces("ab.".repeat(22_000), "https://wempos-forum.com");
  // About 7 seconds before the fix, a few milliseconds after it.
  assert.ok(performance.now() - started < 1000);
  assert.deepEqual(hostile.posts, []);
  assert.deepEqual(readPlaces("x..evil.com/posts/5 see:wempos-forum.com/posts/6", "https://wempos-forum.com").posts, [6]);
});

test("with no alert email, no push and nobody reading any inbox, the clock still rings the bell and hides", async () => {
  const env = makeEnv({ CAPTCHA: "off", SITE_ORIGIN: "https://wempos-forum.com" });
  const owner = await person(env, "admin");
  const member = await person(env, "member");
  const post = seedPost(env.sqlite, { authorId: member.id, body: "pic" });
  attach(env, 1, post, member.id, hash("a"));
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  const bells = () => Number(value(env, "SELECT COUNT(*) FROM notifications WHERE user_id = ?", owner.id));
  assert.equal(bells(), 1, "the bell rings at once");
  for (let hour = 1; hour < 24; hour += 1) await runRemovalClock(env, START + hour * HOUR);
  assert.ok(bells() > 1, "and again later");
  assert.equal(visibility(env, post), "public");
  await runRemovalClock(env, START + 24 * HOUR);
  assert.equal(visibility(env, post), "hidden");
  assert.equal(revoked(env, hash("a")), 1);
  assert.equal(value(env, "SELECT status FROM ncii_requests WHERE id = ?", id), "open", "a person still decides");
  assert.equal((await queue(env, owner)).alerts.unreachable, true, "and the screen says nobody can be reached outside the forum");
});

// The free plan allows 50 database queries per invocation, and D1 counts every
// statement in a batch. Fingerprinting a big picture on the way adds a few.
test("the biggest kind of removal stays well inside the query limit", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "original" });
  attach(env, 1, post, member.id, hash("a"));
  for (const [n, letter] of ["b", "c"].entries()) attach(env, n + 2, seedPost(env.sqlite, { authorId: member.id, body: "copy" }), member.id, hash(letter));
  env.sqlite.prepare("UPDATE users SET avatar_data = x'0102', avatar_mime = 'image/png', avatar_updated_at = 1, avatar_version = '1', avatar_status = 'approved' WHERE id = ?").run(member.id);
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post} /users/${member.username}`), START);
  env.sqlite.prepare("INSERT INTO removal_suspects (request_id, image_key, verdict, score, created_at) VALUES (?, ?, 'copy', 1, 0), (?, ?, 'copy', 1, 0)").run(id, hash("b"), id, hash("c"));
  const db = env.FORUM_DB;
  const prepare = db.prepare.bind(db);
  let sent = 0;
  db.prepare = (sql) => { sent += 1; return prepare(sql); };
  assert.deepEqual(await hideWaiting(env, START + 24 * HOUR), [id]);
  const hiding = sent;
  sent = 0;
  const avatar = `avatar:${member.id}:1`;
  assert.equal((await act(env, owner, id, "remove", { postIds: [post], pictures: [avatar, hash("b")], keep: [hash("c")] })).status, 200);
  assert.ok(hiding <= 25, `hiding took ${hiding}`);
  assert.ok(sent <= 45, `removing took ${sent}`);
  const blocked = env.sqlite.prepare("SELECT hash FROM revoked_attachment_hashes").all().map((row) => row.hash);
  assert.ok(blocked.includes(hash("b")), "the copy we removed stays blocked");
  assert.ok(!blocked.includes(hash("c")), "and the picture we kept is back");
});

const restore = (env, who, post) => {
  const release = env.sqlite.prepare("SELECT id FROM mod_holds WHERE target_id = ? AND released_at IS NULL").all(post).map((row) => row.id);
  return call(env, "/api/admin/posts/unhide", { method: "POST", session: who.session, body: { ids: [post], release, reason: "looks fine to me" } });
};

test("what the clock or a removal hid doesn't come back through the normal restore", async () => {
  const { env, owner, member } = await setup();
  const admin = await person(env, "moderator");
  const post = linkPost(env, member.id);
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  await hideWaiting(env, START + 25 * HOUR);
  assert.equal(visibility(env, post), "hidden");
  await restore(env, admin, post);
  await restore(env, owner, post);
  assert.equal(visibility(env, post), "hidden", "while it waits for a decision");
  assert.equal((await act(env, owner, id, "remove", { postIds: [post] })).status, 200);
  await restore(env, admin, post);
  await restore(env, owner, post);
  assert.equal(visibility(env, post), "hidden", "after the decision");
});

test("a removed picture kept by a legal hold can't be opened from the request any more", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "x" });
  attach(env, 1, post, member.id, hash("a"));
  env.sqlite.prepare("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, ?)").run(uuid(1), Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"));
  env.sqlite.prepare("INSERT INTO legal_holds (target_kind, target_id, created_at, created_by) VALUES ('user', ?, 0, ?)").run(member.id, owner.id);
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  const show = () => call(env, `/api/admin/take-it-down/${id}/picture?key=${hash("a")}`, { session: owner.session });
  assert.equal((await show()).status, 200);
  assert.equal((await act(env, owner, id, "remove", { postIds: [post] })).status, 200);
  assert.equal(value(env, "SELECT COUNT(*) FROM attachments"), 1, "the legal hold keeps the row");
  assert.equal((await show()).status, 404);
});

test("a blocked emoji kept by a legal hold isn't served", async () => {
  const { env, owner, member } = await setup();
  env.sqlite.prepare("INSERT INTO community_emoji (id, name, mime, data, hash, version, uploader_id, created_at, status) VALUES (9, 'wave', 'image/png', x'89504e470d0a1a0a0000000d49484452', ?, 'v1', ?, 0, 'approved')").run(hash("c"), member.id);
  env.sqlite.prepare("INSERT INTO legal_holds (target_kind, target_id, created_at, created_by) VALUES ('user', ?, 0, ?)").run(member.id, owner.id);
  const emoji = () => call(env, "/api/emoji/i/9", {});
  assert.equal((await emoji()).status, 200);
  const db = forumDb(env);
  const { id } = await fileRemovalRequest(env, null, filing("/api/emoji/i/9"), START);
  await db.batch(deletePictureStatements(db, [hash("c")], id, owner.id, START));
  assert.equal(value(env, "SELECT COUNT(*) FROM community_emoji"), 1);
  assert.equal((await emoji()).status, 404);
});

test("a profile picture removed as an altered copy can't be uploaded again either", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.sqlite, { authorId: member.id, body: "x" });
  attach(env, 1, post, member.id, hash("a"));
  env.sqlite.prepare("UPDATE users SET avatar_data = x'0102', avatar_mime = 'image/png', avatar_updated_at = 1, avatar_version = '1', avatar_status = 'approved' WHERE id = ?").run(member.id);
  const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
  assert.equal((await act(env, owner, id, "remove", { postIds: [post] })).status, 200);
  const key = `avatar:${member.id}:1`;
  env.sqlite.prepare("INSERT INTO removal_suspects (request_id, image_key, verdict, score, created_at) VALUES (?, ?, 'copy', 1, 0)").run(id, key);
  assert.equal((await act(env, owner, id, "copies", { remove: [key] })).status, 200);
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array([1, 2])))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  assert.equal(value(env, "SELECT COUNT(*) FROM ncii_hashes WHERE hash = ?", digest), 1);
});

test("a copy a person kept isn't blocked by a hide that was already on its way", async () => {
  const { env } = await setup();
  const db = forumDb(env);
  const { id } = await fileRemovalRequest(env, null, filing("x"), START);
  env.sqlite.prepare("INSERT INTO removal_suspects (request_id, image_key, verdict, score, created_at, state) VALUES (?, ?, 'copy', 1, 0, 'kept'), (?, ?, 'copy', 1, 0, 'open')").run(id, hash("a"), id, hash("b"));
  await db.batch(revokeStatements(db, "removal_suspects", id, [hash("a"), hash("b")], START));
  assert.deepEqual([revoked(env, hash("a")), revoked(env, hash("b"))], [0, 1]);
});

test("requests whose hide keeps failing don't hold up the ones behind them", async () => {
  const { env, member } = await setup();
  const bad = [linkPost(env, member.id), linkPost(env, member.id)];
  for (const [n, post] of bad.entries()) await fileRemovalRequest(env, null, filing(`/posts/${post}`), START + n);
  const good = linkPost(env, member.id);
  await fileRemovalRequest(env, null, filing(`/posts/${good}`), START + 5);
  env.sqlite.exec(`CREATE TRIGGER broken BEFORE UPDATE OF visibility ON posts WHEN NEW.id IN (${bad.join(",")}) BEGIN SELECT RAISE(ABORT, 'broken'); END`);
  for (let minute = 0; minute < 2; minute += 1) await hideWaiting(env, START + 25 * HOUR + minute * 60);
  assert.equal(visibility(env, good), "hidden");
  env.sqlite.exec("DROP TRIGGER broken");
  await hideWaiting(env, START + 25 * HOUR + 700);
  assert.deepEqual(bad.map((post) => visibility(env, post)), ["hidden", "hidden"], "tried again later");
});

// What migration 0180 does to the open requests it finds.
const fromBeforeTheClock = (env, post, createdAt) => Number(env.sqlite.prepare(
  "INSERT INTO ncii_requests (locations, details, acting_for, good_faith, signature, contact, created_at, due_at, next_alert_at, hide_after) " +
    "VALUES (?, '', 'self', 1, 'Sam', 'sam@example.com', ?, ?, ?, ?)",
).run(`/posts/${post}`, createdAt, createdAt + 48 * HOUR, createdAt, createdAt + 24 * HOUR).lastInsertRowid);

test("requests from before the clock ring first, and each gets a full day from that alert", async () => {
  const { env, mails, owner, member } = await setup();
  const [old, recent, answered] = [linkPost(env, member.id), linkPost(env, member.id), linkPost(env, member.id)];
  fromBeforeTheClock(env, old, START - 240 * HOUR);
  fromBeforeTheClock(env, recent, START - 2 * HOUR);
  const declined = fromBeforeTheClock(env, answered, START - 240 * HOUR);
  await hideWaiting(env, START);
  assert.equal(visibility(env, old), "public", "never before anybody was told");
  await runRemovalClock(env, START);
  assert.equal(mails.length, 1, "one alert for all of them");
  assert.equal((await act(env, owner, declined, "decline")).status, 200);
  await runRemovalClock(env, START + 24 * HOUR - 60);
  assert.deepEqual([old, recent, answered].map((post) => visibility(env, post)), ["public", "public", "public"]);
  await runRemovalClock(env, START + 24 * HOUR);
  assert.deepEqual([old, recent, answered].map((post) => visibility(env, post)), ["hidden", "hidden", "public"]);
});

test("a request the older form filed after the migration gets a clock too", async () => {
  const { env, mails, member } = await setup();
  const post = linkPost(env, member.id);
  const id = fromBeforeTheClock(env, post, START);
  env.sqlite.prepare("UPDATE ncii_requests SET next_alert_at = NULL, hide_after = NULL WHERE id = ?").run(id);
  await runRemovalClock(env, START + 60);
  assert.equal(mails.length, 1);
  await runRemovalClock(env, START + 60 + 24 * HOUR);
  assert.equal(visibility(env, post), "hidden");
});

// ---- the picture service (IMAGES) is missing, broken or silent -------------

const answering = (output) => { const chain = { transform: () => chain, output }; return { input: () => chain }; };
const SERVICES = [
  ["missing", undefined],
  ["throwing", { input: () => { throw new Error("binding error"); } }],
  ["out of free uses", answering(async () => { throw new Error("9422: quota"); })],
  ["sending nonsense", answering(async () => ({ response: () => new Response("nope") }))],
  ["never answering", answering(() => new Promise(() => {}))],
];
const pngHeader = () => {
  const header = Buffer.alloc(33);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(header);
  header.writeUInt32BE(200, 16); header.writeUInt32BE(150, 20);
  return header;
};
async function withPicture(IMAGES) {
  const world = await setup();
  const { env, member } = world;
  Object.assign(env, { IMAGES });
  const [post, copy] = [1, 2].map((n) => {
    const id = seedPost(env.sqlite, { authorId: member.id, body: "x" });
    attach(env, n, id, member.id, hash("a"));
    env.sqlite.prepare("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, ?)").run(uuid(n), pngHeader());
    return id;
  });
  return { ...world, post, copy };
}
// Lets a silent service run into the time limit without waiting for it.
const hurry = (t) => {
  const real = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (run, ms, ...rest) => real(run, ms === SCALE_TIMEOUT_MS ? 1 : ms, ...rest));
};

for (const [name, service] of SERVICES) {
  test(`picture service ${name}: a request is still filed, alerted, hidden at 24 hours and removed with its copies`, async (t) => {
    hurry(t);
    t.mock.method(console, "warn", () => {});
    const { env, mails, owner, post, copy } = await withPicture(service);
    const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
    assert.equal(mails.length, 1);
    await runPictureSearch(env, START + 60);
    await runRemovalClock(env, START + 24 * HOUR);
    assert.equal(visibility(env, post), "hidden");
    assert.equal(revoked(env, hash("a")), 1);
    assert.equal((await act(env, owner, id, "remove", { postIds: [post] })).status, 200);
    assert.equal(value(env, "SELECT status FROM ncii_requests WHERE id = ?", id), "removed");
    assert.equal(value(env, "SELECT COUNT(*) FROM attachments WHERE hash = ?", hash("a")), 0, `post ${copy}'s copy too`);
  });

  test(`picture service ${name}: a removal in the first minute works too`, async (t) => {
    hurry(t);
    t.mock.method(console, "warn", () => {});
    const { env, owner, post } = await withPicture(service);
    const { id } = await fileRemovalRequest(env, null, filing(`/posts/${post}`), START);
    assert.equal((await act(env, owner, id, "remove", { postIds: [post] })).status, 200);
    assert.equal(value(env, "SELECT COUNT(*) FROM attachments WHERE hash = ?", hash("a")), 0);
  });
}

test("without the picture service nothing leaves the waiting line, and a reported picture that failed gets new tries", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { env, post } = await withPicture(undefined);
  const waiting = () => Number(value(env, "SELECT COUNT(*) FROM print_queue WHERE image_key = ?", hash("a")));
  assert.equal(await pictureWork(env, START), null);
  assert.equal(waiting(), 1);
  let broken = true;
  Object.assign(env, { IMAGES: answering(async () => { if (broken) throw new Error("down"); return { response: () => new Response(pixels(1)) }; }) });
  for (let hour = 1; hour < 5; hour += 1) await pictureWork(env, START + hour * HOUR);
  assert.equal(value(env, "SELECT state FROM image_prints WHERE image_key = ?", hash("a")), "failed");
  await fileRemovalRequest(env, null, filing(`/posts/${post}`), START + 6 * HOUR);
  broken = false;
  assert.equal(await pictureWork(env, START + 6 * HOUR), "done");
});
