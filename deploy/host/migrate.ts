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

// Applies migrations/*.sql (and migrations-search/*.sql to the search file)
// the way `wrangler d1 migrations apply` does: in name order, each file in
// one transaction, recorded by NAME in d1_migrations. A failure stops the run
// and leaves that file unapplied, so an update can roll back cleanly.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SqliteD1 } from "./sqlite-d1.ts";

const LEDGER = `CREATE TABLE IF NOT EXISTS d1_migrations(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE,
  applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
)`;

export interface MigrationReport {
  readonly applied: string[];
  readonly total: number;
}

export function pendingMigrations(db: SqliteD1, dir: string): string[] {
  db.sqlite.exec(LEDGER);
  const done = new Set(
    (db.sqlite.prepare("SELECT name FROM d1_migrations").all() as { name: string }[]).map((row) => row.name),
  );
  return readdirSync(dir).filter((name) => name.endsWith(".sql")).sort().filter((name) => !done.has(name));
}

export function applyMigrations(db: SqliteD1, dir: string, log: (line: string) => void = () => {}): MigrationReport {
  const pending = pendingMigrations(db, dir);
  const total = readdirSync(dir).filter((name) => name.endsWith(".sql")).length;
  const applied: string[] = [];
  for (const name of pending) {
    const text = readFileSync(join(dir, name), "utf8");
    db.sqlite.exec("BEGIN IMMEDIATE");
    try {
      db.sqlite.exec(text);
      db.sqlite.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(name);
      db.sqlite.exec("COMMIT");
    } catch (error) {
      db.sqlite.exec("ROLLBACK");
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`migration ${name} failed: ${reason}`, { cause: error });
    }
    applied.push(name);
    log(`applied ${name}`);
  }
  // D1 turns foreign keys on per statement; a migration may turn them off.
  db.sqlite.exec("PRAGMA foreign_keys = ON");
  return { applied, total };
}
