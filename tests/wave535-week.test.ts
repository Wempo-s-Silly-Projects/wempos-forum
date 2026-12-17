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

// v5.35 — engagement: the new-member "New 👋" chip (the "This week" page
// and the staff pick of the week that shipped with it were removed
// 2026-12-15, and so was the home "Newest members" list).
// Every read obeys the visibility law (hidden, actively banned, block-paired
// both ways, deleted never show; staff-only records never reach members).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeAssets, makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedBan, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";

const DAY = 86400;
const SHELL = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const shellAssets = () => makeAssets(() => new Response(SHELL, {
  status: 200, headers: { "Content-Type": "text/html; charset=utf-8" },
}));

const NAMES = ["alice", "bob", "viewer", "zzbanned", "zzexpired", "zzblocker", "zzblocked"] as const;
type Name = (typeof NAMES)[number] | "boss";
type PostJson = { id: number; body: string; author: { isNew: boolean } };
const got = <K, V>(map: Map<K, V>, key: K): V => map.get(key) ?? assert.fail("missing " + String(key));

async function world() {
  const env = makeEnv({ ASSETS: shellAssets() });
  const db = env.__sqlite;
  const id = {} as Record<Name, number>;
  for (const name of NAMES) {
    id[name] = await seedUser(db, { username: name });
  }
  id.boss = await seedUser(db, { username: "boss", role: "admin" });
  seedBan(db, id.zzbanned);
  seedBan(db, id.zzexpired, -3600);
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(id.zzblocker, id.zzblocked, now());
  const session = (name: Name) => forgeSession(db, id[name]);
  return { env, db, id, session };
}

const ageUser = (db: TestEnv["__sqlite"], userId: number, seconds: number) => db.prepare("UPDATE users SET created_at = ? WHERE id = ?").run(now() - seconds, userId);
const getJson = async <T>(env: TestEnv, path: string, session?: ForgedSession): Promise<T> => {
  const res = await call(env, path, session ? { session } : {});
  assert.equal(res.status, 200, path);
  return (await res.json()) as T;
};

// ---- migration 0065 -----------------------------------------------------------

test("migration 0065 is CREATE-only, makes featured_posts, and every FK cascades", () => {
  const sql = readFileSync(new URL("../migrations/0065_featured_posts.sql", import.meta.url), "utf8");
  const statements = sql.replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
  assert.ok(statements.length >= 1);
  for (const statement of statements) assert.match(statement, /^CREATE (TABLE|INDEX) IF NOT EXISTS /i, statement);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS featured_posts/);
  for (const column of ["id INTEGER PRIMARY KEY", "post_id", "picked_by", "picked_at"]) assert.ok(sql.includes(column), column);
  const references = sql.replace(/--.*$/gm, "").match(/REFERENCES [^,)]+\)[^,\n]*/g) || [];
  assert.ok(references.length >= 2, "post_id and picked_by reference posts and users");
  for (const reference of references) assert.match(reference, /ON DELETE CASCADE/, reference);
});

// ---- New 👋 chip ----------------------------------------------------------------

test("New chip: an author younger than 7 days is new on feed, detail and replies; exactly 7 days is not", async () => {
  const w = await world();
  ageUser(w.db, w.id.alice, 7 * DAY - 3600);
  ageUser(w.db, w.id.bob, 7 * DAY);
  const young = seedPost(w.db, { authorId: w.id.alice, body: "young root" });
  const old = seedPost(w.db, { authorId: w.id.bob, body: "old root" });
  seedPost(w.db, { authorId: w.id.alice, body: "young reply", parentId: old });
  seedPost(w.db, { authorId: w.id.bob, body: "old reply", parentId: young });
  const feed = await getJson<{ posts: PostJson[] }>(w.env, "/api/posts");
  const byId = new Map(feed.posts.map((post): [number, PostJson] => [post.id, post]));
  assert.equal(got(byId, young).author.isNew, true);
  assert.equal(got(byId, old).author.isNew, false);
  assert.equal((await getJson<PostJson>(w.env, "/api/posts/" + young)).author.isNew, true);
  assert.equal((await getJson<PostJson>(w.env, "/api/posts/" + old)).author.isNew, false);
  const replies = (await getJson<{ replies: PostJson[] }>(w.env, "/api/posts/" + old + "/replies")).replies;
  assert.deepEqual(replies.map((reply) => [reply.body, reply.author.isNew]), [["young reply", true]]);
  const underYoung = (await getJson<{ replies: PostJson[] }>(w.env, "/api/posts/" + young + "/replies")).replies;
  assert.deepEqual(underYoung.map((reply) => [reply.body, reply.author.isNew]), [["old reply", false]]);
  // The join time itself never rides the author object.
  assert.deepEqual(Object.keys(got(byId, young).author).sort(),
    ["avatarUrl", "cakeday", "earlyV2", "flair", "id", "isNew", "profileAccent", "role", "username"]);
});

// ---- /week (removed) ---------------------------------------------------------------

// Owner call (2026-12-15): the "This week" page is gone. /week is an honest
// 404, /api/week answers nothing, and the sitemap no longer lists it.
test("/week and /api/week are gone, and the sitemap no longer lists /week", async () => {
  const w = await world();
  assert.equal((await call(w.env, "/week")).status, 404);
  assert.equal((await call(w.env, "/api/week")).status, 404);
  const sitemap = await (await call(w.env, "/sitemap.xml")).text();
  assert.doesNotMatch(sitemap, /<loc>[^<]+\/week<\/loc>/);
});

// ---- staff pick (removed 2026-12-15) -----------------------------------------

test("staff picks are gone: no pick route, no desk log, no staffPick on the gallery or posts", async () => {
  const w = await world();
  const boss = w.session("boss");
  const build = seedPost(w.db, { authorId: w.id.alice, body: "build", board: "showcase" });
  for (const [path = "", method = "GET"] of [["/api/admin/threads/" + build + "/staff-pick", "POST"],
    ["/api/admin/threads/" + build + "/staff-pick", "DELETE"], ["/api/admin/staff-picks", "GET"]]) {
    const response = await call(w.env, path, { method, session: boss });
    assert.equal(response.status, 404, method + " " + path);
  }
  assert.equal("staffPick" in await getJson<object>(w.env, "/api/traditions/showcase"), false);
  assert.equal("staffPick" in await getJson<object>(w.env, "/api/posts/" + build), false);
  assert.equal((w.db.prepare("SELECT COUNT(*) AS n FROM featured_posts").get() as { n: number }).n, 0);
});
