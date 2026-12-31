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

// The words in a picture (api/picture-words.js): sent with it, seen by whoever
// sees the picture and nobody else, and gone when it goes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runScheduledJobs } from "../api/scheduled.js";
import { TestD1 } from "./helpers/d1.js";
import { ANN, forum } from "./helpers/forum.js";
import { png } from "./helpers/png.js";

const FILES = { fetch: async ({ url }) => new Response("", { headers: { "Content-Type": url.endsWith(".js") ? "text/javascript" : "text/html" } }) };

/** A post as a form; each picture is [shade, words]. */
function form(body, ...pictures) {
  const data = new FormData();
  data.append("body", body);
  for (const [shade] of pictures) data.append("images", new File([png({ shade })], "p.png", { type: "image/png" }));
  data.append("pictureWords", JSON.stringify(pictures.map(([, words]) => words)));
  return data;
}

async function site({ index = false } = {}) {
  const here = await forum();
  here.env.ASSETS = FILES;
  if (index) {
    here.env.SEARCH_DB = new TestD1();
    await here.env.SEARCH_DB.exec(readFileSync(new URL("../migrations-search/0001_search_index.sql", import.meta.url), "utf8"));
    here.switchOn("search");
  }
  const send = async (who, ...pictures) => {
    const { status, body } = await who("posts", "POST", form("look at this", ...pictures));
    assert.equal(status, 201, JSON.stringify(body));
    return { postId: body.id, ids: here.run("SELECT id FROM attachments WHERE post_id = ? ORDER BY hash", body.id).map(({ id }) => id) };
  };
  const words = async (who, postId) => (await who(`posts/${postId}`)).body.attachments.map((picture) => picture.words);
  const tick = () => runScheduledJobs("* * * * *", here.env, async () => new Response("{}"));
  const inFeed = async (who, q) => (await who(`search?q=${q}`)).body.posts.map(({ id }) => id);
  const inIndex = async (who, q) => (await who(`search/full?q=${q}`)).body.posts;
  return { ...here, send, words, tick, inFeed, inIndex };
}

test("the words come with their own picture, for whoever sees the picture", async () => {
  const { send, words, ann, bob, guest, admin } = await site();
  const { postId, ids } = await send(ann, [1, "  fatal: quux\r\nnot found "], [2, ""]);
  assert.deepEqual((await words(ann, postId)).sort(), ["", "fatal: quux\nnot found"]);
  assert.equal((await words(admin, postId)).length, 2);
  assert.deepEqual([await words(guest, postId), await words(bob, postId)], [[], []], "a waiting picture keeps its words to itself");
  for (const id of ids) await admin(`admin/attachments/${id}/approve`, "POST");
  assert.deepEqual((await words(guest, postId)).sort(), ["", "fatal: quux\nnot found"]);
  assert.equal((await guest("posts")).body.posts[0].attachments.length, 2);
});

test("words that don't fit the pictures are refused, and nothing is stored", async () => {
  const { ann, run } = await site();
  const bad = async (value) => {
    const data = form("hi", [1, ""]);
    data.set("pictureWords", value);
    return (await ann("posts", "POST", data)).status;
  };
  assert.deepEqual([await bad("{"), await bad("5"), await bad("[1]"), await bad('["a","b"]'), await bad(JSON.stringify(["x".repeat(4001)]))], [400, 400, 400, 400, 400]);
  assert.equal(run("SELECT COUNT(*) AS n FROM posts")[0].n, 0);
});

test("the words go through the word filter, and kid accounts can't leak private things in them", async () => {
  const { send, words, admin, run, ann } = await site();
  const { postId } = await send(admin, [1, "what the fuck"]);
  assert.doesNotMatch((await words(admin, postId))[0], /fuck/);
  const { ids } = await send(ann, [2, "hello"]);
  run("INSERT INTO kid_accounts (user_id, parent_email, created_at, updated_at) VALUES (?, 'p@example.com', 1, 1)", ANN);
  assert.equal((await ann(`attachments/${ids[0]}/words`, "PUT", { words: "mail me: kid@example.com" })).status, 400);
});

test("the writer changes or removes them later; staff only remove; nobody else touches them", async () => {
  const { send, words, ann, bob, guest, admin, setting, run } = await site();
  const { postId, ids: [id] } = await send(ann, [1, "helo"]);
  const put = async (who, value) => (await who(`attachments/${id}/words`, "PUT", { words: value })).status;
  assert.equal(await put(ann, "hello"), 200);
  assert.deepEqual(await words(ann, postId), ["hello"]);
  assert.deepEqual([await put(bob, "mine"), await put(bob, ""), await put(guest, "")], [404, 404, 401]);
  assert.equal(await put(admin, "staff words"), 403);
  assert.equal(await put(admin, ""), 200);
  assert.deepEqual(await words(ann, postId), [""]);
  assert.equal(await put(ann, "again"), 200);
  assert.deepEqual([await put(ann, 5), await put(ann, "x".repeat(4001))], [400, 400]);
  setting("setting.post_edit_time_limit", 1);
  run("UPDATE posts SET created_at = 1 WHERE id = ?", postId);
  assert.equal(await put(ann, "too late"), 403, "the same time limit as the post");
  assert.equal(await put(ann, ""), 200, "but removing always works");
  assert.equal((await ann("attachments/00000000-0000-4000-8000-000000000000/words", "PUT", { words: "" })).status, 404);
});

test("plain search finds a post by the words in its picture, only while guests can see it", async () => {
  const { send, inFeed, guest, admin, ann, bob } = await site();
  const { postId, ids: [id] } = await send(ann, [1, "Segfault in Quux"]);
  assert.deepEqual([await inFeed(guest, "quux"), await inFeed(bob, "quux")], [[], []]);
  await admin(`admin/attachments/${id}/approve`, "POST");
  assert.deepEqual([await inFeed(guest, "quux"), await inFeed(guest, "nothing")], [[postId], []]);
  const reply = await bob(`posts/${postId}/replies`, "POST", form("same", [3, "Zebra"]));
  await admin(`admin/attachments/${(await bob(`posts/${postId}`)).body.replies[0].attachments[0].id}/approve`, "POST");
  assert.deepEqual((await guest("search?q=zebra&in=replies")).body.replies.map((row) => row.id), [reply.body.id]);
  await admin(`admin/attachments/${id}/reject`, "POST");
  assert.deepEqual(await inFeed(guest, "quux"), []);
});

test("word search shows the words it found, and forgets them the moment the picture goes", async () => {
  const { send, inIndex, guest, admin, ann, tick, run } = await site({ index: true });
  const { postId, ids: [id] } = await send(ann, [1, "Segfault in Quux || half a spoiler"]);
  await tick();
  assert.deepEqual(await inIndex(guest, "quux"), []);
  await admin(`admin/attachments/${id}/approve`, "POST");
  await tick();
  const [hit] = await inIndex(guest, "quux");
  assert.equal(hit.id, postId);
  assert.match(hit.excerpt, /Quux/);
  const [{ hash }] = run("SELECT hash FROM attachments WHERE id = ?", id);
  // Hidden by a take-down, not deleted: no code tells the index, the database does.
  run("INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) VALUES (?, 1, NULL)", hash);
  assert.deepEqual(await inIndex(guest, "quux"), []);
  await tick();
  assert.deepEqual(await inIndex(guest, "quux"), []);
  assert.equal((await inIndex(guest, "look")).length, 1, "the post itself is still found");
  run("DELETE FROM revoked_attachment_hashes");
  await tick();
  assert.equal((await inIndex(guest, "quux")).length, 1);
  run("DELETE FROM attachments WHERE id = ?", id);
  assert.deepEqual([(await inIndex(guest, "quux")).length, run("SELECT COUNT(*) AS n FROM attachment_words")[0].n], [0, 0]);
  await tick();
  assert.equal(run("SELECT COUNT(*) AS n FROM picture_words_stale")[0].n, 0);
});

test("the writer's copy of their data has the words", async () => {
  const { send, ann } = await site();
  await send(ann, [1, "hello"]);
  assert.equal((await ann("me/export")).body.pictureWords[0].words, "hello");
});

test("without its tables everything else works as before", async (t) => {
  const { send, words, inFeed, ann, admin, guest, run, tick, inIndex } = await site({ index: true });
  for (const { name } of run("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE '%picture_words%'")) run(`DROP TRIGGER ${name}`);
  run("DROP TABLE attachment_words");
  run("DROP TABLE picture_words_stale");
  const { postId, ids: [id] } = await send(ann, [1, "hello"]);
  await admin(`admin/attachments/${id}/approve`, "POST");
  assert.deepEqual(await words(guest, postId), [""]);
  assert.deepEqual(await inFeed(guest, "look"), [postId]);
  assert.equal((await inIndex(guest, "look")).length, 1);
  assert.equal((await ann("me/export")).status, 200);
  assert.equal((await ann(`attachments/${id}/words`, "PUT", { words: "x" })).status, 503);
  const logged = t.mock.method(console, "error", () => {});
  await tick();
  assert.deepEqual(logged.mock.calls.map(({ arguments: [line] }) => line).filter((line) => /picture words/.test(line)), []);
});
