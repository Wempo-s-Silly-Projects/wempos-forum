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

// The writing and sorting extras: drafts, canned replies, board templates and
// hints; moving posts and replies; tags and post lists; published pages, old
// addresses, and folders and reminders for saved posts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sendDueReminders } from "../api/bookmark-reminders.js";
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import { ANN, BOB, NOW, OWNER, forum, justBefore } from "./helpers/forum.js";

const statuses = async (...requests) => (await Promise.all(requests)).map(({ status }) => status);
const idsOf = (list) => list.map(({ id }) => id);

test("shared drafts: staff only, and one admin at a time can publish one", async () => {
  const { switchOn, run, owner, admin, ann } = await forum();
  switchOn("shared-drafts");
  assert.deepEqual(await statuses(ann("shared-drafts"), owner("shared-drafts", "POST", { body: " " })), [403, 400]);
  assert.equal((await owner("shared-drafts", "POST", { body: "big news", board: "updates" })).status, 201);
  const [draft] = (await admin("shared-drafts")).body.drafts;
  assert.equal(draft.body, "big news");
  const claims = await statuses(owner(`shared-drafts/${draft.id}/claim`, "POST"), admin(`shared-drafts/${draft.id}/claim`, "POST"));
  assert.deepEqual(claims.sort(), [200, 409]);
  run("UPDATE shared_drafts SET claimed_at = claimed_at - 121");
  assert.equal((await admin(`shared-drafts/${draft.id}/claim`, "POST")).status, 200, "a claim runs out");
  assert.deepEqual(await statuses(admin(`shared-drafts/${draft.id}`, "DELETE")), [200]);
  assert.equal((await admin(`shared-drafts/${draft.id}`, "DELETE")).status, 404);
});

test("server drafts: private, capped at the newest ones, and blank text removes one", async () => {
  const { switchOn, setting, run, ann, bob, guest } = await forum();
  switchOn("server-drafts");
  setting("setting.max_drafts_per_user", "2");
  for (const id of [1, 2, 3]) {
    await ann(`drafts/reply:${id}`, "PUT", { body: `draft ${id}` });
    run("UPDATE user_drafts SET updated_at = ? WHERE draft_key = ?", NOW - 100 + id, `reply:${id}`);
  }
  assert.equal((await ann("drafts/reply:1")).body.draft, null, "the oldest one went");
  assert.equal((await ann("drafts/reply:3")).body.draft.body, "draft 3");
  assert.equal((await bob("drafts/reply:3")).body.draft, null);
  await ann("drafts/reply:3", "PUT", { body: "  " });
  assert.equal((await ann("drafts/reply:3")).body.draft, null);
  assert.deepEqual(await statuses(guest("drafts/reply:3"), ann("drafts/nonsense")), [401, 400]);
});

test("canned replies: staff write them, and members pick only when they may", async () => {
  const { switchOn, setting, owner, ann } = await forum();
  switchOn("discourse-templates");
  assert.equal((await ann("admin/canned-replies", "POST", { title: "hi", body: "x" })).status, 403);
  const { body: { reply } } = await owner("admin/canned-replies", "POST", { title: " Say  hi ", body: "hello!" });
  await owner("admin/canned-replies", "POST", { title: "Bye", body: "bye!" });
  assert.equal(reply.title, "Say hi");
  assert.deepEqual(await statuses(ann("canned-replies"), ann(`canned-replies/${reply.id}/use`, "POST")), [403, 403]);
  setting("setting.canned_replies_groups", "members");
  await ann(`canned-replies/${reply.id}/use`, "POST");
  const { body: { replies, canManage } } = await ann("canned-replies");
  assert.deepEqual([replies.map(({ title }) => title), canManage], [["Say hi", "Bye"], false], "the popular one is first");
  await owner(`admin/canned-replies?id=${reply.id}`, "PUT", { title: "Say hello", body: "hello!" });
  assert.equal((await owner("admin/canned-replies")).body.replies.find(({ id }) => id === reply.id).uses, 1, "an edit keeps the count");
  assert.deepEqual(await statuses(owner("admin/canned-replies?id=nope", "DELETE"), owner(`admin/canned-replies?id=${reply.id}`, "DELETE")), [400, 200]);
});

test("board templates: a board's starting text, gone when it's blank", async () => {
  const { switchOn, owner, ann, guest } = await forum();
  switchOn("topic-templates");
  assert.deepEqual(await statuses(
    ann("admin/board-templates?board=help", "PUT", { template: "x" }),
    owner("admin/board-templates?board=nope", "PUT", { template: "x" }),
    owner("admin/board-templates?board=help", "PUT", { template: "what broke?" }),
  ), [403, 400, 200]);
  assert.deepEqual((await ann("board-templates")).body.templates, { help: "what broke?" });
  await owner("admin/board-templates?board=help", "PUT", { template: " " });
  assert.deepEqual((await ann("board-templates")).body.templates, {});
  assert.equal((await guest("board-templates")).status, 401);
});

test("writing hints: reported posts and hogging a post, each once", async () => {
  const { post, switchOn, setting, run, ann, bob, guest } = await forum();
  switchOn("composer-messages");
  setting("setting.summary_posts_required", "3");
  post(1, ANN);
  post(2, ANN);
  post(3, ANN);
  post(4, OWNER, { parent: 1 });
  for (const id of [5, 6, 7, 8]) post(id, BOB, { parent: 1 });
  run("INSERT INTO reports (post_id, reporter_id, reason, created_at) VALUES (2, ?, 'x', 1)", BOB);
  assert.equal((await bob("composer-messages?postId=2")).body.message.id, "dont_feed_the_trolls");
  assert.equal((await ann("composer-messages?postId=2")).body.message, null, "one report from somebody else is too few");
  assert.equal((await bob("composer-messages?postId=1")).body.message.id, "dominating_topic");
  assert.equal((await bob("composer-messages?postId=1")).body.message, null, "it only says so once");
  assert.equal((await bob("composer-messages?postId=99")).body.message, null);
  assert.equal((await guest("composer-messages?postId=1")).status, 401);
});

test("moving a post: replies go along, the author hears, and two admins move it once", async () => {
  const { post, switchOn, run, owner, admin, ann } = await forum();
  switchOn("move-board");
  post(1, ANN);
  post(2, BOB, { parent: 1 });
  post(3, ANN, { parent: 2 });
  const sent = { postId: 1, board: "help", reason: " better there " };
  assert.deepEqual(await statuses(ann("admin/move-board", "POST", sent), owner("admin/move-board", "POST", { postId: 2, board: "help" }),
    owner("admin/move-board", "POST", { postId: 1, board: "nope" })), [403, 404, 400]);
  assert.deepEqual((await statuses(owner("admin/move-board", "POST", sent), admin("admin/move-board", "POST", sent))).sort(), [200, 409]);
  assert.deepEqual(run("SELECT DISTINCT board FROM posts").map(({ board }) => board), ["help"]);
  assert.deepEqual(run("SELECT user_id, label FROM notifications"), [{ user_id: ANN, label: "move:board:help" }]);
  await admin("admin/move-board", "POST", { postId: 1, board: "showcase" });
  const { body } = await owner("admin/move-board");
  assert.deepEqual(body.moves.map(({ from, to }) => [from, to]), [["help", "showcase"], ["general", "help"]]);
  assert.equal(JSON.parse(run("SELECT after_json FROM mod_staff_events ORDER BY id DESC LIMIT 1")[0].after_json).original, "general");
});

test("moving a reply: takes its replies along and stops being the answer", async () => {
  const { post, switchOn, run, owner, admin, ann, guest } = await forum();
  switchOn("move-posts");
  switchOn("discourse-solved");
  post(1, ANN, { board: "help" });
  post(2, BOB, { parent: 1, board: "help" });
  post(3, ANN, { parent: 2, board: "help" });
  post(4, BOB, { board: "showcase" });
  post(5, BOB, { visibility: "hidden" });
  post(6, BOB, { parent: 1, visibility: "hidden" });
  await ann("solved?post=1", "PUT", { replyId: 2 });
  assert.deepEqual(await statuses(
    ann("admin/move-reply", "POST", { replyId: 2, rootId: 4 }),
    owner("admin/move-reply", "POST", { replyId: 2, rootId: 1 }),
    owner("admin/move-reply", "POST", { replyId: 2, rootId: 5 }),
    owner("admin/move-reply", "POST", { replyId: 6, rootId: 4 }),
    owner("admin/move-reply", "POST", { replyId: "2", rootId: 4 }),
  ), [403, 409, 404, 404, 400]);
  const both = await statuses(owner("admin/move-reply", "POST", { replyId: 2, rootId: 4 }), admin("admin/move-reply", "POST", { replyId: 2, rootId: 4 }));
  assert.deepEqual(both.sort(), [200, 409]);
  assert.deepEqual(run("SELECT id, parent_id, board FROM posts WHERE id IN (2, 3) ORDER BY id"),
    [{ id: 2, parent_id: 4, board: "showcase" }, { id: 3, parent_id: 2, board: "showcase" }]);
  assert.equal((await guest("solved?post=1")).body.solved, false);
  assert.equal(run("SELECT COUNT(*) AS n FROM mod_staff_events")[0].n, 1);
});

test("a reply that gets hidden while it's being moved stays where it was", async () => {
  const { env, post, switchOn, run, owner } = await forum();
  switchOn("move-posts");
  post(1, ANN);
  post(2, BOB, { parent: 1 });
  post(3, ANN, { parent: 2 });
  post(4, BOB, { board: "showcase" });
  justBefore(env, "SET parent_id", async () => { run("UPDATE posts SET visibility = 'hidden' WHERE id = 2"); });
  assert.equal((await owner("admin/move-reply", "POST", { replyId: 2, rootId: 4 })).status, 409);
  assert.deepEqual(run("SELECT parent_id, board FROM posts WHERE id IN (2, 3) ORDER BY id"), [{ parent_id: 1, board: "general" }, { parent_id: 2, board: "general" }]);
});

test("tags: staff make them, the author picks up to three, and the list hides what you can't see", async () => {
  const { post, run, owner, ann, bob, blocked, guest } = await forum();
  for (const slug of ["one", "two", "three", "four"]) await owner("admin/tags", "POST", { slug, label: slug.toUpperCase() });
  assert.deepEqual(await statuses(
    ann("admin/tags", "POST", { slug: "mine", label: "Mine" }),
    owner("admin/tags", "POST", { slug: "one", label: "Again" }),
    owner("admin/tags", "POST", { slug: "No Good", label: "x" }),
  ), [403, 409, 400]);
  post(1, ANN);
  post(2, ANN, { visibility: "hidden" });
  post(3, BOB, { parent: 1 });
  assert.deepEqual((await ann("posts/1/tags", "PUT", { tagIds: [1, 2] })).body.tags.map(({ slug }) => slug), ["one", "two"]);
  assert.deepEqual(await statuses(
    bob("posts/1/tags", "PUT", { tagIds: [1] }),
    bob("posts/3/tags", "PUT", { tagIds: [1] }),
    ann("posts/1/tags", "PUT", { tagIds: [1, 2, 3, 4] }),
    ann("posts/1/tags", "PUT", { tagIds: [99] }),
    guest("posts/2/tags"),
    guest("tags/nope/posts"),
  ), [403, 400, 400, 400, 404, 404]);
  run("INSERT INTO thread_tags (post_id, tag_id) VALUES (2, 1)");
  const listed = (await guest("tags/one/posts")).body;
  assert.deepEqual([idsOf(listed.threads), listed.threads[0].replyCount, listed.nextBefore], [[1], 1, null]);
  assert.deepEqual((await blocked("tags/one/posts")).body.threads, [], "not across a block");
  await owner("admin/tags/1", "DELETE");
  assert.deepEqual((await guest("posts/1/tags")).body.tags.map(({ slug }) => slug), ["two"]);
});

test("suggested posts: the same board first, never this post or a hidden one", async () => {
  const { post, switchOn, setting, guest, blocked } = await forum();
  switchOn("suggested-topics");
  post(1, BOB, { board: "help" });
  post(2, BOB, { board: "help" });
  post(3, ANN, { board: "general" });
  post(4, BOB, { board: "help", visibility: "hidden" });
  assert.deepEqual(idsOf((await guest("posts/1/suggested")).body.posts), [2, 3]);
  assert.deepEqual(idsOf((await blocked("posts/1/suggested")).body.posts), [2]);
  setting("setting.suggested_topics", "0");
  assert.deepEqual((await guest("posts/1/suggested")).body.posts, []);
  assert.equal((await guest("posts/4/suggested")).status, 404);
});

test("post lists: the most liked, and a filter that says which words it skipped", async () => {
  const { post, switchOn, run, guest, blocked } = await forum();
  switchOn("top-lists");
  switchOn("list-filter");
  post(1, ANN, { board: "help" });
  post(2, BOB, { board: "help" });
  post(3, BOB);
  post(4, ANN, { parent: 2 });
  for (const [postId, userId] of [[1, BOB], [2, ANN], [2, OWNER]]) run("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', 1)", postId, userId);
  assert.deepEqual((await guest("top-lists")).body.rows.map(({ id, likes }) => [id, likes]), [[2, 2], [1, 1]]);
  assert.deepEqual(idsOf((await blocked("top-lists")).body.rows), [2]);
  assert.deepEqual(await statuses(guest("top-lists?period=week"), guest("top-lists?page=15"), guest("list-filter?page=101")), [400, 400, 400]);
  const found = async (query) => (await guest(`list-filter?q=${encodeURIComponent(query)}`)).body;
  assert.deepEqual(idsOf((await found("board:help")).rows), [2, 1]);
  assert.deepEqual(idsOf((await found("board:help replies:none")).rows), [1]);
  assert.deepEqual(idsOf((await found("by:BOB replies:some")).rows), [2]);
  const odd = await found("by:bob after:2026-02-31 what toString:x");
  assert.deepEqual([idsOf(odd.rows), odd.ignored], [[3, 2], ["after:2026-02-31", "what", "toString:x"]]);
});

test("published pages: one address each, gone while the post is hidden", async () => {
  const { post, switchOn, run, owner, admin, ann, guest } = await forum();
  switchOn("page-publishing");
  post(1, ANN, { body: "The rules\n\nbe nice" });
  post(2, BOB);
  post(3, BOB, { parent: 1 });
  const publish = (asker, id, slug) => asker(`published-pages?post=${id}`, "PUT", { slug });
  assert.deepEqual(await statuses(publish(ann, 1, "rules"), publish(owner, 1, "No Good"), publish(owner, 3, "rules")), [403, 400, 409]);
  assert.deepEqual((await statuses(publish(owner, 1, "rules"), publish(admin, 2, "rules"))).sort(), [200, 409], "two posts can't share one");
  await owner("published-pages?post=2", "DELETE");
  await publish(owner, 1, "rules");
  const { body: { page } } = await guest("published-pages/rules");
  assert.deepEqual([page.postId, page.title, page.author.username], [1, "The rules", "Ann"]);
  await publish(owner, 1, "house-rules");
  assert.deepEqual(await statuses(guest("published-pages/rules"), guest("published-pages/house-rules")), [404, 200], "the old address is free again");
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 1");
  assert.equal((await guest("published-pages/house-rules")).status, 404);
});

/** Asks for a path and says how many times that asked the database. */
function countingWork(env, ask) {
  const prepare = env.FORUM_DB.prepare.bind(env.FORUM_DB);
  let asked = 0;
  env.FORUM_DB.prepare = (sql) => { asked += 1; return prepare(sql); };
  return async (path) => {
    await ask(path); // fills the short caches
    asked = 0;
    await ask(path);
    return asked;
  };
}

test("old addresses: a 301 to where things live now, in one hop", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { env, post, switchOn, owner, ann, guest } = await forum();
  env.ASSETS = { fetch: async () => new Response("no such page", { status: 404 }) };
  const visit = async (path) => {
    const { status, headers } = await guest(".." + path);
    return [status, headers.get("Location")];
  };
  switchOn("permalinks");
  post(1, ANN);
  post(2, ANN, { visibility: "hidden" });
  const add = (sent) => owner("admin/permalinks", "POST", sent);
  assert.deepEqual(await statuses(add({ from: "/t/hello/7/", postId: 1 }), add({ from: "/old", path: "/boards/help" }),
    add({ from: "/ext", url: "https://example.com/a?b=1" }), add({ from: "/secret", postId: 2 })), [201, 201, 201, 201]);
  assert.deepEqual(await visit("/t/hello/7?page=2"), [301, "/posts/1?page=2"]);
  assert.deepEqual(await visit("/ext?b=9&c=3"), [301, "https://example.com/a?b=1&c=3"]);
  assert.deepEqual(await visit("/secret"), [404, null]);
  assert.deepEqual(await visit("/nothing-here"), [404, null]);
  const work = countingWork(env, (path) => guest(".." + path));
  assert.equal(await work("/secret"), await work("/nothing-here"), "and it takes no more work");
  assert.equal((await owner("../secret")).headers.get("Location"), "/posts/2");
  assert.deepEqual(await statuses(
    ann("admin/permalinks"),
    add({ from: "/old", postId: 1 }),
    add({ from: "/boards/help", postId: 1 }),
    add({ from: "/new", path: "/old" }),
    add({ from: "/new", path: "/new" }),
    add({ from: "/new", url: "javascript:alert(1)" }),
    add({ from: "/new", postId: 1, path: "/x" }),
    add({ from: "/new", postId: 99 }),
  ), [403, 409, 400, 400, 400, 400, 400, 404]);
  const chain = await statuses(add({ from: "/a", path: "/b" }), add({ from: "/b", path: "/c" }));
  assert.deepEqual(chain.sort(), [201, 400], "added at once, they still can't make a chain");
  await owner("admin/permalinks?from=/old", "DELETE");
  assert.deepEqual(await visit("/old"), [404, null]);
});

test("bookmark folders: your own, holding saved posts you can still read", async () => {
  const { post, run, ann, bob, guest } = await forum();
  for (const id of [1, 2, 3, 4]) post(id, BOB);
  for (const id of [1, 2, 3]) run("INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, 1)", ANN, id);
  const { body: { folder } } = await ann("me/bookmark-folders", "POST", { name: " art " });
  const items = `me/bookmark-folders/${folder.id}/items`;
  assert.equal(folder.name, "art");
  assert.deepEqual(await statuses(
    ann("me/bookmark-folders", "POST", { name: "art" }),
    ann("me/bookmark-folders", "POST", { name: "x".repeat(41) }),
    guest("me/bookmark-folders"),
    bob(items),
    bob(`me/bookmark-folders/${folder.id}`, "DELETE"),
    ann(`${items}/4`, "PUT"),
  ), [409, 400, 401, 404, 404, 404]);
  for (const id of [1, 2, 3]) await ann(`${items}/${id}`, "PUT");
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 2");
  run("DELETE FROM bookmarks WHERE post_id = 3");
  assert.deepEqual(idsOf((await ann(items)).body.posts), [1]);
  await ann(`${items}/1`, "DELETE");
  assert.deepEqual((await ann(items)).body.posts, []);
  await ann(`me/bookmark-folders/${folder.id}`, "PATCH", { name: "zoo" });
  assert.deepEqual((await ann("me/bookmark-folders")).body.folders.map(({ name }) => name), ["zoo"]);
});

test("bookmark reminders: sent once, and only for a saved post you can still read", async () => {
  const { env, post, switchOn, run, ann, bob, guest } = await forum();
  switchOn("bookmark-reminders");
  for (const id of [1, 2, 3]) post(id, OWNER);
  for (const id of [1, 2, 3]) run("INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, 1)", ANN, id);
  const at = NOW + 600;
  const remind = (asker, id, when = at) => asker(`bookmark-reminders?post=${id}`, "PUT", { at: when });
  assert.deepEqual(await statuses(remind(ann, 1), remind(ann, 2), remind(ann, 3), remind(bob, 1), remind(ann, 1, NOW), remind(guest, 1)),
    [200, 200, 200, 409, 400, 401]);
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 2");
  run("DELETE FROM bookmarks WHERE post_id = 3");
  assert.deepEqual(Object.keys((await ann("bookmark-reminders?posts=1,2,3")).body.reminders), ["1"]);
  forgetOwnerConfig();
  await sendDueReminders(env, at - 1);
  assert.equal(run("SELECT COUNT(*) AS n FROM bookmark_reminders")[0].n, 3, "nothing is due yet");
  await sendDueReminders(env, at);
  await sendDueReminders(env, at);
  assert.deepEqual(run("SELECT user_id, reply_id, label FROM notifications"), [{ user_id: ANN, reply_id: 1, label: "bookmark:reminder" }]);
  assert.equal(run("SELECT COUNT(*) AS n FROM bookmark_reminders")[0].n, 0);
});

test("a tag's posts come a page at a time, none twice and none missed", async () => {
  const { post, run, owner, guest } = await forum();
  await owner("admin/tags", "POST", { slug: "one", label: "One" });
  for (let id = 1; id <= 45; id += 1) {
    post(id, ANN, { visibility: id === 30 ? "hidden" : "public" });
    run("INSERT INTO thread_tags (post_id, tag_id) VALUES (?, 1)", id);
  }
  const seen = [];
  let next = "";
  do {
    const { body } = await guest(`tags/one/posts${next}`);
    seen.push(...idsOf(body.threads));
    next = body.nextBefore && `?before=${body.nextBefore}`;
  } while (next && seen.length < 100);
  assert.deepEqual(seen, Array.from({ length: 45 }, (_, index) => 45 - index).filter((id) => id !== 30));
  assert.equal((await guest("tags/one/posts?before=soon")).status, 400);
});
