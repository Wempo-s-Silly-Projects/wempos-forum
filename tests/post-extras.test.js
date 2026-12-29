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

// What members and staff can hang on a post: votes, emoji reactions, answers,
// policies, timers, assignments, the banner, whispers and unlisting.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runDueTimers } from "../api/post-timers.js";
import { ANN, BOB, NOW, forum } from "./helpers/forum.js";

const statuses = async (...requests) => (await Promise.all(requests)).map(({ status }) => status);

test("votes: help board only, not your own post, and one per member", async () => {
  const { post, switchOn, setting, run, ann, bob, blocked, guest } = await forum();
  switchOn("discourse-post-voting");
  post(1, ANN, { board: "help" });
  post(2, BOB, { parent: 1 });
  post(3, ANN);
  assert.deepEqual((await bob("post-votes?post=1", "PUT", { direction: "up" })).body, { ok: true, score: 1, mine: 1 });
  assert.equal((await bob("post-votes?post=1", "PUT", { direction: "down" })).body.score, -1, "a flip replaces the vote");
  assert.deepEqual(await statuses(
    ann("post-votes?post=1", "PUT", { direction: "up" }),
    bob("post-votes?post=3", "PUT", { direction: "up" }),
    bob("post-votes?post=1", "PUT", { direction: "sideways" }),
    guest("post-votes?post=1", "PUT", { direction: "up" }),
    blocked("post-votes?post=1", "PUT", { direction: "up" }),
  ), [403, 404, 400, 401, 404]);
  assert.deepEqual((await bob("post-votes?posts=1,2,3")).body, {
    scores: { 1: -1, 2: 0 }, mine: { 1: -1 }, votable: [1, 2], own: [2], canVote: true,
  });
  setting("setting.post_voting_undo_vote_action_window", "0");
  assert.equal((await bob("post-votes?post=1", "DELETE")).status, 409, "votes are final now");
  assert.equal(run("SELECT COUNT(*) AS n FROM post_votes")[0].n, 1);
});

test("emoji reactions: one per member from the set, none on what you can't see", async () => {
  const { post, switchOn, ann, bob, guest } = await forum();
  switchOn("discourse-reactions");
  post(1, ANN);
  post(2, ANN, { visibility: "hidden" });
  await bob("post-reactions?post=1", "PUT", { emoji: "👍" });
  await ann("post-reactions?post=1", "PUT", { emoji: "👍" });
  assert.deepEqual(await statuses(
    bob("post-reactions?post=1", "PUT", { emoji: "🦖" }),
    bob("post-reactions?post=2", "PUT", { emoji: "👍" }),
    bob("post-reactions?posts=x"),
  ), [400, 404, 400]);
  assert.deepEqual((await bob("post-reactions?posts=1,2")).body.reactions, { 1: [{ emoji: "👍", count: 2, mine: true }] });
  await bob("post-reactions?post=1", "DELETE");
  assert.deepEqual((await guest("post-reactions?posts=1")).body.reactions, { 1: [{ emoji: "👍", count: 1, mine: false }] });
});

test("solved: the author picks a direct reply, and a hidden answer stops counting", async () => {
  const { post, switchOn, run, ann, bob, guest } = await forum();
  switchOn("discourse-solved");
  post(1, ANN, { board: "help" });
  post(2, BOB, { parent: 1 });
  post(3, BOB, { parent: 2 });
  assert.equal((await bob("solved?post=1", "PUT", { replyId: 2 })).status, 403);
  assert.equal((await ann("solved?post=1", "PUT", { replyId: 3 })).status, 400);
  assert.equal((await ann("solved?post=1", "PUT", { replyId: 2 })).status, 200);
  assert.equal(run("SELECT label FROM notifications WHERE user_id = ?", BOB)[0].label, "solved:answer");
  assert.deepEqual((await guest("solved?post=1")).body, { eligible: true, canMark: false, solved: true, answerId: 2 });
  assert.deepEqual((await guest("solved?posts=1,2")).body, { solved: [1] });
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 2");
  assert.equal((await guest("solved?post=1")).body.solved, false);
  run("UPDATE posts SET visibility = 'public' WHERE id = 2");
  assert.equal((await guest("solved?post=1")).body.solved, false, "it doesn't come back by itself");
});

test("policy: a new version asks again, and only staff see names", async () => {
  const { post, switchOn, ann, bob, admin } = await forum();
  switchOn("discourse-policy");
  post(1, ANN);
  assert.equal((await ann("policy", "PUT", { post: 1 })).status, 403);
  assert.equal((await bob("policy/accept", "POST", { post: 1 })).status, 404);
  await admin("policy", "PUT", { post: 1 });
  assert.deepEqual((await bob("policy/accept", "POST", { post: 1 })).body.policy, { version: 1, acceptedCount: 1, accepted: true });
  assert.deepEqual((await admin("policy?post=1")).body.policy.members.map(({ username }) => username), ["Bob"]);
  await admin("policy/bump", "POST", { post: 1 });
  assert.deepEqual((await bob("policy?post=1")).body.policy, { version: 2, acceptedCount: 0, accepted: false });
});

test("timers: an admin's timer locks and unlocks, unless something changed", async () => {
  const { env, post, switchOn, run, ann, admin } = await forum();
  switchOn("topic-timers");
  post(1, ANN);
  const locks = () => run("SELECT post_id FROM thread_locks").length;
  const set = (kind, at) => admin(`admin/post-timers?post=1&kind=${kind}`, "PUT", { at });
  const now = Math.floor(Date.now() / 1000);
  assert.equal((await ann("admin/post-timers?post=1&kind=close", "PUT", { at: now + 500 })).status, 403);
  assert.equal((await set("close", now + 5)).status, 400);
  assert.equal((await set("close", now + 500)).status, 200);
  assert.deepEqual((await ann("post-timers?post=1")).body.timers.map(({ kind }) => kind), ["close"]);
  assert.equal(await runDueTimers(env, now), 0, "not yet");
  assert.equal(await runDueTimers(env, now + 501), 1);
  assert.equal(locks(), 1);
  await set("open", now + 900);
  assert.equal(await runDueTimers(env, now + 901), 1);
  assert.equal(locks(), 0);
  // Two that are due in the same run go in the order of their times.
  await set("open", now + 700);
  await set("close", now + 600);
  assert.equal(await runDueTimers(env, now + 701), 2);
  assert.equal(locks(), 0);
  await set("close", now + 500);
  run("UPDATE users SET role = 'member' WHERE role = 'moderator'");
  run("INSERT INTO site_settings (key, value, updated_at) VALUES ('topic_timer.1.open', '{\"at\":1', 1)");
  assert.equal(await runDueTimers(env, now + 501), 0, "whoever set it isn't staff anymore");
  assert.equal(run("SELECT key FROM site_settings WHERE key = 'topic_timer.1.close'").length, 0);
});

test("timers: when more are due than one run takes, the oldest go first", async () => {
  const { env, post, switchOn, run, admin } = await forum();
  switchOn("topic-timers");
  const now = Math.floor(Date.now() / 1000);
  for (let id = 9; id <= 24; id += 1) {
    post(id, ANN);
    await admin(`admin/post-timers?post=${id}&kind=close`, "PUT", { at: now + (id === 9 ? 400 : 500) });
  }
  assert.equal(await runDueTimers(env, now + 501), 15);
  assert.equal(run("SELECT 1 FROM thread_locks WHERE post_id = 9").length, 1);
  assert.equal(await runDueTimers(env, now + 501), 1);
});

test("assigning: only to staff, only up to the limit, and members never see it", async () => {
  const { post, switchOn, setting, run, ann, admin, owner } = await forum();
  switchOn("discourse-assign");
  setting("setting.max_assigned_topics", "1");
  post(1, ANN);
  post(2, ANN);
  const { username } = run("SELECT username FROM users WHERE role = 'moderator'")[0];
  assert.deepEqual(await statuses(ann("admin/assignments"), owner("admin/assignments/post/1", "PUT", { username: "Ann" })), [403, 400]);
  assert.equal((await owner("admin/assignments/post/1", "PUT", { username })).status, 200);
  assert.equal((await owner("admin/assignments/post/2", "PUT", { username })).status, 409);
  assert.deepEqual((await admin("admin/assignments")).body.mine.map(({ id }) => id), [1]);
  assert.equal(run("SELECT COUNT(*) AS n FROM notifications WHERE label = 'assign:post'")[0].n, 1);
  assert.deepEqual(await statuses(owner("admin/assignments/post/1", "DELETE")), [200]);
  assert.deepEqual(await statuses(owner("admin/assignments/post/1", "DELETE")), [404]);
  assert.deepEqual(run("SELECT action FROM post_assignment_events ORDER BY id").map(({ action }) => action), ["assign", "unassign"]);
});

test("the banner goes when its post can't be seen", async () => {
  const { post, switchOn, run, ann, admin, guest, blocked } = await forum();
  switchOn("banner");
  post(1, ANN, { body: "hello ||secret||" });
  post(2, BOB, { parent: 1 });
  assert.deepEqual(await statuses(
    ann("admin/banner", "PUT", { postId: 1 }), admin("admin/banner", "PUT", { postId: 2 }), admin("admin/banner", "PUT", { postId: "1" }),
  ), [403, 400, 400]);
  await admin("admin/banner", "PUT", { postId: 1 });
  const { banner } = (await guest("banner")).body;
  assert.equal(banner.postId, 1);
  assert.doesNotMatch(banner.excerpt, /secret/);
  assert.equal((await blocked("banner")).body.banner, null);
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 1");
  assert.equal((await guest("banner")).body.banner, null);
});

test("whispers are for staff, counted, and logged without their text", async () => {
  const { post, switchOn, run, ann, admin } = await forum();
  switchOn("whispers");
  post(1, ANN);
  assert.deepEqual(await statuses(ann("whispers?root=1"), ann("whispers", "POST", { rootId: 1, body: "x" })), [403, 403]);
  const { id } = (await admin("whispers", "POST", { rootId: 1, body: " keep an eye on this " })).body;
  assert.equal((await admin("whispers?root=1")).body.whispers[0].body, "keep an eye on this");
  for (let n = 0; n < 49; n += 1) run("INSERT INTO whispers (root_id, author_id, body, created_at) VALUES (1, 1, 'x', ?)", NOW);
  assert.equal((await admin("whispers", "POST", { rootId: 1, body: "x" })).status, 409);
  assert.equal((await admin(`whispers/${id}`, "DELETE")).status, 200);
  const events = run("SELECT * FROM mod_staff_events ORDER BY id");
  assert.deepEqual(events.map(({ action }) => action), ["whisper", "whisper_delete"]);
  assert.equal(events[0].after_json, JSON.stringify({ rootId: 1, whisperId: id }));
  assert.doesNotMatch(JSON.stringify(events), /keep an eye/);
});

test("an unlisted post leaves the lists but keeps its link", async () => {
  const { post, switchOn, ann, admin, guest } = await forum();
  switchOn("unlist");
  post(1, ANN);
  assert.equal((await ann("admin/threads/1/unlist", "PUT")).status, 403);
  await admin("admin/threads/1/unlist", "PUT");
  assert.deepEqual((await guest("posts")).body.posts, []);
  assert.equal((await guest("posts/1")).status, 200);
  await admin("admin/threads/1/unlist", "DELETE");
  assert.equal((await guest("posts")).body.posts.length, 1);
});
