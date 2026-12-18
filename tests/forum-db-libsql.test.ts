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

// The libSQL (Turso) driver must behave like D1 for everything the forum
// relies on. The node:sqlite fake in tests/helpers/d1.ts is the referee: each
// case runs on both and the results must match.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createClient } from "@libsql/client";
import { LibsqlForumDb } from "../api/core/forum-db-libsql.ts";
import { D1Database } from "./helpers/d1.ts";
import type { ForumDb } from "../api/core/forum-db.ts";

const SCHEMA = "CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, flag INTEGER, data BLOB, score REAL)";

async function both(): Promise<{ name: string; db: ForumDb }[]> {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(SCHEMA);
  const client = createClient({ url: "file::memory:", intMode: "number" });
  await client.execute(SCHEMA);
  return [
    { name: "d1-fake", db: new D1Database(sqlite) as unknown as ForumDb },
    { name: "libsql", db: new LibsqlForumDb(client) },
  ];
}

test("run() reports changes and last_row_id like D1", async () => {
  for (const { name, db } of await both()) {
    const first = await db.prepare("INSERT INTO t (name, flag) VALUES (?, ?)").bind("a", true).run();
    const second = await db.prepare("INSERT INTO t (name, flag) VALUES (?, ?)").bind("b", false).run();
    assert.equal(first.meta.changes, 1, name);
    assert.equal(first.meta.last_row_id, 1, name);
    assert.equal(second.meta.last_row_id, 2, name);
    const update = await db.prepare("UPDATE t SET score = 1.5").run();
    assert.equal(update.meta.changes, 2, name);
  }
});

test("booleans bind as 1/0 and undefined throws D1_TYPE_ERROR", async () => {
  for (const { name, db } of await both()) {
    await db.prepare("INSERT INTO t (name, flag) VALUES (?, ?)").bind("x", true).run();
    assert.equal(await db.prepare("SELECT flag FROM t WHERE name = ?").bind("x").first("flag"), 1, name);
    assert.throws(() => db.prepare("SELECT ?").bind(undefined), /D1_TYPE_ERROR/, name);
  }
});

test("first(), first(column) and all() shapes match", async () => {
  for (const { name, db } of await both()) {
    assert.equal(await db.prepare("SELECT * FROM t").first(), null, name);
    assert.equal(await db.prepare("SELECT name FROM t").first("name"), null, name);
    await db.prepare("INSERT INTO t (name, score) VALUES ('p', 2.5), ('q', NULL)").run();
    assert.deepEqual(await db.prepare("SELECT name, score FROM t ORDER BY name").first(), { name: "p", score: 2.5 }, name);
    assert.equal(await db.prepare("SELECT score FROM t WHERE name = 'q'").first("score"), null, name);
    assert.equal(await db.prepare("SELECT name FROM t WHERE name = 'p'").first("missing"), null, name);
    const all = await db.prepare("SELECT name, COUNT(*) OVER () AS n FROM t ORDER BY name").all();
    assert.equal(all.success, true, name);
    assert.deepEqual(all.results, [{ name: "p", n: 2 }, { name: "q", n: 2 }], name);
  }
});

test("blobs round-trip as bytes", async () => {
  for (const { name, db } of await both()) {
    const bytes = new Uint8Array([0, 1, 2, 250, 255]);
    await db.prepare("INSERT INTO t (name, data) VALUES (?, ?)").bind("img", bytes).run();
    const back = await db.prepare("SELECT data FROM t WHERE name = 'img'").first<Uint8Array>("data");
    assert.ok(back instanceof Uint8Array, name);
    assert.deepEqual([...back], [...bytes], name);
  }
});

test("batch() is all-or-nothing", async () => {
  for (const { name, db } of await both()) {
    const ok = await db.batch([
      db.prepare("INSERT INTO t (name) VALUES (?)").bind("one"),
      db.prepare("INSERT INTO t (name) VALUES (?)").bind("two"),
      db.prepare("SELECT COUNT(*) AS n FROM t"),
    ]);
    assert.equal(ok.length, 3, name);
    assert.deepEqual(ok[2]?.results, [{ n: 2 }], name);
    await assert.rejects(db.batch([
      db.prepare("INSERT INTO t (name) VALUES (?)").bind("three"),
      db.prepare("INSERT INTO t (name) VALUES (?)").bind("one"),
    ]), name);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM t").first("n"), 2, name);
  }
});

test("exec() runs several statements", async () => {
  for (const { name, db } of await both()) {
    await db.exec("INSERT INTO t (name) VALUES ('e1'); INSERT INTO t (name) VALUES ('e2');");
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM t").first("n"), 2, name);
  }
});

test("forumDb() picks Turso only when TURSO_DATABASE_URL is set", async () => {
  const { forumDb, boundForumDb } = await import("../api/core/forum-db.ts");
  const d1 = { prepare() { throw new Error("unused"); } } as unknown as ForumDb;
  assert.equal(forumDb({ FORUM_DB: d1 }), d1);
  assert.equal(forumDb({ FORUM_DB: d1, TURSO_DATABASE_URL: "" }), d1);
  const turso = forumDb({ FORUM_DB: d1, TURSO_DATABASE_URL: "https://example.invalid", TURSO_AUTH_TOKEN: "t" });
  assert.ok(turso instanceof LibsqlForumDb);
  assert.equal(forumDb({ FORUM_DB: d1, TURSO_DATABASE_URL: "https://example.invalid", TURSO_AUTH_TOKEN: "t" }), turso, "one client per URL");
  assert.ok(boundForumDb({ FORUM_DB: d1, TURSO_DATABASE_URL: "https://example.invalid", TURSO_AUTH_TOKEN: "t" }) instanceof LibsqlForumDb);
  assert.equal(boundForumDb({}), null);
});

test("request views count their own round trips and roll up to the shared client", async () => {
  const client = createClient({ url: "file::memory:", intMode: "number" });
  await client.execute(SCHEMA);
  const shared = new LibsqlForumDb(client);
  const a = LibsqlForumDb.requestView(shared);
  const b = LibsqlForumDb.requestView(shared);
  await a.prepare("INSERT INTO t (name) VALUES (?)").bind("x").run();
  await a.prepare("SELECT * FROM t").all();
  await b.batch([b.prepare("INSERT INTO t (name) VALUES (?)").bind("y"), b.prepare("INSERT INTO t (name) VALUES (?)").bind("z")]);
  assert.equal(a.roundTrips, 2);
  assert.equal(b.roundTrips, 1, "a batch is one round trip");
  assert.equal(shared.roundTrips, 3);
  assert.ok(a instanceof LibsqlForumDb, "views keep the driver's type");
});

test("config reads are memoised per request and cleared by any write", async () => {
  const client = createClient({ url: "file::memory:", intMode: "number" });
  await client.execute("CREATE TABLE site_settings (key TEXT PRIMARY KEY, value TEXT)");
  const view = LibsqlForumDb.requestView(new LibsqlForumDb(client));
  const read = () => view.prepare("SELECT value FROM site_settings WHERE key = ?").bind("k").first("value");
  assert.equal(await read(), null);
  assert.equal(await read(), null);
  assert.equal(view.roundTrips, 1, "second identical config read is free");
  await view.prepare("INSERT INTO site_settings (key, value) VALUES ('k', 'v')").run();
  assert.equal(await read(), "v", "a write clears the memo");
  assert.equal(view.roundTrips, 3);
});
