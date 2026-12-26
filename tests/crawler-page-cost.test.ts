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

// Crawler-page cost budget (cost work, 2026-12). The pages crawlers and
// agents hit (RSS, board RSS, markdown home/board, sitemap) once read
// ~2,300-5,200 D1 rows each on a 1,500-thread forum: the feed SQL computed
// both correlated reply counts for EVERY public root and then sorted them,
// and the sitemap re-read every root for a per-board GROUP BY.
//
// node:sqlite has no rows_read counter (tests/helpers/d1.ts reports result
// length), so the budget is held with an honest proxy instead:
//   1. EXPLAIN QUERY PLAN: the feed's id picker walks idx_posts_activity in
//      order with no sort (so LIMIT stops it early), and the reply counts
//      run only for rows fetched by primary key;
//   2. statement budget: each page runs at most ONE statement over posts,
//      and none of them is a bare full-table SCAN of posts;
//   3. oracles: the two-phase feed returns exactly what the old one-phase
//      SQL returned (same rows, same order), and the sitemap's JS board
//      dates equal the old GROUP BY.
// Harness numbers (scripts/cost/measure.ts, made-up forum, rows read per
// request, every viewer): md-home 5,243 -> 1,055; /feed.xml 4,984 -> 734;
// /sitemap.xml 4,486 -> 1,535; /c/general/feed.xml 3,757 -> 730;
// /c/help/feed.xml 2,318 -> 893; md /c/general 4,061 -> 1,088;
// md /c/help 2,547 -> 1,242.
import test from "node:test";
import assert from "node:assert/strict";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { loadSchema, makeEnv } from "./helpers/d1.ts";
import { now, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import {
  feedSql, handleDiscovery, markdownResponse, PUBLIC_REPLY_COUNT_SQL, SITEMAP_BOARD_LASTMOD_SQL,
  SITEMAP_POSTS_SQL, sitemapBoardLastmod,
} from "../api/discovery.ts";
import { handleFeeds } from "../api/feeds.ts";
import { banFilterSql } from "../api/posts-feed.ts";
import { UNLISTED_PREFIX, unlistedFilterSql } from "../api/core/unlisted.ts";

// The pre-change one-phase feed SQL, kept only as the oracle.
const OLD_PUBLIC_ROOT_WHERE = "p.parent_id IS NULL AND p.visibility = 'public' AND " + banFilterSql("p") + unlistedFilterSql("p.id");
const oldFeedSql = (withBoard: boolean): string =>
  "SELECT p.id, p.body, p.board, p.created_at, u.username AS author_username, " +
  PUBLIC_REPLY_COUNT_SQL + " AS reply_count FROM posts p JOIN users u ON u.id = p.author_id " +
  "WHERE " + OLD_PUBLIC_ROOT_WHERE + (withBoard ? " AND p.board = ?" : "") +
  " ORDER BY p.last_activity_at DESC, p.id DESC LIMIT ?";

const BOARDS = ["general", "help", "showcase"];

// Roots across boards with replies, last_activity_at ties, hidden roots, a
// banned author, an unlisted root (module on) and an orphan root whose
// author row is gone (the users join drops it in both shapes).
async function world(sqlite: DatabaseSync) {
  const alice = await seedUser(sqlite, { username: "alice" });
  const bob = await seedUser(sqlite, { username: "bob" });
  const banned = await seedUser(sqlite, { username: "zzbanned" });
  seedBan(sqlite, banned);
  const base = now() - 100000;
  const roots: number[] = [];
  for (let i = 0; i < 60; i += 1) {
    const board = BOARDS[i % BOARDS.length] as string;
    const author = i % 11 === 0 ? banned : alice;
    const root = seedPost(sqlite, { authorId: author, body: "root " + i, board, visibility: i % 7 === 0 ? "hidden" : "public" });
    roots.push(root);
    for (let j = 0; j < i % 4; j += 1) {
      const reply = seedPost(sqlite, { authorId: bob, body: "r", parentId: root });
      seedPost(sqlite, { authorId: alice, body: "g", parentId: reply });
    }
    // Every third pair shares a last_activity_at, so the id tiebreak matters.
    sqlite.prepare("UPDATE posts SET last_activity_at = ?, edited_at = ? WHERE id = ?")
      .run(base + Math.floor(((i * 37) % 60) / 2) * 60, i % 5 === 0 ? base + 500000 + i : null, root);
  }
  sqlite.prepare("INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at, updated_by) VALUES ('unlist', 1, ?, NULL)").run(now());
  sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)").run(UNLISTED_PREFIX + String(roots[4]), String(now()), now());
  sqlite.exec("PRAGMA foreign_keys = OFF");
  sqlite.prepare("INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board) VALUES (?, NULL, ?, 'public', ?, ?, 'general')")
    .run(999999, "orphan", base, base + 10 ** 7);
  sqlite.exec("PRAGMA foreign_keys = ON");
  return { roots };
}

interface PlanRow { id: number; parent: number; detail: string }
const planOf = (sqlite: DatabaseSync, sql: string, binds: SQLInputValue[] = []): PlanRow[] =>
  sqlite.prepare("EXPLAIN QUERY PLAN " + sql).all(...binds).map((row) => ({
    id: Number(row.id), parent: Number(row.parent), detail: String(row.detail),
  }));

function subtree(plan: readonly PlanRow[], rootId: number): PlanRow[] {
  const ids = new Set([rootId]);
  for (const row of plan) if (ids.has(row.parent)) ids.add(row.id);
  return plan.filter((row) => ids.has(row.id) && row.id !== rootId);
}

// A bare "SCAN p" / "SCAN posts" (no index) reads the whole posts table.
const fullPostScans = (plan: readonly PlanRow[]): string[] =>
  plan.map((row) => row.detail).filter((detail) => /^SCAN (p|posts|rc|rl|r|l1|pp)\b(?! USING)/.test(detail));

test("two-phase feed returns exactly the old one-phase rows, same order", async () => {
  const { sqlite } = loadSchema();
  await world(sqlite);
  for (const limit of [1, 5, 20, 30, 200]) {
    assert.deepEqual(sqlite.prepare(feedSql(false)).all(limit), sqlite.prepare(oldFeedSql(false)).all(limit), "home limit " + limit);
    for (const board of [...BOARDS, "polls"]) {
      assert.deepEqual(sqlite.prepare(feedSql(true)).all(board, limit), sqlite.prepare(oldFeedSql(true)).all(board, limit), board + " limit " + limit);
    }
  }
});

test("feed id picker walks idx_posts_activity unsorted; reply counts only for picked ids", () => {
  const { sqlite } = loadSchema();
  for (const [sql, binds] of [[feedSql(false), [30]], [feedSql(true), ["general", 30]]] as const) {
    const plan = planOf(sqlite, sql, [...binds]);
    const list = plan.find((row) => row.detail.startsWith("LIST SUBQUERY"));
    assert.ok(list, "id picker is an IN (...) list subquery");
    const picker = subtree(plan, list.id);
    assert.ok(picker.some((row) => row.detail === "SCAN p USING INDEX idx_posts_activity"), JSON.stringify(picker));
    assert.ok(!picker.some((row) => row.detail.includes("TEMP B-TREE")), "picker must not sort every root");
    const outer = plan.filter((row) => row.parent === 0).map((row) => row.detail);
    assert.ok(outer.includes("SEARCH p USING INTEGER PRIMARY KEY (rowid=?)"), JSON.stringify(outer));
    assert.deepEqual(fullPostScans(plan), []);
  }
});

// Every statement a page runs, captured with its binds.
function capture(env: ReturnType<typeof makeEnv>) {
  const seen: { sql: string; binds: SQLInputValue[] }[] = [];
  const realPrepare = env.FORUM_DB.prepare.bind(env.FORUM_DB);
  env.FORUM_DB.prepare = (sql: string) => {
    const statement = realPrepare(sql);
    const entry = { sql, binds: [] as SQLInputValue[] };
    seen.push(entry);
    const realBind = statement.bind.bind(statement);
    statement.bind = (...values: unknown[]) => { entry.binds = values as SQLInputValue[]; return realBind(...values); };
    return statement;
  };
  return seen;
}

const PAGES: readonly { name: string; run: (env: Env) => Promise<Response | null> }[] = [
  { name: "/feed.xml", run: (env) => handleFeeds(new Request("https://forum.test/feed.xml"), env, "/feed.xml") },
  { name: "/c/help/feed.xml", run: (env) => handleFeeds(new Request("https://forum.test/c/help/feed.xml"), env, "/c/help/feed.xml") },
  { name: "/sitemap.xml", run: (env) => handleDiscovery(new Request("https://forum.test/sitemap.xml"), env, "/sitemap.xml") },
  { name: "md /", run: (env) => markdownResponse(new Request("https://forum.test/", { headers: { Accept: "text/markdown" } }), env, "/") },
  { name: "md /c/help", run: (env) => markdownResponse(new Request("https://forum.test/c/help", { headers: { Accept: "text/markdown" } }), env, "/c/help") },
];

test("crawler pages: one posts statement each, no full posts scan, no all-roots sort", async () => {
  for (const page of PAGES) {
    const env = makeEnv();
    await world(env.__sqlite);
    const seen = capture(env);
    const response = await page.run(env);
    assert.ok(response && response.status === 200, page.name);
    await response.text();
    const postReads = seen.filter((s) => /\bFROM posts\b/.test(s.sql));
    assert.equal(postReads.length, 1, page.name + ": " + postReads.map((s) => s.sql.slice(0, 80)).join(" | "));
    for (const { sql, binds } of postReads) {
      const plan = planOf(env.__sqlite, sql, binds);
      assert.deepEqual(fullPostScans(plan), [], page.name);
      if (sql.includes("SELECT COUNT(*) FROM posts rc")) {
        // Correlated reply counts may only run for rows fetched by id.
        const outer = plan.filter((row) => row.parent === 0).map((row) => row.detail);
        assert.ok(outer.includes("SEARCH p USING INTEGER PRIMARY KEY (rowid=?)"), page.name + " " + JSON.stringify(outer));
      }
    }
    assert.ok(!seen.some((s) => /GROUP BY p\.board/.test(s.sql)), page.name + ": no per-board GROUP BY under the cap");
  }
});

test("sitemap board dates from the posts list equal the old GROUP BY, and the cap falls back to it", async () => {
  const env = makeEnv();
  await world(env.__sqlite);
  const oracle = new Map(env.__sqlite.prepare(SITEMAP_BOARD_LASTMOD_SQL).all()
    .map((row): [unknown, number] => [row.board, Number(row.lastmod) || 0]));
  const posts = env.__sqlite.prepare(SITEMAP_POSTS_SQL).all(50000);
  assert.deepEqual(await sitemapBoardLastmod(env, posts, 50000), oracle, "under the cap");
  // At the cap the list is partial, so the GROUP BY runs (and still matches).
  const partial = env.__sqlite.prepare(SITEMAP_POSTS_SQL).all(3);
  const seen = capture(env);
  assert.deepEqual(await sitemapBoardLastmod(env, partial, 3), oracle, "at the cap");
  assert.ok(seen.some((s) => /GROUP BY p\.board/.test(s.sql)), "cap path reads the GROUP BY");
});
