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

// `pnpm handover:restore <backup>`: puts a backup back into LOCAL D1.
//   <backup>                a .tar.age or .tar from handover:backup, or a bare
//                           forum .sql dump / .sqlite file
//   --identity FILE         age identity (secret key) that opens a .tar.age;
//                           left out, age asks for the passphrase
//   --persist-to DIR        local wrangler state to restore into
//                           (default .wrangler/state, which `pnpm dev` uses)
//   --replace               allow replacing a local database that has data
//   --d1-sql FILE           also write the backup as SQL that an EMPTY remote
//                           D1 database accepts (big rows split under D1's
//                           100 KB statement limit, parents before children).
//                           This script never touches a remote database: a
//                           person loads that file by hand, see RUNBOOK.md,
//                           "Put the data back online".
// It checks the copy against its manifest, applies newer migrations, and
// rebuilds the local search index. Values never reach the screen.
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { publicChainSql } from "../../api/core/visibility.ts";
import { maskSpoilers } from "../../api/core/spoilers.ts";
import { health, loadDump, snapshot, userTables, writeRemoteSql, type Snapshot } from "./dump.ts";
import { ROOT, dropTempDir, fail, flag, has, isMain, localD1File, main, parseArgs, removeSqlite, run, say, seconds, sha256File, tempDir, wrangler } from "./lib.ts";

export const FORUM_DB_NAME = "wempo-forum-data";
export const SEARCH_DB_NAME = "wempo-forum-search";

export interface Manifest {
  readonly file: string;
  readonly sha256: string;
  readonly tables: Record<string, number>;
  readonly lastMigration: string | null;
  readonly created?: string;
  readonly source?: string;
}

// Opens the backup into `work`; returns the database file and its manifest.
export async function unpack(input: string, work: string, identity?: string): Promise<{ file: string; manifest: Manifest | null }> {
  let tar = input;
  if (input.endsWith(".age")) {
    if (!has("age")) fail("age isn't installed (macOS: brew install age; Fedora: sudo dnf install age)");
    tar = join(work, "backup.tar");
    run("age", ["--decrypt", ...(identity ? ["--identity", identity] : []), "--output", tar, input], { stdio: identity ? "pipe" : ["inherit", "pipe", "pipe"] });
  }
  if (tar.endsWith(".tar")) {
    run("tar", ["-xf", tar, "-C", work]);
    const manifest = JSON.parse(readFileSync(join(work, "manifest.json"), "utf8")) as Manifest;
    if (!["forum.sql", "forum.sqlite"].includes(manifest.file)) fail("the manifest names an unexpected file");
    const file = join(work, manifest.file);
    const sum = await sha256File(file);
    if (sum !== manifest.sha256) fail("the backup's checksum doesn't match its manifest: the file is damaged");
    return { file, manifest };
  }
  if ([".sql", ".sqlite", ".sqlite3"].some((end) => input.endsWith(end))) return { file: input, manifest: null };
  fail("don't know how to open " + input + " (expected .tar.age, .tar, .sql or .sqlite)");
}

export function compareTables(expected: Record<string, number>, got: Snapshot): string[] {
  const problems: string[] = [];
  for (const [table, count] of Object.entries(expected)) {
    if (got.tables[table] !== count) problems.push(table + ": expected " + count + ", got " + (got.tables[table] ?? "missing"));
  }
  return problems;
}

// Rebuilds the FTS index the same way the owner's backfill button does:
// every publicly visible post, spoilers masked.
export function rebuildSearch(forumPath: string, searchPath: string): number {
  const forum = new DatabaseSync(forumPath, { readOnly: true });
  const search = new DatabaseSync(searchPath);
  try {
    const rows = forum.prepare("SELECT p.id, p.body FROM posts p WHERE " + publicChainSql("p")).all() as { id: number; body: string | null }[];
    search.exec("BEGIN");
    search.exec("DELETE FROM post_search");
    const insert = search.prepare("INSERT INTO post_search(rowid, body) VALUES (?, ?)");
    for (const row of rows) insert.run(row.id, maskSpoilers(String(row.body ?? "")));
    search.exec("COMMIT");
    return rows.length;
  } finally {
    forum.close();
    search.close();
  }
}

// True when the local forum database holds members or posts. An empty,
// freshly migrated one (from `pnpm setup:local`) is fine to replace.
export function hasData(path: string): boolean {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const tables = new Set(userTables(db));
    return ["users", "posts"].some((table) => tables.has(table) && Boolean(db.prepare("SELECT 1 FROM " + table + " LIMIT 1").get()));
  } finally {
    db.close();
  }
}

export async function restore(argv: readonly string[]): Promise<Snapshot> {
  const args = parseArgs(argv);
  const started = performance.now();
  const input = args.rest[0];
  if (!input || !existsSync(input)) fail("give the backup file to restore, e.g. pnpm handover:restore ~/wempos-forum-backups/wempos-forum-production-....tar.age");
  const persist = resolve(flag(args, "persist-to") ?? join(ROOT, ".wrangler", "state"));
  // Before anything is decrypted: is there a local database to protect?
  const forumPath = localD1File("FORUM_DB", persist);
  if (hasData(forumPath) && args.flags.get("replace") !== true) fail("the local forum database already has data; pass --replace to overwrite it (or use another --persist-to)");
  const work = tempDir("wf-restore-");
  try {
    say("1/5 opening " + input + " ...");
    const { file, manifest } = await unpack(resolve(input), work, flag(args, "identity"));
    if (manifest) say("  taken " + manifest.created + " from " + manifest.source + ", last migration " + manifest.lastMigration);
    say("2/5 loading into local D1 at " + persist + " ...");
    removeSqlite(forumPath);
    if (file.endsWith(".sql")) loadDump(file, forumPath); else copyFileSync(file, forumPath);
    const ok = health(forumPath);
    if (ok.integrity !== "ok") fail("restored database failed the integrity check: " + ok.integrity);
    const loaded = snapshot(forumPath);
    if (manifest) {
      const problems = compareTables(manifest.tables, loaded);
      if (problems.length > 0) fail("row counts differ from the manifest:\n  " + problems.slice(0, 10).join("\n  "));
      say("  row counts match the manifest in all " + Object.keys(manifest.tables).length + " tables");
    }
    const d1Sql = flag(args, "d1-sql");
    if (d1Sql) {
      const made = writeRemoteSql(forumPath, resolve(d1Sql));
      say("  wrote " + d1Sql + ": " + made.statements + " statements, " + made.split + " big rows split (load it by hand, RUNBOOK step 9; it is NOT encrypted, so delete it afterwards)");
    }
    say("3/5 applying newer migrations locally ...");
    wrangler(["d1", "migrations", "apply", FORUM_DB_NAME, "--local", "--persist-to", persist]);
    const after = snapshot(forumPath);
    say("4/5 rebuilding the local search index ...");
    const searchPath = localD1File("SEARCH_DB", persist);
    wrangler(["d1", "migrations", "apply", SEARCH_DB_NAME, "--local", "--persist-to", persist]);
    const indexed = rebuildSearch(forumPath, searchPath);
    say("5/5 done in " + seconds(started) + " s: " + (after.tables.users ?? 0) + " users, " + (after.tables.posts ?? 0) + " posts, " + indexed + " posts searchable, last migration " + after.lastMigration);
    return after;
  } finally {
    dropTempDir(work);
  }
}

if (isMain(import.meta.url)) {
  process.chdir(ROOT);
  await main(async () => { await restore(process.argv.slice(2)); });
}
