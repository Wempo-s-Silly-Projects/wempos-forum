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

// What one statement does to code that doesn't know about it. ALTER TABLE and
// rows live in sql-changes.ts; this file has CREATE, DROP and the rest.
import { classifyAlter, classifyRows } from "./sql-changes.ts";
import { Cursor, group, splitCommas } from "./sql-parse.ts";
import { referenceWarning, ruling, type Step } from "./sql-ruling.ts";
import { column, isFreshColumn, isFreshTable, withOldTable, withoutPart, withoutTable, withPart, withTable, type PartKind, type Schema } from "./sql-schema.ts";
import { isSymbol, isWord, statements, type Statement, type Token } from "./sql-tokens.ts";

function createTable(cursor: Cursor, schema: Schema): Step {
  const optional = cursor.skip("if", "not", "exists");
  const table = cursor.name();
  if (schema.tables.has(table)) {
    if (optional) return ruling("warning", "table-exists", `${table} already exists, so this changes nothing`, schema);
    return ruling("unsafe", "table-exists", `${table} already exists; creating it again fails or replaces what old code uses`, schema);
  }
  const next = withTable(schema, table);
  const warning = referenceWarning(cursor.rest(), schema, table);
  if (warning) return ruling("warning", "blocks-deletes", `${table} ${warning}`, next);
  return ruling("safe", "create-table", `new table ${table}`, next);
}

// Can old code's rows never collide? Only when a new column in the index is
// always NULL for them: NULLs are all different to a unique index.
function ignoresOldRows(columns: readonly (readonly Token[])[], table: string, schema: Schema): boolean {
  return columns.some((part) => {
    const [name] = part;
    if (!name || part.length > 1) return false;
    const info = column(schema, table, name.value);
    return info?.fresh === true && info.leftNull;
  });
}

function createIndex(cursor: Cursor, schema: Schema, unique: boolean): Step {
  cursor.skip("if", "not", "exists");
  const name = cursor.name();
  if (!cursor.skip("on")) throw new Error("ON is missing");
  const table = cursor.name();
  const next = withPart(schema, "indexes", name);
  if (isFreshTable(schema, table)) return ruling("safe", "create-index", `index on the new table ${table}`, next);
  const columns = splitCommas(group(cursor.rest(), 0));
  if (unique && !ignoresOldRows(columns, table, schema)) {
    return ruling("unsafe", "unique-index", `a new UNIQUE index on ${table} can refuse rows old code writes`, next);
  }
  const strict = cursor.rest().some(({ kind, value }) => kind === "word" && value.startsWith("json"));
  if (strict) return ruling("warning", "json-index", `a JSON index on ${table} refuses rows whose text isn't valid JSON`, next);
  return ruling("safe", "create-index", `index on ${table}`, next);
}

interface TriggerHead {
  readonly name: string;
  readonly table: string;
  // Runs only when a column old code doesn't know is written.
  readonly freshColumnsOnly: boolean;
}

function triggerHead(cursor: Cursor, schema: Schema): TriggerHead {
  cursor.skip("if", "not", "exists");
  const name = cursor.name();
  const rest = cursor.rest();
  const on = rest.findIndex((token) => isWord(token, "on"));
  if (on === -1) throw new Error("ON is missing");
  const table = new Cursor(rest.slice(on + 1)).name();
  const of = rest.slice(0, on).findIndex((token) => isWord(token, "of") && !isWord(rest[0], "instead"));
  const watched = of === -1 ? [] : splitCommas(rest.slice(of + 1, on)).map(([token]) => token?.value ?? "");
  return { name, table, freshColumnsOnly: watched.length > 0 && watched.every((name) => isFreshColumn(schema, table, name)) };
}

function createTrigger(cursor: Cursor, schema: Schema): Step {
  const { name, table, freshColumnsOnly } = triggerHead(cursor, schema);
  const next = withPart(schema, "triggers", name);
  if (isFreshTable(schema, table) || freshColumnsOnly) {
    return ruling("safe", "create-trigger", `trigger ${name} runs only for things new in this release`, next);
  }
  const tokens = cursor.rest();
  if (tokens.some((token, at) => isWord(token, "raise") && isSymbol(tokens[at + 1], "("))) {
    return ruling("unsafe", "trigger-refuses", `trigger ${name} can refuse old code's writes to ${table}`, next);
  }
  return ruling("warning", "trigger", `trigger ${name} also runs for old code's writes to ${table}: its rows count in meta.changes, and an error in it fails the write`, next);
}

function comesBack(kind: string, name: string, later: readonly Statement[]): boolean {
  return later.some(({ tokens }) => {
    const cursor = new Cursor(tokens);
    if (!cursor.skip("create")) return false;
    cursor.skipAny("unique", "temp", "temporary");
    if (!cursor.skip(kind)) return false;
    cursor.skip("if", "not", "exists");
    return cursor.name() === name;
  });
}

const DROP_REASONS: Readonly<Record<PartKind, string>> = {
  indexes: "old queries may name it with INDEXED BY or need it to stay cheap",
  triggers: "old code may rely on what it does",
  views: "old code may read from it",
};

function drop(cursor: Cursor, schema: Schema, later: readonly Statement[]): Step {
  const what = cursor.skipAny("table", "index", "trigger", "view");
  if (!what) throw new Error("DROP what?");
  cursor.skip("if", "exists");
  const name = cursor.name();
  if (what === "table") {
    if (isFreshTable(schema, name)) return ruling("safe", "drop-new", `${name} is new in this release`, withoutTable(schema, name));
    return ruling("unsafe", "drop-table", `old code still uses ${name}`, withOldTable(schema, name));
  }
  const kind: PartKind = what === "index" ? "indexes" : what === "trigger" ? "triggers" : "views";
  const next = withoutPart(schema, kind, name);
  if (schema[kind].get(name)?.fresh) return ruling("safe", "drop-new", `${name} is new in this release`, next);
  if (comesBack(what, name, later)) return ruling("warning", `replace-${what}`, `${name} is dropped and made again; check old code can live with the new one`, next);
  return ruling("unsafe", `drop-${what}`, `${name} goes away; ${DROP_REASONS[kind]}`, next);
}

function create(cursor: Cursor, schema: Schema): Step {
  if (cursor.skipAny("temp", "temporary")) return ruling("safe", "temporary", "gone after the migration", schema);
  const unique = cursor.skip("unique");
  if (cursor.skip("index")) return createIndex(cursor, schema, unique);
  if (cursor.skip("table") || cursor.skip("virtual", "table")) return createTable(cursor, schema);
  if (cursor.skip("trigger")) return createTrigger(cursor, schema);
  if (cursor.skip("view")) {
    cursor.skip("if", "not", "exists");
    return ruling("safe", "create-view", "new view", withPart(schema, "views", cursor.name()));
  }
  throw new Error("CREATE what?");
}

const HARMLESS_PRAGMAS = ["defer_foreign_keys", "foreign_keys", "foreign_key_check", "optimize", "table_info", "index_list"];

function pragma(cursor: Cursor, schema: Schema): Step {
  const name = cursor.name();
  if (HARMLESS_PRAGMAS.includes(name)) return ruling("safe", "pragma", name, schema);
  return ruling("unsafe", "unknown", `PRAGMA ${name} isn't on the list of harmless ones`, schema);
}

function classifyKnown(statement: Statement, schema: Schema, later: readonly Statement[]): Step {
  const cursor = new Cursor(statement.tokens);
  if (cursor.skip("create")) return create(cursor, schema);
  if (cursor.skip("drop")) return drop(cursor, schema, later);
  if (cursor.skip("alter", "table")) return classifyAlter(cursor, schema);
  if (cursor.skip("pragma")) return pragma(cursor, schema);
  if (cursor.skipAny("analyze", "reindex")) return ruling("safe", "upkeep", "changes no data", schema);
  return classifyRows(statement.tokens, schema);
}

// Anything that can't be read or isn't known counts as unsafe.
export function classify(statement: Statement, schema: Schema, later: readonly Statement[] = []): Step {
  if (statement.broken) return ruling("unsafe", "unreadable", "it ends inside a string, a comment or a trigger", schema);
  try {
    return classifyKnown(statement, schema, later);
  } catch (error) {
    return ruling("unsafe", "unknown", `not a statement the rules know (${error instanceof Error ? error.message : "?"})`, schema);
  }
}

// The schema a list of already shipped migrations leaves behind.
export function schemaAfter(files: readonly string[], start: Schema): Schema {
  return files.flatMap((sql) => statements(sql)).reduce((schema, statement) => classify(statement, schema).schema, start);
}
