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

// Free-plan cost work (2026-12-26): reply counts now come from the
// thread_reply_tally / thread_reply_totals tables (migration 0151) that
// triggers keep up to date, instead of recounting every reply per page.
// This test hammers the triggers with random writes (new replies, deletes,
// hide/unhide, moves, author changes, bans, blocks) and checks after every
// step that:
//   1. the tally equals a fresh rebuild from posts (the triggers never drift);
//   2. tallyReplyCounts gives exactly what the old one-query count
//      (replyCountsSql, kept as the reference) gives, for a guest, two
//      members on each side of a block, a member with no blocks, an admin
//      and the owner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { SQLInputValue } from "node:sqlite";
import { makeEnv } from "./helpers/d1.ts";
import { now, seedPost, seedUser } from "./helpers/seed.ts";
import { replyCountsBinds, replyCountsSql, tallyReplyCounts } from "../api/posts-feed.ts";
import { viewerBlockFilterSql } from "../api/core/blocks.ts";
import { startLocalD1 } from "../scripts/cost/workerd-d1.ts";

type Viewer = { id: number; role: string } | null;
type Row = Record<string, unknown>;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const REBUILD_SQL =
  "SELECT root_id, lvl, a_id, b_id, SUM(n) AS n FROM (" +
  "SELECT r.parent_id AS root_id, 1 AS lvl, r.author_id AS a_id, r.author_id AS b_id, 1 AS n " +
  "FROM posts r JOIN posts p ON p.id = r.parent_id WHERE p.parent_id IS NULL AND r.visibility = 'public' " +
  "UNION ALL SELECT l1.parent_id, 2, l1.author_id, r.author_id, 1 FROM posts r " +
  "JOIN posts l1 ON l1.id = r.parent_id JOIN posts p ON p.id = l1.parent_id " +
  "WHERE p.parent_id IS NULL AND r.visibility = 'public' AND l1.visibility = 'public'" +
  ") GROUP BY root_id, lvl, a_id, b_id ORDER BY root_id, lvl, a_id, b_id";

test("reply tally triggers and tallyReplyCounts match the old count under random writes", async () => {
  const env = makeEnv();
  const db = env.__sqlite;
  const random = rng(20261226);
  const pickOf = <T>(list: readonly T[]): T => {
    const item = list[Math.floor(random() * list.length)];
    if (item === undefined) throw new Error("empty list");
    return item;
  };
  const users: number[] = [];
  for (let i = 0; i < 8; i += 1) users.push(await seedUser(db, { username: "tally" + i, role: i === 6 ? "moderator" : i === 7 ? "admin" : "member" }));
  const roots: number[] = [];
  for (let i = 0; i < 6; i += 1) roots.push(seedPost(db, { authorId: pickOf(users), body: "root " + i }));
  const viewers: Viewer[] = [
    null,
    { id: users[0] ?? 0, role: "member" },
    { id: users[1] ?? 0, role: "member" },
    { id: users[2] ?? 0, role: "member" },
    { id: users[6] ?? 0, role: "moderator" },
    { id: users[7] ?? 0, role: "admin" },
  ];
  const posts = () => db.prepare("SELECT id, parent_id FROM posts").all() as Row[];
  const levelOf = (id: number): number => {
    const row = db.prepare("SELECT parent_id FROM posts WHERE id = ?").get(id) as Row | undefined;
    if (!row || row.parent_id === null) return 0;
    return 1 + levelOf(Number(row.parent_id));
  };
  const replyTargets = () => posts().map((row) => Number(row.id)).filter((id) => levelOf(id) < 2);

  const steps: Array<() => void> = [
    () => { const parent = pickOf(replyTargets()); seedPost(db, { authorId: pickOf(users), body: "r", parentId: parent, visibility: random() < 0.15 ? "hidden" : "public" }); },
    () => { const parent = pickOf(replyTargets()); seedPost(db, { authorId: pickOf(users), body: "r", parentId: parent }); },
    () => {
      const replies = posts().filter((row) => row.parent_id !== null);
      if (replies.length) db.prepare("DELETE FROM posts WHERE id = ?").run(Number(pickOf(replies).id));
    },
    () => {
      const all = posts();
      const row = pickOf(all);
      db.prepare("UPDATE posts SET visibility = CASE visibility WHEN 'public' THEN 'hidden' ELSE 'public' END WHERE id = ?").run(Number(row.id));
    },
    () => {
      // Move a leaf reply (no children) under another root or level-1 reply.
      const leaves = posts().filter((row) => row.parent_id !== null &&
        !(db.prepare("SELECT 1 FROM posts WHERE parent_id = ?").get(Number(row.id))));
      if (!leaves.length) return;
      const leaf = Number(pickOf(leaves).id);
      const targets = replyTargets().filter((id) => id !== leaf);
      db.prepare("UPDATE posts SET parent_id = ? WHERE id = ?").run(pickOf(targets), leaf);
    },
    () => { db.prepare("UPDATE posts SET author_id = ? WHERE id = ?").run(pickOf(users), Number(pickOf(posts()).id)); },
    () => {
      const user = pickOf(users.slice(0, 6));
      const active = db.prepare("SELECT id FROM bans WHERE user_id = ? AND revoked_at IS NULL").get(user) as Row | undefined;
      if (active) db.prepare("UPDATE bans SET revoked_at = ? WHERE id = ?").run(now(), Number(active.id));
      else db.prepare("INSERT INTO bans (user_id, reason, created_at, expires_at) VALUES (?, 'test', ?, ?)")
        .run(user, now(), random() < 0.3 ? now() - 10 : null);
    },
    () => {
      const a = pickOf(users.slice(0, 6));
      const b = pickOf(users.slice(0, 6));
      if (a === b) return;
      const had = db.prepare("SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?").get(a, b);
      if (had) db.prepare("DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?").run(a, b);
      else db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(a, b, now());
    },
  ];

  for (let i = 0; i < 40; i += 1) seedPost(db, { authorId: pickOf(users), body: "seed", parentId: pickOf(replyTargets()) });

  for (let step = 0; step < 400; step += 1) {
    pickOf(steps)();
    const tally = db.prepare("SELECT root_id, lvl, a_id, b_id, n FROM thread_reply_tally ORDER BY root_id, lvl, a_id, b_id").all();
    assert.deepEqual(tally, db.prepare(REBUILD_SQL).all(), "tally drifted after step " + step);
    const totals = db.prepare("SELECT root_id, lvl, n FROM thread_reply_totals ORDER BY root_id, lvl").all();
    const expectedTotals = db.prepare("SELECT root_id, lvl, SUM(n) AS n FROM thread_reply_tally GROUP BY root_id, lvl HAVING SUM(n) > 0 ORDER BY root_id, lvl").all();
    assert.deepEqual(totals, expectedTotals, "totals drifted after step " + step);
    if (step % 5 !== 0) continue;
    const ids = (db.prepare("SELECT id FROM posts WHERE parent_id IS NULL").all() as Row[]).map((row) => Number(row.id));
    const rootAuthors = new Map((db.prepare("SELECT id, author_id FROM posts WHERE parent_id IS NULL").all() as Row[])
      .map((row) => [Number(row.id), Number(row.author_id)]));
    for (const viewer of viewers) {
      const blockBinds = viewerBlockFilterSql(viewer, "r.author_id") ? [Number(viewer?.id), Number(viewer?.id)] : [];
      const oldRows = db.prepare(replyCountsSql(ids, false, viewer))
        .all(...(replyCountsBinds(ids, false, blockBinds) as SQLInputValue[])) as Row[];
      const expected = new Map(oldRows.map((row) => [Number(row.thread_root), Number(row.reply_count)]));
      const actual = await tallyReplyCounts(env.FORUM_DB, viewer, ids, rootAuthors);
      for (const id of ids) {
        assert.equal(actual.get(id) ?? 0, expected.get(id) ?? 0,
          "root " + id + " for viewer " + JSON.stringify(viewer) + " after step " + step);
      }
    }
  }
});

// Counted by D1 itself, because the test fake has no row meter. The limit is
// far under one pass over any of the tables filled here.
test("hiding or deleting a post reads its own thread, not every thread, bell and bookmark", async () => {
  const THREADS = 300;
  const LIMIT = 200;
  const env = makeEnv();
  const db = env.__sqlite;
  const [ann, bob, cat] = [await seedUser(db, { username: "ann" }), await seedUser(db, { username: "bob" }), await seedUser(db, { username: "cat" })];
  const nested: number[] = [];
  const bell = db.prepare("INSERT INTO notifications (user_id, target_post_id, reply_id, created_at) VALUES (?, ?, ?, 1)");
  const bookmark = db.prepare("INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, 1)");
  for (let i = 0; i < THREADS; i += 1) {
    const root = seedPost(db, { authorId: ann, body: "root" });
    const reply = seedPost(db, { authorId: bob, body: "reply", parentId: root });
    nested.push(seedPost(db, { authorId: cat, body: "nested", parentId: reply }));
    bell.run(ann, root, reply);
    bookmark.run(cat, root);
  }
  const dir = mkdtempSync(join(tmpdir(), "tally-"));
  db.exec("VACUUM INTO '" + join(dir, "forum.sqlite") + "'");
  const local = await startLocalD1(resolve(import.meta.dirname, ".."), join(dir, "forum.sqlite"), join(dir, "d1"));
  try {
    const cost = async (sql: string, id: number | undefined) => Number((await local.db.prepare(sql).bind(id ?? 0).run()).meta.rows_read);
    const hide = await cost("UPDATE posts SET visibility = 'hidden' WHERE id = ?", nested[5]);
    const remove = await cost("DELETE FROM posts WHERE id = ?", nested[9]);
    assert.ok(hide < LIMIT, "a hide read " + hide + " rows");
    assert.ok(remove < LIMIT, "a delete read " + remove + " rows");
    const { results } = await local.db.prepare(REBUILD_SQL).all();
    assert.deepEqual((await local.db.prepare("SELECT root_id, lvl, a_id, b_id, n FROM thread_reply_tally ORDER BY root_id, lvl, a_id, b_id").all()).results, results);
  } finally {
    await local.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});
