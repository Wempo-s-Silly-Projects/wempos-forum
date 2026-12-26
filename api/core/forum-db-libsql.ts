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

// The libSQL driver for the ForumDb port: Turso in production (over HTTP,
// @libsql/client/web), a local libSQL engine in tests. libSQL speaks the same
// SQL as D1, so this file only maps result shapes; no SQL is rewritten.
//
// D1 behaviour it copies on purpose (tests/helpers/d1.ts is the referee):
// - binding undefined throws D1_TYPE_ERROR; booleans bind as 1/0;
// - rows are plain objects keyed by column name;
// - first(column) gives that column of the first row, or null;
// - meta.changes / meta.last_row_id are plain numbers;
// - batch() is one transaction: any failure rolls every statement back.
// Blobs come back as Uint8Array (what the node:sqlite fake returns too).

import type { Client, InArgs, InStatement, InValue, ResultSet, Value } from "@libsql/client";
import type { ForumDb, ForumMeta, ForumResult, ForumStatement } from "./forum-db.ts";

type Row = Record<string, unknown>;

// The slice of a libSQL client this driver needs: @libsql/client/web in the
// Worker, @libsql/client (native engine) in tests.
export type LibsqlClient = Pick<Client, "execute" | "batch" | "executeMultiple">;

export function toLibsqlValue(value: unknown): InValue {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "bigint") return value;
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) return value;
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof Date) return value.toISOString();
  throw new TypeError(`D1_TYPE_ERROR: Type '${typeof value}' not supported for value '${String(value)}'`);
}

function fromLibsqlValue(value: Value): unknown {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return value;
}

export function rowsToObjects(result: ResultSet): Row[] {
  return result.rows.map((row) => {
    const out: Row = {};
    result.columns.forEach((name, index) => {
      out[name] = fromLibsqlValue(row[index] ?? null);
    });
    return out;
  });
}

function toResult<T>(result: ResultSet): ForumResult<T> {
  const meta: ForumMeta = {
    changes: result.rowsAffected,
    last_row_id: result.lastInsertRowid === undefined ? 0 : Number(result.lastInsertRowid),
  };
  return { success: true, results: rowsToObjects(result) as T[], meta };
}

export class LibsqlStatement implements ForumStatement {
  readonly owner: LibsqlForumDb;
  readonly sql: string;
  readonly args: InArgs;

  constructor(owner: LibsqlForumDb, sql: string, args: InArgs = []) {
    this.owner = owner;
    this.sql = sql;
    this.args = args;
  }

  bind(...values: unknown[]): LibsqlStatement {
    return new LibsqlStatement(this.owner, this.sql, values.map(toLibsqlValue));
  }

  toInStatement(): InStatement {
    return { sql: this.sql, args: this.args };
  }

  #execute<T>(): Promise<ForumResult<T>> {
    return this.owner.execute(this).then((result) => toResult<T>(result));
  }

  first<T = Row>(): Promise<T | null>;
  first<T = unknown>(column: string): Promise<T | null>;
  async first<T>(column?: string): Promise<T | null> {
    const { results } = await this.#execute<Row>();
    const row = results[0];
    if (row === undefined) return null;
    if (column === undefined) return row as T;
    return (row[column] ?? null) as T | null;
  }

  all<T = Row>(): Promise<ForumResult<T>> {
    return this.#execute<T>();
  }

  run<T = Row>(): Promise<ForumResult<T>> {
    return this.#execute<T>();
  }
}

// Reads whose answer can be reused within one request: plain SELECTs on the
// config tables only (site settings, module switches), which every route
// reads several times. Nothing else is memoised, so a re-check read after
// an await (the race guards) always sees the server.
const MEMO_READ = /^\s*SELECT\b/i;
const NOT_MEMO = /\b(INSERT|UPDATE|DELETE|REPLACE|RETURNING|random|randomblob)\b/i;
const MEMO_TABLES = new Set(["site_settings", "instance_modules"]);

function readsOnlyConfig(sql: string): boolean {
  const tables = [...sql.matchAll(/\b(?:FROM|JOIN)\s+([A-Za-z_][A-Za-z0-9_]*)/gi)].map((match) => (match[1] ?? "").toLowerCase());
  return tables.length > 0 && tables.every((table) => MEMO_TABLES.has(table));
}

function memoKey(statement: LibsqlStatement): string | null {
  if (!MEMO_READ.test(statement.sql) || NOT_MEMO.test(statement.sql) || !readsOnlyConfig(statement.sql)) return null;
  const args = Array.isArray(statement.args) ? statement.args : [];
  const parts = args.map((value) => {
    if (value instanceof Uint8Array || value instanceof ArrayBuffer) return null;
    return typeof value === "bigint" ? "n" + value.toString() : JSON.stringify(value);
  });
  if (parts.includes(null)) return null;
  return statement.sql + "\u0000" + parts.join("\u0000");
}

interface RoundTripStats { roundTrips: number; readonly parent: RoundTripStats | null }

export class LibsqlForumDb implements ForumDb {
  readonly client: LibsqlClient;
  // The shared handle a per-request view was made from (itself, when shared).
  // Per-isolate caches key on this, not on the view.
  readonly origin: LibsqlForumDb;
  // Calls made to the server. Over HTTP each one is a fetch, and a Worker on
  // the free plan gets 50 fetches per request, so tests watch this number.
  readonly stats: RoundTripStats;
  // Per-request copies (forRequest) answer a repeated identical read from
  // memory; any write in the same request empties it. The shared copy keeps
  // nothing between requests.
  readonly reads: Map<string, Promise<ResultSet>> | null;

  constructor(client: LibsqlClient, options: { memoReads?: boolean } = {}) {
    this.client = client;
    this.origin = this;
    this.reads = options.memoReads ? new Map() : null;
    this.stats = { roundTrips: 0, parent: null };
  }

  // A per-request view of this handle: same client and round-trip count,
  // its own memo. Built on the prototype chain so anything patched onto the
  // shared handle (test spies) still applies.
  forRequest(): LibsqlForumDb {
    return LibsqlForumDb.requestView(this);
  }

  // Static so a wrapped handle (a Proxy around one) stays in the chain.
  // Its own memo and its own round-trip count, which also adds up into the
  // handle it was made from.
  static requestView(db: LibsqlForumDb): LibsqlForumDb {
    const view = Object.create(db) as LibsqlForumDb;
    Object.defineProperty(view, "reads", { value: new Map<string, Promise<ResultSet>>() });
    Object.defineProperty(view, "stats", { value: { roundTrips: 0, parent: db.stats } satisfies RoundTripStats });
    return view;
  }

  countTrip(): void {
    for (let stats: RoundTripStats | null = this.stats; stats; stats = stats.parent) stats.roundTrips += 1;
  }

  get roundTrips(): number {
    return this.stats.roundTrips;
  }

  execute(statement: LibsqlStatement): Promise<ResultSet> {
    const key = this.reads ? memoKey(statement) : null;
    if (key === null) {
      this.reads?.clear();
      this.countTrip();
      return this.client.execute(statement.toInStatement());
    }
    const cached = this.reads?.get(key);
    if (cached) return cached;
    this.countTrip();
    const pending = this.client.execute(statement.toInStatement());
    this.reads?.set(key, pending);
    pending.catch(() => this.reads?.delete(key));
    return pending;
  }

  prepare(sql: string): LibsqlStatement {
    return new LibsqlStatement(this, sql);
  }

  // One request to the server, run as one write transaction.
  async batch<T = unknown>(statements: ForumStatement[]): Promise<ForumResult<T>[]> {
    const inStatements = statements.map((statement) => {
      if (!(statement instanceof LibsqlStatement)) throw new TypeError("batch() takes statements from this database");
      return statement.toInStatement();
    });
    this.reads?.clear();
    this.countTrip();
    const results = await this.client.batch(inStatements, "write");
    return results.map((result) => toResult<T>(result));
  }

  async exec(sql: string): Promise<{ count: number; duration: number }> {
    this.reads?.clear();
    this.countTrip();
    await this.client.executeMultiple(sql);
    return { count: 1, duration: 0 };
  }
}
