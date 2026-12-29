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

// canViewPost's database work must not depend on WHY a post can't be seen:
// a missing id, a hidden post, a banned author, a hidden or banned ancestor
// and a block pair all cost the same number of queries, so response time
// can't tell them apart (each D1 query is a network round trip). The same
// holds through the routes that read a post by id.
import assert from "node:assert/strict";
import test from "node:test";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { canViewPost } from "../api/core/visibility.ts";

function countQueries(env: TestEnv): { readonly count: () => number; readonly reset: () => void } {
  let seen = 0;
  const db = env.FORUM_DB;
  const prepare = db.prepare.bind(db);
  db.prepare = (sql: string) => {
    seen += 1;
    return prepare(sql);
  };
  return { count: () => seen, reset: () => { seen = 0; } };
}

async function world() {
  const env = makeEnv();
  const db = env.__sqlite;
  const alice = await seedUser(db, { username: "alice" });
  const bob = await seedUser(db, { username: "bob" });
  const banned = await seedUser(db, { username: "banned" });
  const blocker = await seedUser(db, { username: "blocker" });
  const admin = await seedUser(db, { username: "admin", role: "moderator" });
  seedBan(db, banned);
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(blocker, bob, now());
  const root = seedPost(db, { authorId: alice, body: "root" });
  const hiddenRoot = seedPost(db, { authorId: alice, body: "hidden root", visibility: "hidden" });
  const bannedRoot = seedPost(db, { authorId: banned, body: "banned root" });
  const blockerRoot = seedPost(db, { authorId: blocker, body: "blocker root" });
  const hiddenReply = seedPost(db, { authorId: alice, body: "hidden reply", parentId: root, visibility: "hidden" });
  const level1 = seedPost(db, { authorId: alice, body: "level 1", parentId: root });
  const ids = {
    missing: 999999,
    hiddenRoot,
    bannedRoot,
    hiddenReply,
    underHidden: seedPost(db, { authorId: alice, body: "under hidden", parentId: hiddenRoot }),
    underBanned: seedPost(db, { authorId: alice, body: "under banned", parentId: bannedRoot }),
    deepUnderHidden: seedPost(db, { authorId: alice, body: "level 2 under hidden reply", parentId: hiddenReply }),
    bannedReply: seedPost(db, { authorId: banned, body: "banned reply", parentId: root }),
    underBlocker: seedPost(db, { authorId: alice, body: "reply on blocker root", parentId: blockerRoot }),
    blockerRoot,
    visibleRoot: root,
    visibleDeep: seedPost(db, { authorId: alice, body: "level 2", parentId: level1 }),
  };
  return { env, db, ids, users: { alice, bob, admin }, sessions: { bob: forgeSession(db, bob), admin: forgeSession(db, admin) } };
}

test("canViewPost runs the same number of queries whatever the reason", async () => {
  const { env, db, ids, users } = await world();
  const spy = countQueries(env);
  const viewers = [null, { id: users.bob, role: "member" }, { id: users.admin, role: "admin" }];
  for (const viewer of viewers) {
    const counts = new Map<string, number>();
    for (const [name, id] of Object.entries(ids)) {
      const row = db.prepare("SELECT id, author_id, visibility, parent_id FROM posts WHERE id = ?").get(id);
      spy.reset();
      await canViewPost(env, row, viewer);
      counts.set(name, spy.count());
    }
    const distinct = new Set(counts.values());
    assert.equal(distinct.size, 1, `viewer ${JSON.stringify(viewer)}: ${JSON.stringify(Object.fromEntries(counts))}`);
    assert.ok([...distinct].every((count) => count <= 2), "and few of them");
  }
});

test("the truth table is unchanged", async () => {
  const { env, db, ids, users } = await world();
  const row = (id: number) => db.prepare("SELECT id, author_id, visibility, parent_id FROM posts WHERE id = ?").get(id) as never;
  const bob = { id: users.bob, role: "member" };
  const admin = { id: users.admin, role: "admin" };
  for (const name of ["missing", "hiddenRoot", "bannedRoot", "hiddenReply", "underHidden", "underBanned", "deepUnderHidden", "bannedReply"] as const) {
    assert.equal(await canViewPost(env, row(ids[name]), null), false, name + " guest");
    assert.equal(await canViewPost(env, row(ids[name]), bob), false, name + " member");
  }
  for (const name of ["hiddenRoot", "bannedRoot", "hiddenReply", "underHidden", "underBanned", "deepUnderHidden", "bannedReply", "blockerRoot"] as const) {
    assert.equal(await canViewPost(env, row(ids[name]), admin), true, name + " staff");
  }
  assert.equal(await canViewPost(env, row(ids.missing), admin), false, "missing staff");
  assert.equal(await canViewPost(env, row(ids.blockerRoot), null), true, "block pairs don't touch guests");
  assert.equal(await canViewPost(env, row(ids.blockerRoot), bob), false, "blockee can't read the blocker");
  assert.equal(await canViewPost(env, row(ids.underBlocker), bob), false, "nor replies under the blocker's root");
  assert.equal(await canViewPost(env, row(ids.visibleRoot), bob), true);
  assert.equal(await canViewPost(env, row(ids.visibleDeep), bob), true);
  assert.equal(await canViewPost(env, row(ids.visibleDeep), null), true);
  // A reply whose parent row is gone is not viewable, even for staff.
  assert.equal(await canViewPost(env, { visibility: "public", author_id: users.alice, parent_id: 424242 }, admin), false);
});

test("routes that read a post by id spend the same queries on every not-found", async (t) => {
  const { env, ids, sessions } = await world();
  // The maintenance switches are re-read every few seconds whatever id is asked
  // for: stop the clock so no timed cache lapses in the middle of a count.
  const at = Date.now();
  t.mock.method(Date, "now", () => at);
  const spy = countQueries(env);
  const blockNames = new Set(["blockerRoot", "underBlocker"]);
  const notViewable = Object.entries(ids).filter(([name]) => !name.startsWith("visible"));
  const routes: [string, string, typeof sessions.bob | null][] = [
    ["GET", "/api/posts/:id", null],
    ["GET", "/api/posts/:id", sessions.bob],
    ["GET", "/api/posts/:id/tags", null],
    ["PUT", "/api/posts/:id/bookmark", sessions.bob],
    ["POST", "/api/posts/:id/reports", sessions.bob],
  ];
  for (const [method, template, session] of routes) {
    const counts = new Map<string, number>();
    const bodies = new Set<string>();
    // The first request warms per-isolate state (settings, modules).
    await call(env, template.replace(":id", String(ids.visibleRoot)), { method, session, ...(method === "POST" ? { body: { reason: "spam" } } : {}) });
    for (const [name, id] of notViewable) {
      if (blockNames.has(name) && !session) continue;
      const path = template.replace(":id", String(id));
      spy.reset();
      const response = await call(env, path, { method, session, ...(method === "POST" ? { body: { reason: "spam" } } : {}) });
      counts.set(name, spy.count());
      bodies.add(response.status + " " + await response.text());
    }
    assert.equal(bodies.size, 1, `${method} ${template}: one answer for all, got ${[...bodies].join(" | ")}`);
    assert.equal(new Set(counts.values()).size, 1, `${method} ${template} ${session ? "member" : "guest"}: ${JSON.stringify(Object.fromEntries(counts))}`);
  }
});
