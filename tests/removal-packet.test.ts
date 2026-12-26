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

// The prepared CyberTipline report (api/removal-packet.ts, 18 USC 2258A):
// owner only, reads only, no pictures, loud when nothing is on hold yet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { forgeSession, makeRequest, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { fileRemovalRequest } from "../api/removal-clock.ts";
import { handleRemovalPacketRoute, type PacketFields } from "../api/removal-packet.ts";

const START = 1_800_000_000; // 2027-01-15 08:00:00 UTC
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hash = (letter: string) => letter.repeat(64);

async function person(env: TestEnv, username: string, role = "member") {
  const id = await seedUser(env.__sqlite, { username, role, facts: false });
  return { id, username, session: forgeSession(env.__sqlite, id) };
}
const run = (env: TestEnv, sql: string, ...args: (string | number | null)[]) => env.__sqlite.prepare(sql).run(...args);
const attach = (env: TestEnv, n: number, post: number, by: number, key: string) =>
  run(env, "INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, source_kind, hash) VALUES (?, ?, ?, ?, 'image/png', 'v1', 'approved', 'upload', ?)", uuid(n), post, by, START - 50, key);

// A request about one post; its picture is also on another post, in a private
// message, and (altered) on a third.
async function setup(drill = false) {
  const env = makeEnv({ CAPTCHA: "off", SITE_ORIGIN: "https://wempos-forum.com" });
  const owner = await person(env, "bossy", "admin");
  const [author, reposter, sender, receiver] = [await person(env, "poster"), await person(env, "reposter"), await person(env, "sender"), await person(env, "receiver")];
  const post = seedPost(env.__sqlite, { authorId: author.id, body: "x" });
  const reply = seedPost(env.__sqlite, { authorId: author.id, body: "y", parentId: post });
  const copy = seedPost(env.__sqlite, { authorId: reposter.id, body: "z" });
  run(env, "UPDATE posts SET created_at = ?", START - 100);
  attach(env, 1, post, author.id, hash("a"));
  attach(env, 2, copy, reposter.id, hash("a"));
  attach(env, 3, copy, reposter.id, hash("b"));
  run(env, "INSERT INTO dm_threads (id, user_a, user_b, created_at) VALUES (77, ?, ?, 0)", sender.id, receiver.id);
  run(env, "INSERT INTO dm_images (id, uploader_id, thread_id, mime, hash, created_at) VALUES (?, ?, 77, 'image/png', ?, 0)", uuid(9), sender.id, hash("a"));
  run(env, "INSERT INTO account_emails (user_id, email, consent_version, verified_at, created_at) VALUES (?, 'poster@example.org', '1', 0, 0)", author.id);
  run(env, "INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'US', 'FL', '18+', 0)", author.id);
  const { id } = await fileRemovalRequest(env, null, {
    locations: `https://wempos-forum.com/posts/${post} and /posts/${post}#reply-${reply} and https://wempos-forum.com/api/attachments/${uuid(1)}, also /posts/999`,
    details: `see https://elsewhere.example/pic.png and /api/attachments/${uuid(1)} please`, actingFor: "behalf", signature: "Sam Example", contact: "sam@example.com",
    source: "form", missing: [], mailKey: null, drill,
  }, START);
  run(env, "INSERT INTO removal_suspects (request_id, image_key, verdict, score, created_at) VALUES (?, ?, 'copy', 0.9, 0)", id, hash("b"));
  return { env, owner, author, reposter, sender, receiver, post, reply, copy, id };
}
async function packet(env: TestEnv, session: ForgedSession | null, id: number, query = "", method = "GET"): Promise<Response> {
  const path = `/api/admin/take-it-down/${id}/packet`;
  const answer = await handleRemovalPacketRoute(makeRequest(path + query, { session, method }), env, path, method);
  assert.ok(answer);
  return answer;
}
const read = async (env: TestEnv, session: ForgedSession, id: number, query = "") => (await packet(env, session, id, query)).json<{ text: string; fields: PacketFields }>();
const status = (code: number) => (error: unknown) => (error as { status?: number }).status === code;

test("only the owner gets it, only with GET", async () => {
  const { env, owner, author, id } = await setup();
  const admin = await person(env, "helper", "moderator");
  run(env, "INSERT INTO removal_responders (user_id, added_by, created_at) VALUES (?, ?, 0)", admin.id, owner.id);
  await assert.rejects(packet(env, null, id), status(401));
  for (const who of [author, admin]) await assert.rejects(packet(env, who.session, id), status(403));
  await assert.rejects(packet(env, owner.session, 12345), status(404));
  await assert.rejects(packet(env, owner.session, id, "", "POST"), status(405));
  assert.equal(await handleRemovalPacketRoute(makeRequest("/api/admin/take-it-down"), env, "/api/admin/take-it-down", "GET"), null);
  assert.equal((await packet(env, owner.session, id)).headers.get("Cache-Control"), "no-store");
});

test("posts, accounts, times and copies are all there, in UTC", async () => {
  const { env, owner, author, reposter, sender, post, reply, copy, id } = await setup();
  const { text, fields } = await read(env, owner.session, id);
  assert.equal(fields.times.received, "2027-01-15 08:00:00 UTC");
  assert.deepEqual(fields.posts, [
    { id: post, url: `https://wempos-forum.com/posts/${post}`, authorId: author.id, username: "poster", postedAt: "2027-01-15 07:58:20 UTC", visibility: "public", pictures: [hash("a")], hold: null },
    { id: reply, url: `https://wempos-forum.com/posts/${post}#reply-${reply}`, authorId: author.id, username: "poster", postedAt: "2027-01-15 07:58:20 UTC", visibility: "public", pictures: [], hold: null },
  ]);
  assert.deepEqual(fields.missingPosts, [999]);
  assert.deepEqual(fields.pictures, [{ key: hash("a"), sha256: hash("a"), altered: false, exactCopies: 2 }, { key: hash("b"), sha256: hash("b"), altered: true, exactCopies: 1 }]);
  assert.match(text, new RegExp(`post ${copy}, by reposter \\(account ${reposter.id}\\)`));
  const known = fields.accounts.find((account) => account.id === author.id);
  assert.deepEqual([known?.email, known?.country, known?.region, known?.signupCountry], ["poster@example.org", "US", "FL", null]);
  assert.equal(fields.accounts.length, 3);
  assert.ok(fields.accounts.some((account) => account.id === sender.id));
  assert.match(text, /Email: not stored/);
  assert.match(text, /IP addresses: not stored/);
  assert.match(text, /offset \+00:00/);
});

test("it says it wasn't sent, how to report, and never what a picture shows", async () => {
  const { env, owner, id } = await setup();
  const { text, fields } = await read(env, owner.session, id);
  assert.equal(fields.sent, false);
  assert.match(text, /^DRAFT REPORT FOR THE CYBERTIPLINE\. NOT SENT\./);
  assert.match(text, /IT HAS NOT BEEN SENT TO ANYONE/);
  for (const part of ["https://report.cybertip.org/", "1-800-843-5678", "call 911", "doesn't say what any picture shows"]) assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /abuse material|pornograph|CSAM|illegal|\u2014/i);
});

test("no picture links, and a private message only gives its uploader", async () => {
  const { env, owner, sender, receiver, id } = await setup();
  for (const query of ["", "?requester=1"]) {
    const body = JSON.stringify(await read(env, owner.session, id, query));
    assert.doesNotMatch(body, /\/api\/|elsewhere\.example|00000000-0000|data:image/);
    assert.ok(body.includes(`in a private message, uploaded by account ${sender.id}`));
    assert.ok(!body.includes(receiver.username) && !/thread|\b77\b/.test(JSON.stringify((JSON.parse(body) as { fields: PacketFields }).fields.places)));
  }
  const { fields } = await read(env, owner.session, id);
  assert.equal(fields.pictureLinks, 1);
  assert.deepEqual(fields.places.find((place) => place.kind === "message"), { key: hash("a"), kind: "message", postId: null, userId: sender.id, username: null, uploadedAt: null });
});

test("the requester's data only comes when asked for", async () => {
  const { env, owner, id } = await setup();
  const plain = JSON.stringify(await read(env, owner.session, id));
  assert.doesNotMatch(plain, /Sam Example|sam@example\.com/);
  assert.match(plain, /\?requester=1/);
  const { text, fields } = await read(env, owner.session, id, "?requester=1");
  assert.deepEqual(fields.requester, { actingFor: "someone they act for", name: "Sam Example", contact: "sam@example.com", details: "see [link left out] and [link left out] please" });
  assert.match(text, /OPTIONAL\. This is the data of the person shown/);
});

test("missing legal holds are loud, and an account hold covers its posts", async () => {
  const { env, owner, author, reposter, sender, post, id } = await setup();
  const before = (await read(env, owner.session, id)).text;
  for (const what of [`post ${post}`, `account ${author.id} (poster)`, `account ${reposter.id} (reposter)`]) assert.ok(before.includes(`!!! NO LEGAL HOLD on ${what}.`), what);
  assert.match(before, /PUT THE HOLDS ON NOW/);
  for (const who of [author, reposter, sender]) run(env, "INSERT INTO legal_holds (target_kind, target_id, created_at) VALUES ('user', ?, 0)", who.id);
  const { text, fields } = await read(env, owner.session, id);
  assert.deepEqual(fields.posts.map((item) => item.hold), ["account", "account"]);
  assert.doesNotMatch(text, /!!!/);
  assert.match(text, new RegExp(`Held: post ${post} \\(through its author's account\\)`));
});

test("reading it changes nothing, stays small, and never gives a drill away", async () => {
  const { env, owner, id } = await setup(true);
  const changes = () => Number(env.__sqlite.prepare("SELECT total_changes() AS n").get()?.n);
  const db = env.FORUM_DB;
  const prepare = db.prepare.bind(db);
  let sent = 0;
  db.prepare = (sql: string) => { sent += 1; return prepare(sql); };
  const before = changes();
  const body = JSON.stringify(await read(env, owner.session, id, "?requester=1"));
  assert.equal(changes(), before);
  assert.ok(sent <= 12, `${sent} queries`);
  assert.doesNotMatch(body, /drill/i);
});
