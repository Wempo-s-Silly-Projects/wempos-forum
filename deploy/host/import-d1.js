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

// Moves a forum from Cloudflare to this machine: a D1 export (the .sql file
// `d1 export --remote` writes) is loaded into a new file, checked, brought up
// to this version, given a fresh search index, and only then swapped in. The
// old files are kept.
import { existsSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { rebuildIndexStep } from "../../api/search-index.js";
import { DATABASES, OwnerError, setAside } from "./backup.js";
import { applyMigrations } from "./migrate.js";
import { SqliteD1 } from "./sqlite-d1.js";

const REQUIRED_TABLES = Object.freeze(["users", "posts", "d1_migrations"]);

const refuse = (message) => { throw new OwnerError(message); };
const count = (database, from, ...values) => Number(database.sqlite.prepare(`SELECT count(*) AS n FROM ${from}`).get(...values).n);

async function withFile(path, work) {
  const database = new SqliteD1(path);
  try {
    return await work(database);
  } finally {
    database.close();
  }
}

function loadExport(database, file) {
  // Rows come table by table, sometimes a reply before the post it's under.
  database.sqlite.exec("PRAGMA foreign_keys = OFF");
  try {
    database.sqlite.exec(readFileSync(file, "utf8"));
  } catch (error) {
    refuse(`that file isn't SQL this can load: ${error.message}`);
  }
  const { integrity_check: health } = database.sqlite.prepare("PRAGMA integrity_check").get();
  if (health !== "ok") refuse(`the imported database failed its integrity check: ${health}`);
  const broken = database.sqlite.prepare("PRAGMA foreign_key_check").all().length;
  if (broken) refuse(`${broken} rows point at rows that aren't in the export`);
  const missing = REQUIRED_TABLES.find((table) => !count(database, "sqlite_schema WHERE type = 'table' AND name = ?", table));
  if (missing) refuse(`that file has no ${missing} table, so it isn't an export of this forum`);
  database.sqlite.exec("PRAGMA foreign_keys = ON");
}

async function rebuildSearch(forum, search) {
  let step = { after: 0, done: false };
  let indexed = 0;
  while (!step.done) {
    step = await rebuildIndexStep(forum, search, step.after);
    indexed += step.indexed;
  }
  return indexed;
}

/** Imports `file` and returns the numbers for the report. */
export async function importD1(file, dataDir, appDir, say = () => {}) {
  if (!existsSync(file)) refuse(`no file ${file}`);
  const staged = Object.fromEntries(DATABASES.map((name) => [name, join(dataDir, `${name}.import-${process.pid}`)]));
  const clear = () => Object.values(staged).flatMap((path) => [path, path + "-wal", path + "-shm"]).forEach((path) => rmSync(path, { force: true }));
  clear();
  try {
    const report = await withFile(staged["forum.sqlite"], (forum) => withFile(staged["search.sqlite"], async (search) => {
      say("loading the export");
      loadExport(forum, file);
      const { applied } = applyMigrations(forum, join(appDir, "migrations"), say);
      applyMigrations(search, join(appDir, "migrations-search"));
      say("rebuilding search");
      const indexed = await rebuildSearch(forum, search);
      return {
        users: count(forum, "users"), posts: count(forum, "posts"), tables: count(forum, "sqlite_schema WHERE type = 'table'"),
        migrations: applied.length, indexed,
      };
    }));
    const { folder, putBack } = setAside(dataDir, "before-import", DATABASES);
    try {
      for (const name of DATABASES) renameSync(staged[name], join(dataDir, name));
    } catch (error) {
      putBack();
      throw error;
    }
    return { ...report, keptIn: folder };
  } finally {
    clear();
  }
}
