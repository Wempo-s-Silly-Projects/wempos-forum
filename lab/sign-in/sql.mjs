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

// Applies migration folders to a real workerd D1 handle the way wrangler
// does: one file = one batch, files in name order. The splitter knows
// quotes, comments and CREATE TRIGGER ... BEGIN ... END bodies.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const WORD = /[A-Za-z_]/;

export function splitSql(sql) {
  const statements = [];
  let current = "";
  let depth = 0; // BEGIN/CASE ... END nesting inside a trigger body
  let i = 0;
  let word = "";
  const flushWord = () => {
    const upper = word.toUpperCase();
    if (/^\s*CREATE\s+(TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(current)) {
      if (upper === "BEGIN" || upper === "CASE") depth += 1;
      else if (upper === "END" && depth > 0) depth -= 1;
    }
    word = "";
  };
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (ch === "-" && next === "-") {
      flushWord();
      const end = sql.indexOf("\n", i);
      i = end < 0 ? sql.length : end + 1;
      current += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      flushWord();
      const end = sql.indexOf("*/", i + 2);
      i = end < 0 ? sql.length : end + 2;
      current += " ";
      continue;
    }
    if (ch === "'" || ch === "\"" || ch === "`" || ch === "[") {
      flushWord();
      const close = ch === "[" ? "]" : ch;
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === close) {
          if (close !== "]" && sql[j + 1] === close) { j += 2; continue; }
          break;
        }
        j += 1;
      }
      current += sql.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (WORD.test(ch) || (word && /[0-9$]/.test(ch))) {
      word += ch;
      current += ch;
      i += 1;
      continue;
    }
    if (word) flushWord();
    if (ch === ";" && depth === 0) {
      if (current.trim()) statements.push(current.trim());
      current = "";
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }
  if (word) flushWord();
  if (current.trim()) statements.push(current.trim());
  return statements;
}

export function migrationFiles(dir) {
  return readdirSync(dir).filter((name) => name.endsWith(".sql")).sort().map((name) => join(dir, name));
}

// D1 ignores PRAGMA foreign_keys inside its implicit transaction; the
// defer_foreign_keys pragma is honoured, so it stays.
export async function applyMigrations(db, dirs) {
  const applied = [];
  for (const dir of dirs) {
    for (const file of migrationFiles(dir)) {
      const statements = splitSql(readFileSync(file, "utf8"));
      if (statements.length === 0) continue;
      try {
        await db.batch(statements.map((sql) => db.prepare(sql)));
      } catch (error) {
        throw new Error(`migration ${file} failed: ${error?.message ?? error}`, { cause: error });
      }
      applied.push(file);
    }
  }
  return applied;
}
