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

// A hidden reply must leave no trace on its thread: whichever path hides it
// (bulk hide, a report's hide, a case removal, auto-hide after flags), the
// root's last_activity_at falls back to its newest remaining public reply,
// or to the root's own creation time. Bans don't recompute (documented
// exception), and a hide never moves a thread's activity forward.
import assert from "node:assert/strict";
import test from "node:test";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedPost, seedUser } from "./helpers/seed.ts";
import { recomputeRootActivity } from "../api/core/thread-activity.ts";

type Db = TestEnv["__sqlite"];
const T0 = now() - 10_000;

function postAt(db: Db, at: number, authorId: number, parentId: number | null, body: string): number {
  const id = seedPost(db, { authorId, body, parentId });
  db.prepare("UPDATE posts SET created_at = ?, last_activity_at = ? WHERE id = ?").run(at, at, id);
  return id;
}

async function thread() {
  const env = makeEnv({ CAPTCHA: "off" });
  const db = env.__sqlite;
  const alice = await seedUser(db, { username: "alice" });
  const bob = await seedUser(db, { username: "bob" });
  const admin = await seedUser(db, { username: "admin", role: "moderator" });
  const owner = await seedUser(db, { username: "owner", role: "admin" });
  const root = postAt(db, T0, alice, null, "root");
  const older = postAt(db, T0 + 100, bob, root, "older reply");
  const newest = postAt(db, T0 + 200, bob, root, "newest reply");
  db.prepare("UPDATE posts SET last_activity_at = ? WHERE id = ?").run(T0 + 200, root);
  const ownerSession = forgeSession(db, owner);
  const on = await call(env, "/api/admin/settings", { method: "PUT", session: ownerSession, body: { key: "bulk-actions", value: true } });
  assert.equal(on.status, 200);
  return { env, db, root, older, newest, bob, alice, admin: forgeSession(db, admin), owner: ownerSession };
}

const activity = (db: Db, id: number): number => Number(db.prepare("SELECT last_activity_at FROM posts WHERE id = ?").get(id)?.last_activity_at);

test("bulk hide of the newest reply rolls the root back to the next public reply", async () => {
  const { env, db, root, newest, admin } = await thread();
  const response = await call(env, "/api/admin/bulk-hide", { method: "POST", session: admin, body: { ids: [newest] } });
  assert.equal(response.status, 200);
  assert.equal(activity(db, root), T0 + 100);
});

test("hiding every reply falls back to the root's creation time", async () => {
  const { env, db, root, older, newest, admin } = await thread();
  assert.equal((await call(env, "/api/admin/bulk-hide", { method: "POST", session: admin, body: { ids: [older, newest] } })).status, 200);
  assert.equal(activity(db, root), T0);
});

test("a report's hide_post recomputes", async () => {
  const { env, db, root, newest, alice, admin } = await thread();
  const reportId = Number(db.prepare(
    "INSERT INTO reports (post_id, reporter_id, reason, status, created_at) VALUES (?, ?, 'spam', 'open', ?)",
  ).run(newest, alice, now()).lastInsertRowid);
  const response = await call(env, `/api/admin/reports/${reportId}/resolve`, { method: "POST", session: admin, body: { action: "hide_post" } });
  assert.equal(response.status, 200);
  assert.equal(activity(db, root), T0 + 100);
});

test("a case removal recomputes", async () => {
  const { env, db, root, newest, bob, admin } = await thread();
  const response = await call(env, "/api/admin/cases", {
    method: "POST", session: admin,
    body: { userId: bob, outcome: "removal", infractions: [{ reason: "spam", severity: "light", contentKind: "reply", contentId: newest }] },
  });
  assert.ok(response.status === 200 || response.status === 201, String(response.status));
  assert.equal(db.prepare("SELECT visibility FROM posts WHERE id = ?").get(newest)?.visibility, "hidden");
  assert.equal(activity(db, root), T0 + 100);
});

test("auto-hide after flags recomputes", async () => {
  const { env, db, root, newest, owner } = await thread();
  assert.equal((await call(env, "/api/admin/settings", { method: "PUT", session: owner, body: { key: "hide-post-sensitivity", value: true } })).status, 200);
  for (let i = 0; i < 3; i += 1) {
    const flagger = await seedUser(db, { username: "flagger" + i });
    db.prepare("UPDATE users SET created_at = created_at - ? WHERE id = ?").run(2 * 86400, flagger);
    const response = await call(env, `/api/posts/${newest}/reports`, { method: "POST", session: forgeSession(db, flagger), body: { reason: "spammy" } });
    assert.equal(response.status, 201);
  }
  assert.equal(db.prepare("SELECT visibility FROM posts WHERE id = ?").get(newest)?.visibility, "hidden");
  assert.equal(activity(db, root), T0 + 100);
});

test("the shared helper: level-2 replies count only under a public parent, never moves activity forward", async () => {
  const { db, env, root, older, newest, bob } = await thread();
  const deep = postAt(db, T0 + 300, bob, older, "level 2 reply");
  db.prepare("UPDATE posts SET last_activity_at = ? WHERE id = ?").run(T0 + 300, root);
  db.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(newest);
  await recomputeRootActivity(env.FORUM_DB, [newest]).run();
  assert.equal(activity(db, root), T0 + 300, "the public level-2 reply still counts");
  db.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(older);
  await recomputeRootActivity(env.FORUM_DB, [older, deep]).run();
  assert.equal(activity(db, root), T0, "a level-2 reply under a hidden parent doesn't count");
  db.prepare("UPDATE posts SET visibility = 'public' WHERE id IN (?, ?)").run(older, newest);
  await recomputeRootActivity(env.FORUM_DB, [older]).run();
  assert.equal(activity(db, root), T0, "a recompute never moves the clock forward");
  await recomputeRootActivity(env.FORUM_DB, [root, 999999]).run();
  assert.equal(activity(db, root), T0, "roots and unknown ids are no-ops");
});

test("hide-recent (mod tools) recomputes", async () => {
  const { env, db, root, admin, bob } = await thread();
  const response = await call(env, `/api/admin/users/${bob}/hide-recent`, { method: "POST", session: admin, body: { count: 1 } });
  assert.equal(response.status, 200);
  assert.equal(activity(db, root), T0 + 100);
});

test("a TAKE IT DOWN removal recomputes", async () => {
  const { env, db, root, newest, owner } = await thread();
  const filed = await call(env, "/api/take-it-down", {
    method: "POST", session: forgeSession(db, null),
    body: { locations: "https://wempos-forum.com/posts/1", actingFor: "self", goodFaith: true, details: "", signature: "Sam Example", contact: "sam@example.com" },
  });
  const { id } = await filed.json<{ id: number }>();
  const response = await call(env, `/api/admin/take-it-down/${id}/remove`, { method: "POST", session: owner, body: { postIds: [newest] } });
  assert.equal(response.status, 200);
  assert.equal(db.prepare("SELECT visibility FROM posts WHERE id = ?").get(newest)?.visibility, "hidden");
  assert.equal(activity(db, root), T0 + 100);
});
