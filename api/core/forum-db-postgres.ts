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
// away and tests can fake it. Known gaps, closed in later batches:
//   - last_row_id is only set when the statement itself RETURNs an `id`;
//     call sites that read meta.last_row_id move to `RETURNING id` first.
//   - SQLite-only SQL (INSERT OR IGNORE, strftime, json_each, FTS5 MATCH) is
//     not translated here; it gets per-construct helpers, not a rewriter.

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
    const result = await target.query(toPgSql(this.sql), this.params);
    const first = result.rows[0];
    const id = first === undefined ? undefined : Number(first.id);
    return {
      success: true,
      results: result.rows as never[],
      meta: {
        changes: result.rowCount ?? 0,
        last_row_id: id !== undefined && Number.isFinite(id) ? id : undefined,
        rows_read: result.rows.length,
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
    return (await this.execute(this.#db.client)) as unknown as ForumResult<T>;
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
        results.push((await statement.execute(tx)) as unknown as ForumResult<T>);
      }
      return results;
    });
  }

  async exec(sql: string): Promise<unknown> {
    return this.client.query(sql, []);
  }
}
