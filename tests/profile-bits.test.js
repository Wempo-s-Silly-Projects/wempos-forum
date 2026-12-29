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
import { handlePronounsRoutes, readPronouns } from "../api/pronouns.js";
import { handleStatusRoutes, readStatus } from "../api/user-status.js";
import { handleProfilePinRoutes, readPinnedThread } from "../api/profile-pin.js";
import { createSession } from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";

function forum() {
  const env = testEnv();
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  for (const id of [1, 2]) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, 's', 'h', ?, 'member')", id, "m" + id, "m" + id, NOW - 86400);
    // Facts done, so the publish gate lets them write.
    run("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'CA', '', '18+', ?)", id, NOW);
  }
  return { env, run };
}

async function caller(env, userId) {
  const minted = await createSession(new Request(ORIGIN), env, userId);
  const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", Cookie: minted.setCookie.split(";")[0], "X-CSRF-Token": minted.csrfToken };
  return async (handler, method, path, body) => {
    const request = new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return (await handler(request, env, new URL(request.url), path, method)).json();
  };
}

const rejects = (promise, status) => assert.rejects(promise, (e) => e instanceof HttpError && e.status === status);

test("pronouns: pattern, filter, clear", async () => {
  const { env } = forum();
  const call = await caller(env, 1);
  assert.deepEqual(await call(handlePronounsRoutes, "PUT", "/api/me/pronouns", { pronouns: " they/them " }), { pronouns: "they/them" });
  assert.equal(await readPronouns(env.FORUM_DB, 1), "they/them");
  await rejects(call(handlePronounsRoutes, "PUT", "/api/me/pronouns", { pronouns: "<b>" }), 400);
  assert.deepEqual(await call(handlePronounsRoutes, "PUT", "/api/me/pronouns", { pronouns: "" }), { pronouns: "" });
  assert.equal(await readPronouns(env.FORUM_DB, 1), "");
  assert.equal(handlePronounsRoutes(new Request(ORIGIN), env, null, "/api/me/pronouns", "GET"), null);
});

test("status: one emoji, sixty characters, it expires, banned members show none", async () => {
  const { env, run } = forum();
  const call = await caller(env, 1);
  await rejects(call(handleStatusRoutes, "PUT", "/api/me/status", { text: "", emoji: "", expiry: "1h" }), 400);
  await rejects(call(handleStatusRoutes, "PUT", "/api/me/status", { emoji: "😀😀", expiry: "1h" }), 400);
  await rejects(call(handleStatusRoutes, "PUT", "/api/me/status", { text: "x".repeat(61), expiry: "1h" }), 400);
  await rejects(call(handleStatusRoutes, "PUT", "/api/me/status", { text: "hi", expiry: "forever" }), 400);
  await rejects(call(handleStatusRoutes, "PUT", "/api/me/status", { text: "hi", expiry: "today", tzOffset: 9999 }), 400);
  const saved = await call(handleStatusRoutes, "PUT", "/api/me/status", { text: "coding", emoji: "👩🏽‍💻", expiry: "1h" });
  assert.equal(saved.status.emoji, "👩🏽‍💻");
  assert.equal((await readStatus(env, 1)).text, "coding");
  run("UPDATE user_status SET expires_at = ? WHERE user_id = 1", NOW - 1);
  assert.equal(await readStatus(env, 1), null);
  await call(handleStatusRoutes, "PUT", "/api/me/status", { text: "back", expiry: "never" });
  run("INSERT INTO bans (user_id, reason, created_at) VALUES (1, 'x', ?)", NOW);
  assert.equal(await readStatus(env, 1), null);
  await rejects(call(handleStatusRoutes, "PUT", "/api/me/status", { text: "nope", expiry: "never" }), 403);
  run("DELETE FROM bans");
  assert.deepEqual(await call(handleStatusRoutes, "DELETE", "/api/me/status"), { ok: true });
  assert.equal(await readStatus(env, 1), null);
});

test("profile pin: only your own public top-level post, and it vanishes when that changes", async () => {
  const { env, run } = forum();
  run("INSERT INTO posts (id, author_id, body, board, visibility, created_at) VALUES (10, 1, 'mine', 'general', 'public', ?), (11, 2, 'theirs', 'general', 'public', ?), (12, 1, 'secret', 'general', 'hidden', ?)", NOW, NOW, NOW);
  run("INSERT INTO posts (id, author_id, parent_id, body, board, visibility, created_at) VALUES (13, 1, 10, 'reply', 'general', 'public', ?)", NOW);
  const call = await caller(env, 1);
  await rejects(call(handleProfilePinRoutes, "PUT", "/api/me/profile-pin", { postId: "10" }), 400);
  await rejects(call(handleProfilePinRoutes, "PUT", "/api/me/profile-pin", { postId: 11 }), 404);
  await rejects(call(handleProfilePinRoutes, "PUT", "/api/me/profile-pin", { postId: 12 }), 400);
  await rejects(call(handleProfilePinRoutes, "PUT", "/api/me/profile-pin", { postId: 13 }), 400);
  assert.equal((await call(handleProfilePinRoutes, "PUT", "/api/me/profile-pin", { postId: 10 })).pinned.id, 10);
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 10");
  assert.equal(await readPinnedThread(env, 1), null);
  run("UPDATE posts SET visibility = 'public' WHERE id = 10");
  run("INSERT INTO bans (user_id, reason, created_at) VALUES (1, 'x', ?)", NOW);
  assert.equal(await readPinnedThread(env, 1), null);
  run("DELETE FROM bans");
  assert.deepEqual(await call(handleProfilePinRoutes, "DELETE", "/api/me/profile-pin"), { ok: true });
  assert.equal(await readPinnedThread(env, 1), null);
});
