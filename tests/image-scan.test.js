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

// The picture scanner (docs/image-scanner.md) against a pretend provider that
// answers whatever the test says. Every picture here is a grey dot, and
// nothing is ever sent anywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { scanUpload } from "../api/core/image-scan.js";
import { writePosts } from "../api/import/write-posts.js";
import { resetR2UsageForTests } from "../api/core/media-store.js";
import { createImportJob, writeMembers } from "../api/import/writer.js";
import worker from "../worker.js";
import { ANN, BOB, OWNER, forum } from "./helpers/forum.js";
import { fakeBucket } from "./helpers/media.js";
import { png } from "./helpers/png.js";

const ON = Object.freeze({
  IMAGE_SCAN: "on", IMAGE_SCAN_USERNAME: "user", IMAGE_SCAN_PASSWORD: "made up",
  IMAGE_SCAN_ALERT_EMAILS: "adult@example.com, backup@example.com", RESEND_API_KEY: "made up", MAIL_FROM: "forum@example.com",
});
const dot = (shade = 0) => png({ shade });
const hashOf = (bytes) => createHash("sha256").update(bytes).digest("hex");
const minute = (n) => Date.UTC(2026, 11, 26, 5, n);
// The minute job closes a forum whose own files don't load.
const FILES = { fetch: async ({ url }) => new Response("", { headers: { "Content-Type": url.endsWith(".js") ? "text/javascript" : "text/html" } }) };

/** What the provider sends back: a class of picture, a status code, or "throw" and "another picture". */
function pretendProvider() {
  const provider = { answer: "no-known-match", asked: [], mails: [], mailWorks: true };
  const scan = async (url, { headers, body }) => {
    provider.asked.push({ url, headers: new Headers(headers), bytes: body });
    const { answer } = provider;
    if (answer === "throw") throw new TypeError("network");
    if (typeof answer === "number") return Response.json({ detail: "no" }, { status: answer });
    const other = answer === "another picture";
    return Response.json({
      sha256_hex: other ? "0".repeat(64) : hashOf(body).toUpperCase(),
      classification: other ? "no-known-match" : answer, match_type: answer === "csam" ? "near" : null,
    });
  };
  const mail = async (url, { body }) => {
    if (!provider.mailWorks) return new Response("", { status: 500 });
    provider.mails.push(JSON.parse(body));
    return Response.json({ id: "x" });
  };
  return { provider, bindings: { IMAGE_SCAN_FETCH: scan, MAIL_FETCH: mail } };
}

async function setup(settings = ON) {
  const here = await forum();
  const { provider, bindings } = pretendProvider();
  Object.assign(here.env, { ASSETS: FILES }, bindings, settings);
  const count = (table) => here.run(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
  const tick = (at) => worker.scheduled({ cron: "* * * * *", scheduledTime: at }, here.env);
  return { ...here, provider, count, tick };
}

function form(fields) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, ArrayBuffer.isView(value) ? new Blob([value]) : value);
  return data;
}
let names = 0;
const DOORS = Object.freeze({
  gif: (who, bytes) => who("gifs", "POST", form({ gif: bytes })),
  avatar: (who, bytes) => who("me/avatar", "POST", form({ avatar: bytes })),
  emoji: (who, bytes) => who("emoji", "POST", form({ name: `dot_${names += 1}`, image: bytes })),
  attachment: (who, bytes) => who("posts", "POST", form({ body: "hi", images: bytes })),
});
async function everyDoor(who, bytes) {
  const answers = {};
  for (const [door, upload] of Object.entries(DOORS)) answers[door] = await upload(who, bytes(door));
  return answers;
}
const stored = ({ count }) => count("attachments") + count("gifs") + count("community_emoji") +
  count("users WHERE avatar_mime IS NOT NULL OR pending_avatar_mime IS NOT NULL");
const statuses = (answers) => new Set(Object.values(answers).map(({ status }) => Math.floor(status / 100)));
const verdictOn = (run, bytes) => run("SELECT verdict FROM image_scans WHERE hash = ?", hashOf(bytes))[0]?.verdict;

// ---- switched off ------------------------------------------------------------------

test("off, it asks nobody anything and doesn't need its tables", async () => {
  for (const settings of [{}, { ...ON, IMAGE_SCAN: undefined }]) {
    const here = await setup(settings);
    for (const table of ["image_scan_hold_chunks", "image_scan_holds", "image_scan_progress", "image_scans"]) here.run(`DROP TABLE ${table}`);
    assert.deepEqual(statuses(await everyDoor(here.ann, () => dot())), new Set([2]));
    await here.tick(minute(5));
    assert.equal(here.provider.asked.length, 0);
  }
});

// ---- uploads -----------------------------------------------------------------------

test("a clear picture goes through, and the provider gets exactly the stored bytes", async () => {
  const { ann, provider, run } = await setup();
  assert.deepEqual(statuses(await everyDoor(ann, () => png({ text: "taken at home" }))), new Set([2]));
  assert.equal(provider.asked.length, 4);
  const [{ url, headers, bytes }] = provider.asked;
  assert.equal(url, "https://shield.projectarachnid.com/v1/media");
  assert.equal(headers.get("Authorization"), "Basic " + Buffer.from("user:made up").toString("base64"));
  assert.equal(headers.get("Content-Type"), "image/png");
  assert.deepEqual(bytes, dot(), "without its metadata");
  assert.equal(verdictOn(run, dot()), "clear");
});

test("no clear answer means nothing is stored, for staff too", async () => {
  const here = await setup();
  for (const answer of ["throw", 500, 401, 429, 415, "test", "something new", "another picture"]) {
    here.provider.answer = answer;
    for (const who of [here.ann, here.owner]) {
      const { status, body } = await DOORS.gif(who, dot());
      assert.deepEqual([status, body.code], [503, "image_check_down"], String(answer));
      assert.match(body.error, /try again/);
    }
  }
  assert.deepEqual(statuses(await everyDoor(here.owner, () => dot())), new Set([5]));
  assert.deepEqual([stored(here), here.count("posts"), here.count("image_scan_holds")], [0, 0, 0]);
});

test("switched on but not finished setting up, uploads are refused", async () => {
  for (const missing of ["IMAGE_SCAN_USERNAME", "IMAGE_SCAN_PASSWORD", "IMAGE_SCAN_ALERT_EMAILS", "RESEND_API_KEY", "MAIL_FROM"]) {
    const { ann, provider, tick } = await setup({ ...ON, [missing]: undefined });
    assert.equal((await DOORS.gif(ann, dot())).status, 503, missing);
    await tick(minute(0));
    assert.equal(provider.asked.length, 0, missing);
  }
  const { ann, run, count } = await setup();
  run("DROP TABLE image_scans");
  assert.equal((await DOORS.gif(ann, dot())).status, 503, "without the migration");
  assert.equal(count("gifs"), 0);
});

test("a match is refused at every upload, locked, told to the adults, and blocked from then on", async () => {
  for (const answer of ["csam", "harmful-abusive-material"]) {
    const here = await setup();
    const { run, owner, bob, provider, count } = here;
    provider.answer = answer;
    let shade = 0;
    const answers = await everyDoor(owner, () => dot(shade += 1));
    for (const [door, { status, body }] of Object.entries(answers)) assert.deepEqual([status, body.error], [400, "this image can't be posted here."], door);
    assert.equal(stored(here), 0);
    assert.deepEqual([count("image_scan_holds"), count("image_scan_holds WHERE alerted_at IS NULL")], [4, 0]);

    const [hold] = run("SELECT * FROM image_scan_holds ORDER BY id DESC LIMIT 1");
    assert.deepEqual([hold.source, hold.uploader_id, hold.uploader_name, hold.classification], ["attachment", OWNER, "Olu", answer]);
    const [kept] = run("SELECT data FROM image_scan_hold_chunks WHERE hold_id = ?", hold.id);
    assert.equal(hashOf(kept.data), hold.hash, "the locked copy is whole");
    assert.deepEqual(provider.mails.slice(0, 2).map(({ to }) => to), [["adult@example.com"], ["backup@example.com"]]);
    assert.equal(provider.mails.length, 8);
    for (const { text } of provider.mails) assert.ok(!text.includes("Olu") && !text.includes(hold.hash));

    const asked = provider.asked.length;
    assert.equal((await DOORS.gif(bob, dot(shade))).status, 400);
    assert.deepEqual([provider.asked.length, count("image_scan_holds")], [asked, 4], "from our own list this time");
  }
});

test("a match also takes down the copies that were already here", async () => {
  const here = await setup({});
  const { env, run, owner, ann, bob, provider } = here;
  await everyDoor(owner, () => dot(1));
  await DOORS.avatar(ann, dot(1));
  Object.assign(env, ON);
  provider.answer = "csam";
  assert.equal((await DOORS.gif(bob, dot(1))).status, 400);
  assert.equal(stored(here), 0);
  assert.equal(run("SELECT avatar_status FROM users WHERE id = ?", ANN)[0].avatar_status, null);
});

test("the locked copy outlives the uploader's account", async () => {
  const { run, ann, provider, count } = await setup();
  provider.answer = "csam";
  await DOORS.gif(ann, dot());
  run("DELETE FROM users WHERE id = ?", ANN);
  assert.deepEqual([count("image_scan_holds"), count("image_scan_hold_chunks")], [1, 1]);
});

test("an email that didn't go out is tried again on the hour, once", async () => {
  const { ann, provider, tick } = await setup();
  Object.assign(provider, { answer: "csam", mailWorks: false });
  assert.equal((await DOORS.gif(ann, dot())).status, 400);
  provider.mailWorks = true;
  await tick(minute(5));
  assert.equal(provider.mails.length, 0);
  await tick(minute(0));
  await tick(minute(0));
  assert.equal(provider.mails.length, 2);
});

test("an import hears whether asking again can help", async () => {
  const { env, provider, count } = await setup();
  const ask = async (answer) => {
    provider.answer = answer;
    return scanUpload(env, { bytes: dot(), mime: "image/png" }, hashOf(dot()), { source: "import", ref: "old post 5" });
  };
  assert.deepEqual([await ask("no-known-match"), await ask("throw"), await ask("something new"), await ask("csam")], ["clear", "down", "unsure", "match"]);
  assert.equal(count("image_scan_holds"), 1);
});

// ---- pictures that were already here ---------------------------------------------------

/** One picture in every place, stored while the scanner was off: the owner's are all the same dot. */
async function withStoredPictures(extra = {}) {
  const here = await setup(extra);
  const { env, run, owner, ann } = here;
  assert.deepEqual(statuses(await everyDoor(owner, () => dot(1))), new Set([2]));
  assert.equal((await DOORS.avatar(ann, dot(2))).status, 200);
  Object.assign(env, ON);
  return { ...here, picture: run("SELECT id, post_id FROM attachments")[0], gif: run("SELECT id FROM gifs")[0].id };
}
async function ticks({ tick }, from, to) {
  for (let n = from; n <= to; n += 1) await tick(minute(n));
}

test("stored pictures are checked one a minute, and the same bytes only once", async () => {
  const here = await withStoredPictures();
  await here.tick(minute(1));
  assert.equal(here.provider.asked.length, 1);
  await ticks(here, 2, 15);
  assert.equal(here.provider.asked.length, 2);
  assert.equal(stored(here), 5, "clear pictures stay");
});

test("a stored match is locked and then gone everywhere; the words stay", async () => {
  const here = await withStoredPictures();
  const { run, owner, ann, bob, provider, picture, gif } = here;
  provider.answer = "csam";
  await ticks(here, 1, 12);
  for (const path of [`attachments/${picture.id}`, `gifs/${gif}`, `avatars/${OWNER}`, `avatars/${ANN}`]) {
    for (const who of [owner, ann, bob]) assert.equal((await who(path)).status, 404, path);
  }
  const [hold] = run("SELECT * FROM image_scan_holds ORDER BY id LIMIT 1");
  assert.deepEqual([hold.source, hold.source_ref, hold.post_id, hold.uploader_id], ["attachment", picture.id, picture.post_id, OWNER]);
  assert.equal(run("SELECT visibility FROM posts WHERE id = ?", picture.post_id)[0].visibility, "public");
  assert.ok(provider.mails.length > 0);
});

test("a stored match without a hash of its own is gone too", async () => {
  const { run, owner, provider, picture, tick } = await withStoredPictures();
  run("UPDATE attachments SET hash = ''");
  provider.answer = "csam";
  await tick(minute(1));
  assert.equal((await owner(`attachments/${picture.id}`)).status, 404);
});

test("a picture on a held post keeps its row, but nobody sees it, waiting or not", async () => {
  for (const uploader of ["ann", "owner"]) {
    const here = await setup({});
    const { env, run, provider, count, tick } = here;
    await DOORS.attachment(here[uploader], dot());
    const [{ id, post_id: postId }] = run("SELECT id, post_id FROM attachments");
    run("INSERT INTO legal_holds (target_kind, target_id, created_at) VALUES ('post', ?, 1)", postId);
    assert.equal((await here.owner(`attachments/${id}`)).status, 200);
    Object.assign(env, ON);
    provider.answer = "csam";
    await tick(minute(1));
    assert.equal(count("attachments"), 1);
    for (const who of [here.owner, here.ann]) assert.equal((await who(`attachments/${id}`)).status, 404);
  }
});

test("only the waiting profile picture goes when only that one matched", async () => {
  const { env, run, bob, provider, tick } = await setup({});
  await DOORS.avatar(bob, dot(2));
  run("UPDATE users SET avatar_mime = 'image/png', avatar_data = ?, avatar_updated_at = 1, avatar_version = 'old' WHERE id = ?", dot(3), BOB);
  Object.assign(env, ON);
  provider.answer = "csam";
  await tick(minute(1));
  assert.deepEqual({ ...run("SELECT avatar_status, avatar_version, pending_avatar_mime FROM users WHERE id = ?", BOB)[0] },
    { avatar_status: "approved", avatar_version: "old", pending_avatar_mime: null });
});

test("while the provider is down the same picture waits, for an hour at most", async () => {
  const here = await setup({});
  const { env, run, ann, provider, tick, count } = here;
  for (const shade of [1, 2]) await DOORS.gif(ann, dot(shade));
  Object.assign(env, ON);
  provider.answer = 503;
  await ticks(here, 1, 60);
  assert.equal(count("image_scans"), 0, "still to do");
  await tick(minute(61));
  assert.equal(verdictOn(run, dot(1)), "unsure");
  provider.answer = "no-known-match";
  await tick(minute(62));
  assert.equal(verdictOn(run, dot(2)), "clear");
  await tick(Date.UTC(2027, 0, 1));
  assert.equal(verdictOn(run, dot(1)), "clear", "the month's start asks again");
});

test("a picture that keeps breaking the job is stepped over", async () => {
  const { env, run, ann, provider, tick } = await setup({});
  await DOORS.gif(ann, dot());
  Object.assign(env, ON);
  run("INSERT INTO image_scan_progress (source, last_row, tries) VALUES ('gif', 0, 3)");
  await tick(minute(1));
  assert.deepEqual([provider.asked.length, verdictOn(run, dot())], [0, "unsure"]);
});

test("clear pictures are asked about again after about three months", async () => {
  const here = await setup({});
  const { env, run, ann, provider, tick } = here;
  await DOORS.gif(ann, dot());
  Object.assign(env, ON);
  await tick(Date.UTC(2026, 11, 15));
  await tick(Date.UTC(2027, 1, 1));
  assert.equal(provider.asked.length, 1, "too soon");
  provider.answer = "csam";
  await tick(Date.UTC(2027, 3, 1));
  assert.deepEqual([provider.asked.length, verdictOn(run, dot()), stored(here)], [2, "match", 0]);
});

test("an imported picture only comes along when the scanner says it's clear", async () => {
  // Clear: in. A match: listed. No answer: the post waits for the next try, nothing is listed.
  for (const [answer, ...wanted] of [["no-known-match", 1, 0, 1], ["csam", 0, 1, 1], [500, 0, 0, 0]]) {
    const { env, provider, count } = await setup();
    provider.answer = answer;
    const jobId = await createImportJob(env, { source: "phpbb", communityName: "old" });
    await writeMembers(env, jobId, [{ sourceId: "m", displayName: "Mo", sourceUsername: "mo" }]);
    const post = { sourceId: "p", placeId: "x", authorId: "m", createdAt: 5, body: "look", topicId: null, images: [{ sourceId: "i", url: "https://old.example/i.png" }] };
    await writePosts(env, jobId, [post], async () => dot(3));
    assert.deepEqual([count("attachments"), count("import_missing"), count("import_posts")], wanted, String(answer));
  }
});

// ---- pictures that live only in R2 (docs/r2-migration.md, step 4) ------------------

async function withPicturesInR2() {
  resetR2UsageForTests();
  const trouble = { down: false };
  const bucket = fakeBucket(trouble);
  const here = await withStoredPictures({ MEDIA: bucket, MEDIA_STEP: "4" });
  assert.equal(bucket.objects.size, 4, "attachment, gif and two profile pictures");
  assert.equal(here.run("SELECT SUM(length(data)) AS n FROM attachment_chunks")[0].n, 0);
  return { ...here, trouble };
}
const hasAvatar = (run, id) => run("SELECT COALESCE(avatar_mime, pending_avatar_mime) AS mime FROM users WHERE id = ?", id)[0].mime !== null;

test("in R2 they are checked with their real bytes", async () => {
  const here = await withPicturesInR2();
  await ticks(here, 1, 15);
  assert.equal(here.provider.asked.length, 2);
  assert.ok(here.provider.asked.every(({ bytes }) => bytes.length > 0));
  assert.equal(stored(here), 5, "clear pictures stay");
});

test("a match in R2 is locked with its real bytes and gone everywhere", async () => {
  const here = await withPicturesInR2();
  const { run, count, provider } = here;
  provider.answer = "csam";
  await ticks(here, 1, 12);
  assert.equal(stored(here), 0);
  assert.ok(run("SELECT MIN(length(data)) AS n FROM image_scan_hold_chunks")[0].n > 0);
  assert.equal(count("r2_attachment_objects") + count("r2_gif_objects") + count("r2_avatar_objects"), 0);
});

test("a match also clears other members' profile pictures in R2, and nobody else's", async () => {
  const { env, run, ann, bob, provider } = await withPicturesInR2();
  env.IMAGE_SCAN = "off";
  await DOORS.avatar(ann, dot(7));
  await DOORS.avatar(bob, dot(8));
  env.IMAGE_SCAN = "on";
  provider.answer = "csam";
  assert.equal((await DOORS.gif(bob, dot(7))).status, 400);
  assert.deepEqual([ANN, BOB].map((id) => hasAvatar(run, id)), [false, true]);
});

test("a picture R2 can't hand over right now is waited for, not skipped", async () => {
  const { run, provider, trouble, tick } = await withPicturesInR2();
  trouble.down = true;
  await tick(minute(1));
  assert.deepEqual({ ...run("SELECT last_row, no_answers FROM image_scan_progress WHERE source = 'attachment'")[0] }, { last_row: 0, no_answers: 1 });
  assert.equal(provider.asked.length, 0);
  trouble.down = false;
  await tick(minute(2));
  assert.equal(provider.asked.length, 1);
});
