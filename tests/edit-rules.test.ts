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

// Edit rules (Discourse-parity A22): post_edit_time_limit, editing_grace_period
// and editing_grace_period_max_diff. Defaults change nothing. A quiet edit
// never removes a stored version and never applies once someone replied or
// reacted (the edit history stays an anti-abuse record).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { changedCharacters } from "../api/core/edit-rules.ts";
import { forgetConfigCache } from "../api/core/config-cache.ts";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "er" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}

async function setup(settings = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const author = await person(env);
  for (const [key, value] of Object.entries(settings)) {
    const response = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
    assert.equal(response.status, 200, key);
  }
  const postId = seedPost(env.__sqlite, { authorId: author.id, body: "hello world, first draft" });
  return { env, owner, author, postId };
}

const edit = (env: TestEnv, who: { session: ForgedSession }, postId: number, body: string) =>
  call(env, "/api/posts/" + postId, { method: "PATCH", session: who.session, body: { body } });
const history = (env: TestEnv, postId: number) => env.__sqlite.prepare("SELECT body FROM post_edits WHERE post_id = ?").all(postId);
const row = (env: TestEnv, postId: number) => {
  const found = env.__sqlite.prepare("SELECT body, edited_at FROM posts WHERE id = ?").get(postId);
  assert.ok(found, "post " + postId);
  return found;
};
const age = (env: TestEnv, postId: number, seconds: number) =>
  env.__sqlite.prepare("UPDATE posts SET created_at = created_at - ? WHERE id = ?").run(seconds, postId);

test("changedCharacters is a prefix/suffix bound in code points", () => {
  assert.equal(changedCharacters("hello world", "hello world"), 0);
  assert.equal(changedCharacters("hello world", "hello wurld"), 1);
  assert.equal(changedCharacters("abc", "abcdef"), 3);
  assert.equal(changedCharacters("🦊x", "🦊y"), 1);
  assert.equal(changedCharacters("", "x".repeat(50)), 50);
});

test("defaults: any age can be edited and every edit is recorded", async () => {
  const { env, author, postId } = await setup();
  age(env, postId, 365 * 86400);
  assert.equal((await edit(env, author, postId, "hello world, typo fixed")).status, 200);
  assert.equal(history(env, postId).length, 1);
  assert.ok(row(env, postId).edited_at);
});

test("post_edit_time_limit stops edits past the limit, not before", async () => {
  const { env, author, postId } = await setup({ post_edit_time_limit: 10 });
  assert.equal((await edit(env, author, postId, "still in time")).status, 200);
  age(env, postId, 11 * 60);
  const late = await edit(env, author, postId, "too late now");
  assert.equal(late.status, 403);
  assert.match((await late.json<{ error: string }>()).error, /too old/);
  assert.equal(row(env, postId).body, "still in time");
});

test("members can't change the edit settings; bad values are refused", async () => {
  const { env, owner, author } = await setup();
  for (const key of ["post_edit_time_limit", "editing_grace_period", "editing_grace_period_max_diff"]) {
    const response = await call(env, "/api/admin/settings", { method: "PUT", session: author.session, body: { key, value: 5 } });
    assert.equal(response.status, 403, key);
  }
  const bad = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: "editing_grace_period", value: 3601 } });
  assert.equal(bad.status, 400);
});

test("a small fix inside the grace window is quiet: no history row, no edited stamp", async () => {
  const { env, author, postId } = await setup({ editing_grace_period: 300 });
  const response = await edit(env, author, postId, "hello world, first draft!");
  assert.equal(response.status, 200);
  assert.equal((await response.json<{ editedAt: unknown }>()).editedAt, null);
  assert.equal(row(env, postId).body, "hello world, first draft!");
  assert.equal(row(env, postId).edited_at, null);
  assert.equal(history(env, postId).length, 0);
});

test("a quiet edit still gets read again by Lookout", async () => {
  const { env, author, postId } = await setup({ editing_grace_period: 300 });
  env.__sqlite.prepare("INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at, updated_by) VALUES ('lookout', 1, 1, NULL)").run();
  forgetConfigCache();
  assert.equal((await edit(env, author, postId, "hello world, first draft!")).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(history(env, postId).length, 0);
  assert.equal(env.__sqlite.prepare("SELECT post_id FROM lookout_queue").get()?.post_id, postId);
});

test("grace never applies after the window, past max diff, or once someone replied or reacted", async () => {
  const { env, author, postId } = await setup({ editing_grace_period: 300, editing_grace_period_max_diff: 10 });
  // Too big a change.
  assert.equal((await edit(env, author, postId, "a completely different post body now")).status, 200);
  assert.equal(history(env, postId).length, 1);

  const second = await setup({ editing_grace_period: 300 });
  age(second.env, second.postId, 301);
  assert.equal((await edit(second.env, second.author, second.postId, "hello world, first draft.")).status, 200);
  assert.equal(history(second.env, second.postId).length, 1, "outside the window");

  const third = await setup({ editing_grace_period: 300 });
  const replier = await person(third.env);
  seedPost(third.env.__sqlite, { authorId: replier.id, body: "a reply", parentId: third.postId });
  assert.equal((await edit(third.env, third.author, third.postId, "hello world, first draft.")).status, 200);
  assert.equal(history(third.env, third.postId).length, 1, "a reply ends the grace");

  const fourth = await setup({ editing_grace_period: 300 });
  const reactor = await person(fourth.env);
  fourth.env.__sqlite.prepare("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', 0)")
    .run(fourth.postId, reactor.id);
  assert.equal((await edit(fourth.env, fourth.author, fourth.postId, "hello world, first draft.")).status, 200);
  assert.equal(history(fourth.env, fourth.postId).length, 1, "a reaction ends the grace");
});

test("a quiet edit never removes earlier recorded versions", async () => {
  const { env, author, postId } = await setup({ editing_grace_period: 300, editing_grace_period_max_diff: 5 });
  assert.equal((await edit(env, author, postId, "a whole new body after the first one")).status, 200);
  assert.equal(history(env, postId).length, 1);
  // Right after a recorded edit, the window restarts from that edit.
  assert.equal((await edit(env, author, postId, "a whole new body after the first one!")).status, 200);
  const past = history(env, postId).map((edit) => edit.body);
  assert.deepEqual(past, ["hello world, first draft"]);
  const publicHistory = await (await call(env, "/api/posts/" + postId + "/edits")).json<{ edits: unknown[] }>();
  assert.equal(publicHistory.edits.length, 1);
});

test("only the author edits, quiet or not", async () => {
  const { env, postId } = await setup({ editing_grace_period: 300 });
  const stranger = await person(env);
  assert.equal((await edit(env, stranger, postId, "hijack")).status, 403);
  assert.equal(row(env, postId).body, "hello world, first draft");
});
