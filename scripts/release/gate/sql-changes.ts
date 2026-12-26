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

// ALTER TABLE and the statements that change rows.
import { clause, Cursor, group, hasPhrase, namesIn, outside, splitCommas } from "./sql-parse.ts";
import { referenceWarning, ruling, type Step } from "./sql-ruling.ts";
import { column, isFreshColumn, isFreshTable, withColumn, withOldTable, withoutTable, withTable, type Schema } from "./sql-schema.ts";
import { isSymbol, isWord, type Token } from "./sql-tokens.ts";

const DROPPED = { fresh: false, leftNull: false };

// Names a CHECK on this column looks at besides the column itself.
function otherNamesInChecks(tokens: readonly Token[], name: string): readonly string[] {
  return tokens.flatMap((token, at) => (isWord(token, "check") && isSymbol(tokens[at + 1], "(") ? namesIn(group(tokens, at + 1)) : []))
    .filter((other) => other !== name);
}

function addColumn(cursor: Cursor, schema: Schema, table: string): Step {
  cursor.skip("column");
  const name = cursor.name();
  const definition = cursor.rest();
  const top = outside(definition);
  const defaultAt = top.findIndex((token) => isWord(token, "default"));
  const hasDefault = defaultAt !== -1 && !isWord(top[defaultAt + 1], "null");
  const next = withColumn(schema, table, name, { fresh: true, leftNull: !hasDefault && !hasPhrase(top, "as") });
  const where = `${table}.${name}`;
  if (isFreshTable(schema, table)) return ruling("safe", "add-column", `${where} is on a new table`, next);
  if (column(schema, table, name)?.fresh === false) {
    return ruling("unsafe", "replace-column", `${where} takes the place of a column old code uses`, schema);
  }
  if (hasPhrase(top, "not", "null") && !hasDefault) {
    return ruling("unsafe", "required-column", `${where} is NOT NULL without a default, so old code's inserts fail`, next);
  }
  if (hasPhrase(top, "unique") || hasPhrase(top, "primary", "key")) {
    return ruling("unsafe", "unique-column", `${where} can't be added as UNIQUE or PRIMARY KEY`, next);
  }
  const others = otherNamesInChecks(definition, name);
  if (others.length) return ruling("unsafe", "wide-check", `the CHECK on ${where} also looks at ${others.join(", ")}, so it can refuse old code's writes`, next);
  const warning = referenceWarning(definition, schema, table);
  if (warning) return ruling("warning", "blocks-deletes", `${where} ${warning}`, next);
  return ruling("safe", "add-column", `${where} is optional for old code`, next);
}

function dropColumn(cursor: Cursor, schema: Schema, table: string): Step {
  cursor.skip("column");
  const name = cursor.name();
  if (isFreshColumn(schema, table, name)) return ruling("safe", "drop-new", `${table}.${name} is new in this release`, schema);
  return ruling("unsafe", "drop-column", `old code still uses ${table}.${name}`, withColumn(schema, table, name, DROPPED));
}

function renameTable(cursor: Cursor, schema: Schema, table: string): Step {
  const target = cursor.name();
  if (!isFreshTable(schema, table)) return ruling("unsafe", "rename-table", `old code still looks for ${table}`, withOldTable(withOldTable(schema, table), target));
  if (schema.tables.has(target)) return ruling("unsafe", "rebuild-table", `${table} takes the place of ${target}, which old code uses`, schema);
  return ruling("safe", "rename-new", `${table} is new in this release`, withTable(withoutTable(schema, table), target));
}

function renameColumn(cursor: Cursor, schema: Schema, table: string): Step {
  cursor.skip("column");
  const from = cursor.name();
  if (!cursor.skip("to")) throw new Error("TO is missing");
  const to = cursor.name();
  if (isFreshTable(schema, table)) return ruling("safe", "rename-new", `${table} is new in this release`, schema);
  const info = column(schema, table, from);
  if (!info?.fresh) return ruling("unsafe", "rename-column", `old code still looks for ${table}.${from}`, withColumn(schema, table, from, DROPPED));
  if (column(schema, table, to)?.fresh === false) {
    return ruling("unsafe", "replace-column", `${table}.${from} takes the place of ${to}, which old code uses`, schema);
  }
  return ruling("safe", "rename-new", `${table}.${from} is new in this release`, withColumn(schema, table, to, info));
}

export function classifyAlter(cursor: Cursor, schema: Schema): Step {
  const table = cursor.name();
  if (cursor.skip("add")) {
    if (isWord(cursor.token, "constraint", "check")) throw new Error("ALTER TABLE ADD CONSTRAINT");
    return addColumn(cursor, schema, table);
  }
  if (cursor.skip("drop")) {
    if (isWord(cursor.token, "constraint")) throw new Error("ALTER TABLE DROP CONSTRAINT");
    return dropColumn(cursor, schema, table);
  }
  if (cursor.skip("rename", "to")) return renameTable(cursor, schema, table);
  if (cursor.skip("rename")) return renameColumn(cursor, schema, table);
  throw new Error("ALTER TABLE does what?");
}

// The statement after its WITH part.
function mainPart(tokens: readonly Token[]): readonly Token[] {
  if (!isWord(tokens[0], "with")) return tokens;
  const verb = outside(tokens).find((token) => isWord(token, "select", "values", "insert", "replace", "update", "delete"));
  return verb ? tokens.slice(tokens.indexOf(verb)) : [];
}

function isScoped(tokens: readonly Token[]): boolean {
  const where = clause(tokens, "where", "returning", "order", "limit");
  // WHERE 1, WHERE true and WHERE 1 = 1 pick every row.
  return where !== null && namesIn(where).length > 0;
}

function insert(cursor: Cursor, schema: Schema, replaces: boolean): Step {
  if (!cursor.skip("into")) throw new Error("INTO is missing");
  const table = cursor.name();
  if (isFreshTable(schema, table)) return ruling("safe", "fill-new", `rows for the new table ${table}`, schema);
  if (replaces) return ruling("unsafe", "replace-rows", `can overwrite rows old code uses in ${table}`, schema);
  if (hasPhrase(cursor.rest(), "do", "update")) return ruling("warning", "change-rows", `can change rows old code uses in ${table}`, schema);
  return ruling("warning", "add-rows", `old code will see these new rows in ${table}`, schema);
}

function setColumns(tokens: readonly Token[]): readonly string[] {
  const set = clause(tokens, "set", "from", "where", "returning", "order", "limit");
  if (!set) throw new Error("SET is missing");
  return splitCommas(set).flatMap((part) => (isSymbol(part[0], "(")
    ? splitCommas(group(part, 0)).map(([name]) => name?.value ?? "")
    : [part[0]?.value ?? ""]));
}

function update(cursor: Cursor, schema: Schema): Step {
  if (cursor.skip("or")) cursor.skipAny("rollback", "abort", "replace", "fail", "ignore");
  const table = cursor.name();
  if (isFreshTable(schema, table)) return ruling("safe", "fill-new", `rows of the new table ${table}`, schema);
  if (setColumns(cursor.rest()).every((name) => isFreshColumn(schema, table, name))) {
    return ruling("warning", "backfill", `fills new columns of ${table}; every row it touches is a D1 write, and update triggers run`, schema);
  }
  if (!isScoped(cursor.rest())) return ruling("unsafe", "update-all", `rewrites every row of ${table} that old code uses`, schema);
  return ruling("warning", "change-rows", `changes rows old code uses in ${table}`, schema);
}

function remove(cursor: Cursor, schema: Schema): Step {
  if (!cursor.skip("from")) throw new Error("FROM is missing");
  const table = cursor.name();
  if (isFreshTable(schema, table)) return ruling("safe", "fill-new", `rows of the new table ${table}`, schema);
  if (!isScoped(cursor.rest())) return ruling("unsafe", "delete-all", `empties ${table}, which old code uses`, schema);
  return ruling("warning", "delete-rows", `deletes rows old code uses in ${table}, and a rollback won't bring them back`, schema);
}

export function classifyRows(tokens: readonly Token[], schema: Schema): Step {
  const cursor = new Cursor(mainPart(tokens));
  if (cursor.skipAny("select", "values")) return ruling("safe", "read", "only reads", schema);
  if (cursor.skip("replace")) return insert(cursor, schema, true);
  if (cursor.skip("update")) return update(cursor, schema);
  if (cursor.skip("delete")) return remove(cursor, schema);
  if (!cursor.skip("insert")) throw new Error(`starts with ${cursor.token?.value ?? "nothing"}`);
  const conflict = cursor.skip("or") ? cursor.skipAny("rollback", "abort", "replace", "fail", "ignore") : null;
  return insert(cursor, schema, conflict === "replace");
}
