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

// canViewPosts (the batch gate deep reply search uses) must answer exactly
// what canViewPost answers, row by row, for every kind of viewer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { now, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { canViewPost, canViewPosts } from "../api/core/visibility.ts";

test("canViewPosts matches canViewPost for every row and viewer", async () => {
  const env = makeEnv();
  const db = env.__sqlite;
  const alice = await seedUser(db, { username: "alice" });
  const bob = await seedUser(db, { username: "bob" });
  const banned = await seedUser(db, { username: "banned" });
  const expired = await seedUser(db, { username: "expired" });
  const blocker = await seedUser(db, { username: "blocker" });
  const admin = await seedUser(db, { username: "admin", role: "admin" });
  seedBan(db, banned);
  seedBan(db, expired, -60);
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(blocker, alice, now());

  const root = seedPost(db, { authorId: alice, body: "root" });
  const hiddenRoot = seedPost(db, { authorId: alice, body: "hidden root", visibility: "hidden" });
  const bannedRoot = seedPost(db, { authorId: banned, body: "banned root" });
  const ids = [
    root,
    hiddenRoot,
    bannedRoot,
    seedPost(db, { authorId: bob, body: "r1", parentId: root }),
    seedPost(db, { authorId: bob, body: "r1 under hidden", parentId: hiddenRoot }),
    seedPost(db, { authorId: bob, body: "r1 under banned", parentId: bannedRoot }),
    seedPost(db, { authorId: banned, body: "banned reply", parentId: root }),
    seedPost(db, { authorId: expired, body: "expired-ban reply", parentId: root }),
    seedPost(db, { authorId: bob, body: "hidden reply", parentId: root, visibility: "hidden" }),
  ];
  const level1 = seedPost(db, { authorId: bob, body: "level 1", parentId: root });
  ids.push(seedPost(db, { authorId: bob, body: "level 2", parentId: level1 }));
  const level1Hidden = seedPost(db, { authorId: bob, body: "level 1 hidden parent", parentId: hiddenRoot });
  ids.push(seedPost(db, { authorId: bob, body: "level 2 under hidden root", parentId: level1Hidden }));
  const level1Banned = seedPost(db, { authorId: banned, body: "level 1 by banned", parentId: root });
  ids.push(seedPost(db, { authorId: bob, body: "level 2 under banned parent", parentId: level1Banned }));

  const rows = ids.map((id) => db.prepare("SELECT id, author_id, visibility, parent_id FROM posts WHERE id = ?").get(id));
  rows.push(undefined);
  const viewers = [
    null,
    { id: bob, role: "member" },
    { id: blocker, role: "member" },
    { id: alice, role: "member" },
    { id: admin, role: "admin" },
    { id: alice, role: "owner" },
  ];
  for (const viewer of viewers) {
    const expected = [];
    for (const row of rows) expected.push(await canViewPost(env, row, viewer));
    assert.deepEqual(await canViewPosts(env, rows, viewer), expected, "viewer " + JSON.stringify(viewer));
  }
  assert.ok((await canViewPosts(env, rows, null)).some(Boolean), "the fixture has visible rows");
  assert.ok(!(await canViewPosts(env, rows, null)).every(Boolean), "and hidden ones");
  assert.deepEqual(await canViewPosts(env, [], null), []);
});
