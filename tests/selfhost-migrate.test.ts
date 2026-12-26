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

// deploy/host/migrate.ts: every real migration applies to a fresh file, and a
// broken one rolls back without being recorded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyMigrations, pendingMigrations } from "../deploy/host/migrate.ts";
import { SqliteD1 } from "../deploy/host/sqlite-d1.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function scratch(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "forum-migrate-"));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const ledger = (db: SqliteD1): string[] =>
  (db.sqlite.prepare("SELECT name FROM d1_migrations ORDER BY id").all() as { name: string }[]).map((row) => row.name);

for (const folder of ["migrations", "migrations-search"]) {
  test(`every ${folder}/*.sql applies to a fresh file, is recorded by name, and reruns as a no-op`, () => {
    scratch((dir) => {
      const names = readdirSync(join(ROOT, folder)).filter((name) => name.endsWith(".sql")).sort();
      assert.ok(names.length > 0);
      const db = new SqliteD1(join(dir, "db.sqlite"));
      try {
        const first = applyMigrations(db, join(ROOT, folder));
        assert.deepEqual(first.applied, names);
        assert.equal(first.total, names.length);
        assert.deepEqual(ledger(db), names);
        assert.deepEqual(applyMigrations(db, join(ROOT, folder)).applied, []);
        assert.deepEqual(pendingMigrations(db, join(ROOT, folder)), []);
        assert.equal((db.sqlite.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check, "ok");
        assert.deepEqual(db.sqlite.prepare("PRAGMA foreign_key_check").all(), []);
      } finally {
        db.close();
      }
    });
  });
}

test("a failing migration rolls back, is not recorded, and stops the run", () => {
  scratch((dir) => {
    writeFileSync(join(dir, "0001_a.sql"), "CREATE TABLE a (n INTEGER);");
    writeFileSync(join(dir, "0002_b.sql"), "CREATE TABLE b (n INTEGER); INSERT INTO a VALUES (1); INSERT INTO nope VALUES (1);");
    writeFileSync(join(dir, "0003_c.sql"), "CREATE TABLE c (n INTEGER);");
    const db = new SqliteD1(join(dir, "db.sqlite"));
    try {
      assert.throws(() => applyMigrations(db, dir), /migration 0002_b\.sql failed: .*nope/);
      assert.deepEqual(ledger(db), ["0001_a.sql"]);
      assert.equal(db.sqlite.prepare("SELECT 1 FROM sqlite_schema WHERE name IN ('b', 'c')").get(), undefined);
      assert.equal((db.sqlite.prepare("SELECT count(*) AS n FROM a").get() as { n: number }).n, 0);
      writeFileSync(join(dir, "0002_b.sql"), "CREATE TABLE b (n INTEGER);");
      assert.deepEqual(applyMigrations(db, dir).applied, ["0002_b.sql", "0003_c.sql"]);
    } finally {
      db.close();
    }
  });
});
