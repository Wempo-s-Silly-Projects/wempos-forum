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

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { applyMigrations, countDiffs, health, loadDump, openDb, pendingMigrations, pushDb } from "../scripts/turso.ts";

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "turso-script-"));
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("load takes a D1-style export, child rows before their parent table included", async () => {
  const dir = scratch();
  writeFileSync(join(dir, "dump.sql"), [
    "PRAGMA defer_foreign_keys=TRUE;",
    'CREATE TABLE "kids" (id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES parents(id));',
    'INSERT INTO "kids" VALUES(1,1);',
    'CREATE TABLE "parents" (id INTEGER PRIMARY KEY);',
    'INSERT INTO "parents" VALUES(1);',
  ].join("\n"));
  loadDump(join(dir, "dump.sql"), join(dir, "out.db"));
  const report = await health(openDb("file:" + join(dir, "out.db")));
  assert.deepEqual(report, { integrity: "ok", foreignKeyViolations: 0, counts: { kids: 1, parents: 1 } });
  assert.throws(() => loadDump(join(dir, "dump.sql"), join(dir, "out.db")), /already exists/);
});

test("migrate applies pending files by name, once, and a failing file leaves nothing behind", async () => {
  const dir = scratch();
  const migrations = join(dir, "migrations");
  mkdirSync(migrations);
  writeFileSync(join(migrations, "0001_a.sql"), "CREATE TABLE a (id INTEGER);\nINSERT INTO a VALUES (1);");
  writeFileSync(join(migrations, "0002_b.sql"), "CREATE TABLE b (id INTEGER);\nCREATE TRIGGER b_t AFTER INSERT ON b BEGIN UPDATE a SET id = id + 1; END;");
  const db = openDb("file:" + join(dir, "t.db"));
  assert.deepEqual(await pendingMigrations(db, migrations), ["0001_a.sql", "0002_b.sql"]);
  assert.deepEqual(await applyMigrations(db, migrations), ["0001_a.sql", "0002_b.sql"]);
  assert.deepEqual(await applyMigrations(db, migrations), []);

  writeFileSync(join(migrations, "0003_bad.sql"), "CREATE TABLE c (id INTEGER);\nINSERT INTO nope VALUES (1);");
  await assert.rejects(applyMigrations(db, migrations));
  const tables = (await db.execute("SELECT name FROM sqlite_master WHERE name = 'c'")).rows;
  assert.equal(tables.length, 0, "the half-run migration rolled back");
  assert.deepEqual(await pendingMigrations(db, migrations), ["0003_bad.sql"]);
});

test("countDiffs names every table whose count differs or is missing", () => {
  assert.deepEqual(countDiffs({ a: 1, b: 2 }, { a: 1, b: 3, c: 0 }), ["b: 2 vs 3", "c: missing vs 0"]);
  assert.deepEqual(countDiffs({ a: 1 }, { a: 1 }), []);
});

test("push copies a loaded file to a server: rows, big ints, blobs, sequences, indexes and triggers", async () => {
  const dir = scratch();
  const src = new DatabaseSync(join(dir, "src.db"), { enableForeignKeyConstraints: false });
  src.exec([
    "CREATE TABLE a_kids (id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER NOT NULL REFERENCES b_parents(id), big INTEGER, pic BLOB, twice INTEGER GENERATED ALWAYS AS (id * 2) VIRTUAL);",
    "CREATE TABLE b_parents (id INTEGER PRIMARY KEY, name TEXT);",
    "CREATE TABLE log (n INTEGER);",
    "CREATE INDEX a_kids_parent ON a_kids(parent_id);",
    "CREATE VIEW kid_names AS SELECT a_kids.id, b_parents.name FROM a_kids JOIN b_parents ON b_parents.id = a_kids.parent_id;",
    "CREATE TRIGGER kids_log AFTER INSERT ON a_kids BEGIN INSERT INTO log VALUES (NEW.id); END;",
    "INSERT INTO b_parents VALUES (1, 'blaxel'), (2, 'wempo');",
    "INSERT INTO a_kids (parent_id, big, pic) VALUES (1, 9007199254740993, x'00ff10'), (2, NULL, NULL), (2, -5, x'');",
    "DELETE FROM a_kids WHERE id = 3;",
  ].join("\n"));
  src.close();

  const target = openDb("file:" + join(dir, "target.db"));
  const counts = await pushDb(join(dir, "src.db"), target, 1);
  assert.deepEqual(counts, { a_kids: 2, b_parents: 2, log: 3 });
  assert.deepEqual((await health(target)).foreignKeyViolations, 0);

  const big = (await target.execute({ sql: "SELECT CAST(big AS TEXT) AS big, hex(pic) AS pic, twice FROM a_kids WHERE id = 1", args: [] })).rows[0];
  assert.ok(big);
  assert.equal(String(big.big), "9007199254740993");
  assert.equal(big.pic, "00FF10");
  assert.equal(big.twice, 2);
  const seq = (await target.execute("SELECT seq FROM sqlite_sequence WHERE name = 'a_kids'")).rows[0];
  assert.ok(seq);
  assert.equal(seq.seq, 3, "AUTOINCREMENT won't hand out the deleted id 3 again");
  const objects = (await target.execute("SELECT type || ':' || name AS o FROM sqlite_master WHERE type IN ('index','view','trigger') ORDER BY 1")).rows.map((r) => r.o);
  assert.deepEqual(objects, ["index:a_kids_parent", "trigger:kids_log", "view:kid_names"]);

  await assert.rejects(pushDb(join(dir, "src.db"), target), /not empty/);
});
