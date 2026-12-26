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

// The libSQL driver for the database port: Turso in production (over HTTP,
// @libsql/client/web), a local libSQL engine in tests. libSQL speaks the same
// SQL as D1, so this file only maps result shapes; no SQL is rewritten.
//
// D1 behaviour it copies on purpose (tests/helpers/d1.js is the referee):
// - binding undefined throws D1_TYPE_ERROR; booleans bind as 1/0;
// - rows are plain objects keyed by column name;
// - first(column) gives that column of the first row, or null;
// - meta.changes / meta.last_row_id are plain numbers;
// - batch() is one transaction: any failure rolls every statement back.
// Blobs come back as Uint8Array (what the node:sqlite fake returns too).

export function toLibsqlValue(value) {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value === null || ["string", "number", "bigint"].includes(typeof value)) return value;
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) return value;
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof Date) return value.toISOString();
  throw new TypeError(`D1_TYPE_ERROR: Type '${typeof value}' not supported for value '${String(value)}'`);
}

const fromLibsqlValue = (value) => (value instanceof ArrayBuffer ? new Uint8Array(value) : value);

/** A libSQL ResultSet's rows as plain objects keyed by column name. */
export function rowsToObjects(result) {
  return result.rows.map((row) =>
    Object.fromEntries(result.columns.map((name, index) => [name, fromLibsqlValue(row[index] ?? null)])));
}

function toResult(result) {
  return {
    success: true,
    results: rowsToObjects(result),
    meta: {
      changes: result.rowsAffected,
      last_row_id: result.lastInsertRowid === undefined ? 0 : Number(result.lastInsertRowid),
    },
  };
}

export class LibsqlStatement {
  constructor(owner, sql, args = []) {
    this.owner = owner;
    this.sql = sql;
    this.args = args;
  }

  bind(...values) {
    return new LibsqlStatement(this.owner, this.sql, values.map(toLibsqlValue));
  }

  toInStatement() {
    return { sql: this.sql, args: this.args };
  }

  async #execute() {
    return toResult(await this.owner.execute(this));
  }

  async first(column) {
    const { results } = await this.#execute();
    const row = results[0];
    if (row === undefined) return null;
    return column === undefined ? row : row[column] ?? null;
  }

  all() {
    return this.#execute();
  }

  run() {
    return this.#execute();
  }
}

// Reads whose answer can be reused within one request: plain SELECTs on the
// config tables only (site settings, module switches), which every route
// reads several times. Nothing else is memoised, so a re-check read after an
// await (the race guards) always sees the server.
const MEMO_READ = /^\s*SELECT\b/i;
const NOT_MEMO = /\b(INSERT|UPDATE|DELETE|REPLACE|RETURNING|random|randomblob)\b/i;
const MEMO_TABLES = new Set(["site_settings", "instance_modules"]);

function readsOnlyConfig(sql) {
  const tables = [...sql.matchAll(/\b(?:FROM|JOIN)\s+([A-Za-z_][A-Za-z0-9_]*)/gi)].map((match) => match[1].toLowerCase());
  return tables.length > 0 && tables.every((table) => MEMO_TABLES.has(table));
}

function memoKey(statement) {
  if (!MEMO_READ.test(statement.sql) || NOT_MEMO.test(statement.sql) || !readsOnlyConfig(statement.sql)) return null;
  const args = Array.isArray(statement.args) ? statement.args : [];
  if (args.some((value) => value instanceof Uint8Array || value instanceof ArrayBuffer)) return null;
  const parts = args.map((value) => (typeof value === "bigint" ? "n" + value.toString() : JSON.stringify(value)));
  return statement.sql + "\u0000" + parts.join("\u0000");
}

export class LibsqlForumDb {
  /**
   * @param {{ execute: Function, batch: Function, executeMultiple: Function }} client
   * @param {{ memoReads?: boolean }} [options]
   */
  constructor(client, options = {}) {
    this.client = client;
    // Per-request copies answer a repeated identical read from memory; any
    // write in the same request empties it. The shared copy keeps nothing.
    this.reads = options.memoReads ? new Map() : null;
    // Calls made to the server. Over HTTP each is a fetch, and a free-plan
    // Worker gets 50 fetches per request, so tests watch this number.
    this.stats = { roundTrips: 0, parent: null };
  }

  forRequest() {
    return LibsqlForumDb.requestView(this);
  }

  // A per-request view: same client, its own memo and its own round-trip
  // count, which also adds up into the handle it was made from. Built on the
  // prototype chain so anything patched onto the shared handle still applies.
  static requestView(shared) {
    const view = Object.create(shared);
    Object.defineProperty(view, "reads", { value: new Map() });
    Object.defineProperty(view, "stats", { value: { roundTrips: 0, parent: shared.stats } });
    return view;
  }

  countTrip() {
    for (let stats = this.stats; stats; stats = stats.parent) stats.roundTrips += 1;
  }

  get roundTrips() {
    return this.stats.roundTrips;
  }

  execute(statement) {
    const key = this.reads ? memoKey(statement) : null;
    if (key === null) {
      this.reads?.clear();
      this.countTrip();
      return this.client.execute(statement.toInStatement());
    }
    const cached = this.reads.get(key);
    if (cached) return cached;
    this.countTrip();
    const pending = this.client.execute(statement.toInStatement());
    this.reads.set(key, pending);
    pending.catch(() => this.reads.delete(key));
    return pending;
  }

  prepare(sql) {
    return new LibsqlStatement(this, sql);
  }

  // One request to the server, run as one write transaction.
  async batch(statements) {
    const inStatements = statements.map((statement) => {
      if (!(statement instanceof LibsqlStatement)) throw new TypeError("batch() takes statements from this database");
      return statement.toInStatement();
    });
    this.reads?.clear();
    this.countTrip();
    const results = await this.client.batch(inStatements, "write");
    return results.map(toResult);
  }

  async exec(sql) {
    this.reads?.clear();
    this.countTrip();
    await this.client.executeMultiple(sql);
    return { count: 1, duration: 0 };
  }
}
