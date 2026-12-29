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

// PostgreSQL driver for the ForumDb port (api/core/forum-db.ts). Batch 1 of
// the move off D1; see docs/off-cloudflare.md. Not wired into forumDb() yet:
// D1 stays the default until the SQL port is done and the migration test
// passes.
//
// It talks to a tiny client interface, so the real `pg` pool is one adapter
// away and tests can fake it (tests/helpers/pg.ts has the real one; the
// Worker bundle never imports `pg`).
//
// sqliteToPg() rewrites the SQLite-only forms the forum uses that have an
// exact Postgres twin. Anything it can't translate safely throws
// UnportedSqlError naming the construct, so a missed port fails loudly
// instead of returning wrong rows.

import type { ForumDb, ForumResult, ForumStatement } from "./forum-db.ts";

export interface PgQueryResult {
  readonly rows: Record<string, unknown>[];
  readonly rowCount: number | null;
}

export interface PgQueryable {
  query(text: string, values: unknown[]): Promise<PgQueryResult>;
}

// A connection pool: plain queries, plus one dedicated connection inside a
// transaction (BEGIN ... COMMIT, ROLLBACK on error).
export interface PgClient extends PgQueryable {
  transaction<T>(run: (tx: PgQueryable) => Promise<T>): Promise<T>;
}

// Turns `?` placeholders into `$1, $2, ...`. A `?` inside a quoted string,
// a quoted identifier, or a comment is left alone.
export function toPgSql(sql: string): string {
  let out = "";
  let n = 0;
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i] as string;
    const next = sql[i + 1];
    if (ch === "'" || ch === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === ch) {
          if (sql[j + 1] === ch) { j += 2; continue; }
          break;
        }
        j += 1;
      }
      out += sql.slice(i, j + 1);
      i = j + 1;
    } else if (ch === "-" && next === "-") {
      const end = sql.indexOf("\n", i);
      const stop = end === -1 ? sql.length : end;
      out += sql.slice(i, stop);
      i = stop;
    } else if (ch === "/" && next === "*") {
      const end = sql.indexOf("*/", i + 2);
      const stop = end === -1 ? sql.length : end + 2;
      out += sql.slice(i, stop);
      i = stop;
    } else if (ch === "?") {
      n += 1;
      out += `$${n}`;
      i += 1;
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

const STRFTIME_FORMATS: Readonly<Record<string, string>> = {
  "%Y": "YYYY", "%m": "MM", "%d": "DD", "%H": "HH24", "%M": "MI", "%S": "SS", "%j": "DDD",
};

function pgFormat(sqliteFormat: string): string {
  return sqliteFormat.replace(/%./g, (token) => {
    const mapped = STRFTIME_FORMATS[token];
    if (mapped === undefined) throw new UnportedSqlError(`strftime format ${token}`);
    return mapped;
  });
}

// SQLite-only constructs with no safe mechanical twin. Each one is ported
// by hand at its call site.
const UNPORTED: readonly (readonly [RegExp, string])[] = [
  [/\bINSERT\s+OR\s+(REPLACE|ROLLBACK|ABORT|FAIL)\b/i, "INSERT OR REPLACE/ROLLBACK/ABORT/FAIL"],
  [/\bREPLACE\s+INTO\b/i, "REPLACE INTO"],
  [/\bjson_each\s*\(/i, "json_each()"],
  [/\bjson_extract\s*\(/i, "json_extract()"],
  [/\bjson_group_(array|object)\s*\(/i, "json_group_array/object()"],
  [/\bCOLLATE\s+NOCASE\b/i, "COLLATE NOCASE"],
  [/\bGLOB\b/i, "GLOB"],
  [/\browid\b/i, "rowid"],
  [/\bchanges\s*\(\s*\)/i, "changes()"],
  [/\blast_insert_rowid\s*\(/i, "last_insert_rowid()"],
  [/\bMATCH\b/, "FTS5 MATCH"],
  [/\b(bm25|snippet|highlight)\s*\(/i, "FTS5 ranking functions"],
  [/\bstrftime\s*\(/i, "strftime() in an unsupported form"],
  [/\bPRAGMA\b/i, "PRAGMA"],
];

export class UnportedSqlError extends Error {
  constructor(construct: string) {
    super(`SQLite-only SQL with no Postgres port yet: ${construct}`);
    this.name = "UnportedSqlError";
  }
}

export interface PgSql {
  readonly text: string;
  // true when sqliteToPg added RETURNING * only to learn the new row's id:
  // the rows are then hidden from `results`, matching D1.
  readonly addedReturning: boolean;
}

function insertBeforeReturning(sql: string, clause: string): string {
  const match = /\bRETURNING\b/i.exec(sql);
  if (match === null) return `${sql} ${clause}`;
  return `${sql.slice(0, match.index)}${clause} ${sql.slice(match.index)}`;
}

export function sqliteToPg(sql: string): PgSql {
  let text = sql.trim().replace(/;\s*$/, "");
  text = text.replace(/strftime\(\s*'%s'\s*,\s*'now'\s*\)/gi, "CAST(EXTRACT(EPOCH FROM now()) AS bigint)");
  text = text.replace(
    /strftime\(\s*'([^']+)'\s*,\s*'now'\s*(?:,\s*'([-+]?\d+) (day|days|hour|hours)'\s*)?\)/gi,
    (_all, format: string, amount: string | undefined, unit: string | undefined) => {
      const shifted = amount === undefined ? "" : ` + interval '${Number(amount)} ${String(unit)}'`;
      return `to_char((now() AT TIME ZONE 'UTC')${shifted}, '${pgFormat(format)}')`;
    },
  );
  text = text.replace(
    /strftime\(\s*'([^']+)'\s*,\s*([A-Za-z_][\w.]*)\s*,\s*'unixepoch'\s*\)/gi,
    (_all, format: string, column: string) => `to_char(to_timestamp(${column}) AT TIME ZONE 'UTC', '${pgFormat(format)}')`,
  );
  // SQLite's INDEXED BY is a planner hint only (same rows either way);
  // Postgres has no hints, so it is dropped.
  text = text.replace(/\s+INDEXED\s+BY\s+[A-Za-z_]\w*/gi, "");
  text = text.replace(/\binstr\s*\(/gi, "strpos(");
  // SQLite LIKE ignores case (for ASCII); Postgres LIKE does not.
  text = text.replace(/\bLIKE\b/g, "ILIKE").replace(/\blike\b/g, "ILIKE");
  let ignore = false;
  text = text.replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/i, () => { ignore = true; return "INSERT INTO"; });
  if (ignore) {
    if (/\bON\s+CONFLICT\b/i.test(text)) throw new UnportedSqlError("INSERT OR IGNORE together with ON CONFLICT");
    text = insertBeforeReturning(text, "ON CONFLICT DO NOTHING");
  }
  for (const [pattern, construct] of UNPORTED) {
    if (pattern.test(text)) throw new UnportedSqlError(construct);
  }
  // D1 reports the new row's id on every INSERT; Postgres only returns it
  // when asked.
  const addedReturning = /^\s*INSERT\b/i.test(text) && !/\bRETURNING\b/i.test(text);
  if (addedReturning) text = `${text} RETURNING *`;
  return { text, addedReturning };
}

// Same contract as D1: undefined is an error, booleans become 1/0 (the schema
// keeps integer flags), everything else passes through.
function normalizeBind(value: unknown): unknown {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

class PgStatement implements ForumStatement {
  readonly #db: PgForumDb;
  readonly sql: string;
  readonly params: unknown[];

  constructor(db: PgForumDb, sql: string, params: unknown[] = []) {
    this.#db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): ForumStatement {
    return new PgStatement(this.#db, this.sql, values.map(normalizeBind));
  }

  async execute(target: PgQueryable): Promise<ForumResult<never>> {
    const { text, addedReturning } = sqliteToPg(this.sql);
    const result = await target.query(toPgSql(text), this.params);
    // D1's last_row_id is the last inserted row.
    const last = result.rows[result.rows.length - 1];
    const id = last === undefined ? undefined : Number(last.id);
    const rows = addedReturning ? [] : result.rows;
    return {
      success: true,
      results: rows as never[],
      meta: {
        changes: result.rowCount ?? 0,
        last_row_id: id !== undefined && Number.isFinite(id) ? id : undefined,
        rows_read: rows.length,
      },
    };
  }

  async first<T = unknown>(column?: string): Promise<T | null> {
    const { results } = await this.execute(this.#db.client);
    const row = results[0] as Record<string, unknown> | undefined;
    if (row === undefined) return null;
    return (column === undefined ? row : (row[column] ?? null)) as T;
  }

  async all<T = Record<string, unknown>>(): Promise<ForumResult<T>> {
    return await this.execute(this.#db.client);
  }

  async run<T = Record<string, unknown>>(): Promise<ForumResult<T>> {
    return this.all<T>();
  }
}

export class PgForumDb implements ForumDb {
  readonly client: PgClient;

  constructor(client: PgClient) {
    this.client = client;
  }

  prepare(sql: string): ForumStatement {
    return new PgStatement(this, sql);
  }

  // One transaction, like a D1 batch: any failure rolls every statement back.
  async batch<T = unknown>(statements: ForumStatement[]): Promise<ForumResult<T>[]> {
    return this.client.transaction(async (tx) => {
      const results: ForumResult<T>[] = [];
      for (const statement of statements) {
        if (!(statement instanceof PgStatement)) throw new TypeError("batch() only takes statements from the same database");
        results.push(await statement.execute(tx));
      }
      return results;
    });
  }

  async exec(sql: string): Promise<unknown> {
    return this.client.query(sql, []);
  }
}
