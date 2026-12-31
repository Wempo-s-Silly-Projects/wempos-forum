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

// The numbers behind the leaderboard, the member directory and the about page:
// counted when asked on a small forum, stored by the scheduled job on a big one.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { refreshMemberCounts } from "../api/member-counts.js";
import { ADMIN, ANN, BANNED, BLOCKED, BOB, NOW, OWNER, forum } from "./helpers/forum.js";

const DAY = 86_400;
const MINUTE = "* * * * *";
// The size is told by the highest id, so one late post makes a forum big.
const BIG_ID = 250_000;

let copies;
beforeEach(() => {
  copies = new Map();
  globalThis.caches = {
    default: {
      match: async ({ url }) => (copies.has(url) ? new Response(copies.get(url)) : undefined),
      put: async ({ url }, response) => void copies.set(url, await response.text()),
    },
  };
});
afterEach(() => {
  delete globalThis.caches;
});

/** A bit of everything, with hidden, unlisted, banned and old things in it. */
async function busyForum({ big = false } = {}) {
  const world = await forum();
  const { post, run, setting, switchOn } = world;
  for (const id of ["user-directory", "about", "discourse-gamification", "unlist"]) switchOn(id);
  const react = (id, user, value = "like", at = NOW) =>
    run("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, ?, ?)", id, user, value, at);
  post(1, ANN);
  post(2, BOB, { parent: 1 });
  post(3, ANN, { parent: 2 });
  post(4, BOB, { at: NOW - 40 * DAY });
  post(5, ANN, { visibility: "hidden" });
  post(6, BOB, { parent: 5 });
  post(7, BANNED);
  post(8, ANN, { parent: 7 });
  post(9, BOB, { at: NOW - 400 * DAY });
  post(10, BLOCKED);
  post(11, ANN);
  setting("unlisted.11", "1");
  post(12, BOB, { parent: 11 });
  // A reply to a reply, with something wrong only at the root.
  post(20, BOB, { parent: 6 });
  post(21, BOB, { parent: 8 });
  post(22, BOB, { parent: 12 });
  react(1, BOB);
  react(1, ANN);
  react(1, OWNER, "dislike");
  react(1, BANNED);
  react(2, ANN);
  react(4, ANN, "like", NOW - 35 * DAY);
  react(5, BOB);
  react(11, BOB);
  if (big) post(BIG_ID, ADMIN, { at: NOW - 500 * DAY });
  return { ...world, react };
}

const answers = async ({ guest, ann, bob, owner }) => {
  const paths = [
    "about",
    ...["all", "year", "month"].map((period) => "leaderboard?period=" + period),
    ...["likes_received", "likes_given", "posts", "replies", "joined"].flatMap((order) =>
      ["all", "year", "month", "week"].map((period) => `user-directory?order=${order}&period=${period}`)),
    "user-directory?name=b",
  ];
  const out = {};
  for (const [name, ask] of Object.entries({ guest, ann, bob, owner })) {
    for (const path of paths) {
      const { status, body } = await ask(path);
      assert.equal(status, 200, path);
      out[name + " " + path] = body;
    }
  }
  return out;
};
const namesOf = ({ body }) => (body.members ?? body.board.leaderboard).map(({ username }) => username);

test("the numbers leave out what a guest can't find", async () => {
  const { guest } = await busyForum();
  const { stats } = (await guest("about")).body;
  assert.deepEqual(stats, { topics: 4, topicsWeek: 2, replies: 2, repliesWeek: 2, members: 5 });
  const { members } = (await guest("user-directory")).body;
  assert.deepEqual(members.slice(0, 2).map(({ username, posts, replies, likesReceived, likesGiven }) => [username, posts, replies, likesReceived, likesGiven]), [
    ["Bob", 2, 1, 2, 1], ["Ann", 1, 1, 1, 2],
  ]);
  const { leaderboard } = (await guest("leaderboard?period=month")).body.board;
  assert.deepEqual(leaderboard.map(({ username, threads, replies, reactionsReceived }) => [username, threads, replies, reactionsReceived]), [
    ["Ann", 1, 1, 3], ["Blo", 1, 0, 0], ["Bob", 0, 1, 1],
  ]);
});

test("a big forum's stored numbers are the same as counting when asked", async () => {
  const world = await busyForum({ big: true });
  const counted = await answers(world);
  copies.clear();
  assert.equal(await refreshMemberCounts(world.env), true);
  assert.deepEqual(await answers(world), counted);
});

test("with stored numbers no page counts posts or reactions", async () => {
  const world = await busyForum({ big: true });
  await refreshMemberCounts(world.env);
  const { prepare } = world.env.FORUM_DB;
  const asked = [];
  world.env.FORUM_DB.prepare = function listen(sql) {
    asked.push(sql);
    return prepare.call(this, sql);
  };
  await answers(world);
  assert.ok(asked.some((sql) => sql.includes("json_each(s.value)")));
  assert.deepEqual(asked.filter((sql) => /(FROM|JOIN) (posts|reactions)\b/.test(sql)), []);
});

test("the scheduled job counts a big forum again when it's time, and leaves a small one alone", async () => {
  const small = await busyForum();
  const stored = ({ run }) => run("SELECT COUNT(*) AS n FROM site_settings WHERE key LIKE 'member_counts.%'")[0].n;
  assert.equal(await refreshMemberCounts(small.env), false);
  assert.equal(stored(small), 0);

  const big = await busyForum({ big: true });
  const { runScheduledJobs } = await import("../api/scheduled.js");
  const minute = (minutes) => runScheduledJobs(MINUTE, big.env, async () => new Response("{}"), new Date(Date.UTC(2026, 0, 1, 12, minutes)));
  await minute(0);
  assert.equal(stored(big), 0);
  await minute(1);
  assert.equal(stored(big), 6, "the time, the members and the top of each period");

  const topics = async () => (await big.guest("about")).body.stats.topics;
  const before = await topics();
  big.post(13, BOB);
  assert.equal(await refreshMemberCounts(big.env, NOW + 60), false, "too soon");
  assert.equal(await topics(), before);
  assert.equal(await refreshMemberCounts(big.env, NOW + 2 * DAY), true);
  assert.equal(await topics(), before + 1, "a new count isn't hidden behind an old copy");

  big.run("DELETE FROM posts WHERE id = ?", BIG_ID);
  assert.equal(await refreshMemberCounts(big.env, NOW + 5 * DAY), false);
  assert.equal(stored(big), 0, "a forum that got small counts when asked again");
});

test("a ban, a hidden profile, a kid account, a block and a new name show at once, also with stored numbers", async () => {
  for (const big of [false, true]) {
    const world = await busyForum({ big });
    const { guest, ann, owner, run, setting } = world;
    if (big) await refreshMemberCounts(world.env);
    const directory = async (ask) => namesOf(await ask("user-directory"));
    const board = async (ask) => namesOf(await ask("leaderboard"));
    assert.ok((await directory(guest)).includes("Bob"));
    assert.ok((await board(guest)).includes("Bob"));
    assert.ok(!(await directory(ann)).includes("Blo"), "a block goes both ways");
    assert.ok(!(await board(ann)).includes("Blo"));

    setting("setting.allow_users_to_hide_profile", "true");
    setting("hide_profile." + ANN, "1");
    for (const names of [directory, board]) {
      assert.ok(!(await names(guest)).includes("Ann"));
      assert.ok((await names(ann)).includes("Ann"), "you always see yourself");
      assert.ok((await names(owner)).includes("Ann"), "staff see everyone");
    }

    run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)", BOB, ANN);
    assert.ok(!(await board(ann)).includes("Bob"));
    assert.ok((await board(guest)).includes("Bob"), "somebody else's block isn't in the shared copy");

    run("UPDATE users SET username = 'Bobby', username_key = 'bobby' WHERE id = ?", BOB);
    assert.ok((await board(guest)).includes("Bobby"));
    run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', ?, ?)", BOB, OWNER, NOW);
    for (const names of [await board(guest), await directory(guest), await directory(owner)]) assert.ok(!names.includes("Bobby"));
    assert.ok((await board(guest)).includes("Blo"));
    run("INSERT INTO kid_accounts (user_id, parent_email, created_at, updated_at) VALUES (?, 'x@example.test', ?, ?)", BLOCKED, NOW, NOW);
    for (const names of [directory, board]) assert.ok(!(await names(guest)).includes("Blo"));
  }
});

test("somebody who joined after the count is on the list, once", async () => {
  const world = await busyForum({ big: true });
  await refreshMemberCounts(world.env);
  world.run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (70, 'Zoe', 'zoe', 's', 'h', ?, 'member')", NOW + 5);
  const joined = namesOf(await world.guest("user-directory?order=joined"));
  assert.equal(joined[0], "Zoe");
  assert.equal(new Set(joined).size, joined.length);
});

test("the pages of the directory hold everyone once, across blocks", async () => {
  const world = await busyForum({ big: true });
  const people = 620;
  for (let i = 0; i < people; i += 1) {
    world.run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, 's', 'h', ?, 'member')", 1500 + i, "u" + i, "u" + i, NOW);
  }
  await refreshMemberCounts(world.env);
  for (const order of ["posts", "likes_given", "joined"]) {
    const seen = [];
    for (let page = 0; ; page += 1) {
      const { body } = await world.guest(`user-directory?order=${order}&page=${page}`);
      seen.push(...body.members.map(({ id }) => id));
      if (!body.more) break;
      assert.ok(page < 20, "it ends");
    }
    assert.equal(seen.length, people + 5, order);
    assert.equal(new Set(seen).size, seen.length, order);
  }
});

test("a period's stored list misses nobody when only a few people did something", async () => {
  const world = await busyForum({ big: true });
  const { run, post, react, guest } = world;
  // Lots of low ids who did nothing, and higher ones with one reply each: too
  // few likes to fill a list, and enough replies for a bar above one.
  for (let i = 0; i < 2300; i += 1) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, 's', 'h', 1, 'member')", 2000 + i, "m" + i, "m" + i);
  }
  let id = 1000;
  for (let i = 1100; i < 2300; i += 1) {
    for (let n = i < 1700 ? 1 : 2; n > 0; n -= 1) post((id += 1), 2000 + i, { parent: 1 });
  }
  react(1, 2000 + 2299);
  const pages = async (order) => {
    const seen = [];
    for (let page = 0; page < 12; page += 1) seen.push(...(await guest(`user-directory?order=${order}&period=week&page=${page}`)).body.members.map((member) => member.id));
    return seen.toSorted((a, b) => a - b);
  };
  const orders = ["likes_given", "replies", "joined"];
  const counted = {};
  for (const order of orders) counted[order] = await pages(order);
  copies.clear();
  await refreshMemberCounts(world.env);
  for (const order of orders) assert.deepEqual(await pages(order), counted[order], order);
});

test("the newest members go by when they joined, also when they were imported later", async () => {
  for (const big of [false, true]) {
    const world = await busyForum({ big });
    const join = (id, name, at) => world.run(
      "INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, 's', 'h', ?, 'member')", id, name, name, at);
    join(1000, "newest", NOW + 5);
    for (let i = 0; i < 520; i += 1) join(2000 + i, "import" + i, 1000 + i);
    if (big) await refreshMemberCounts(world.env);
    const [first] = namesOf(await world.guest("user-directory?order=joined"));
    assert.equal(first, "newest", big ? "stored" : "counted when asked");
  }
});
