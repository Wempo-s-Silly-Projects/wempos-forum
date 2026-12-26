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
import worker from "../worker.js";
import { createSession } from "../api/core/auth.js";
import { pollFor } from "../api/polls.js";
import { viewerMarksOn } from "../api/post-marks.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";
const [OWNER, ANN, BOB, BANNED] = [1, 2, 3, 4];
const [POST, REPLY, HIDDEN] = [1, 2, 3];
const post = { id: POST, author_id: ANN, parent_id: null };
const viewer = (id) => ({ id, role: "member" });

async function forum() {
  const env = testEnv();
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  for (const [id, name, role] of [[OWNER, "Olu", "admin"], [ANN, "Ann", "member"], [BOB, "Bob", "member"], [BANNED, "Ban", "member"]]) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role, totp_enabled) VALUES (?, ?, ?, 's', 'h', ?, ?, ?)",
      id, name, name.toLowerCase(), NOW, role, role === "member" ? 0 : 1);
    run("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'CA', '', '18+', ?)", id, NOW);
  }
  for (const [id, author, parent, visibility] of [[POST, ANN, null, "public"], [REPLY, BOB, POST, "public"], [HIDDEN, ANN, null, "hidden"]]) {
    run("INSERT INTO posts (id, author_id, parent_id, body, visibility, created_at) VALUES (?, ?, ?, 'hi', ?, ?)", id, author, parent, visibility, NOW);
  }
  const as = async (userId) => {
    const { setCookie, csrfToken } = await createSession(new Request(ORIGIN), env, userId);
    const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", Cookie: setCookie.split(";")[0], "X-CSRF-Token": csrfToken };
    return async (path, method, body = undefined) =>
      (await worker.fetch(new Request(ORIGIN + "/api/posts/" + path, { method, headers, body: body && JSON.stringify(body) }), env, {})).status;
  };
  return { env, run, ann: await as(ANN), bob: await as(BOB), guest: await as(null) };
}

const QUESTION = { question: "cats or dogs?", options: ["cats", "dogs"] };

test("saving, following and muting a post work twice in a row, and only for you", async () => {
  const { env, bob, guest } = await forum();
  for (const [mark, method] of [["bookmark", "PUT"], ["subscribe", "POST"], ["mute", "PUT"]]) {
    assert.deepEqual([await bob(`1/${mark}`, method), await bob(`1/${mark}`, method)], [200, 200]);
    assert.equal(await guest(`1/${mark}`, method), 401);
    assert.equal(await bob(`${HIDDEN}/${mark}`, method), 404);
  }
  assert.deepEqual(await viewerMarksOn(env, viewer(BOB), post), { subscribed: true, viewerBookmarked: true, viewerMuted: true });
  assert.deepEqual(await viewerMarksOn(env, viewer(ANN), post), { subscribed: false, viewerBookmarked: false, viewerMuted: false });
  assert.deepEqual([await bob("1/mute", "DELETE"), await bob("1/mute", "DELETE")], [200, 200]);
  assert.equal((await viewerMarksOn(env, viewer(BOB), post)).viewerMuted, false);
});

test("a reply can be saved, but not followed or muted", async () => {
  const { ann } = await forum();
  assert.deepEqual([await ann("2/bookmark", "PUT"), await ann("2/subscribe", "POST"), await ann("2/mute", "PUT")], [200, 400, 400]);
});

test("only the author makes a poll, once; votes move, and a banned member's don't count", async () => {
  const { env, run, ann, bob } = await forum();
  assert.equal(await bob("1/poll", "POST", QUESTION), 403);
  assert.deepEqual([await ann("1/poll", "POST", QUESTION), await ann("1/poll", "POST", QUESTION)], [201, 409]);
  const [cats, dogs] = (await pollFor(env, post, null)).options.map(({ id }) => id);
  assert.deepEqual([await bob("1/poll", "PUT", { optionId: cats }), await bob("1/poll", "PUT", { optionId: dogs })], [200, 200]);
  run("INSERT INTO poll_votes (poll_id, user_id, option_id, voted_at) VALUES (1, ?, ?, ?)", BANNED, cats, NOW);
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', ?, ?)", BANNED, OWNER, NOW);
  const seen = await pollFor(env, post, viewer(BOB));
  assert.deepEqual([seen.options.map(({ count }) => count), seen.totalVotes, seen.viewerOption, seen.canManage], [[0, 1], 1, dogs, false]);
});

test("a poll closed by hand or by its closing time takes no votes", async () => {
  const { env, run, ann, bob } = await forum();
  await ann("1/poll", "POST", { ...QUESTION, closesIn: 3600 });
  const [{ id: optionId }] = (await pollFor(env, post, null)).options;
  assert.equal(await bob("1/poll", "PUT", { optionId }), 200);
  assert.equal(await bob("1/poll", "PATCH", { closed: true }), 403);
  assert.equal(await ann("1/poll", "PATCH", { closed: true }), 200);
  assert.deepEqual([await bob("1/poll", "PUT", { optionId }), await bob("1/poll", "DELETE")], [409, 409]);
  await ann("1/poll", "PATCH", { closed: false });
  run("UPDATE poll_deadlines SET closes_at = ?", NOW - 1);
  assert.equal(await bob("1/poll", "PUT", { optionId }), 409);
  assert.equal((await pollFor(env, post, null)).closed, true);
});

test("a kid account's poll can't carry contact details", async () => {
  const { run, ann } = await forum();
  run("INSERT INTO kid_accounts (user_id, parent_email, created_at, updated_at) VALUES (?, 'x@example.test', ?, ?)", ANN, NOW, NOW);
  assert.equal(await ann("1/poll", "POST", { question: "who do I mail?", options: ["me@example.com", "nobody"] }), 400);
  assert.equal(await ann("1/poll", "POST", QUESTION), 201);
});
