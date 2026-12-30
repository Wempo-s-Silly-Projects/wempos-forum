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

// What a member does with posts, from the server's side: saving and reminders,
// hints while you write, emoji on a post, the board of points and the search
// through every word.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { DAY, asks, idsOf, now, putPosts, saysNo } from "./deep-read-kit.js";
import { together } from "./deep-server1-kit.js";
import { postAs, replyAs, unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("saved posts: the last one added is on top, a name may be forty characters, and a reminder is for later and for saved posts", () => together(["ssaved"], "deep-server1-saved", async (me) => {
  const { person, id } = me;
  const posts = await putPosts([{ by: id, body: unique("one") }, { by: id, body: unique("two") }, { by: id, body: unique("three") }]);
  for (const post of posts) await asks(person, "PUT", `/api/posts/${post}/bookmark`);
  const path = "/api/me/bookmark-folders";
  const { folder } = await asks(person, "POST", path, { name: "🐸".repeat(40) }, 201);
  await saysNo(person, "POST", path, { name: "x".repeat(41) }, 400, /1 to 40 characters/);
  for (const post of posts) await asks(person, "PUT", `${path}/${folder.id}/items/${post}`);
  await changeRows(...posts.map((post, index) => ["UPDATE bookmark_folder_items SET added_at = ? WHERE folder_id = ? AND post_id = ?", now() - 100 + index, folder.id, post]));
  assert.deepEqual(idsOf((await asks(person, "GET", `${path}/${folder.id}/items`)).posts), [posts[2], posts[1], posts[0]]);

  const [post] = posts;
  const remind = (at, status = 200) => asks(person, "PUT", `/api/bookmark-reminders?post=${post}`, { at }, status);
  assert.match((await remind(now() + 5, 400)).error, /at least a minute from now/);
  assert.match((await remind(now() - 500, 400)).error, /at least a minute from now/);
  await remind(now() + DAY);
  const reminders = async () => (await asks(person, "GET", `/api/bookmark-reminders?posts=${post}`)).reminders;
  assert.deepEqual(Object.keys(await reminders()), [String(post)]);
  await changeRows(["DELETE FROM bookmarks WHERE user_id = ? AND post_id = ?", id, post]);
  assert.deepEqual(await reminders(), {}, "no reminder shows on a post you no longer saved");
}));

test("a hint while writing: once per post, not on your own, when you write most of it or when it's reported", () => together(["shint", "sowner", "sreport"], "deep-server1-hints", async (me, other, third) => {
  const [post, reported, mine] = await putPosts([{ by: other.id, body: unique("busy") }, { by: other.id, body: unique("angry") }, { by: me.id, body: unique("my own") }]);
  const by = (who, count, under) => Array.from({ length: count }, (_, index) => ({ by: who.id, body: `reply ${index}`, under }));
  await putPosts([...by(me, 30, post), ...by(other, 25, post)]);
  const hint = async (id, who = me) => (await asks(who.person, "GET", `/api/composer-messages?postId=${id}`)).message;
  assert.deepEqual(await hint(post), { id: "dominating_topic" });
  assert.equal(await hint(post), null, "said once is enough");
  const report = (who, id) => ["INSERT INTO reports (post_id, reporter_id, reason, status, created_at) VALUES (?, ?, 'angry', 'open', ?)", id, who.id, now()];
  await changeRows(report(third, reported), report(third, mine), report(other, mine));
  assert.equal(await hint(reported), null, "one report by somebody else is no reason yet");
  await changeRows(report(other, reported));
  assert.deepEqual(await hint(reported), { id: "dont_feed_the_trolls" });
  assert.equal(await hint(mine), null, "nothing on your own post");
}));

test("emoji on a post: the most used first, your own marked, and a second choice replaces the first", () => together(["semo", "semo2", "semo3"], "deep-server1-reactions", async (me, two, three) => {
  const [post] = await putPosts([{ by: me.id, body: unique("react") }]);
  const [first, second] = ["👍", "❤️"];
  const react = ({ person }, emoji) => asks(person, "PUT", `/api/post-reactions?post=${post}`, { emoji });
  await react(me, first);
  await react(two, second);
  await react(three, second);
  const seen = async ({ person }) => (await asks(person, "GET", `/api/post-reactions?posts=${post}`)).reactions[post];
  assert.deepEqual(await seen(me), [{ emoji: second, count: 2, mine: false }, { emoji: first, count: 1, mine: true }]);
  await react(me, second);
  assert.deepEqual(await seen(me), [{ emoji: second, count: 3, mine: true }]);
}));

test("points: a post counts double, and somebody you blocked isn't on your board while others still see them", () => together(["sboard", "sbusy"], "deep-server1-points", async (me, busy) => {
  const [root] = await putPosts([{ by: busy.id, body: unique("busy") }, { by: busy.id, body: unique("busy too") }]);
  try {
    await putPosts(Array.from({ length: 400 }, (_, index) => ({ by: busy.id, body: `point ${index}`, under: root })));
    const row = async () => (await asks(me.person, "GET", "/api/leaderboard?period=year")).board.leaderboard.find(({ userId }) => userId === busy.id);
    // Whoever has nobody blocked shares a copy that may be a minute old, so a
    // block with somebody else comes first: then the board is counted anew.
    await changeRows(["INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, 1, ?)", me.id, now()]);
    const { threads, replies, score } = await row();
    assert.deepEqual([threads, replies, score], [2, 400, 404]);
    await asks(me.person, "POST", `/api/users/${busy.id}/block`);
    assert.equal(await row(), undefined, "not on my board");
  } finally {
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE author_id = ?", busy.id], ["DELETE FROM blocks WHERE blocker_id = ?", me.id]);
  }
}));

test("the search through every word: eight at most, where the words are, and the conversation they're in", () => together(["sfull"], "deep-server1-full-search", async (me) => {
  const { person } = me;
  const word = unique("needle").replace("_", "");
  const post = await postAs(person, `${"a long way before it. ".repeat(6)}${word} here`);
  const reply = await replyAs(person, post, `first ${word}`);
  const deep = await replyAs(person, reply, `second ${word}`);
  const found = await asks(person, "GET", `/api/search/full?q=${word}&sort=new`);
  assert.deepEqual(found.posts.map(({ id, threadId, parentId }) => [id, threadId, parentId]), [[deep, post, reply], [reply, post, post], [post, post, null]]);
  assert.match(found.posts[2].excerpt, new RegExp(`^….*${word} here`), "the piece around the word, and it says there is more before it");
  assert.ok(found.posts[1].excerpt.startsWith("first"));
  await saysNo(person, "GET", "/api/search/full?q=a+b+c+d+e+f+g+h+i", undefined, 400, /8 words or fewer/);
  await asks(person, "GET", "/api/search/full?q=a+b+c+d+e+f+g+h");
}));
