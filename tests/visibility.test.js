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
import { canViewPost, canViewPosts } from "../api/core/visibility.js";
import { blockedIdList, viewerBlockFilterSql } from "../api/core/blocks.js";
import { postById, publicPost, publicUser, userById } from "../api/core/shapers.js";
import { profileHiddenFrom } from "../api/core/post-flags.js";
import { ACCOUNTS_V2_DEADLINE, requireAccountsV2 } from "../api/core/accounts-v2.js";
import { HttpError } from "../api/core/errors.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);

// Members 1 (author), 2 (viewer), 3 (banned author). Root 1 by 1, reply 2
// under it, reply 3 under 2; post 4 hidden; post 5 by the banned member.
function forum() {
  const env = testEnv();
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  for (const [id, name] of [[1, "ann"], [2, "bob"], [3, "cy"]]) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, 's', 'h', ?, 'member')",
      id, name, name, NOW - 30 * 86400);
  }
  run("INSERT INTO posts (id, author_id, parent_id, body, created_at) VALUES (1, 1, NULL, 'root', ?)", NOW);
  run("INSERT INTO posts (id, author_id, parent_id, body, created_at) VALUES (2, 2, 1, 'reply', ?)", NOW);
  run("INSERT INTO posts (id, author_id, parent_id, body, created_at) VALUES (3, 1, 2, 'deep', ?)", NOW);
  run("INSERT INTO posts (id, author_id, parent_id, body, visibility, created_at) VALUES (4, 1, NULL, 'hid', 'hidden', ?)", NOW);
  run("INSERT INTO posts (id, author_id, parent_id, body, created_at) VALUES (5, 3, NULL, 'banned', ?)", NOW);
  run("INSERT INTO bans (user_id, reason, created_at) VALUES (3, 'spam', ?)", NOW);
  return { env, run };
}

const member = { id: 2, role: "member" };
const staff = { id: 9, role: "admin" };
const post = async (env, id) => env.FORUM_DB.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first();

test("hidden posts and banned authors are staff-only; ancestors gate replies", async () => {
  const { env, run } = forum();
  assert.equal(await canViewPost(env, await post(env, 1), null), true);
  assert.equal(await canViewPost(env, await post(env, 4), member), false);
  assert.equal(await canViewPost(env, await post(env, 4), staff), true);
  assert.equal(await canViewPost(env, await post(env, 5), null), false);
  assert.equal(await canViewPost(env, await post(env, 5), staff), true);
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 1");
  assert.equal(await canViewPost(env, await post(env, 3), member), false, "hidden root hides the deep reply");
  assert.equal(await canViewPost(env, await post(env, 3), staff), true);
  assert.equal(await canViewPost(env, null, staff), false);
});

test("an expired or revoked ban brings content back with no write", async () => {
  const { env, run } = forum();
  run("UPDATE bans SET expires_at = ? WHERE user_id = 3", NOW - 10);
  assert.equal(await canViewPost(env, await post(env, 5), null), true);
});

test("blocks hide content both ways, except from staff", async () => {
  const { env, run } = forum();
  run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (1, 2, ?)", NOW);
  assert.equal(await canViewPost(env, await post(env, 1), member), false);
  assert.equal(await canViewPost(env, await post(env, 2), { id: 1, role: "member" }), false, "other direction");
  assert.equal(await canViewPost(env, await post(env, 1), null), true, "guests aren't blocked");
  assert.deepEqual(await blockedIdList(env, 2), [1]);
  assert.equal(viewerBlockFilterSql(staff, "p.author_id"), "");
  assert.equal(viewerBlockFilterSql(null, "p.author_id"), "");
});

test("canViewPosts agrees with canViewPost row by row in a few queries", async () => {
  const { env, run } = forum();
  run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (2, 1, ?)", NOW);
  const list = [await post(env, 1), await post(env, 2), await post(env, 3), await post(env, 4), await post(env, 5), null];
  for (const viewer of [null, member, staff]) {
    const one = await Promise.all(list.map((row) => canViewPost(env, row, viewer)));
    assert.deepEqual(await canViewPosts(env, list, viewer), one, JSON.stringify(viewer));
  }
});

test("postById shapes a post with the viewer's reaction and author chips", async () => {
  const { env, run } = forum();
  run("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (1, 2, 'like', ?)", NOW);
  run("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (1, 3, 'like', ?)", NOW);
  const shaped = publicPost(await postById(env, 1, 2), 0);
  assert.equal(shaped.likeCount, 1, "the banned member's like doesn't count");
  assert.equal(shaped.viewerReaction, "like");
  assert.equal(shaped.author.username, "ann");
  assert.equal(shaped.author.isNew, false);
  assert.equal(shaped.publicLevel, 0);
  assert.equal(shaped.locked, false);
  assert.equal(publicPost(await postById(env, 1, null)).viewerReaction, null);
  assert.equal(await postById(env, 99, 2), null);
  assert.equal(publicUser(await userById(env, 1)).username, "ann");
});

test("a hidden profile shows only to staff and the member, while staff allow it", async () => {
  const { env, run } = forum();
  run("INSERT INTO site_settings (key, value, updated_at) VALUES ('hide_profile.1', '1', 0)");
  assert.equal(await profileHiddenFrom(env, member, 1), false, "the setting is off");
  run("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.allow_users_to_hide_profile', 'true', 0)");
  assert.equal(await profileHiddenFrom(env, member, 1), true);
  assert.equal(await profileHiddenFrom(env, staff, 1), false);
  assert.equal(await profileHiddenFrom(env, { id: 1, role: "member" }, 1), false);
});

test("v2-only features: everyone before the deadline, then v2 only; guests never", async () => {
  const { env, run } = forum();
  const session = { user: { id: 1 } };
  await requireAccountsV2(env, session, ACCOUNTS_V2_DEADLINE - 1);
  await assert.rejects(requireAccountsV2(env, session, ACCOUNTS_V2_DEADLINE), (error) =>
    error instanceof HttpError && error.status === 403 && error.code === "accounts_v2_required");
  run("UPDATE users SET account_version = 2 WHERE id = 1");
  await requireAccountsV2(env, session, ACCOUNTS_V2_DEADLINE);
  await assert.rejects(requireAccountsV2(env, null, 0), (error) => error.status === 401);
});
