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

// The PostgreSQL driver for the database port, part of the plan to move off
// D1 (docs/off-cloudflare.md). Not picked by db(env) yet: D1 stays the
// default until the SQL port is done.
//
// It talks to a tiny client interface ({ query(text, values),
// transaction(run) }), so the real `pg` pool is one adapter away and tests
// can fake it. The Worker bundle never imports `pg`.
//
// sqliteToPg() rewrites the SQLite-only forms the forum uses that have an
// exact Postgres twin. Anything it can't translate safely throws
// UnportedSqlError naming the construct, so a missed port fails loudly
// instead of returning wrong rows.

export class UnportedSqlError extends Error {
  constructor(construct) {
    super(`SQLite-only SQL with no Postgres port yet: ${construct}`);
    this.name = "UnportedSqlError";
  }
}

// Where a quoted string, quoted identifier or comment starting at i ends
// (the index just past it), or -1 when nothing starts there.
function skipQuotedOrComment(sql, i) {
  const ch = sql[i];
  const next = sql[i + 1];
  if (ch === "'" || ch === '"') {
    let j = i + 1;
    while (j < sql.length) {
      if (sql[j] === ch) {
        if (sql[j + 1] !== ch) break;
        j += 1;
      }
      j += 1;
    }
    return j + 1;
  }
  if (ch === "-" && next === "-") {
    const end = sql.indexOf("\n", i);
    return end === -1 ? sql.length : end;
  }
  if (ch === "/" && next === "*") {
    const end = sql.indexOf("*/", i + 2);
    return end === -1 ? sql.length : end + 2;
  }
  return -1;
}

/** Turns `?` placeholders into `$1, $2, ...`, leaving quoted text and comments alone. */
export function toPgSql(sql) {
  let out = "";
  let n = 0;
  let i = 0;
  while (i < sql.length) {
    const stop = skipQuotedOrComment(sql, i);
    if (stop !== -1) {
      out += sql.slice(i, stop);
      i = stop;
    } else if (sql[i] === "?") {
      n += 1;
      out += `$${n}`;
      i += 1;
    } else {
      out += sql[i];
      i += 1;
    }
  }
  return out;
}

const STRFTIME_FORMATS = Object.freeze({
  "%Y": "YYYY", "%m": "MM", "%d": "DD", "%H": "HH24", "%M": "MI", "%S": "SS", "%j": "DDD",
});

function pgFormat(sqliteFormat) {
  return sqliteFormat.replace(/%./g, (token) => {
    const mapped = STRFTIME_FORMATS[token];
    if (mapped === undefined) throw new UnportedSqlError(`strftime format ${token}`);
    return mapped;
  });
}

// SQLite-only constructs with no safe mechanical twin. Each is ported by
// hand at its call site.
const UNPORTED = Object.freeze([
  [/\bINSERT\s+OR\s+(REPLACE|ROLLBACK|ABORT|FAIL)\b/i, "INSERT OR REPLACE/ROLLBACK/ABORT/FAIL"],
  [/\bREPLACE\s+INTO\b/i, "REPLACE INTO"],
  [/\bjson_each\s*\(/i, "json_each()"],
  [/\bjson_extract\s*\(/i, "json_extract()"],
  [/\bjson_group_(array|object)\s*\(/i, "json_group_array/object()"],
  [/\bCOLLATE\s+NOCASE\b/i, "COLLATE NOCASE"],
  [/\bGLOB\b/i, "GLOB"],
  [/\browid\b/i, "rowid"],
  [/\bchanges\s*\(\s*\)/i, "changes()"],
  [/\blast_insert_rowid\s*\(/i, "last_insert_rowid()"],
  [/\bMATCH\b/, "FTS5 MATCH"],
  [/\b(bm25|snippet|highlight)\s*\(/i, "FTS5 ranking functions"],
  [/\bstrftime\s*\(/i, "strftime() in an unsupported form"],
  [/\bPRAGMA\b/i, "PRAGMA"],
]);

function insertBeforeReturning(sql, clause) {
  const match = /\bRETURNING\b/i.exec(sql);
  return match === null ? `${sql} ${clause}` : `${sql.slice(0, match.index)}${clause} ${sql.slice(match.index)}`;
}

function portDates(text) {
  return text
    .replace(/strftime\(\s*'%s'\s*,\s*'now'\s*\)/gi, "CAST(EXTRACT(EPOCH FROM now()) AS bigint)")
    .replace(
      /strftime\(\s*'([^']+)'\s*,\s*'now'\s*(?:,\s*'([-+]?\d+) (day|days|hour|hours)'\s*)?\)/gi,
      (_all, format, amount, unit) => {
        const shifted = amount === undefined ? "" : ` + interval '${Number(amount)} ${unit}'`;
        return `to_char((now() AT TIME ZONE 'UTC')${shifted}, '${pgFormat(format)}')`;
      },
    )
    .replace(
      /strftime\(\s*'([^']+)'\s*,\s*([A-Za-z_][\w.]*)\s*,\s*'unixepoch'\s*\)/gi,
      (_all, format, column) => `to_char(to_timestamp(${column}) AT TIME ZONE 'UTC', '${pgFormat(format)}')`,
    );
}

/**
 * sqliteToPg(sql) -> { text, addedReturning }. addedReturning is true when
 * RETURNING * was added only to learn the new row's id; those rows are then
 * hidden from results, matching D1.
 */
export function sqliteToPg(sql) {
  let text = portDates(sql.trim().replace(/;\s*$/, ""));
  // INDEXED BY is only a planner hint (same rows either way); Postgres has none.
  text = text.replace(/\s+INDEXED\s+BY\s+[A-Za-z_]\w*/gi, "");
  text = text.replace(/\binstr\s*\(/gi, "strpos(");
  // SQLite LIKE ignores case (for ASCII); Postgres LIKE doesn't.
  text = text.replace(/\bLIKE\b/g, "ILIKE").replace(/\blike\b/g, "ILIKE");
  let ignore = false;
  text = text.replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/i, () => {
    ignore = true;
    return "INSERT INTO";
  });
  if (ignore) {
    if (/\bON\s+CONFLICT\b/i.test(text)) throw new UnportedSqlError("INSERT OR IGNORE together with ON CONFLICT");
    text = insertBeforeReturning(text, "ON CONFLICT DO NOTHING");
  }
  for (const [pattern, construct] of UNPORTED) {
    if (pattern.test(text)) throw new UnportedSqlError(construct);
  }
  // D1 reports the new row's id on every INSERT; Postgres only when asked.
  const addedReturning = /^\s*INSERT\b/i.test(text) && !/\bRETURNING\b/i.test(text);
  if (addedReturning) text = `${text} RETURNING *`;
  return { text, addedReturning };
}

// Same contract as D1: undefined is an error, booleans become 1/0 (the schema
// keeps integer flags), everything else passes through.
function normalizeBind(value) {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  return typeof value === "boolean" ? Number(value) : value;
}

class PgStatement {
  #db;

  constructor(owner, sql, params = []) {
    this.#db = owner;
    this.sql = sql;
    this.params = params;
  }

  bind(...values) {
    return new PgStatement(this.#db, this.sql, values.map(normalizeBind));
  }

  async execute(target) {
    const { text, addedReturning } = sqliteToPg(this.sql);
    const result = await target.query(toPgSql(text), this.params);
    // D1's last_row_id is the last inserted row.
    const last = result.rows.at(-1);
    const id = last === undefined ? undefined : Number(last.id);
    const found = addedReturning ? [] : result.rows;
    return {
      success: true,
      results: found,
      meta: {
        changes: result.rowCount ?? 0,
        last_row_id: id !== undefined && Number.isFinite(id) ? id : undefined,
        rows_read: found.length,
      },
    };
  }

  async first(column) {
    const { results } = await this.execute(this.#db.client);
    const row = results[0];
    if (row === undefined) return null;
    return column === undefined ? row : row[column] ?? null;
  }

  all() {
    return this.execute(this.#db.client);
  }

  run() {
    return this.all();
  }
}

export class PgForumDb {
  /** @param {{ query: Function, transaction: Function }} client */
  constructor(client) {
    this.client = client;
  }

  prepare(sql) {
    return new PgStatement(this, sql);
  }

  // One transaction, like a D1 batch: any failure rolls every statement back.
  batch(statements) {
    return this.client.transaction(async (tx) => {
      const results = [];
      for (const statement of statements) {
        if (!(statement instanceof PgStatement)) throw new TypeError("batch() only takes statements from the same database");
        results.push(await statement.execute(tx));
      }
      return results;
    });
  }

  exec(sql) {
    return this.client.query(sql, []);
  }
}
