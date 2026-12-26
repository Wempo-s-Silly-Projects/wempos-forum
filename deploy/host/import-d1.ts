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

// Moving a live Cloudflare forum onto a self-hosted one: load a D1 export
// (the .sql file Cloudflare's `d1 export --remote` writes) into a fresh
// SQLite file, prove it is whole, bring it up to this version's schema, swap
// it in (the old files are kept), and rebuild the search index from it.

import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { SqliteD1 } from "./sqlite-d1.ts";
import { applyMigrations } from "./migrate.ts";
import { BACKFILL_CLEAR_TAIL_SQL, BACKFILL_IDS_SQL, BACKFILL_ROWS_SQL } from "../../api/full-search.ts";
import { indexInsertStatements } from "../../api/search-index.ts";
import type { ForumDb } from "../../api/core/forum-db.ts";

export interface ImportReport {
  readonly users: number;
  readonly posts: number;
  readonly tables: number;
  readonly migrations: number;
  readonly indexed: number;
  readonly keptIn: string;
}

const SIDE_FILES = ["", "-wal", "-shm"] as const;
const REQUIRED_TABLES = ["users", "posts", "d1_migrations"] as const;

function scalar(db: DatabaseSync, sql: string, ...args: string[]): number {
  const row = db.prepare(sql).get(...args) as Record<string, unknown> | undefined;
  return Number(row ? Object.values(row)[0] : 0);
}

function removeWithSideFiles(path: string): void {
  for (const suffix of SIDE_FILES) rmSync(path + suffix, { force: true });
}

// Loads the dump into `path` and refuses anything that isn't a whole forum.
function loadDump(dump: string, path: string): void {
  removeWithSideFiles(path);
  const db = new DatabaseSync(path);
  try {
    // An export lists rows table by table, sometimes children before parents.
    db.exec("PRAGMA foreign_keys = OFF");
    db.exec(readFileSync(dump, "utf8"));
    const integrity = db.prepare("PRAGMA integrity_check").get() as { integrity_check: string };
    if (integrity.integrity_check !== "ok") throw new Error(`the imported database failed its integrity check: ${integrity.integrity_check}`);
    const broken = db.prepare("PRAGMA foreign_key_check").all().length;
    if (broken > 0) throw new Error(`${broken} rows point at rows that aren't in the export`);
    for (const table of REQUIRED_TABLES) {
      if (scalar(db, "SELECT count(*) FROM sqlite_schema WHERE type = 'table' AND name = ?", table) === 0) {
        throw new Error(`that file has no ${table} table, so it isn't an export of this forum`);
      }
    }
  } finally {
    db.close();
  }
}

// Same steps as the owner's POST /api/search/backfill, run to the end.
async function rebuildSearch(forumPath: string, searchPath: string): Promise<number> {
  const forum = new SqliteD1(forumPath);
  const search = new SqliteD1(searchPath);
  let indexed = 0;
  try {
    let after = 0;
    for (;;) {
      const ids = (await forum.prepare(BACKFILL_IDS_SQL).bind(after).all()).results as { id: number }[];
      const lastRow = ids.at(-1);
      if (!lastRow) break;
      const last = Number(lastRow.id);
      const rows = (await forum.prepare(BACKFILL_ROWS_SQL).bind(after, last).all()).results as Record<string, unknown>[];
      const statements = indexInsertStatements(search as unknown as ForumDb, rows);
      if (statements.length) await search.batch(statements as never);
      indexed += rows.length;
      after = last;
    }
    await search.prepare(BACKFILL_CLEAR_TAIL_SQL).bind(after).run();
  } finally {
    forum.close();
    search.close();
  }
  return indexed;
}

function migrateFile(path: string, dir: string, say: (line: string) => void): number {
  const db = new SqliteD1(path);
  try {
    return applyMigrations(db, dir, say).applied.length;
  } finally {
    db.close();
  }
}

function countRows(path: string): { users: number; posts: number; tables: number } {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return {
      users: scalar(db, "SELECT count(*) FROM users"),
      posts: scalar(db, "SELECT count(*) FROM posts"),
      tables: scalar(db, "SELECT count(*) FROM sqlite_schema WHERE type = 'table'"),
    };
  } finally {
    db.close();
  }
}

// Moves the current database files aside and puts the staged ones in place.
function swapIn(dataDir: string, staged: Record<string, string>): string {
  const keptIn = join(dataDir, "before-import", new Date().toISOString().replace(/[:.]/g, "-"));
  mkdirSync(keptIn, { recursive: true });
  for (const name of Object.keys(staged)) {
    for (const suffix of SIDE_FILES) {
      const current = join(dataDir, name + suffix);
      if (existsSync(current)) renameSync(current, join(keptIn, name + suffix));
    }
  }
  for (const [name, path] of Object.entries(staged)) renameSync(path, join(dataDir, name));
  return keptIn;
}

export async function importD1(
  dump: string, dataDir: string, appDir: string, say: (line: string) => void,
): Promise<ImportReport> {
  if (!existsSync(dump)) throw new Error(`no file ${dump}`);
  const forumStaging = join(dataDir, `forum.sqlite.import-${process.pid}`);
  const searchStaging = join(dataDir, `search.sqlite.import-${process.pid}`);
  try {
    say("loading the export");
    loadDump(dump, forumStaging);
    const migrations = migrateFile(forumStaging, join(appDir, "migrations"), say);
    removeWithSideFiles(searchStaging);
    migrateFile(searchStaging, join(appDir, "migrations-search"), () => undefined);
    say("rebuilding search");
    const indexed = await rebuildSearch(forumStaging, searchStaging);
    const counts = countRows(forumStaging);
    const keptIn = swapIn(dataDir, { "forum.sqlite": forumStaging, "search.sqlite": searchStaging });
    return { ...counts, migrations, indexed, keptIn };
  } finally {
    removeWithSideFiles(forumStaging);
    removeWithSideFiles(searchStaging);
  }
}
