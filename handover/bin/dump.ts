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

// Reading and checking database copies for the hand-over kit: load a
// `wrangler d1 export` dump into a plain sqlite file, count it, check it, and
// write it back out as SQL that a fresh remote D1 database accepts.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { removeSqlite } from "./lib.ts";

// D1 refuses statements over 100,000 bytes; stay well under.
export const MAX_STATEMENT_BYTES = 90_000;
const PIECE_BYTES = 40_000;
// D1's own bookkeeping, never copied.
const SKIP_TABLES = /^(sqlite_|_cf_|d1_kv)/i;

export interface Snapshot {
  readonly tables: Record<string, number>;
  readonly lastMigration: string | null;
  readonly migrations: number;
}

export function loadDump(dumpPath: string, dbPath: string): void {
  removeSqlite(dbPath);
  // A D1 export writes child rows before some parent tables exist, which
  // only loads with foreign keys off (D1 and the sqlite3 CLI default to off;
  // node:sqlite defaults to on). health() checks them afterwards.
  const db = new DatabaseSync(dbPath, { enableForeignKeyConstraints: false });
  try {
    db.exec(readFileSync(dumpPath, "utf8"));
  } finally {
    db.close();
  }
}

export function userTables(db: DatabaseSync): string[] {
  return (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
    .map((row) => row.name)
    .filter((name) => !SKIP_TABLES.test(name));
}

const quoteId = (name: string): string => '"' + name.replace(/"/g, '""') + '"';

export function snapshot(dbPath: string): Snapshot {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const tables: Record<string, number> = {};
    for (const name of userTables(db)) {
      tables[name] = Number((db.prepare("SELECT count(*) AS n FROM " + quoteId(name)).get() as { n: number }).n);
    }
    let lastMigration: string | null = null;
    let migrations = 0;
    if ("d1_migrations" in tables) {
      const row = db.prepare("SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1").get() as { name?: string } | undefined;
      lastMigration = row?.name ?? null;
      migrations = tables.d1_migrations ?? 0;
    }
    return { tables, lastMigration, migrations };
  } finally {
    db.close();
  }
}

export interface Health {
  readonly integrity: string;
  readonly foreignKeyProblems: number;
}

export function health(dbPath: string): Health {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const integrity = String((db.prepare("PRAGMA integrity_check").get() as Record<string, unknown>).integrity_check);
    const foreignKeyProblems = db.prepare("PRAGMA foreign_key_check").all().length;
    return { integrity, foreignKeyProblems };
  } finally {
    db.close();
  }
}

// Tables ordered so a parent always comes before the tables that point at it.
export function parentFirst(db: DatabaseSync, tables: readonly string[]): string[] {
  const known = new Set(tables);
  const parents = new Map<string, Set<string>>();
  for (const table of tables) {
    const refs = db.prepare("PRAGMA foreign_key_list(" + quoteId(table) + ")").all() as { table: string }[];
    parents.set(table, new Set(refs.map((ref) => ref.table).filter((name) => known.has(name) && name !== table)));
  }
  const done: string[] = [];
  const placed = new Set<string>();
  const visit = (table: string, path: Set<string>): void => {
    if (placed.has(table) || path.has(table)) return;
    path.add(table);
    for (const parent of parents.get(table) ?? []) visit(parent, path);
    path.delete(table);
    placed.add(table);
    done.push(table);
  };
  for (const table of [...tables].sort()) visit(table, new Set());
  return done;
}

export function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number" || typeof value === "bigint") return String(value);
  if (value instanceof Uint8Array) return "X'" + Buffer.from(value).toString("hex") + "'";
  return "'" + String(value).replace(/'/g, "''") + "'";
}

// Splits one big text or blob value into literals small enough for D1.
function literalPieces(value: string | Uint8Array): string[] {
  if (value instanceof Uint8Array) {
    const hex = Buffer.from(value).toString("hex");
    const step = PIECE_BYTES - (PIECE_BYTES % 2);
    const parts: string[] = [];
    for (let at = 0; at < hex.length; at += step) parts.push("X'" + hex.slice(at, at + step) + "'");
    return parts;
  }
  const parts: string[] = [];
  const chars = [...value];
  for (let at = 0; at < chars.length; at += PIECE_BYTES / 4) parts.push(sqlLiteral(chars.slice(at, at + PIECE_BYTES / 4).join("")));
  return parts;
}

function rowStatements(table: string, columns: readonly string[], keys: readonly string[], row: Record<string, unknown>): string[] {
  const values = columns.map((column) => row[column]);
  const insert = (vals: readonly string[]) => "INSERT INTO " + quoteId(table) + " (" + columns.map(quoteId).join(",") + ") VALUES(" + vals.join(",") + ");";
  const literals = values.map(sqlLiteral);
  const whole = insert(literals);
  if (Buffer.byteLength(whole) <= MAX_STATEMENT_BYTES) return [whole];
  if (keys.length === 0) throw new Error("row in " + table + " is too big for D1 and the table has no key to rebuild it by");
  const where = keys.map((key) => quoteId(key) + " = " + sqlLiteral(row[key])).join(" AND ");
  const updates: string[] = [];
  const small = values.map((value, index) => {
    const big = (typeof value === "string" || value instanceof Uint8Array) && Buffer.byteLength((literals[index] ?? "NULL")) > PIECE_BYTES;
    if (!big) return (literals[index] ?? "NULL");
    const isBlob = value instanceof Uint8Array;
    for (const piece of literalPieces(value)) {
      const joined = quoteId((columns[index] ?? "")) + " || " + piece;
      updates.push("UPDATE " + quoteId(table) + " SET " + quoteId((columns[index] ?? "")) + " = " + (isBlob ? "CAST(" + joined + " AS BLOB)" : joined) + " WHERE " + where + ";");
    }
    return isBlob ? "X''" : "''";
  });
  return [insert(small), ...updates];
}

export interface RemoteSqlResult {
  readonly statements: number;
  readonly split: number;
}

// Writes SQL for an EMPTY remote D1: tables parent-first, rows, then indexes,
// views and triggers (last, so restoring rows doesn't fire them).
export function writeRemoteSql(dbPath: string, outPath: string): RemoteSqlResult {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const out: string[] = ["PRAGMA defer_foreign_keys = TRUE;"];
  let split = 0;
  try {
    const tables = parentFirst(db, userTables(db));
    const ddl = new Map((db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table'").all() as { name: string; sql: string }[]).map((r) => [r.name, r.sql]));
    for (const table of tables) out.push(ddl.get(table) + ";");
    for (const table of tables) {
      const info = db.prepare("PRAGMA table_info(" + quoteId(table) + ")").all() as { name: string; pk: number }[];
      const columns = info.map((col) => col.name);
      const keys = info.filter((col) => col.pk > 0).sort((a, b) => a.pk - b.pk).map((col) => col.name);
      const keyed = keys.length > 0 ? keys : ["rowid"];
      const select = db.prepare("SELECT " + (keys.length > 0 ? "" : "rowid, ") + "* FROM " + quoteId(table));
      for (const row of select.iterate() as Iterable<Record<string, unknown>>) {
        const statements = rowStatements(table, keys.length > 0 ? columns : ["rowid", ...columns], keyed, row);
        if (statements.length > 1) split++;
        out.push(...statements);
      }
    }
    const rest = db.prepare("SELECT sql FROM sqlite_master WHERE type IN ('index', 'view', 'trigger') AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'index' THEN 0 WHEN 'view' THEN 1 ELSE 2 END, name").all() as { sql: string }[];
    for (const row of rest) out.push(row.sql + ";");
  } finally {
    db.close();
  }
  for (const statement of out) {
    if (Buffer.byteLength(statement) > MAX_STATEMENT_BYTES + 1000) throw new Error("a statement is still too big for D1: " + statement.slice(0, 80));
  }
  writeFileSync(outPath, out.join("\n") + "\n", { mode: 0o600 });
  return { statements: out.length, split };
}

// One SHA-256 per table over every row in key order: two copies with equal
// digests hold the same data, byte for byte.
export function digests(dbPath: string): Record<string, string> {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const out: Record<string, string> = {};
    for (const table of userTables(db)) {
      const info = db.prepare("PRAGMA table_info(" + quoteId(table) + ")").all() as { name: string; pk: number }[];
      const keys = info.filter((col) => col.pk > 0).sort((a, b) => a.pk - b.pk).map((col) => quoteId(col.name));
      const order = keys.length > 0 ? keys.join(", ") : "rowid";
      const hash = createHash("sha256");
      for (const row of db.prepare("SELECT * FROM " + quoteId(table) + " ORDER BY " + order).iterate() as Iterable<Record<string, unknown>>) {
        hash.update(info.map((col) => sqlLiteral(row[col.name])).join("\u0001") + "\u0002");
      }
      out[table] = hash.digest("hex");
    }
    return out;
  } finally {
    db.close();
  }
}
