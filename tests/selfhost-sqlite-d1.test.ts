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

// The self-host database (deploy/host/sqlite-d1.ts) has to behave like D1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteD1 } from "../deploy/host/sqlite-d1.ts";

function fresh(): SqliteD1 {
  const db = new SqliteD1(":memory:");
  db.sqlite.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT UNIQUE, flag INTEGER, data BLOB)");
  return db;
}

test("bind refuses undefined and stores booleans as 1/0 and buffers as blobs", async () => {
  const db = fresh();
  assert.throws(() => db.prepare("SELECT ?").bind(undefined), /D1_TYPE_ERROR/);
  await db.prepare("INSERT INTO t (name, flag, data) VALUES (?, ?, ?)").bind("a", true, new Uint8Array([1, 2]).buffer).run();
  await db.prepare("INSERT INTO t (name, flag, data) VALUES (?, ?, ?)").bind("b", false, null).run();
  const rows = (await db.prepare("SELECT flag, data FROM t ORDER BY id").all()).results;
  assert.deepEqual(rows.map((row) => row.flag), [1, 0]);
  assert.deepEqual(rows[0]?.data, new Uint8Array([1, 2]));
});

test("first() returns the row, one column, or null, and refuses a missing column", async () => {
  const db = fresh();
  assert.equal(await db.prepare("SELECT * FROM t").first(), null);
  assert.equal(await db.prepare("SELECT * FROM t").first("name"), null);
  await db.prepare("INSERT INTO t (name) VALUES ('a')").run();
  assert.deepEqual(await db.prepare("SELECT id, name, flag FROM t").first(), { id: 1, name: "a", flag: null });
  assert.equal(await db.prepare("SELECT name FROM t").first("name"), "a");
  assert.equal(await db.prepare("SELECT flag FROM t").first("flag"), null);
  await assert.rejects(db.prepare("SELECT name FROM t").first("nope"), /D1_COLUMN_NOTFOUND/);
});

test("run() and INSERT ... RETURNING report changes and last_row_id", async () => {
  const db = fresh();
  const plain = await db.prepare("INSERT INTO t (name) VALUES ('a')").run();
  assert.equal(plain.meta.changes, 1);
  assert.equal(plain.meta.last_row_id, 1);
  const returning = await db.prepare("INSERT INTO t (name) VALUES ('b'), ('c') RETURNING id, name").all();
  assert.deepEqual(returning.results, [{ id: 2, name: "b" }, { id: 3, name: "c" }]);
  assert.equal(returning.meta.changes, 2);
  assert.equal(returning.meta.last_row_id, 3);
  const read = await db.prepare("SELECT * FROM t").all();
  assert.equal(read.meta.changes, 0);
  assert.equal(read.meta.changed_db, false);
  assert.equal(read.meta.rows_read, 3);
});

test("batch is all or nothing", async () => {
  const db = fresh();
  const ok = await db.batch([
    db.prepare("INSERT INTO t (name) VALUES (?)").bind("a"),
    db.prepare("SELECT name FROM t"),
  ]);
  assert.deepEqual(ok[1]?.results, [{ name: "a" }]);
  await assert.rejects(db.batch([
    db.prepare("INSERT INTO t (name) VALUES (?)").bind("b"),
    db.prepare("INSERT INTO t (name) VALUES (?)").bind("a"),
  ]), /UNIQUE/);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM t").first("n"), 1);
  // The connection is usable again after the rollback.
  await db.batch([db.prepare("INSERT INTO t (name) VALUES ('c')")]);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM t").first("n"), 2);
});

test("raw() returns arrays, with column names on request, keeping repeated names", async () => {
  const db = fresh();
  await db.prepare("INSERT INTO t (name, flag) VALUES ('a', 1)").run();
  assert.deepEqual(await db.prepare("SELECT id, name FROM t").raw(), [[1, "a"]]);
  assert.deepEqual(await db.prepare("SELECT id, name FROM t").raw({ columnNames: true }), [["id", "name"], [1, "a"]]);
  assert.deepEqual(await db.prepare("SELECT 1 AS id, 2 AS id").raw({ columnNames: true }), [["id", "id"], [1, 2]]);
  // raw() must not change what later calls on the same text return.
  await db.prepare("SELECT id FROM t").raw();
  assert.deepEqual(await db.prepare("SELECT id FROM t").first(), { id: 1 });
});

test("?NNN numbered parameters bind by number, including repeats", async () => {
  const db = fresh();
  const row = await db.prepare("SELECT ?2 AS a, ?1 AS b, ?1 AS c").bind("one", "two").first();
  assert.deepEqual(row, { a: "two", b: "one", c: "one" });
});

test("a file database is in WAL mode and keeps its data after closing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "forum-d1-"));
  try {
    const path = join(dir, "db.sqlite");
    const db = new SqliteD1(path);
    await db.exec("CREATE TABLE x (n INTEGER); INSERT INTO x VALUES (7)");
    assert.equal(await db.prepare("PRAGMA journal_mode").first("journal_mode"), "wal");
    db.close();
    const again = new SqliteD1(path, { readOnly: true });
    assert.equal(await again.prepare("SELECT n FROM x").first("n"), 7);
    again.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
