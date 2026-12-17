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

// The D1 -> Turso move (5.x -> 6.x migration period, docs/off-cloudflare.md).
//   pnpm turso:load <d1-export.sql> <out.db>   build a SQLite file from `wrangler d1 export`
//   pnpm turso:migrate [--dir <migrations>] [--url <url>] [--dry-run]
//   pnpm turso:check <url> [<other url>]       integrity, FK check, row counts (and diff)
// A <url> is file:<path> or the Turso libsql:// URL. Remote URLs read the token
// from TURSO_AUTH_TOKEN; migrate defaults to TURSO_DATABASE_URL. Nothing here
// prints the token or any row data, only table names and counts.
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createClient, type Client } from "@libsql/client";

// Same table wrangler keeps, so either tool can carry on after the other.
export const MIGRATIONS_TABLE_SQL =
  "CREATE TABLE IF NOT EXISTS d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)";

export function migrationFiles(dir: string): string[] {
  return readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
}

async function appliedNames(client: Client): Promise<Set<string>> {
  await client.execute(MIGRATIONS_TABLE_SQL);
  const { rows } = await client.execute("SELECT name FROM d1_migrations");
  return new Set(rows.map((row) => String(row.name)));
}

export async function pendingMigrations(client: Client, dir: string): Promise<string[]> {
  const applied = await appliedNames(client);
  return migrationFiles(dir).filter((name) => !applied.has(name));
}

// One transaction per file: its statements and its d1_migrations row land
// together or not at all. Then NAME-PRESENCE: the name must be there after.
export async function applyMigrations(client: Client, dir: string): Promise<string[]> {
  const done: string[] = [];
  for (const name of await pendingMigrations(client, dir)) {
    const tx = await client.transaction("write");
    try {
      await tx.executeMultiple(readFileSync(join(dir, name), "utf8"));
      await tx.execute({ sql: "INSERT INTO d1_migrations (name) VALUES (?)", args: [name] });
      await tx.commit();
    } finally {
      tx.close();
    }
    if (!(await appliedNames(client)).has(name)) throw new Error(`${name} applied but its name is missing from d1_migrations`);
    done.push(name);
  }
  return done;
}

// `wrangler d1 execute --file` rejects the export (rows up to 3.8 MB);
// node:sqlite takes it whole. Refuses to touch an existing file.
export function loadDump(dumpPath: string, outPath: string): void {
  if (existsSync(outPath)) throw new Error(`${outPath} already exists; pick a new file`);
  // The export inserts rows before some parent tables exist (gc_channels):
  // load with FK enforcement off, then health() runs PRAGMA foreign_key_check.
  const db = new DatabaseSync(outPath, { enableForeignKeyConstraints: false });
  try {
    db.exec(readFileSync(dumpPath, "utf8"));
  } catch (error) {
    db.close();
    for (const suffix of ["", "-wal", "-shm"]) rmSync(outPath + suffix, { force: true });
    throw error;
  }
  db.close();
}

export interface Health {
  integrity: string;
  foreignKeyViolations: number;
  counts: Record<string, number>;
}

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;

export async function health(client: Client): Promise<Health> {
  const integrity = String((await client.execute("PRAGMA integrity_check")).rows[0]?.[0] ?? "no answer");
  const foreignKeyViolations = (await client.execute("PRAGMA foreign_key_check")).rows.length;
  const tables = await client.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY name",
  );
  const counts: Record<string, number> = {};
  for (const row of tables.rows) {
    const name = String(row.name);
    counts[name] = Number((await client.execute(`SELECT COUNT(*) AS n FROM ${quote(name)}`)).rows[0]?.n ?? 0);
  }
  return { integrity, foreignKeyViolations, counts };
}

export function countDiffs(a: Record<string, number>, b: Record<string, number>): string[] {
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return names.filter((name) => a[name] !== b[name]).map((name) => `${name}: ${a[name] ?? "missing"} vs ${b[name] ?? "missing"}`);
}

export function openDb(url: string): Client {
  const authToken = url.startsWith("file:") ? undefined : process.env.TURSO_AUTH_TOKEN;
  return createClient({ url, intMode: "number", ...(authToken ? { authToken } : {}) });
}

function flag(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

async function main(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  if (command === "load" && rest[0] && rest[1]) {
    loadDump(rest[0], rest[1]);
    const report = await health(openDb("file:" + rest[1]));
    process.stdout.write(`loaded: integrity ${report.integrity}, ${report.foreignKeyViolations} FK violations, ${Object.keys(report.counts).length} tables\n`);
    return report.integrity === "ok" && report.foreignKeyViolations === 0 ? 0 : 1;
  }
  if (command === "migrate") {
    const url = flag(rest, "--url") ?? process.env.TURSO_DATABASE_URL;
    if (!url) throw new Error("set TURSO_DATABASE_URL or pass --url");
    const dir = resolve(flag(rest, "--dir") ?? "migrations");
    const client = openDb(url);
    const names = rest.includes("--dry-run") ? await pendingMigrations(client, dir) : await applyMigrations(client, dir);
    process.stdout.write(`${rest.includes("--dry-run") ? "pending" : "applied"}: ${names.length ? names.join(", ") : "none"}\n`);
    return 0;
  }
  if (command === "check" && rest[0]) {
    const first = await health(openDb(rest[0]));
    process.stdout.write(`integrity ${first.integrity}, ${first.foreignKeyViolations} FK violations, ${Object.keys(first.counts).length} tables\n`);
    let ok = first.integrity === "ok" && first.foreignKeyViolations === 0;
    if (rest[1]) {
      const diffs = countDiffs(first.counts, (await health(openDb(rest[1]))).counts);
      process.stdout.write(diffs.length ? `row counts differ:\n  ${diffs.join("\n  ")}\n` : "row counts match on every table\n");
      ok &&= diffs.length === 0;
    }
    return ok ? 0 : 1;
  }
  process.stderr.write("usage: turso.ts load <dump.sql> <out.db> | migrate [--dir d] [--url u] [--dry-run] | check <url> [<url>]\n");
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
