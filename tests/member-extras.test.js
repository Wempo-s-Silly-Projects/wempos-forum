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

// The small member pages: leaderboard, showcase gallery, getting-started list,
// year in review, own menu links and the experiment routes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { experimentEntry } from "../api/core/experiments.js";
import { rewindYears } from "../api/rewind.js";
import { cleanHref, cleanLabel } from "../api/sidebar-links.js";
import { ANN, BANNED, BLOCKED, BOB, NOW, OWNER, forum } from "./helpers/forum.js";

const DAY = 86_400;

async function rated(site = null) {
  const world = site ?? await forum();
  const react = (id, user, value = "like", at = NOW) =>
    world.run("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, ?, ?)", id, user, value, at);
  return { ...world, react };
}

test("the leaderboard counts what a guest could see", async () => {
  const { guest, ann, bob, post, react } = await rated();
  post(1, ANN);
  post(2, BOB, { parent: 1 });
  post(3, ANN, { visibility: "hidden" });
  post(4, BOB, { parent: 3 });
  post(5, BANNED);
  post(6, BLOCKED);
  react(1, BOB);
  react(1, OWNER, "dislike");
  react(1, BANNED);
  react(3, BOB);
  const board = async (as) => (await as("leaderboard")).body.allTime.leaderboard;
  assert.deepEqual(await board(guest), [
    { userId: ANN, username: "Ann", threads: 1, replies: 0, reactionsReceived: 2, score: 4 },
    { userId: BLOCKED, username: "Blo", threads: 1, replies: 0, reactionsReceived: 0, score: 2 },
    { userId: BOB, username: "Bob", threads: 0, replies: 1, reactionsReceived: 0, score: 1 },
  ]);
  assert.deepEqual((await board(ann)).map((row) => row.username), ["Ann", "Bob"], "a block hides both from each other");
  assert.equal((await board(bob)).length, 3);
});

test("the board everyone shares is built as a guest, also when the asker blocks somebody meanwhile", async () => {
  const { env, run, bob, post } = await rated();
  post(1, ANN);
  const { prepare } = env.FORUM_DB;
  let blocked = false;
  env.FORUM_DB.prepare = function prepareAndBlock(sql) {
    if (!blocked && sql.includes("AS reactions")) {
      blocked = true;
      run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)", BOB, ANN);
    }
    return prepare.call(this, sql);
  };
  const { allTime } = (await bob("leaderboard")).body;
  assert.ok(blocked);
  assert.deepEqual(allTime.leaderboard.map((row) => row.username), ["Ann"]);
});

test("with gamification on, the owner sets the points and a period can be picked", async () => {
  const { guest, bob, post, setting, switchOn } = await rated();
  switchOn("discourse-gamification");
  setting("setting.gamification_thread_points", 7);
  post(1, ANN, { at: NOW - 400 * DAY });
  post(2, BOB, { at: NOW - 40 * DAY });
  const read = async (as, query) => {
    const { body } = await as("leaderboard" + query);
    return [body.period, body.weights.thread, ...body.board.leaderboard.map((row) => row.username + row.score)];
  };
  for (const as of [guest, bob]) {
    assert.deepEqual(await read(as, ""), ["all", 7, "Ann7", "Bob7"]);
    assert.deepEqual(await read(as, "?period=year"), ["year", 7, "Bob7"]);
    assert.deepEqual(await read(as, "?period=month"), ["month", 7]);
    assert.equal((await read(as, "?period=toString"))[0], "all");
  }
});

test("the showcase only has public posts with an approved picture", async () => {
  const { guest, ann, admin, post, run } = await forum();
  const picture = (id, postId, status = "approved", hash = "h" + id) => {
    run("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, 1, 'image/png', 'v1', ?, ?)", id, postId, ANN, status, hash);
    run("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, ?, 0, ?)", id, status, new Uint8Array(8));
  };
  const showcase = { board: "showcase" };
  post(1, ANN, { ...showcase, body: "look" });
  post(2, ANN, showcase);
  post(3, ANN, { ...showcase, visibility: "hidden" });
  post(4, BANNED, showcase);
  post(5, BLOCKED, showcase);
  post(6, BOB);
  post(7, BOB, showcase);
  picture("waits", 1, "pending");
  picture("good", 1);
  picture("p2", 2, "pending");
  for (const id of [3, 4, 5, 6]) picture("p" + id, id);
  picture("p7", 7, "approved", "gone");
  run("INSERT INTO revoked_attachment_hashes (hash, revoked_at) VALUES ('gone', 1)");
  const items = async (as) => (await as("traditions/showcase")).body.items;
  const [newest, first] = await items(guest);
  assert.equal(newest.id, 5);
  assert.deepEqual(first, { id: 1, body: "look", authorName: "Ann", createdAt: first.createdAt, image: { id: "good", version: "v1", mime: "image/png" } });
  assert.deepEqual((await items(ann)).map(({ id }) => id), [1]);
  assert.deepEqual((await items(admin)).map(({ id }) => id), [5, 1], "staff see the public gallery too");
  assert.equal((await ann("traditions/showcase", "POST", {})).status, 405);
});

test("the getting-started list ticks off what a member did", async () => {
  const { guest, ann, post, run, switchOn } = await forum();
  assert.equal((await ann("me/tutorial")).status, 404, "off until the owner turns it on");
  switchOn("discourse-narrative-bot");
  assert.equal((await guest("me/tutorial")).status, 401);
  const done = async () => (await ann("me/tutorial")).body;
  assert.deepEqual([(await done()).done, (await done()).total], [0, 5]);
  run("UPDATE users SET bio = '  ' WHERE id = ?", ANN);
  post(1, ANN, { visibility: "hidden" });
  assert.equal((await done()).done, 0, "a blank bio and a hidden post don't count");
  run("UPDATE users SET bio = 'hi' WHERE id = ?", ANN);
  post(2, ANN);
  post(3, ANN, { parent: 2 });
  assert.deepEqual((await done()).steps.filter((step) => step.done).map((step) => step.id), ["bio", "post", "reply"]);
  assert.equal((await ann("me/tutorial", "POST", {})).status, 405);
});

test("the year in review adds up one member's year", async () => {
  const { guest, ann, post, react, run, switchOn } = await rated();
  switchOn("discourse-rewind");
  const year = new Date(NOW * 1000).getUTCFullYear();
  const [march, may] = [Date.UTC(year - 1, 2, 5) / 1000, Date.UTC(year - 1, 4, 6) / 1000];
  run("UPDATE users SET created_at = ? WHERE id = ?", march - DAY, ANN);
  post(1, BOB, { at: march });
  post(2, ANN, { at: march, board: "games" });
  post(3, ANN, { parent: 1, at: may, board: "games" });
  post(4, ANN, { at: may, visibility: "hidden" });
  react(3, BOB, "like", may);
  react(3, OWNER, "like", may);
  react(3, ANN, "like", may);
  react(1, ANN, "like", may);
  react(2, BOB, "dislike", may);
  react(4, BOB, "like", may);
  const { body } = await ann(`me/rewind?year=${year - 1}`);
  assert.deepEqual(body, {
    year: year - 1, years: [year, year - 1],
    stats: { posts: 1, replies: 1, likesReceived: 2, likesGiven: 1, activeDays: 2 },
    busiestMonth: 3, topBoard: "games", topPost: { id: 3, rootId: 1, body: "post 3", likes: 2 },
  });
  assert.deepEqual((await ann("me/rewind")).body.topPost, null);
  for (const bad of ["1999", "x", String(year + 1)]) assert.equal((await ann("me/rewind?year=" + bad)).status, 400, bad);
  assert.equal((await guest("me/rewind")).status, 401);
  assert.deepEqual(rewindYears(0, NOW).at(-1), 2020);
});

test("a menu link is a short name and a safe address", () => {
  assert.equal(cleanLabel("  my   games "), "my games");
  for (const bad of ["", "   ", "x".repeat(41), null, 5, "a\u0007b"]) assert.equal(cleanLabel(bad), null, String(bad));
  assert.equal(cleanHref("/c/games?x#y"), "/c/games?x#y");
  assert.equal(cleanHref("/a/../admin"), "/admin");
  assert.equal(cleanHref(" https://a.test "), "https://a.test/");
  for (const bad of ["//evil.test", "/\\evil.test", "http://a.test", "https://me:pw@a.test", "javascript:alert(1)", "/a b", "/\"x", "", null, "/" + "x".repeat(300)]) {
    assert.equal(cleanHref(bad), null, String(bad));
  }
});

test("admins keep the community's links, members their own", async () => {
  const { guest, admin, ann, bob, switchOn } = await forum();
  switchOn("custom-sidebar-sections");
  const add = (as, scope, label = "games", href = "/c/games") => as("sidebar-links", "POST", { scope, label, href });
  assert.equal((await add(ann, "community")).status, 403);
  assert.equal((await add(guest, "mine")).status, 401);
  assert.equal((await add(ann, "constructor")).status, 400);
  assert.equal((await add(ann, "mine", "")).status, 400);
  assert.equal((await add(ann, "mine", "x", "//evil.test")).status, 400);
  const shared = (await add(admin, "community")).body.id;
  const own = (await add(ann, "mine", "mine")).body.id;
  assert.deepEqual((await guest("sidebar-links")).body, {
    community: [{ id: shared, label: "games", href: "/c/games" }], mine: null, canManageCommunity: false, max: { community: 20, mine: 10 },
  });
  assert.deepEqual((await ann("sidebar-links")).body.mine.map(({ id }) => id), [own]);
  assert.deepEqual((await admin("sidebar-links")).body.mine, []);
  for (const [as, id] of [[bob, own], [admin, own], [ann, shared], [ann, "x"], [ann, 0]]) {
    assert.equal((await as("sidebar-links/" + id, "DELETE")).status, 404);
  }
  assert.equal((await ann("sidebar-links/" + own, "DELETE")).status, 200);
  assert.equal((await admin("sidebar-links/" + shared, "DELETE")).status, 200);
  assert.equal((await ann("sidebar-links", "PUT", {})).status, 405);
});

test("ten links are the most, also when they come in together", async () => {
  const { ann, bob, switchOn } = await forum();
  switchOn("custom-sidebar-sections");
  const add = (as) => as("sidebar-links", "POST", { scope: "mine", label: "x", href: "/x" });
  const answers = await Promise.all(Array.from({ length: 13 }, () => add(ann)));
  assert.equal(answers.filter(({ status }) => status === 201).length, 10);
  assert.equal(answers.filter(({ status }) => status === 409).length, 3);
  assert.equal((await add(bob)).status, 201);
});

test("experiments: members get a letter, only the owner sees results", async () => {
  const { env, guest, owner, admin, ann } = await forum();
  Object.assign(env, {
    EXPERIMENTS: "on", PASSWORD_PEPPER: crypto.randomUUID().repeat(2),
    __experimentRegistry: [experimentEntry({ id: "demo", labelKey: "l", descriptionKey: "d", ready: true }), experimentEntry({ id: "later" })],
  });
  assert.equal((await ann("experiments/demo/seen", "POST", {})).status, 409, "not running yet");
  assert.equal((await admin("admin/experiments")).status, 403);
  assert.equal((await owner("admin/experiments/demo", "PUT", { on: true, share: 100 })).status, 200);
  assert.equal((await owner("admin/experiments/demo", "PUT", { share: 5 })).status, 409, "the split is locked once it runs");
  assert.equal((await owner("admin/experiments/later", "PUT", { on: true })).status, 409);
  assert.deepEqual((await ann("experiments")).body, { arms: { demo: "b" } });
  assert.deepEqual((await guest("experiments")).body, { arms: {} });
  assert.deepEqual((await ann("experiments/demo/seen", "POST", {})).body, { ok: true, counted: true });
  assert.deepEqual((await ann("experiments/demo/seen", "POST", {})).body, { ok: true, counted: false });
  assert.equal((await ann("experiments/demo/vote", "POST", { vote: "sideways" })).status, 400);
  assert.equal((await ann("experiments/demo/vote", "POST", { vote: "up" })).status, 200);
  assert.equal((await ann("experiments/nope/vote", "POST", { vote: "up" })).status, 404);
  assert.equal((await ann("experiments", "POST", {})).status, 405);
  assert.equal((await owner("admin/experiments")).body.experiments.length, 2);
});
