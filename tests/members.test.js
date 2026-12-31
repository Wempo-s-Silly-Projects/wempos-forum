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
import { createSession } from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { FOLLOWING_MAX, handleFollowRoutes, newPostFollowers, newPostLabel, unfollowPairStatement } from "../api/follows.js";
import { bioExcerpt, BIO_EXCERPT_LENGTH, handleUserCardRoutes } from "../api/user-cards.js";
import { handleUserDirectoryRoutes, parseDirectoryQuery } from "../api/user-directory.js";
import { pingMany } from "../api/notifications.js";
import { handleUserFieldRoutes } from "../api/user-fields.js";
import { handleUserSummaryRoutes } from "../api/user-summary.js";
import { handleWallRoutes } from "../api/wall.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";
const HANDLERS = [
  handleWallRoutes, handleFollowRoutes, handleUserCardRoutes, handleUserSummaryRoutes, handleUserFieldRoutes, handleUserDirectoryRoutes,
];
const [ANN, BEN, MIA, OLU, CAT] = [1, 2, 3, 4, 5];

async function forum() {
  const env = testEnv({ FILTERED_WORDS: "zorble" });
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  const people = [[ANN, "Ann", "member"], [BEN, "Ben", "member"], [MIA, "Mia", "moderator"], [OLU, "Olu", "admin"], [CAT, "Cat", "member"]];
  for (const [id, name, role] of people) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role, totp_enabled) VALUES (?, ?, ?, 's', 'h', ?, ?, ?)",
      id, name, name.toLowerCase(), NOW - 86400, role, role === "member" ? 0 : 1);
    run("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'CA', '', '18+', ?)", id, NOW);
  }
  const post = (id, author, parent = null, visibility = "public") =>
    run("INSERT INTO posts (id, author_id, parent_id, body, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, author, parent, "post " + id, visibility, NOW);
  const like = (id, user) => run("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', ?)", id, user, NOW);
  const block = (a, b) => run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)", a, b, NOW);
  const ban = (id) => run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'spam', ?, ?)", id, MIA, NOW);
  const hide = (id) => run(
    "INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.allow_users_to_hide_profile', 'true', ?), (?, '1', ?)", NOW, "hide_profile." + id, NOW,
  );
  return { env, run, post, like, block, ban, hide, as: (id) => caller(env, id) };
}

async function caller(env, userId) {
  const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" };
  const minted = userId ? await createSession(new Request(ORIGIN), env, userId) : null;
  if (minted) Object.assign(headers, { Cookie: minted.setCookie.split(";")[0], "X-CSRF-Token": minted.csrfToken });
  return async (method, path, body) => {
    const request = new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const url = new URL(request.url);
    for (const handler of HANDLERS) {
      const response = await handler(request, env, url, url.pathname, method);
      if (response) return response.json();
    }
    return null;
  };
}

const rejects = async (call, status) => assert.rejects(async () => call, (e) => e instanceof HttpError && e.status === status);

test("a closed card, summary and fields say nothing about the member", async () => {
  for (const [setUp, reason] of [["block", "blocked"], ["hide", "private"], ["ban", "banned"]]) {
    const world = await forum();
    world.post(1, ANN);
    if (setUp === "block") world.block(ANN, BEN);
    else world[setUp](ANN);
    const [ben, mia] = [await world.as(BEN), await world.as(MIA)];
    const card = await ben("GET", "/api/user-card/ann");
    assert.deepEqual(card, { minimal: true, reason, id: ANN, username: "Ann", avatarUrl: null });
    assert.deepEqual(await ben("GET", "/api/user-summary/ann"), { available: false, id: ANN, username: "Ann" });
    assert.deepEqual(await ben("GET", "/api/user-fields/u/ann"), { available: false, fields: [] });
    assert.equal((await mia("GET", "/api/user-card/ann")).minimal, false);
  }
});

test("counts never hint at hidden posts", async () => {
  const { as, post, like } = await forum();
  post(1, ANN);
  post(2, ANN, null, "hidden");
  post(3, ANN, 2);
  for (const id of [1, 2, 3]) like(id, BEN);
  like(1, ANN);
  const guest = await as(null);
  assert.equal((await guest("GET", "/api/user-card/ann")).postCount, 1);
  assert.equal((await (await as(ANN))("GET", "/api/user-card/ann")).postCount, 3);
  const summary = await (await as(MIA))("GET", "/api/user-summary/ann");
  assert.deepEqual(summary.stats, { posts: 1, replies: 0, likesReceived: 1, likesGiven: 0 });
  assert.deepEqual(summary.topPosts.map((item) => [item.id, item.likes]), [[1, 1]]);
  const { members } = await guest("GET", "/api/user-directory");
  assert.deepEqual([members[0].username, members[0].posts, members[0].likesReceived], ["Ann", 1, 1]);
});

test("bioExcerpt keeps one line and cuts by character, not by half an emoji", () => {
  assert.equal(bioExcerpt("  hi\n\nthere "), "hi there");
  assert.equal(bioExcerpt("😀".repeat(BIO_EXCERPT_LENGTH + 1)), "😀".repeat(BIO_EXCERPT_LENGTH - 1) + "…");
});

test("directory: hidden, blocked and banned members drop out, except for staff and yourself", async () => {
  const { as, block, ban, hide } = await forum();
  hide(ANN);
  block(BEN, CAT);
  const list = async (id) => (await (await as(id))("GET", "/api/user-directory?order=joined")).members.map((m) => m.username);
  assert.deepEqual(await list(null), ["Ben", "Cat", "Mia", "Olu"]);
  assert.deepEqual(await list(ANN), ["Ann", "Ben", "Cat", "Mia", "Olu"]);
  assert.deepEqual(await list(BEN), ["Ben", "Mia", "Olu"]);
  ban(CAT);
  assert.deepEqual(await list(MIA), ["Ann", "Ben", "Mia", "Olu"]);
  const odd = parseDirectoryQuery(new URL(ORIGIN + "/?order=toString&period=constructor&page=-1&name=%25"));
  assert.deepEqual(odd, { order: "likes_received", period: "all", page: 0, name: "" });
});

test("wall: filtered notes, owner-only pins, and blocks stop writes both ways", async () => {
  const { as, block, ban } = await forum();
  const [ann, ben, cat, mia, guest] = await Promise.all([ANN, BEN, CAT, MIA, null].map(as));
  await rejects(guest("POST", "/api/users/1/wall", { body: "hi" }), 401);
  await assert.rejects(ben("POST", "/api/users/1/wall", { body: "  " }), { status: 400, code: "write_something" });
  const { wallPost } = await ben("POST", "/api/users/1/wall", { body: " zorble hi " });
  assert.equal(wallPost.body, "###### hi");
  await cat("POST", "/api/users/1/wall", { body: "second" });
  await rejects(ben("POST", `/api/wall/${wallPost.id}/pin`), 403);
  assert.deepEqual(await ann("POST", `/api/wall/${wallPost.id}/pin`), { pinned: true });
  const authors = async (call) => (await call("GET", "/api/users/1/wall")).wall.map((note) => note.author.username);
  assert.deepEqual(await authors(guest), ["Ben", "Cat"]);
  block(CAT, BEN);
  assert.deepEqual(await authors(cat), ["Cat"]);
  block(MIA, ANN);
  await rejects(mia("POST", "/api/users/1/wall", { body: "x" }), 403);
  ban(CAT);
  assert.deepEqual(await authors(guest), ["Ben"]);
});

test("the wall says who is new, and a week later it doesn't", async () => {
  const { as, run } = await forum();
  const [ben, guest] = await Promise.all([BEN, null].map(as));
  await ben("POST", "/api/users/1/wall", { body: "hi" });
  const isNew = async () => (await guest("GET", "/api/users/1/wall")).wall[0].author.isNew;
  const joinedAgo = (seconds) => run("UPDATE users SET created_at = ? WHERE id = ?", Math.floor(Date.now() / 1000) - seconds, BEN);
  joinedAgo(6 * 86_400);
  assert.equal(await isNew(), true);
  joinedAgo(7 * 86_400);
  assert.equal(await isNew(), false);
});

test("a kid account's wall only takes the kid's own notes", async () => {
  const { as, run } = await forum();
  run("INSERT INTO kid_accounts (user_id, parent_email, created_at, updated_at) VALUES (?, 'x@example.test', ?, ?)", ANN, NOW, NOW);
  await rejects((await as(BEN))("POST", "/api/users/1/wall", { body: "hi" }), 403);
  assert.equal((await (await as(ANN))("POST", "/api/users/1/wall", { body: "hi" })).wallPost.body, "hi");
});

test("follows: refusals look the same, the cap holds, a block ends both", async () => {
  const { env, as, run, block, ban } = await forum();
  const ben = await as(BEN);
  await rejects(ben("POST", "/api/users/ben/follow"), 400);
  block(CAT, BEN);
  ban(OLU);
  for (const name of ["cat", "olu", "nobody"]) await rejects(ben("POST", `/api/users/${name}/follow`), 404);
  assert.deepEqual(await ben("POST", "/api/users/ann/follow"), { following: true });
  assert.deepEqual(await ben("POST", "/api/users/ann/follow"), { following: true });
  assert.deepEqual((await ben("GET", "/api/me/following")).following.map((row) => row.username), ["Ann"]);
  await unfollowPairStatement(env.FORUM_DB, ANN, BEN).run();
  assert.deepEqual(await ben("GET", "/api/users/ann/follow"), { following: false });
  for (let id = 100; id < 100 + FOLLOWING_MAX; id += 1) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (?, ?, ?, 's', 'h', 1)", id, "u" + id, "u" + id);
    run("INSERT INTO user_follows (follower_id, followee_id, created_at) VALUES (?, ?, 1)", BEN, id);
  }
  await rejects(ben("POST", "/api/users/ann/follow"), 400);
});

test("a new thread tells each follower once, and never those who muted it", async () => {
  const { env, run, post } = await forum();
  for (const id of [BEN, MIA, OLU, CAT]) run("INSERT INTO user_follows (follower_id, followee_id, created_at) VALUES (?, ?, 1)", id, ANN);
  run("INSERT INTO notification_prefs (user_id, muted, updated_at) VALUES (?, 'follow_thread', 1)", MIA);
  run("INSERT INTO board_watches (user_id, board, level, updated_at) VALUES (?, 'general', 'mute', 1)", OLU);
  post(1, ANN);
  post(2, ANN, null, "hidden");
  const send = (postId) => env.FORUM_DB.batch(
    pingMany(env.FORUM_DB, newPostFollowers(ANN, postId), { targetPostId: postId, replyId: postId, now: NOW, label: newPostLabel("Ann") }),
  );
  await send(2);
  await send(1);
  await send(1);
  const told = run("SELECT user_id, label FROM notifications ORDER BY user_id").results;
  assert.deepEqual(told, [BEN, CAT].map((id) => ({ user_id: id, label: "New thread from Ann" })));
});

test("profile fields: private answers stay with the member, locked ones stay put", async () => {
  const { as } = await forum();
  const [ann, olu, mia, guest] = await Promise.all([ANN, OLU, MIA, null].map(as));
  await rejects(mia("POST", "/api/admin/user-fields", { label: "city", kind: "text" }), 403);
  await rejects(olu("POST", "/api/admin/user-fields", { label: "game", kind: "dropdown", options: ["a", "A"] }), 400);
  const add = (field) => olu("POST", "/api/admin/user-fields", field);
  const { id: secret } = await add({ label: "city", kind: "text", showOnProfile: false });
  const { id: game } = await add({ label: "game", kind: "dropdown", options: ["chess", "go"], editable: false });
  await rejects(ann("PUT", "/api/me/user-fields", { values: { [game]: "poker" } }), 400);
  const saved = await ann("PUT", "/api/me/user-fields", { values: { [secret]: "Paris", [game]: "go" } });
  assert.deepEqual(saved.values, { [secret]: "Paris", [game]: "go" });
  await rejects(ann("PUT", "/api/me/user-fields", { values: { [game]: "chess" } }), 403);
  for (const call of [guest, mia]) {
    const seen = await call("GET", "/api/user-fields/u/ann");
    assert.deepEqual(seen.fields, [{ id: game, label: "game", kind: "dropdown", value: "go" }]);
  }
  await olu("DELETE", "/api/admin/user-fields/" + game);
  await rejects(olu("DELETE", "/api/admin/user-fields/" + game), 404);
  assert.deepEqual((await ann("GET", "/api/me/user-fields")).values, { [secret]: "Paris" });
});
