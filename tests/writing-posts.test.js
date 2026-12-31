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

// Writing posts and replies, over HTTP: what gets stored, who hears about it,
// and everything that can stop it.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { swapWatched, watchedIn } from "../api/watched-words.js";
import { entryCovers, linksIn } from "../api/screened-urls.js";
import { safeFeaturedLink } from "../public/js/shared/featured-link.js";
import { ANN, BOB, NOW, forum, justBefore } from "./helpers/forum.js";

const PIXEL = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const withPictures = (body, ...pictures) => {
  const form = new FormData();
  form.append("body", body);
  for (const bytes of pictures) form.append("images", new File([bytes], "p.png", { type: "image/png" }));
  return form;
};
const once = (key) => ({ "Idempotency-Key": key.padEnd(16, "-") });
const labels = (run, userId) => run("SELECT label FROM notifications WHERE user_id = ? ORDER BY id", userId).map(({ label }) => label);

test("a new post is stored, listed, and tells followers and mentioned members once", async () => {
  const { run, ann, bob, guest, blocked } = await forum();
  run("INSERT INTO user_follows (follower_id, followee_id, created_at) VALUES (?, ?, 1)", BOB, ANN);
  const made = await ann("posts", "POST", { body: "hi @Mia and @Blo", board: "general" });
  assert.equal(made.status, 201);
  assert.equal((await guest(`posts/${made.body.id}`)).status, 200);
  assert.equal((await blocked(`posts/${made.body.id}`)).status, 404);
  assert.equal((await bob("posts")).body.posts[0].id, made.body.id);
  assert.equal(labels(run, BOB).length, 1);
  assert.equal(labels(run, 2).length, 1);
  assert.equal(labels(run, 6).length, 0, "nobody in a block pair is pinged");
});

test("guests, banned members and empty or endless posts are refused", async () => {
  const { run, ann, guest } = await forum();
  assert.equal((await guest("posts", "POST", { body: "x" })).status, 401);
  for (const body of ["", "   ", "x".repeat(4751), 5, null]) assert.equal((await ann("posts", "POST", { body })).status, 400);
  assert.equal((await ann("posts", "POST", { body: "x", board: "updates" })).status, 403);
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', 1, ?)", ANN, NOW);
  assert.notEqual((await ann("posts", "POST", { body: "x" })).status, 201);
  assert.equal(run("SELECT COUNT(*) AS n FROM posts")[0].n, 0);
});

test("sending the same post twice makes one post", async () => {
  const { run, ann } = await forum();
  const send = (body, key = "one") => ann("posts", "POST", { body }, once(key));
  const first = await send("hello");
  const again = await send("hello");
  assert.deepEqual([first.status, again.status, again.body.id], [201, 200, first.body.id]);
  assert.equal((await send("something else")).status, 409);
  assert.equal((await ann("posts", "POST", { body: "x" }, { "Idempotency-Key": "short" })).status, 400);
  await ann(`posts/${first.body.id}`, "DELETE");
  assert.equal((await send("hello")).status, 410, "a deleted post doesn't come back");
  const both = await Promise.all([send("race", "two"), send("race", "two")]);
  assert.equal(new Set(both.map(({ body }) => body.id)).size, 1);
  assert.equal(run("SELECT COUNT(*) AS n FROM posts")[0].n, 1);
});

test("replies go two deep, bump the post and tell its author", async () => {
  const { run, post, ann, bob, blocked } = await forum();
  post(1, ANN, { at: NOW - 5000 });
  const reply = await bob("posts/1/replies", "POST", { body: "a reply" });
  const nested = await ann(`posts/${reply.body.id}/replies`, "POST", { body: "a deeper one" });
  assert.deepEqual([reply.status, nested.status], [201, 201]);
  const third = await bob(`posts/${nested.body.id}/replies`, "POST", { body: "too deep" });
  assert.deepEqual([third.status, third.body.code], [400, "replies_one_level"]);
  assert.ok(run("SELECT last_activity_at AS at FROM posts WHERE id = 1")[0].at >= NOW);
  assert.equal(labels(run, ANN).length, 1);
  assert.equal(labels(run, BOB).length, 1);
  const refused = async (asker) => {
    const { status, body } = await asker("posts/1/replies", "POST", { body: "hi" });
    return [status, body.code];
  };
  assert.deepEqual(await refused(blocked), [404, "post_not_found"], "a block isn't called a ban");
  run("INSERT INTO bans (id, user_id, reason, created_by, created_at) VALUES (77, ?, 'x', 1, ?)", ANN, NOW);
  assert.deepEqual(await refused(bob), [404, "post_not_found"], "and neither is a ban");
  run("UPDATE bans SET revoked_at = 1 WHERE id = 77");
  post(50, ANN, { visibility: "hidden" });
  assert.equal((await bob("posts/50/replies", "POST", { body: "hi" })).status, 404);
});

test("a new picture waits for staff, and an unreadable one leaves nothing behind", async () => {
  const { run, ann, admin } = await forum();
  const made = await ann("posts", "POST", withPictures("look", PIXEL));
  assert.equal(made.status, 201);
  assert.equal(run("SELECT status FROM attachments WHERE post_id = ?", made.body.id)[0].status, "pending");
  const [row] = run("SELECT visibility, staged_at FROM posts WHERE id = ?", made.body.id);
  assert.deepEqual({ ...row }, { visibility: "public", staged_at: null });
  const byStaff = await admin("posts", "POST", withPictures("mine", PIXEL));
  assert.equal(run("SELECT status FROM attachments WHERE post_id = ?", byStaff.body.id)[0].status, "approved");
  const before = run("SELECT COUNT(*) AS n FROM posts")[0].n;
  assert.equal((await ann("posts", "POST", withPictures("no", new TextEncoder().encode("<svg/>")))).status, 400);
  assert.equal((await ann("posts", "POST", withPictures("no", PIXEL, PIXEL, PIXEL, PIXEL))).status, 400);
  assert.equal((await ann("posts", "POST", { body: "no", gifIds: ["00000000-0000-4000-8000-000000000001"] })).status, 400);
  assert.equal(run("SELECT COUNT(*) AS n FROM posts")[0].n, before);
});

test("a first post waits for staff, and only they can let it out", async () => {
  const { run, switchOn, ann, bob, admin, guest } = await forum();
  switchOn("approve-post-count");
  const held = await ann("posts", "POST", { body: "hi @Bob" }, once("held"));
  assert.deepEqual([held.status, held.body.held], [202, true]);
  assert.equal((await ann("posts", "POST", { body: "hi @Bob" }, once("held"))).status, 202);
  const { id } = held.body;
  assert.equal((await guest(`posts/${id}`)).status, 404);
  assert.deepEqual(labels(run, BOB), []);
  assert.equal((await bob("admin/post-approvals")).status, 403);
  assert.deepEqual((await admin("admin/post-approvals")).body.pending.map((entry) => entry.id), [id]);
  assert.equal((await admin(`admin/post-approvals/${id}/reject`, "POST")).status, 200);
  assert.equal((await guest(`posts/${id}`)).status, 404);
  const { version } = (await admin("admin/post-approvals")).body.rejected[0];
  run("UPDATE posts SET body = 'something else' WHERE id = ?", id);
  for (const sent of [undefined, {}, { version }]) {
    assert.equal((await admin(`admin/post-approvals/${id}/approve`, "POST", sent)).status, 409, "only the words that were read go out");
  }
  assert.equal((await guest(`posts/${id}`)).status, 404);
  const readAgain = (await admin("admin/post-approvals")).body.rejected[0];
  assert.equal((await admin(`admin/post-approvals/${id}/approve`, "POST", { version: readAgain.version })).status, 200);
  assert.equal((await guest(`posts/${id}`)).status, 200);
  assert.deepEqual(labels(run, ANN), ["approval:post"]);
  run("UPDATE posts SET visibility = 'hidden' WHERE id = ?", id);
  assert.equal((await admin(`admin/post-approvals/${id}/approve`, "POST")).status, 404, "an old approval doesn't undo a later hide");
});

test("locks and slow mode hold back members but not staff", async () => {
  const { run, post, ann, bob, admin } = await forum();
  post(1, ANN);
  assert.equal((await bob("admin/threads/1/lock", "PUT", {})).status, 403);
  await admin("admin/threads/1/lock", "PUT", { reason: "calm down" });
  assert.equal((await bob("posts/1/replies", "POST", { body: "x" })).status, 423);
  assert.equal((await admin("posts/1/replies", "POST", { body: "x" })).status, 201);
  await admin("admin/threads/1/lock", "DELETE");
  await admin("admin/threads/1/slowmode", "PUT", { seconds: 900 });
  const both = await Promise.all([1, 2].map((n) => ann("posts/1/replies", "POST", { body: `reply ${n}` })));
  assert.deepEqual(both.map(({ status }) => status).sort(), [201, 429], "two at once can't both get in");
  assert.equal(run("SELECT COUNT(*) AS n FROM posts WHERE parent_id = 1 AND author_id = ?", ANN)[0].n, 1);
});

test("watched words block, swap and report; a hyphen in one is fine", async () => {
  const { run, switchOn, ann, admin } = await forum();
  switchOn("watched-words");
  const add = (action, word, replacement) => admin("admin/watched-words", "PUT", { action, word, replacement });
  for (const entry of [["block", "bad-word"], ["flag", "iffy"], ["replace", "teh", "the"], ["link", "rules", "https://f.test/r"]]) {
    assert.equal((await add(...entry)).status, 200);
  }
  assert.equal((await add("link", "x", "javascript:alert(1)")).status, 400);
  assert.equal((await ann("posts", "POST", { body: "a BAD-\u200bword" })).status, 422);
  const { body } = await ann("posts", "POST", { body: "teh iffy rules `teh`" });
  assert.equal(run("SELECT body FROM posts WHERE id = ?", body.id)[0].body, "the iffy [rules](https://f.test/r) `teh`");
  assert.equal(run("SELECT reason FROM automod_actions WHERE target_id = ?", body.id)[0].reason, "Watched words: iffy");
  assert.equal((await ann(`posts/${body.id}`, "PATCH", { body: "bad-word" })).status, 422);
  assert.equal((await admin("posts", "POST", { body: "bad-word" })).status, 201);
  assert.equal((await ann("posts", "POST", { body: "bad-words are fine" })).status, 201);
});

test("watched words: whole words only, and links are left alone", () => {
  assert.deepEqual(watchedIn("Classic ass, ASS", ["ass"]), ["ass"]);
  assert.deepEqual(watchedIn("a b c", ["b", "a b"]), ["a b"]);
  const swap = [{ action: "replace", word: "cat", replacement: "$&dog" }, { action: "link", word: "go", replacement: "https://x.test/" }];
  assert.equal(swapWatched("cat [cat](https://cat.test/cat) https://cat.test", swap), "$&dog [$&dog](https://cat.test/cat) https://cat.test");
  assert.equal(swapWatched("go ~~~\ngo\n~~~", swap), "[go](https://x.test/) ~~~\ngo\n~~~");
});

test("screened links are counted and reported after the post is up", async () => {
  const { run, switchOn, ann, admin } = await forum();
  switchOn("screened-urls");
  assert.equal((await admin("admin/screened-urls", "POST", { url: "https://www.Spam.example/", action: "flag" })).status, 201);
  assert.equal((await admin("admin/screened-urls", "POST", { url: "spam.example" })).status, 409);
  const { status, body } = await ann("posts", "POST", { body: "see https://sub.spam.example/x?y." });
  assert.equal(status, 201);
  const [entry] = (await admin("admin/screened-urls")).body.entries;
  assert.deepEqual([entry.url, entry.matches, entry.recent[0].postId, entry.recent[0].reported], ["spam.example", 1, body.id, true]);
  assert.equal(run("SELECT reason FROM automod_actions")[0].reason, "Screened link: spam.example");
  assert.deepEqual(linksIn("https://WWW.a.test/b/?q (http://c.test)."), ["a.test/b", "c.test"]);
  assert.deepEqual([entryCovers("a.test", "nota.test/x"), entryCovers("a.test/b", "a.test/bc"), entryCovers("a.test/b", "a.test/b/c")], [false, false, true]);
});

test("new members have limits, older ones don't", async () => {
  const { run, switchOn, post, ann } = await forum();
  switchOn("newuser-limits");
  post(1, BOB);
  const code = async (body) => (await ann("posts", "POST", { body })).body.code;
  assert.equal(await code("https://a.test https://b.test https://c.test"), "newuser_too_many_links");
  assert.equal(await code("![a](https://a.test/1) ![b](https://a.test/1)"), "newuser_too_much_media");
  assert.notEqual(await code("![a] (x) ![b\n](x) !(c)[d](x) [e](x)"), "newuser_too_much_media");
  assert.equal(await code("@Olu @Mia @Bob"), "newuser_too_many_mentions");
  for (let n = 0; n < 3; n += 1) assert.equal((await ann("posts/1/replies", "POST", { body: `r${n}` })).status, 201);
  assert.equal((await ann("posts/1/replies", "POST", { body: "r4" })).body.code, "newuser_reply_limit");
  run("UPDATE users SET created_at = ? WHERE id = ?", NOW - 90 * 86400, ANN);
  assert.equal((await ann("posts/1/replies", "POST", { body: "r4" })).status, 201);
});

test("an edit keeps the old version, and only the author can make one", async () => {
  const { post, setting, ann, admin, guest } = await forum();
  post(1, ANN, { body: "first" });
  assert.equal((await admin("posts/1", "PATCH", { body: "staff was here" })).status, 403);
  const { status, body } = await ann("posts/1", "PATCH", { body: "second" });
  assert.equal(status, 200);
  assert.ok(body.editedAt);
  assert.deepEqual((await guest("posts/1/edits")).body.edits.map((edit) => edit.body), ["first"]);
  setting("setting.post_edit_time_limit", 1);
  assert.equal((await ann("posts/1", "PATCH", { body: "third" })).status, 403);
});

const baseOf = (text, at = null) => ({ text: createHash("sha256").update(text).digest("hex"), at });

test("an edit that waited is saved once, and never over newer words", async () => {
  const { run, post, ann } = await forum();
  const history = () => run("SELECT body FROM post_edits WHERE post_id = 1 ORDER BY id").map(({ body }) => body);
  post(1, ANN, { body: "first" });
  const late = { body: "second", base: baseOf("first") };
  const { status, body } = await ann("posts/1", "PATCH", late);
  assert.equal(status, 200);
  assert.deepEqual(body.base, baseOf("second", body.editedAt), "what the next change starts from");
  assert.equal((await ann("posts/1", "PATCH", late)).status, 200, "its answer got lost, so it comes again");
  assert.deepEqual(history(), ["first"]);

  await ann("posts/1", "PATCH", { body: "from my laptop" });
  assert.equal((await ann("posts/1", "PATCH", late)).status, 200, "it did get through");
  const { status: refused, body: why } = await ann("posts/1", "PATCH", { body: "other", base: baseOf("first") });
  assert.deepEqual([refused, why.code], [409, "edit_conflict"]);
  assert.deepEqual([run("SELECT body FROM posts WHERE id = 1")[0].body, history()], ["from my laptop", ["first", "second"]]);
  for (const base of ["first", { text: "x", at: null }, { ...baseOf("first"), at: "soon" }]) {
    assert.equal((await ann("posts/1", "PATCH", { body: "x", base })).status, 400);
  }
});

test("two tries of one edit at the same moment save it once; somebody else's wins", async () => {
  const { env, run, post, ann } = await forum();
  post(1, ANN, { body: "first" });
  const late = { body: "second", base: baseOf("first") };
  justBefore(env, "INSERT INTO post_edits", () => ann("posts/1", "PATCH", late));
  assert.equal((await ann("posts/1", "PATCH", late)).status, 200);
  assert.equal(run("SELECT COUNT(*) AS n FROM post_edits")[0].n, 1);
  justBefore(env, "INSERT INTO post_edits", () => ann("posts/1", "PATCH", { body: "faster" }));
  assert.equal((await ann("posts/1", "PATCH", { body: "third", base: baseOf("second", new Date().toISOString()) })).status, 409);
  assert.equal(run("SELECT body FROM posts WHERE id = 1")[0].body, "faster");
});

test("a repeat finds its post, even hidden since or sent with other words", async () => {
  const { run, ann } = await forum();
  const { body: { id } } = await ann("posts", "POST", { body: "hello" }, once("k1"));
  const other = await ann("posts", "POST", { body: "hello!" }, once("k1"));
  assert.deepEqual([other.status, other.body.sentAs, other.body.base], [409, id, baseOf("hello")]);
  await ann(`posts/${id}`, "PATCH", { body: "changed" });
  assert.equal((await ann("posts", "POST", { body: "hello!" }, once("k1"))).body.base, null, "changed since, so nothing to start from");
  run("UPDATE posts SET visibility = 'hidden' WHERE id = ?", id);
  assert.deepEqual((await ann("posts", "POST", { body: "hello" }, once("k1"))).body, { id });
});

test("what may have arrived can be taken back by its key, by its author only", async () => {
  const { run, ann, bob } = await forum();
  await ann("posts", "POST", { body: "oops" }, once("k1"));
  const path = `posts/sent/${once("k1")["Idempotency-Key"]}`;
  assert.equal((await bob(path, "DELETE")).status, 404);
  assert.equal((await ann(path, "DELETE")).status, 200);
  assert.equal((await ann(path, "DELETE")).status, 404);
  assert.equal(run("SELECT COUNT(*) AS n FROM posts")[0].n, 0);
  assert.equal((await ann("posts", "POST", { body: "oops" }, once("k1"))).status, 410, "a very late try doesn't bring it back");
});

test("a wiki can be edited by others until it stops being one", async () => {
  const { run, post, switchOn, ann, bob, admin } = await forum();
  switchOn("wiki-posts");
  post(1, ANN);
  assert.equal((await ann("wiki-posts?post=1", "PUT")).status, 403);
  assert.equal((await admin("wiki-posts?post=1", "PUT")).status, 200);
  assert.deepEqual((await bob("wiki-posts?posts=1")).body, { wiki: [1], canEdit: [1], canToggle: [] });
  assert.equal((await bob("posts/1", "PATCH", { body: "better" })).status, 200);
  assert.equal(run("SELECT editor_id FROM post_edits")[0].editor_id, BOB);
  assert.equal((await bob("posts/1", "DELETE")).status, 403);
  await admin("wiki-posts?post=1", "DELETE");
  assert.equal((await bob("posts/1", "PATCH", { body: "worse" })).status, 403);
});

test("deleting a reply keeps the replies under it; deleting a post takes them all, and keeps no copy", async () => {
  const { run, post, ann, bob } = await forum();
  post(1, ANN);
  post(2, BOB, { parent: 1 });
  post(3, ANN, { parent: 2 });
  run("UPDATE posts SET idempotency_key = 'key-' || id, board = 'general' WHERE id IN (1, 3)");
  assert.equal((await ann("posts/2", "DELETE")).status, 403);
  assert.deepEqual((await bob("posts/2", "DELETE")).body, { deleted: true });
  assert.equal(run("SELECT parent_id FROM posts WHERE id = 3")[0].parent_id, 1);
  await ann("posts/1", "DELETE");
  assert.equal(run("SELECT COUNT(*) AS n FROM posts")[0].n, 0);
  const marker = (id) => ({ id, author_name: "removed", body: "", board: null, deleted_by_name: null, visibility: "hidden", idempotency_key: `key-${id}` });
  assert.deepEqual(run("SELECT original_post_id AS id, author_name, body, board, deleted_by_name, visibility, idempotency_key FROM post_archive ORDER BY 1").map((row) => ({ ...row })), [marker(1), marker(3)]);
});

test("reactions, suggestion status and a post's link", async () => {
  const { run, post, switchOn, ann, bob, admin, blocked } = await forum();
  switchOn("featured-link");
  post(1, ANN, { board: "suggestions" });
  await bob("posts/1/reaction", "PUT", { value: "like" });
  await bob("posts/1/reaction", "PUT", { value: "dislike" });
  assert.deepEqual(run("SELECT value FROM reactions").map(({ value }) => value), ["dislike"]);
  assert.equal((await blocked("posts/1/reaction", "PUT", { value: "like" })).status, 404);
  assert.equal((await bob("posts/1/reaction", "PUT", { value: "love" })).status, 400);
  await bob("posts/1/reaction", "DELETE");
  assert.equal(run("SELECT COUNT(*) AS n FROM reactions")[0].n, 0);
  assert.equal((await ann("posts/1/suggestion-status", "POST", { status: "resolved" })).status, 403);
  assert.deepEqual((await admin("posts/1/suggestion-status", "POST", { status: "resolved" })).body, { ok: true, suggestionStatus: "resolved" });
  assert.equal((await bob("posts/1/featured-link", "PUT", { url: "https://a.test" })).status, 403);
  assert.equal((await ann("posts/1/featured-link", "PUT", { url: "https://a.test" })).body.featuredLink, "https://a.test/");
  for (const bad of ["javascript:alert(1)", "https://u:p@a.test", "https://a.test/\\x", "", 5]) assert.equal(safeFeaturedLink(bad), "");
});

test("a lock that lands while a reply is on its way still stops it", async () => {
  const { env, run, post, bob } = await forum();
  post(1, ANN);
  const { prepare } = env.FORUM_DB;
  env.FORUM_DB.prepare = (sql) => {
    if (sql.includes("INSERT INTO posts")) run("INSERT OR IGNORE INTO thread_locks (post_id, locked_by, locked_at) VALUES (1, ?, ?)", ANN, NOW);
    return prepare.call(env.FORUM_DB, sql);
  };
  assert.equal((await bob("posts/1/replies", "POST", { body: "too late" })).status, 423);
  assert.equal(run("SELECT COUNT(*) AS n FROM posts WHERE parent_id = 1")[0].n, 0);
});

test("a member's bell keeps the newest 50 pings, and only theirs is trimmed", async () => {
  const { run, post, ann } = await forum();
  post(1, BOB);
  for (let n = 0; n < 60; n += 1) run("INSERT INTO notifications (user_id, created_at, label) VALUES (?, ?, 'old')", BOB, NOW - 100);
  for (let n = 0; n < 55; n += 1) run("INSERT INTO notifications (user_id, created_at, label) VALUES (?, ?, 'old')", ANN, NOW - 100);
  assert.equal((await ann("posts/1/replies", "POST", { body: "hi" })).status, 201);
  const kept = (id) => run("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ?", id)[0].n;
  assert.deepEqual([kept(BOB), kept(ANN)], [50, 55]);
  assert.equal(run("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND reply_id IS NOT NULL", BOB)[0].n, 1);
});

test("pictures and GIFs share the three places, and the fourth is refused unread", async () => {
  const { run, ann } = await forum();
  const gifs = [1, 2].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
  const send = (pictures) => {
    const form = withPictures("a mix", ...pictures);
    for (const id of gifs) form.append("gifIds", id);
    return ann("posts", "POST", form);
  };
  // These GIFs aren't in the library, so getting that answer means the count was fine.
  const three = await send([PIXEL]);
  const four = await send([PIXEL, PIXEL]);
  assert.deepEqual([three.status, four.status], [400, 400]);
  assert.doesNotMatch(three.body.error, /up to 3/);
  assert.match(four.body.error, /up to 3 images and GIFs/);
  // Not even looked at: a broken fourth gives the same answer.
  assert.equal((await ann("posts", "POST", withPictures("no", PIXEL, PIXEL, PIXEL, new Uint8Array([1])))).body.error, four.body.error);
  assert.equal(run("SELECT COUNT(*) AS n FROM attachments")[0].n, 0);
});
