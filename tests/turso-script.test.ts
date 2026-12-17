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
import { applyMigrations, countDiffs, health, loadDump, openDb, pendingMigrations } from "../scripts/turso.ts";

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
