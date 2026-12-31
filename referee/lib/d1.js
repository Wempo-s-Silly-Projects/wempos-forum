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

/* global Buffer */
// The referee's own D1 stand-in over node:sqlite. It belongs to the referee,
// not to any build, so the same database file can be handed to development's
// worker.ts and to the rebuild's worker.js. meta.changes is counted from
// total_changes() like hosted D1 (trigger and cascade rows included).
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { nowMs } from "./determinism.js";

function normalizeBind(value) {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

export function totalChanges(sqlite) {
  return Number(sqlite.prepare("SELECT total_changes() AS n").get().n);
}

// Every AUTOINCREMENT table's last id, as one comparable string.
export function idCounters(sqlite) {
  return sqlite.prepare("SELECT group_concat(name || ':' || seq) AS ids FROM (SELECT name, seq FROM sqlite_sequence ORDER BY name)").get().ids ?? "";
}

class Statement {
  constructor(owner, sql, params = []) {
    this.owner = owner;
    this.sql = sql;
    this.params = params;
  }

  bind(...values) {
    return new Statement(this.owner, this.sql, values.map(normalizeBind));
  }

  execute() {
    const { sqlite } = this.owner;
    this.owner.queries += 1;
    const statement = sqlite.prepare(this.sql);
    const before = totalChanges(sqlite);
    if (statement.columns().length > 0) {
      const results = statement.all(...this.params).map((row) => ({ ...row }));
      return { success: true, results, meta: { changes: totalChanges(sqlite) - before, last_row_id: 0, rows_read: results.length } };
    }
    const info = statement.run(...this.params);
    return {
      success: true,
      results: [],
      meta: { changes: totalChanges(sqlite) - before, last_row_id: Number(info.lastInsertRowid), rows_read: 0 },
    };
  }

  async first(column) {
    const row = this.execute().results[0] ?? null;
    if (row === null) return null;
    return column === undefined ? row : (row[column] ?? null);
  }

  async all() { return this.execute(); }
  async run() { return this.execute(); }
  async raw() { return this.execute().results.map((row) => Object.values(row)); }
}

// A fresh wrapper object per case: builds memoise per database object
// (WeakMaps), so a new wrapper means no memo survives from the last case.
export class D1 {
  constructor(sqlite) {
    this.sqlite = sqlite;
    this.queries = 0;
  }

  prepare(sql) { return new Statement(this, sql); }

  async batch(statements) {
    this.sqlite.exec("BEGIN");
    try {
      const results = statements.map((statement) => statement.execute());
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }

  async exec(sql) {
    this.sqlite.exec(sql);
    return { count: 1, duration: 0 };
  }

  // The rebuild's fake also offers migrate(); the referee owns the schema, so
  // it is a no-op here.
  async migrate() {}
}

// Splits a migration file into statements (quotes, comments, trigger bodies).
export function splitSql(text) {
  const statements = [];
  let buffer = "";
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    const next = text[index + 1];
    if (char === "-" && next === "-") {
      const end = text.indexOf("\n", index);
      index = end < 0 ? text.length : end + 1;
      buffer += "\n";
      continue;
    }
    if (char === "/" && next === "*") {
      const end = text.indexOf("*/", index + 2);
      index = end < 0 ? text.length : end + 2;
      buffer += " ";
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      let end = index + 1;
      while (end < text.length) {
        if (text[end] === char && text[end + 1] === char) { end += 2; continue; }
        if (text[end] === char) break;
        end += 1;
      }
      buffer += text.slice(index, end + 1);
      index = end + 1;
      continue;
    }
    if (char === ";") {
      const inTrigger = /^\s*CREATE\s+(TEMP(ORARY)?\s+)?TRIGGER\b/i.test(buffer);
      if (inTrigger && !/\bEND\s*$/i.test(buffer)) {
        buffer += char;
        index += 1;
        continue;
      }
      if (buffer.trim()) statements.push(buffer.trim());
      buffer = "";
      index += 1;
      continue;
    }
    buffer += char;
    index += 1;
  }
  if (buffer.trim()) statements.push(buffer.trim());
  return statements;
}

// Applies <dir>/*.sql in order; one transaction per file. Returns the
// statements SQLite refused (D1-only syntax), which the template records.
export const migrationsIn = (dir) => readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();

export function applyMigrations(sqlite, dir, files = migrationsIn(dir)) {
  const skipped = [];
  for (const file of files) {
    sqlite.exec("BEGIN");
    for (const statement of splitSql(readFileSync(join(dir, file), "utf8"))) {
      try {
        sqlite.exec(statement);
      } catch (error) {
        skipped.push({ file, statement: statement.slice(0, 120), error: String(error?.message ?? error) });
      }
    }
    sqlite.exec("COMMIT");
  }
  return { files, skipped };
}

// SQL asks for the time by itself too: strftime('%s','now'), datetime(),
// CURRENT_TIMESTAMP, also in triggers and column defaults. Left alone it reads
// the real clock, and a build that compares a ban's end in SQL would see
// another day than one that binds a JavaScript time. So every time function
// works out "now" from the case's frozen clock; a clean database that has no
// overrides does the actual arithmetic.
const calendar = new DatabaseSync(":memory:");
const TIME_FUNCTIONS = { strftime: 1, datetime: 0, date: 0, time: 0, julianday: 0, unixepoch: 0 }; // arguments before the time

function freezeTime(sqlite) {
  const frozen = () => new Date(nowMs()).toISOString().replace("T", " ").replace("Z", "");
  // Deterministic, like SQLite's own: one answer per statement, so a time
  // still counts as a constant and the same indexes get used.
  const options = { deterministic: true, varargs: true };
  const answer = (name, args) => calendar.prepare(`SELECT ${name}(${args.map(() => "?").join(", ")}) AS value`).get(...args).value;
  for (const [name, before] of Object.entries(TIME_FUNCTIONS)) {
    sqlite.function(name, options, (...args) => answer(name, [
      ...args.slice(0, before),
      args.length <= before || String(args[before]).toLowerCase() === "now" ? frozen() : args[before],
      ...args.slice(before + 1),
    ]));
  }
  for (const name of ["datetime", "date", "time"]) {
    sqlite.function(name === "datetime" ? "current_timestamp" : `current_${name}`, options, () => answer(name, [frozen()]));
  }
}

export function openDatabase(path) {
  const sqlite = new DatabaseSync(path);
  sqlite.exec("PRAGMA foreign_keys = ON");
  // SQL's own dice follow the case's seed too (deterministic must stay off,
  // or SQLite would reuse one answer for the whole statement).
  sqlite.function("random", () => (BigInt(Math.floor(Math.random() * 2 ** 32)) << 31n) - (1n << 62n));
  sqlite.function("randomblob", (length) => globalThis.crypto.getRandomValues(new Uint8Array(Math.max(1, Number(length)))));
  freezeTime(sqlite);
  return sqlite;
}

// Every user table as sorted JSON rows, for the after-write diff.
export function dumpTables(sqlite) {
  const tables = sqlite.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  ).all().map((row) => row.name);
  const out = {};
  for (const table of tables) {
    let rows;
    try {
      rows = sqlite.prepare(`SELECT * FROM "${table.replaceAll('"', '""')}"`).all();
    } catch {
      continue; // virtual tables whose module SQLite lacks
    }
    out[table] = rows.map((row) => JSON.stringify(row, (key, value) => {
      if (value instanceof Uint8Array) return "blob:" + Buffer.from(value).toString("base64");
      if (typeof value === "bigint") return Number(value);
      return value;
    })).sort();
  }
  return out;
}

// Rows added and removed per table (multiset difference of row JSON).
export function diffTables(before, after, cap = 50) {
  const diff = {};
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const name of [...names].sort()) {
    const a = before[name] ?? [];
    const b = after[name] ?? [];
    if (a.length === b.length && a.every((row, i) => row === b[i])) continue;
    const counts = new Map();
    for (const row of a) counts.set(row, (counts.get(row) ?? 0) + 1);
    const added = [];
    for (const row of b) {
      const n = counts.get(row) ?? 0;
      if (n > 0) counts.set(row, n - 1);
      else added.push(row);
    }
    const removed = [];
    for (const [row, n] of counts) for (let i = 0; i < n; i += 1) removed.push(row);
    diff[name] = {
      added: added.slice(0, cap).map((row) => JSON.parse(row)),
      removed: removed.slice(0, cap).map((row) => JSON.parse(row)),
      ...(added.length > cap || removed.length > cap ? { addedCount: added.length, removedCount: removed.length } : {}),
    };
  }
  return diff;
}
