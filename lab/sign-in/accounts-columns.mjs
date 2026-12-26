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

// Which forum-owned columns does Wempo Accounts read or write? Derived from
// Accounts' own source (every SQL string it sends to the shared database)
// plus the foreign keys its migrations point at forum tables. Used by
// drift.test.mjs to catch a forum migration that changes one of them.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "node_modules" || name === "tests" || name === "public" ? [] : sourceFiles(full);
    return name.endsWith(".mjs") ? [full] : [];
  });
}

// String literals, with "a" + "b" concatenations joined into one statement.
export function sqlStrings(text) {
  const literal = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
  const pieces = [];
  for (const m of text.matchAll(literal)) pieces.push({ start: m.index, end: m.index + m[0].length, body: m[0].slice(1, -1) });
  const joined = [];
  for (const piece of pieces) {
    const last = joined[joined.length - 1];
    if (last && /^\s*\+\s*$/.test(text.slice(last.end, piece.start))) {
      last.body += piece.body;
      last.end = piece.end;
    } else {
      joined.push({ ...piece });
    }
  }
  return joined.map((p) => p.body).filter((s) => /\b(SELECT|UPDATE|INSERT|DELETE)\b/i.test(s));
}

// schema: Map table -> Set of column names (the live shared database).
export function accountsForumColumns(accountsRoot, schema) {
  const used = new Set();
  const files = [join(accountsRoot, "worker.mjs"), join(accountsRoot, "constants.mjs"), ...sourceFiles(join(accountsRoot, "api"))];
  for (const file of files) {
    for (const sql of sqlStrings(readFileSync(file, "utf8"))) {
      const tables = [...sql.matchAll(/\b(?:FROM|JOIN|UPDATE|INTO)\s+([A-Za-z_][A-Za-z0-9_]*)/gi)]
        .map((m) => m[1])
        .filter((t) => !t.startsWith("wa_") && schema.has(t));
      if (tables.length === 0) continue;
      const words = new Set(sql.match(/[A-Za-z_][A-Za-z0-9_]*/g));
      for (const table of tables) for (const col of schema.get(table)) if (words.has(col)) used.add(`${table}.${col}`);
    }
  }
  for (const dir of [join(accountsRoot, "migrations")]) {
    for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
      const text = readFileSync(join(dir, name), "utf8");
      for (const m of text.matchAll(/REFERENCES\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/gi)) {
        if (!m[1].startsWith("wa_")) used.add(`${m[1]}.${m[2]}`);
      }
    }
  }
  return [...used].sort();
}

// Live shape of the database: Map table -> Map column -> "TYPE|notnull|pk|default".
export async function liveSchema(db) {
  const tables = await db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != 'd1_migrations'",
  ).all();
  const schema = new Map();
  for (const { name } of tables.results) {
    const cols = await db.prepare(`PRAGMA table_info("${name.replaceAll("\"", "\"\"")}")`).all();
    schema.set(name, new Map(cols.results.map((c) => [
      c.name, `${String(c.type).toUpperCase()}|notnull=${c.notnull}|pk=${c.pk}|default=${c.dflt_value ?? "null"}`,
    ])));
  }
  return schema;
}

export const columnSets = (schema) => new Map([...schema].map(([t, cols]) => [t, new Set(cols.keys())]));

// expected: { "table.column": shape }. Returns human-readable drift lines.
export function driftReport(schema, expected) {
  const lines = [];
  for (const [key, want] of Object.entries(expected)) {
    const [table, column] = key.split(".");
    const got = schema.get(table)?.get(column);
    if (got === undefined) lines.push(`${key}: gone (expected ${want})`);
    else if (got !== want) lines.push(`${key}: ${got} (expected ${want})`);
  }
  return lines;
}
