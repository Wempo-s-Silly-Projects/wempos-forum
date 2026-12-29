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

// 12-17 prod outage: the reply count / replies SQL joined the reply to its
// parent and filtered `rc.parent_id = p.id OR rl.parent_id = p.id`. An OR
// across two joined tables can't use idx_posts_parent_replies, so every root
// in a feed scanned the whole posts table (~57k D1 rows per markdown/RSS
// request) and a crawler burst used up the free 5M rows/day. These tests pin
// index-driven plans and the old visibility semantics.
import test from "node:test";
import assert from "node:assert/strict";
import { loadSchema } from "./helpers/d1.ts";
import { setGlobal } from "./helpers/globals.ts";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { feedSql, publicReplyCountSql, PUBLIC_REPLIES_SQL, PUBLIC_REPLY_COUNT_SQL } from "../api/discovery.ts";
import { banFilterSql } from "../api/posts-feed.ts";
import { mcpRepliesSql } from "../api/mcp.ts";

// The pre-fix SQL, kept here only as the oracle for what the counts mean.
const OLD_COUNT_SQL = "(SELECT COUNT(*) FROM posts rc LEFT JOIN posts rl ON rl.id = rc.parent_id " +
  "WHERE (rc.parent_id = p.id OR (rl.parent_id = p.id AND rl.visibility = 'public' AND " + banFilterSql("rl") + ")) " +
  "AND rc.visibility = 'public' AND " + banFilterSql("rc") + ")";
const OLD_REPLIES_SQL = "SELECT r.id FROM posts r LEFT JOIN posts l1 ON l1.id = r.parent_id " +
  "WHERE (r.parent_id = ? OR (l1.parent_id = ? AND l1.visibility = 'public' AND " + banFilterSql("l1") + ")) " +
  "AND r.visibility = 'public' AND " + banFilterSql("r") + " ORDER BY r.created_at ASC, r.id ASC";

async function world() {
  const { sqlite } = loadSchema();
  const alice = await seedUser(sqlite, { username: "alice" });
  const bob = await seedUser(sqlite, { username: "bob" });
  const banned = await seedUser(sqlite, { username: "zzbanned" });
  seedBan(sqlite, banned);
  const roots = [];
  for (let i = 0; i < 12; i += 1) {
    const root = seedPost(sqlite, { authorId: alice, body: "root " + i });
    roots.push(root);
    for (let j = 0; j < i % 4; j += 1) {
      const reply = seedPost(sqlite, { authorId: bob, body: "r", parentId: root });
      seedPost(sqlite, { authorId: alice, body: "g", parentId: reply });
      if (j === 1) seedPost(sqlite, { authorId: bob, body: "hidden g", parentId: reply, visibility: "hidden" });
    }
    if (i % 3 === 0) {
      const hiddenMid = seedPost(sqlite, { authorId: bob, body: "hidden mid", parentId: root, visibility: "hidden" });
      seedPost(sqlite, { authorId: alice, body: "under hidden mid", parentId: hiddenMid });
      const bannedMid = seedPost(sqlite, { authorId: banned, body: "banned mid", parentId: root });
      seedPost(sqlite, { authorId: alice, body: "under banned mid", parentId: bannedMid });
    }
  }
  return { sqlite, roots };
}

function fullPostScans(sqlite: DatabaseSync, sql: string, binds: SQLInputValue[]) {
  const plan = sqlite.prepare("EXPLAIN QUERY PLAN " + sql).all(...binds);
  // "SCAN p USING INDEX ..." walks an index; a bare "SCAN <alias>" over posts
  // is the full-table read this fix removes.
  return plan.map((row) => String(row.detail)).filter((detail) => /^SCAN (rc|rl|r|l1|c|m)\b(?! USING)/.test(detail));
}

test("feed reply count no longer scans posts per root", async () => {
  const { sqlite } = await world();
  assert.deepEqual(fullPostScans(sqlite, feedSql(false), [30]), []);
  assert.deepEqual(fullPostScans(sqlite, feedSql(true), ["general", 30]), []);
});

test("markdown replies list no longer scans posts", async () => {
  const { sqlite, roots } = await world();
  assert.deepEqual(fullPostScans(sqlite, PUBLIC_REPLIES_SQL, [Number(roots[3]), Number(roots[3])]), []);
});

test("MCP replies list no longer scans posts", async () => {
  const { sqlite, roots } = await world();
  assert.deepEqual(fullPostScans(sqlite, mcpRepliesSql("", ""), [Number(roots[3]), Number(roots[3]), 200]), []);
});

test("split reply count matches the old OR count for every root", async () => {
  const { sqlite, roots } = await world();
  for (const id of roots) {
    const oldCount = sqlite.prepare("SELECT " + OLD_COUNT_SQL + " AS n FROM posts p WHERE p.id = ?").get(id)?.n;
    const newCount = sqlite.prepare("SELECT " + PUBLIC_REPLY_COUNT_SQL + " AS n FROM posts p WHERE p.id = ?").get(id)?.n;
    assert.equal(newCount, oldCount, "root " + id);
  }
});

test("split replies list matches the old OR list, same order", async () => {
  const { sqlite, roots } = await world();
  for (const id of roots) {
    const oldIds = sqlite.prepare(OLD_REPLIES_SQL).all(id, id).map((row) => row.id);
    const newIds = sqlite.prepare(PUBLIC_REPLIES_SQL).all(id, id).map((row) => row.id);
    assert.deepEqual(newIds, oldIds, "root " + id);
  }
});

test("extraWhere appears once per half, so its binds repeat", () => {
  const sql = publicReplyCountSql(" AND rc.author_id <> ? AND rl.author_id <> ?");
  assert.equal((sql.match(/\?/g) || []).length, 4);
});

test("anonymous markdown/feed/sitemap documents are edge-cached between requests", async () => {
  const { makeEnv } = await import("./helpers/d1.ts");
  const { handleDiscovery } = await import("../api/discovery.ts");
  const { handleFeeds } = await import("../api/feeds.ts");
  const store = new Map<string, Response>();
  const previous: unknown = Reflect.get(globalThis, "caches");
  setGlobal("caches", { default: {
    async match(request: Request) { const hit = store.get(request.url); return hit ? hit.clone() : undefined; },
    async put(request: Request, response: Response) { store.set(request.url, response.clone()); },
  } });
  try {
    const env = makeEnv();
    const alice = await seedUser(env.__sqlite, { username: "alice" });
    seedPost(env.__sqlite, { authorId: alice, body: "EDGEFIRST" });
    let prepares = 0;
    const realPrepare = env.FORUM_DB.prepare.bind(env.FORUM_DB);
    env.FORUM_DB.prepare = (sql) => { prepares += 1; return realPrepare(sql); };
    const md = () => new Request("https://forum.test/", { headers: { Accept: "text/markdown" } });
    const firstResponse = await handleDiscovery(md(), env, "/");
    assert.ok(firstResponse);
    const first = await firstResponse.text();
    const afterFirst = prepares;
    seedPost(env.__sqlite, { authorId: alice, body: "EDGESECOND" });
    const secondResponse = await handleDiscovery(md(), env, "/");
    assert.ok(secondResponse);
    const second = await secondResponse.text();
    assert.ok(first.includes("EDGEFIRST"));
    assert.equal(second, first, "served from the edge copy, not rebuilt");
    assert.ok(prepares - afterFirst <= 2, "no feed query on the cached hit (branding + cache generation reads only)");
    await handleFeeds(new Request("https://forum.test/feed.xml"), env, "/feed.xml");
    await handleDiscovery(new Request("https://forum.test/sitemap.xml"), env, "/sitemap.xml");
    assert.ok([...store.keys()].some((k) => /\/__edge-text(\/g\d+)?\/feed\.xml$/.test(k)));
    assert.ok([...store.keys()].some((k) => /\/__edge-text(\/g\d+)?\/sitemap\.xml$/.test(k)));
  } finally {
    setGlobal("caches", previous);
  }
});
