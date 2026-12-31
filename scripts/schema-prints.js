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

// Says which tests a new database migration can reach.
//
// Every test that opens a database gets one with all of migrations/*.sql in
// it, so by file each new migration would bring back half the suite. Most of
// them only add a table. So a test is tied to the part of the finished schema
// it can touch instead: scripts/trace-inputs.js writes down every word of SQL
// the test ran, and printOfSchema() hashes the tables with one of those names
// plus whatever those lead to (their indexes, triggers, starting rows, parents,
// and the tables named in any of that).
//
// Asking the database about itself (sqlite_master and the like) leads to
// everything. A name that isn't there yet counts too: the words are kept, so a
// new table with one of those names changes the print.

import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { EVERYTHING, wordsOf } from "./sql-words.js";

// `names` finds a table by its own name or by one of its indexes or triggers.

const TOKEN = /'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\s+|[^\s'"`/-]+|[\s\S]/g;

const sha = (data) => createHash("sha256").update(data).digest("hex").slice(0, 24);

// SQL without its comments and layout.
function tidy(sql) {
  const tokens = (sql.match(TOKEN) ?? []).map((token) => (/^(--|\/\*|\s)/.test(token) ? " " : token));
  // Token by token, because spaces inside quoted text mean something.
  return tokens.filter((token, index) => token !== " " || tokens[index - 1] !== " ").join("").trim();
}

// Rows stamped with the clock would differ on every build.
function steady(value, from, to) {
  if (typeof value === "bigint") return `${value}n`;
  if (value instanceof Uint8Array) return Buffer.from(value).toString("hex");
  const at = typeof value === "number" ? (value > 1e11 ? value : value * 1000)
    : typeof value === "string" && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(value) ? Date.parse(`${value.replace(" ", "T").replace(/Z$/, "")}Z`) : Number.NaN;
  return at >= from - 1000 && at <= to + 1000 ? "now" : value;
}

const quoted = (name) => `"${name.replaceAll('"', '""')}"`;

// The schema the migrations in a folder add up to; null when they don't apply.
export function readSchema(folder) {
  const db = new DatabaseSync(":memory:");
  try {
    const from = Date.now();
    db.exec("PRAGMA foreign_keys = ON");
    for (const file of readdirSync(folder).filter((name) => name.endsWith(".sql")).sort()) {
      db.exec("BEGIN");
      db.exec(readFileSync(join(folder, file), "utf8"));
      db.exec("COMMIT");
    }
    return takeApart(db, from, Date.now());
  } catch {
    return null;
  } finally {
    db.close();
  }
}

// What SQLite says when it can't even prepare a change to a table. A change
// takes along every trigger and every child table it could reach, empty ones
// too, so a mistake several tables away can stop it: one that points at a table
// that's gone, or at a column that isn't unique.
function refusals(db, name) {
  const columns = db.prepare(`PRAGMA table_info(${quoted(name)})`).all().map((column) => quoted(String(column.name)));
  const table = quoted(name);
  return [`DELETE FROM ${table}`, `INSERT INTO ${table} DEFAULT VALUES`, `UPDATE ${table} SET ${columns.map((column) => `${column} = ${column}`).join(", ")}`].map((sql) => {
    try {
      db.prepare(sql);
      return "";
    } catch (error) {
      return error.message;
    }
  });
}

function takeApart(db, from, to) {
  const objects = db.prepare("SELECT type, name, tbl_name AS owner, sql FROM sqlite_master").all()
    .map(({ type, name, owner, sql }) => ({ type: String(type), name: String(name), owner: String(owner).toLowerCase(), sql: tidy(String(sql ?? "")) }));
  const names = Object.fromEntries(objects.map(({ name, owner }) => [name.toLowerCase(), owner]));
  const tables = objects.filter(({ type }) => type === "table" || type === "view");
  const parents = tables.filter(({ type }) => type === "table").flatMap(({ name }) =>
    db.prepare(`PRAGMA foreign_key_list(${quoted(name)})`).all().map((key) => ({ child: name.toLowerCase(), parent: String(key.table).toLowerCase(), column: String(key.to ?? "") })));
  const hasSequence = objects.some(({ name }) => name === "sqlite_sequence");
  const rows = new Map(tables.map(({ type, name }) => {
    if (type === "view") return [name.toLowerCase(), []];
    const found = db.prepare(`SELECT * FROM ${quoted(name)}`).all().map((row) => Object.values(row).map((value) => steady(value, from, to)));
    const sequence = hasSequence ? db.prepare("SELECT seq FROM sqlite_sequence WHERE name = ?").all(name).map(({ seq }) => seq) : [];
    return [name.toLowerCase(), sequence.length > 0 ? [...found, sequence] : found];
  }));
  return {
    names,
    tables: Object.fromEntries(tables.map(({ name }) => {
      const own = name.toLowerCase();
      const parts = objects.filter(({ owner }) => owner === own);
      const sql = parts.map(({ type, name: part, sql: text }) => `${type} ${part} ${text}`).sort();
      const children = parents.filter(({ parent }) => parent === own);
      const mentioned = parts.flatMap(({ sql: text }) => wordsOf(text)).flatMap((word) => (word === EVERYTHING ? Object.values(names) : names[word] ?? []));
      // Deleting a parent row reaches into its child tables. An empty child has
      // no rows to reach (refusals() has the rest), and a test that fills it
      // names it. A virtual table
      // keeps its data in tables named after it.
      const filled = children.filter(({ child }) => (rows.get(child)?.length ?? 0) > 0).map(({ child }) => child);
      const kept = parts.some(({ sql: text }) => /^CREATE VIRTUAL/i.test(text)) ? tables.map((table) => table.name.toLowerCase()).filter((other) => other.startsWith(`${own}_`)) : [];
      return [own, {
        // Which of its columns others point at matters even while they're
        // empty: SQLite refuses to change a parent whose key isn't unique.
        print: sha(JSON.stringify([sql, rows.get(own), [...new Set(children.map(({ column }) => column))].sort(), refusals(db, name)])),
        leadsTo: [...new Set([...mentioned, ...filled, ...kept])].filter((other) => other !== own).sort(),
      }];
    })),
  };
}

// A hash of everything in the schema that SQL with these words can reach.
export function printOfSchema(schema, words) {
  const queue = words.includes(EVERYTHING) ? Object.keys(schema.tables) : words.flatMap((word) => (Object.hasOwn(schema.names, word) ? schema.names[word] ?? [] : []));
  const reached = new Set();
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    if (reached.has(name)) continue;
    reached.add(name);
    queue.push(...(schema.tables[name]?.leadsTo ?? []));
  }
  return sha([...reached].sort().map((name) => `${name} ${schema.tables[name]?.print ?? "missing"}`).join("\n"));
}
