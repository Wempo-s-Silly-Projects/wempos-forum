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

// A D1-compatible database over Node's built-in SQLite, for running the
// unchanged worker on an ordinary Linux machine. It answers the same calls
// the forum makes on Cloudflare D1: prepare/bind/first/all/run/raw, batch
// (one transaction, all or nothing) and exec. The file is opened in WAL mode
// so the backup script can copy it while the forum keeps serving.
import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue, SQLOutputValue, StatementSync } from "node:sqlite";

type Row = Record<string, SQLOutputValue>;

export interface D1Meta {
  duration: number;
  changes: number;
  last_row_id: number;
  rows_read: number;
  rows_written: number;
  changed_db: boolean;
  size_after: number;
}

export interface D1Result {
  success: true;
  results: Row[];
  meta: D1Meta;
}

// D1 refuses undefined and stores booleans as 1/0; ArrayBuffers bind as blobs.
function normalizeBind(value: unknown): SQLInputValue {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value) && !(value instanceof Uint8Array)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return value as SQLInputValue;
}

// D1 accepts ?NNN numbered parameters; node:sqlite binds them positionally
// too, so a plain array works for both ? and ?1 styles.
export class SqliteStatement {
  readonly owner: SqliteD1;
  readonly sql: string;
  readonly params: SQLInputValue[];

  constructor(owner: SqliteD1, sql: string, params: SQLInputValue[] = []) {
    this.owner = owner;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): SqliteStatement {
    return new SqliteStatement(this.owner, this.sql, values.map(normalizeBind));
  }

  execute(): D1Result {
    const started = performance.now();
    const statement = this.owner.statement(this.sql);
    const meta = (changes: number, lastRowId: number, read: number): D1Meta => ({
      duration: performance.now() - started,
      changes,
      last_row_id: lastRowId,
      rows_read: read,
      rows_written: changes,
      changed_db: changes > 0,
      size_after: 0,
    });
    // D1 counts total_changes() around the statement, so rows written by
    // triggers and cascades count too; node:sqlite's own `changes` leaves
    // them out.
    const before = this.owner.totalChanges();
    if (statement.columns().length > 0) {
      // A statement can return rows AND write (INSERT ... RETURNING).
      const results = statement.all(...this.params).map((row) => ({ ...row }));
      const changes = this.owner.totalChanges() - before;
      const lastRowId = changes > 0 ? this.owner.lastRowId() : 0;
      return { success: true, results, meta: meta(changes, lastRowId, results.length) };
    }
    const info = statement.run(...this.params);
    return { success: true, results: [], meta: meta(this.owner.totalChanges() - before, Number(info.lastInsertRowid), 0) };
  }

  async first(column?: string): Promise<Row | SQLOutputValue | null> {
    const row = this.execute().results[0] ?? null;
    if (row === null) return null;
    if (column === undefined) return row;
    if (!(column in row)) throw new Error(`D1_COLUMN_NOTFOUND: Column not found (${column})`);
    return row[column] ?? null;
  }

  async all(): Promise<D1Result> {
    return this.execute();
  }

  async run(): Promise<D1Result> {
    return this.execute();
  }

  // Its own statement, not the cached one: rows come back as arrays, so two
  // columns with the same name both survive, as they do on D1.
  async raw(options?: { columnNames?: boolean }): Promise<unknown[][]> {
    const statement = this.owner.sqlite.prepare(this.sql);
    statement.setReturnArrays(true);
    const results = statement.all(...this.params) as unknown as unknown[][];
    if (options?.columnNames) return [statement.columns().map((column) => column.name), ...results];
    return results;
  }
}

export interface SqliteD1Options {
  readonly readOnly?: boolean;
}

export class SqliteD1 {
  readonly sqlite: DatabaseSync;
  readonly path: string;
  readonly #cache = new Map<string, StatementSync>();

  constructor(path: string, options: SqliteD1Options = {}) {
    this.path = path;
    this.sqlite = new DatabaseSync(path, { readOnly: Boolean(options.readOnly) });
    if (path !== ":memory:" && !options.readOnly) this.sqlite.exec("PRAGMA journal_mode = WAL");
    this.sqlite.exec("PRAGMA busy_timeout = 5000");
    this.sqlite.exec("PRAGMA synchronous = NORMAL");
    this.sqlite.exec("PRAGMA foreign_keys = ON");
  }

  // Prepared statements are cached; the forum reuses a few hundred texts.
  statement(sql: string): StatementSync {
    let statement = this.#cache.get(sql);
    if (!statement) {
      statement = this.sqlite.prepare(sql);
      if (this.#cache.size > 2000) this.#cache.clear();
      this.#cache.set(sql, statement);
    }
    return statement;
  }

  totalChanges(): number {
    return Number((this.statement("SELECT total_changes() AS n").get() as Row).n);
  }

  lastRowId(): number {
    return Number((this.statement("SELECT last_insert_rowid() AS n").get() as Row).n);
  }

  prepare(sql: string): SqliteStatement {
    return new SqliteStatement(this, sql);
  }

  // D1 runs a batch as one implicit transaction: any failure rolls it all back.
  async batch(statements: readonly SqliteStatement[]): Promise<D1Result[]> {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map((statement) => statement.execute());
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }

  async exec(sql: string): Promise<{ count: number; duration: number }> {
    const started = performance.now();
    this.sqlite.exec(sql);
    return { count: 1, duration: performance.now() - started };
  }

  // Hands back a sessions-API look-alike so code written for D1 read
  // replication still works; a single file has nothing to route.
  withSession(): SqliteD1 {
    return this;
  }

  close(): void {
    this.#cache.clear();
    this.sqlite.close();
  }
}
