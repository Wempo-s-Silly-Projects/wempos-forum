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

// A database that answers the calls the forum makes on Cloudflare D1, on top
// of Node's own SQLite: prepare/bind/first/all/run/raw, batch (one
// transaction) and exec. The file is in WAL mode, so a backup can copy it
// while the forum keeps serving.
import { DatabaseSync } from "node:sqlite";

// The forum uses a few hundred different SQL texts.
const MAX_CACHED_STATEMENTS = 2000;

const PRAGMAS = Object.freeze(["busy_timeout = 5000", "synchronous = NORMAL", "foreign_keys = ON"]);

// D1 refuses undefined, stores booleans as 1 and 0, and takes any buffer as a
// blob.
function bindable(value) {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value) && !(value instanceof Uint8Array)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return value;
}

class SqliteStatement {
  #owner;

  constructor(owner, sql, params = []) {
    this.#owner = owner;
    this.sql = sql;
    this.params = params;
  }

  bind(...values) {
    return new SqliteStatement(this.#owner, this.sql, values.map(bindable));
  }

  /**
   * Runs it now. meta.changes is the difference in total_changes(), as on D1:
   * rows written by triggers and cascades count too, which node:sqlite's own
   * `changes` leaves out.
   */
  runSync() {
    const started = performance.now();
    const statement = this.#owner.statement(this.sql);
    // A statement can return rows and write too (INSERT ... RETURNING).
    const returnsRows = statement.columns().length > 0;
    const before = this.#owner.totalChanges();
    const results = returnsRows ? statement.all(...this.params).map((row) => ({ ...row })) : [];
    if (!returnsRows) statement.run(...this.params);
    const changes = this.#owner.totalChanges() - before;
    return {
      success: true,
      results,
      meta: {
        duration: performance.now() - started,
        changes,
        last_row_id: returnsRows && !changes ? 0 : this.#owner.lastRowId(),
        rows_read: results.length,
        rows_written: changes,
        changed_db: changes > 0,
        size_after: 0,
      },
    };
  }

  async first(column) {
    const [row] = this.runSync().results;
    if (!row) return null;
    if (column === undefined) return row;
    if (!Object.hasOwn(row, column)) throw new Error(`D1_COLUMN_NOTFOUND: Column not found (${column})`);
    return row[column];
  }

  async all() {
    return this.runSync();
  }

  async run() {
    return this.runSync();
  }

  /** Rows as arrays, so two columns with one name both survive. */
  async raw({ columnNames = false } = {}) {
    // Not the shared statement: this setting would stick to it.
    const statement = this.#owner.sqlite.prepare(this.sql);
    statement.setReturnArrays(true);
    const values = statement.all(...this.params);
    return columnNames ? [statement.columns().map(({ name }) => name), ...values] : values;
  }
}

export class SqliteD1 {
  #statements = new Map();

  constructor(path, { readOnly = false } = {}) {
    this.path = path;
    this.sqlite = new DatabaseSync(path, { readOnly });
    if (path !== ":memory:" && !readOnly) this.sqlite.exec("PRAGMA journal_mode = WAL");
    for (const pragma of PRAGMAS) this.sqlite.exec(`PRAGMA ${pragma}`);
  }

  /** The prepared statement for this text, kept for next time. */
  statement(sql) {
    const known = this.#statements.get(sql);
    if (known) return known;
    if (this.#statements.size >= MAX_CACHED_STATEMENTS) this.#statements.clear();
    const statement = this.sqlite.prepare(sql);
    this.#statements.set(sql, statement);
    return statement;
  }

  totalChanges() {
    return Number(this.statement("SELECT total_changes() AS n").get().n);
  }

  lastRowId() {
    return Number(this.statement("SELECT last_insert_rowid() AS n").get().n);
  }

  prepare(sql) {
    return new SqliteStatement(this, sql);
  }

  /** All or nothing. Never pauses, so two batches can't end up in each other. */
  async batch(statements) {
    return this.transaction(() => statements.map((statement) => statement.runSync()));
  }

  /** Runs `work` (not async) in one transaction. */
  transaction(work) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.sqlite.exec("COMMIT");
      return result;
    } catch (error) {
      // After some errors SQLite has already rolled back by itself.
      if (this.sqlite.isTransaction) this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }

  async exec(sql) {
    const started = performance.now();
    this.sqlite.exec(sql);
    return { count: 1, duration: performance.now() - started };
  }

  /** D1's sessions pick a replica to read from. One file has only itself. */
  withSession() {
    return this;
  }

  close() {
    this.#statements.clear();
    this.sqlite.close();
  }
}
