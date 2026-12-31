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

import assert from "node:assert/strict";
import { test } from "node:test";
import { BOARD_CATEGORIES, MAIN_BOARDS, boardLabel, boardName } from "../public/js/core/boards.js";
import { BOARDS } from "../public/js/shared/boards.js";
import { noteNewOrReturning } from "../api/post-notices.js";
import { flushCounts } from "../api/core/write-behind.js";
import { ANN, BANNED, BLOCKED, BOB, NOW, forum } from "./helpers/forum.js";

const DAY = 86400;
const PNG = Uint8Array.from(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64",
));

const idsIn = ({ body }) => body.posts.map(({ id }) => id);

async function wholeFeed(ask, query = "") {
  const pages = [];
  let before = null;
  do {
    const page = await ask(`posts?${query}${before === null ? "" : `&before=${before}`}`);
    pages.push(idsIn(page));
    before = page.body.nextBefore;
  } while (before !== null);
  return pages;
}

test("the feed shows pins first, then the latest activity, and its pages never skip or repeat", async () => {
  const { post, guest } = await forum();
  // All in the same second, so only the id can tell them apart.
  for (let id = 1; id <= 45; id += 1) post(id, BOB, { at: NOW - 50, pinned: id === 3 ? NOW : null });
  const pages = await wholeFeed(guest);
  assert.deepEqual(pages.map(({ length }) => length), [20, 20, 5]);
  assert.deepEqual(pages.flat(), [3, ...Array.from({ length: 45 }, (_, index) => 45 - index).filter((id) => id !== 3)]);
});

test("hidden posts, banned authors and blocked members stay out of the lists", async () => {
  const { post, guest, ann, blocked, admin } = await forum();
  post(1, BOB);
  post(2, BOB, { visibility: "hidden" });
  post(3, BANNED);
  post(4, BLOCKED);
  post(5, ANN);
  assert.deepEqual(idsIn(await guest("posts")), [5, 4, 1]);
  assert.deepEqual(idsIn(await ann("posts")), [5, 1]);
  assert.deepEqual(idsIn(await blocked("posts")), [4, 1]);
  // Staff find hidden posts in the admin panel, not in the feed.
  assert.deepEqual(idsIn(await admin("posts")), [5, 4, 1]);
  assert.deepEqual(idsIn(await ann("posts?mine=1")), [5]);
  assert.equal((await guest("posts?mine=1")).status, 401);
});

test("a card counts and previews only the replies this viewer could read", async () => {
  const { post, guest, ann } = await forum();
  post(1, BOB);
  post(2, BOB, { parent: 1, body: `||${"secret ".repeat(20)}||` });
  post(3, BANNED, { parent: 1 });
  post(4, BLOCKED, { parent: 1 });
  post(5, BOB, { parent: 1, visibility: "hidden" });
  post(6, BOB, { parent: 4 });
  post(7, BLOCKED, { parent: 2 });
  const card = async (ask) => (await ask("posts")).body.posts[0];
  const guestCard = await card(guest);
  assert.equal(guestCard.replyCount, 4);
  assert.deepEqual(guestCard.latestReplies.map(({ id, subReplyCount }) => [id, subReplyCount]), [[4, 1], [2, 1]]);
  assert.doesNotMatch(JSON.stringify(guestCard), /secret/);
  const annCard = await card(ann);
  assert.equal(annCard.replyCount, 1);
  assert.deepEqual(annCard.latestReplies.map(({ id, subReplyCount }) => [id, subReplyCount]), [[2, 0]]);
});

test("the count is the same whether hidden authors are looked up or walked to", async () => {
  const { post, guest } = await forum();
  post(1, BOB);
  // 2 lookups against 60 replies: the index path. One reply: the walk.
  for (let id = 2; id <= 61; id += 1) post(id, id % 3 ? BOB : BANNED, { parent: 1 });
  assert.equal((await guest("posts")).body.posts[0].replyCount, 40);
  const small = await forum();
  small.post(1, BOB);
  small.post(2, BANNED, { parent: 1 });
  assert.equal((await small.guest("posts")).body.posts[0].replyCount, 0);
});

test("suggestions go by score, newest goes by id, unanswered means nobody could see a reply", async () => {
  const { run, post, guest } = await forum();
  for (const id of [1, 2, 3]) post(id, BOB, { board: "suggestions" });
  run("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (1, ?, 'like', 1), (3, ?, 'dislike', 1)", ANN, ANN);
  assert.deepEqual(idsIn(await guest("posts?board=suggestions")), [1, 2, 3]);
  post(4, BOB, { at: NOW - 9000 });
  assert.deepEqual(idsIn(await guest("posts?sort=new")), [4, 3, 2, 1]);
  post(5, BOB, { parent: 1 });
  post(6, BANNED, { parent: 2 });
  assert.deepEqual(idsIn(await guest("posts?unanswered=1&sort=new")), [4, 3, 2]);
});

test("odd feed links are refused", async () => {
  const { ann } = await forum();
  const odd = ["board=nope", "mine=2", "unanswered=yes", "sort=old", "before=x", "before=2_5_5", "sort=new&before=1_2",
    "mine=1&sort=new", "mine=1&unanswered=1", "board=suggestions&sort=new"];
  for (const query of odd) assert.equal((await ann(`posts?${query}`)).status, 400, query);
});

test("an opened post has its replies, and more of them a page at a time", async () => {
  const { post, guest } = await forum();
  post(1, BOB);
  for (let id = 2; id <= 131; id += 1) post(id, BOB, { parent: 1 });
  post(200, ANN, { parent: 131 });
  const { status, body } = await guest("posts/1");
  assert.equal(status, 200);
  assert.deepEqual([body.replies.length, body.replies[0].id, body.replies.at(-1).id, body.repliesNextBefore], [100, 32, 131, 32]);
  assert.deepEqual([body.publicLevel, body.replies[0].publicLevel, body.replies.at(-1).subReplyCount], [0, 1, 1]);
  const rest = await guest("posts/1/replies?before=32");
  assert.deepEqual([rest.body.replies.length, rest.body.nextBefore], [30, null]);
  assert.equal((await guest("posts/1/replies?before=0")).status, 400);
});

test("a hidden post is a 404, and so is a reply under one; the owner still opens it", async () => {
  const { post, guest, ann, owner } = await forum();
  post(1, BOB, { visibility: "hidden" });
  post(2, BOB, { parent: 1 });
  for (const path of ["posts/1", "posts/2", "posts/1/replies", "posts/2/replies", "posts/999", "posts/0"]) {
    assert.deepEqual([(await guest(path)).status, (await ann(path)).status], [404, 404], path);
  }
  post(3, BOB);
  post(4, BOB, { parent: 3, visibility: "hidden" });
  assert.equal((await owner("posts/1")).status, 200);
  assert.deepEqual((await owner("posts/3")).body.replies.map(({ id }) => id), [4]);
  assert.deepEqual((await owner("posts/3/replies")).body.replies, []);
});

test("opening a post counts a view, except your own", async () => {
  const { env, run, post, guest, bob } = await forum();
  post(1, BOB);
  assert.equal((await guest("posts/1")).body.viewCount, 1);
  assert.equal((await bob("posts/1")).body.viewCount, 1);
  await flushCounts(env);
  assert.equal(run("SELECT view_count FROM posts WHERE id = 1")[0].view_count, 1);
});

test("a pin can end, stay on its board, and be put away by reading it", async () => {
  const { run, post, switchOn, guest, ann, admin } = await forum();
  post(1, BOB);
  post(2, BOB, { board: "updates" });
  assert.equal((await admin("admin/threads/1/pin-options", "PUT", {})).status, 404);
  switchOn("pin-options");
  assert.equal((await ann("admin/threads/1/pin-options", "PUT", {})).status, 403);
  assert.equal((await admin("admin/threads/1/pin-options", "PUT", { until: NOW - 5 })).status, 400);
  const pinned = await admin("admin/threads/1/pin-options", "PUT", { until: NOW + DAY, global: false });
  assert.deepEqual(pinned.body, { ok: true, postId: 1, pinned: true, until: NOW + DAY, global: false });
  assert.deepEqual([idsIn(await guest("posts")), (await guest("posts?board=general")).body.posts[0].pinnedAt === null], [[2, 1], false]);
  await admin("admin/threads/1/pin-options", "PUT", {});
  assert.deepEqual(idsIn(await ann("posts")), [1, 2]);
  await ann("posts/1");
  assert.deepEqual([idsIn(await ann("posts")), idsIn(await guest("posts"))], [[2, 1], [1, 2]]);
  assert.equal((await ann("threads/2/pin-clear", "POST", {})).status, 409);
  run("INSERT INTO site_settings (key, value, updated_at) VALUES ('pin_until.1', ?, 1)", String(NOW - 1));
  assert.deepEqual(idsIn(await guest("posts")), [2, 1]);
});

test("notices: staff notes show to everyone, newcomers' only to other members and only for a while", async () => {
  const { env, run, post, setting, switchOn, guest, ann, bob, admin } = await forum();
  switchOn("post-notices");
  post(1, BOB, { at: NOW - 10 });
  assert.equal(await noteNewOrReturning(env, { postId: 1, authorId: BOB }), "new_user");
  assert.deepEqual([(await guest("posts/1")).body.notice, (await bob("posts/1")).body.notice, (await ann("posts/1")).body.notice], [undefined, undefined, { type: "new_user" }]);
  run("UPDATE posts SET created_at = ? WHERE id = 1", NOW - 200 * DAY);
  assert.equal((await ann("posts/1")).body.notice, undefined);
  post(2, BOB, { parent: 1 });
  assert.equal(await noteNewOrReturning(env, { postId: 2, authorId: BOB }), "returning_user");
  assert.equal((await ann("posts/1")).body.replies[0].notice.lastPostedAt, new Date((NOW - 200 * DAY) * 1000).toISOString());
  assert.equal((await ann("admin/post-notices/1", "PUT", { text: "hi" })).status, 403);
  assert.deepEqual((await admin("admin/post-notices/1", "PUT", { text: " be\n nice " })).body.notice, { type: "custom", text: "be nice" });
  assert.equal((await guest("posts/1")).body.notice.text, "be nice");
  setting("post_notice.1", "{broken");
  assert.deepEqual([(await guest("posts/1")).status, (await guest("posts/1")).body.notice], [200, undefined]);
});

test("a returning member's notice doesn't give away a hidden post", async () => {
  const { env, post, switchOn } = await forum();
  switchOn("post-notices");
  post(1, BOB, { visibility: "hidden", at: NOW - 300 * DAY });
  post(2, BOB);
  assert.equal(await noteNewOrReturning(env, { postId: 2, authorId: BOB }), "new_user");
});

const pictureId = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function addPicture(run, n, { post = 1, by = ANN, status = "pending", hash = "a".repeat(64), chunks = 2 } = {}) {
  run("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, ?, 'image/png', 'v1', ?, ?)", pictureId(n), post, by, NOW, status, hash);
  const size = Math.ceil(PNG.length / Math.max(chunks, 1));
  for (let seq = 0; seq < chunks; seq += 1) {
    run("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, ?, ?, ?)", pictureId(n), status, seq, PNG.slice(seq * size, (seq + 1) * size));
  }
}

test("a waiting picture exists only for its uploader and staff, until it's approved", async () => {
  const { run, post, guest, ann, bob, admin } = await forum();
  post(1, ANN);
  addPicture(run, 1);
  const path = `attachments/${pictureId(1)}`;
  assert.deepEqual([(await guest(path)).status, (await bob(path)).status, (await ann(path)).status], [404, 404, 200]);
  assert.deepEqual([(await bob("posts/1")).body.attachments.length, (await ann("posts/1")).body.attachments[0].awaiting], [0, true]);
  assert.equal((await bob("admin/attachments")).status, 403);
  const [waiting] = (await admin("admin/attachments")).body.attachments;
  assert.deepEqual([waiting.uploader, waiting.sizeBytes, waiting.chunkCount], ["Ann", PNG.length, 2]);
  assert.equal((await admin(`admin/${path}/approve`, "POST", {})).status, 200);
  const served = await guest(path);
  assert.deepEqual([served.status, served.headers.get("Content-Type"), Buffer.from(served.body).equals(Buffer.from(PNG))], [200, "image/png", true]);
  assert.notEqual((await guest("posts/1")).body.attachments[0].version, "v1");
});

test("taking an approved picture down removes every copy and shuts out its hash", async () => {
  const { run, post, guest, admin } = await forum();
  post(1, ANN);
  addPicture(run, 1, { status: "approved" });
  addPicture(run, 2, { status: "approved", chunks: 0 });
  // The second row has no bytes of its own and borrows the first one's.
  assert.equal((await guest(`attachments/${pictureId(2)}`)).status, 200);
  assert.equal((await admin(`admin/attachments/${pictureId(1)}/reject`, "POST", {})).status, 200);
  assert.deepEqual([(await guest(`attachments/${pictureId(1)}`)).status, (await guest(`attachments/${pictureId(2)}`)).status], [404, 404]);
  assert.equal(run("SELECT COUNT(*) AS n FROM revoked_attachment_hashes")[0].n, 1);
});

test("a picture removed under a TAKE IT DOWN request can't be approved", async () => {
  const { run, post, admin } = await forum();
  post(1, ANN);
  addPicture(run, 1);
  run("INSERT INTO ncii_hashes (hash, created_at) VALUES (?, 1)", "a".repeat(64));
  assert.equal((await admin(`admin/attachments/${pictureId(1)}/approve`, "POST", {})).status, 409);
  assert.equal((await admin(`admin/attachments/${pictureId(1)}/reject`, "POST", {})).status, 200);
});

test("saved posts come last saved first, without what you can't read any more", async () => {
  const { run, post, guest, ann } = await forum();
  for (let id = 1; id <= 25; id += 1) {
    post(id, BOB);
    run("INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, ?)", ANN, id, 100 + (id % 3));
  }
  post(30, BLOCKED);
  post(31, BOB, { parent: 30 });
  post(32, BOB, { visibility: "hidden" });
  for (const id of [30, 31, 32]) run("INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, 500)", ANN, id);
  const first = (await ann("me/bookmarks")).body;
  const second = (await ann(`me/bookmarks?before=${first.nextBefore}`)).body;
  const ids = [...first.bookmarks, ...second.bookmarks].map(({ id }) => id);
  const expected = Array.from({ length: 25 }, (_, index) => index + 1).sort((a, b) => (b % 3) - (a % 3) || b - a);
  assert.deepEqual([ids, second.nextBefore], [expected, null]);
  assert.deepEqual([(await guest("me/bookmarks")).status, (await ann("me/bookmarks?before=1")).status, (await ann("me/bookmarks", "POST", {})).status], [401, 400, 405]);
});

test("opening a post costs the same few statements however long it is", async (t) => {
  // The clock stands still, so no short-lived cache runs out halfway a count.
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const cost = async (replies, asker) => {
    const site = await forum();
    site.post(1, BOB);
    for (let id = 2; id < 2 + replies; id += 1) site.post(id, ANN, { parent: 1 });
    site.run("INSERT INTO polls (id, post_id, question, created_at) VALUES (1, 1, 'which?', 1)");
    site.run("INSERT INTO poll_options (poll_id, label, position) VALUES (1, 'a', 1), (1, 'b', 2)");
    // A warm isolate: the settings and the word list have been read already.
    site.setting("filtered_words", "zorble");
    await site.guest("posts");
    const database = site.env.FORUM_DB;
    let statements = 0;
    const prepare = database.prepare.bind(database);
    database.prepare = (sql) => {
      statements += 1;
      return prepare(sql);
    };
    assert.equal((await site[asker]("posts/1")).status, 200);
    return statements;
  };
  for (const asker of ["guest", "ann", "owner"]) {
    const [short, long] = [await cost(3, asker), await cost(130, asker)];
    assert.equal(long, short);
    assert.ok(long <= 9, `${asker} took ${long} statements`);
  }
});

test("the oldest pictures, stored without a hash, can be taken down too", async () => {
  const { run, post, admin, guest } = await forum();
  post(1, BOB);
  const id = "00000000-0000-4000-8000-000000000001";
  run("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, 1, ?, 1, 'image/png', 'v1', 'approved', '')", id, BOB);
  run("INSERT INTO attachment_chunks VALUES (?, 'approved', 0, ?)", id, PNG);
  assert.equal((await admin(`admin/attachments/${id}/reject`, "POST", {})).status, 200);
  assert.equal((await guest(`attachments/${id}`)).status, 404);
});

test("Vertexia's subforums are boards like any other, under their own heading", async () => {
  const { ann, guest } = await forum();
  const [[category, slugs]] = BOARD_CATEGORIES;
  assert.deepEqual([category, slugs.map(boardName)], ["Vertexia", ["Vertexia General", "Off-Topic", "Showcases", "Trading talk"]]);
  assert.deepEqual([...MAIN_BOARDS, ...slugs].toSorted(), Object.keys(BOARDS).toSorted(), "every board is listed once");
  assert.equal(boardLabel("vertexia-off-topic"), "Vertexia: Off-Topic", "on its own it says where it belongs");
  for (const board of slugs) {
    const { status, body } = await ann("posts", "POST", { body: `hello ${board}`, board });
    assert.equal(status, 201, JSON.stringify(body));
    assert.deepEqual((await guest(`posts?board=${board}`)).body.posts.map((post) => [post.body, post.board]), [[`hello ${board}`, board]]);
  }
  assert.equal((await ann("posts", "POST", { body: "hello", board: "vertexia" })).status, 400, "the heading itself isn't a board");
});
