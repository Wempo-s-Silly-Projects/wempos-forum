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

// Brings a database file up to date the way D1's own migration command does:
// the .sql files in name order, each in one transaction, written down by name
// in d1_migrations. One that fails is undone and stops the run.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const LEDGER = `CREATE TABLE IF NOT EXISTS d1_migrations(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE,
  applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
)`;

const migrationFiles = (dir) => readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();

export function pendingMigrations(database, dir) {
  database.sqlite.exec(LEDGER);
  const done = new Set(database.sqlite.prepare("SELECT name FROM d1_migrations").all().map(({ name }) => name));
  return migrationFiles(dir).filter((name) => !done.has(name));
}

function applyOne(database, dir, name) {
  const sql = readFileSync(join(dir, name), "utf8");
  try {
    database.transaction(() => {
      database.sqlite.exec(sql);
      database.sqlite.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(name);
    });
  } catch (error) {
    throw new Error(`migration ${name} failed: ${error.message}`, { cause: error });
  }
}

/** Applies what is missing. Returns the names applied and how many there are. */
export function applyMigrations(database, dir, log = () => {}) {
  const applied = pendingMigrations(database, dir);
  for (const name of applied) {
    applyOne(database, dir, name);
    log(`applied ${name}`);
  }
  // A migration may have turned them off.
  database.sqlite.exec("PRAGMA foreign_keys = ON");
  return { applied, total: migrationFiles(dir).length };
}
