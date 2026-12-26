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

// Test harness: a tiny D1-compatible adapter over node:sqlite (a REAL SQL
// referee), a migrations loader, and makeEnv() — the env bindings the worker
// touches (FORUM_DB, the rate-limiter map from constants.ts, secrets, ASSETS).
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue, SQLOutputValue } from "node:sqlite";
import { createClient } from "@libsql/client";
import { RATE_LIMIT_BINDINGS } from "../../constants.ts";
import { LibsqlForumDb } from "../../api/core/forum-db-libsql.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const MIGRATIONS_DIR = join(ROOT, "migrations");
export const TEST_PEPPER = "test-pepper-0123456789abcdef0123456789abcdef";
export const TEST_RELAY_TOKEN = "relay-token-for-tests-0123456789";

type Row = Record<string, SQLOutputValue>;
export interface D1TestResult {
  success: true;
  results: Row[];
  meta: { changes: number; last_row_id: number; rows_read: number };
}
export interface SkippedStatement { file: string; statement: string; error: string }
// The env makeEnv() builds: the worker's Env plus the test-only handles.
// __sqlite/__skipped are only there when makeEnv made the database itself.
export type TestEnv = Env & {
  ASSETS: Env["ASSETS"] & { requests: Request[] };
  __sqlite: DatabaseSync;
  __skipped: SkippedStatement[];
};

// D1 binds: undefined is a D1_TYPE_ERROR; booleans bind as 1/0.
function normalizeBind(value: unknown): SQLInputValue {
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof value === "boolean") return value ? 1 : 0;
  return value as SQLInputValue;
}

function totalChanges(db: DatabaseSync): number {
  const row = db.prepare("SELECT total_changes() AS n").get() as { n: number | bigint } | undefined;
  return Number(row?.n ?? 0);
}

// D1 allows at most 100 bound parameters per query
// (https://developers.cloudflare.com/d1/platform/limits/, read 2026-12-26).
// Plain SQLite allows 32766, which hid "too many SQL variables" errors on
// long threads from the whole suite.
const MAX_BOUND_PARAMETERS = 100;

class D1Statement {
  readonly db: DatabaseSync;
  readonly sql: string;
  readonly params: SQLInputValue[];

  constructor(db: DatabaseSync, sql: string, params: SQLInputValue[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): D1Statement {
    return new D1Statement(this.db, this.sql, values.map(normalizeBind));
  }

  // Executes synchronously; returns a D1-shaped result.
  // meta.changes counts the way D1 does, hosted and local: the difference in
  // SQLite's total_changes() before and after the statement, so rows that
  // triggers and foreign-key cascades write are counted too (Cloudflare's
  // D1 API docs: "as provided by SQLite's sqlite3_total_changes()"; workerd
  // and Miniflare compute it the same way). node:sqlite's own `changes` is
  // sqlite3_changes(), which leaves trigger rows out, and that difference
  // hid the false "your post didn't go up" error from the whole suite.
  execute(): D1TestResult {
    if (this.params.length > MAX_BOUND_PARAMETERS) {
      throw new Error("D1_ERROR: too many SQL variables at offset 0: SQLITE_ERROR");
    }
    const statement = this.db.prepare(this.sql);
    const before = totalChanges(this.db);
    if (statement.columns().length > 0) {
      const results = statement.all(...this.params).map((row) => ({ ...row }));
      const changes = totalChanges(this.db) - before;
      return { success: true, results, meta: { changes, last_row_id: 0, rows_read: results.length } };
    }
    const info = statement.run(...this.params);
    return {
      success: true,
      results: [],
      meta: { changes: totalChanges(this.db) - before, last_row_id: Number(info.lastInsertRowid), rows_read: 0 },
    };
  }

  async first(column?: string): Promise<Row | SQLOutputValue | null> {
    const { results } = this.execute();
    const row = results[0] ?? null;
    if (row === null) return null;
    return column === undefined ? row : (row[column] ?? null);
  }

  async all(): Promise<D1TestResult> {
    return this.execute();
  }

  async run(): Promise<D1TestResult> {
    return this.execute();
  }

  async raw(): Promise<SQLOutputValue[][]> {
    return this.execute().results.map((row) => Object.values(row));
  }
}

export class D1Database {
  readonly sqlite: DatabaseSync;

  constructor(sqlite: DatabaseSync) {
    this.sqlite = sqlite;
  }

  prepare(sql: string): D1Statement {
    return new D1Statement(this.sqlite, sql);
  }

  // D1 batches are one implicit transaction: any failure rolls all back.
  async batch(statements: readonly D1Statement[]): Promise<D1TestResult[]> {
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

  async exec(sql: string): Promise<{ count: number; duration: number }> {
    this.sqlite.exec(sql);
    return { count: 1, duration: 0 };
  }
}

// Splits a migration file into statements: respects quotes, comments, and
// CREATE TRIGGER ... BEGIN ... END bodies.
export function splitSql(text: string): string[] {
  const statements: string[] = [];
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

// Applies migrations/*.sql in order to a fresh in-memory DB. Each file runs
// in one transaction (so PRAGMA defer_foreign_keys behaves like D1); a
// statement node:sqlite refuses is skipped and recorded in `skipped`.
export function loadSchema(path = ":memory:") {
  const sqlite = new DatabaseSync(path);
  sqlite.exec("PRAGMA foreign_keys = ON");
  const skipped: SkippedStatement[] = [];
  const files = readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith(".sql")).sort();
  for (const file of files) {
    sqlite.exec("BEGIN");
    for (const statement of splitSql(readFileSync(join(MIGRATIONS_DIR, file), "utf8"))) {
      try {
        sqlite.exec(statement);
      } catch (error) {
        skipped.push({ file, statement: statement.slice(0, 120), error: error instanceof Error ? error.message : String(error) });
      }
    }
    sqlite.exec("COMMIT");
  }
  return { sqlite, db: new D1Database(sqlite), skipped, files };
}

// Limiter shape api/core/http-base.ts rateLimit expects: env[binding].limit({key})
// resolving { success }. Calls are recorded for assertions.
export function makeLimiters(success = true) {
  const calls: string[] = [];
  const limiter = { calls, limit: async ({ key }: { key: string }) => { calls.push(key); return { success }; } };
  return { limiter, bindings: Object.fromEntries(Object.values(RATE_LIMIT_BINDINGS).map((name) => [name, limiter])) };
}

export function makeAssets(handler?: (request: Request) => Response | Promise<Response>) {
  const requests: Request[] = [];
  return {
    requests,
    fetch: async (request: Request): Promise<Response> => {
      requests.push(request);
      if (handler) return handler(request);
      return new Response("<!doctype html><html><head><title>t</title></head><body>shell</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    },
  };
}

// A hand-built env for unit tests that touch only a few bindings.
export const asEnv = (bindings: Readonly<Record<string, unknown>> = {}): Env => bindings as unknown as Env;

// FORUM_TEST_DRIVER=libsql runs the same suite with FORUM_DB served by the
// libSQL driver (the engine Turso runs) over a temp file; __sqlite still
// writes the same file, so test setup code doesn't change. Default: the
// node:sqlite D1 fake.
const LIBSQL_MODE = process.env.FORUM_TEST_DRIVER === "libsql";
let libsqlDir: string | null = null;
let libsqlCount = 0;

function libsqlSchema() {
  if (libsqlDir === null) {
    const dir = mkdtempSync(join(tmpdir(), "forum-libsql-"));
    libsqlDir = dir;
    process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  }
  libsqlCount += 1;
  const path = join(libsqlDir, `db-${libsqlCount}.sqlite`);
  const schema = loadSchema(path);
  const client = createClient({ url: `file:${path}`, intMode: "number" });
  return { ...schema, db: new LibsqlForumDb(client) };
}

export function makeEnv(overrides: Readonly<Record<string, unknown>> = {}): TestEnv {
  const schema = overrides.FORUM_DB ? null : LIBSQL_MODE ? libsqlSchema() : loadSchema();
  const { bindings } = makeLimiters();
  const env = {
    FORUM_DB: schema ? schema.db : undefined,
    ...bindings,
    PASSWORD_PEPPER: TEST_PEPPER,
    // Off by default; suites that test the CAPTCHA set CAPTCHA: "anubis" and
    // hand in a fake ANUBIS binding (tests/anubis.test.ts).
    CAPTCHA: "off",
    // Off by default too: test requests carry no user agent, which the
    // crawler budget counts as a robot. tests/crawler-budget.test.ts turns it on.
    CRAWLER_BUDGET: "off",
    RELAY_TOKEN: TEST_RELAY_TOKEN,
    AGENT_TOKENS: "",
    VERSION: "9.9.9-test",
    COMMIT_SHA: "abc1234",
    // The forum's own chat is off since Wempo Chat (2026-12-19); the old chat
    // suites still run against it until that code is deleted.
    LEGACY_FORUM_CHAT: "on",
    ASSETS: makeAssets(),
    ...overrides,
    ...(schema ? { __sqlite: schema.sqlite, __skipped: schema.skipped } : {}),
  };
  // The fakes only cover what the worker touches, so they are cast once here.
  return env as unknown as TestEnv;
}

// countQueries(env) -> { watched, queries }: the same env, counting what a run
// spends of D1's queries-per-invocation limit. A batch() is one query, however
// many statements it holds (developers.cloudflare.com/d1/platform/limits/, 2026-12-26).
export function countQueries(env: TestEnv): { watched: TestEnv; queries: () => number } {
  let count = 0;
  const db = new Proxy(env.FORUM_DB, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      return (...args: unknown[]): unknown => {
        if (key === "prepare") count += 1;
        if (key === "batch") count += 1 - (args[0] as unknown[]).length; // its statements counted when prepared
        return Reflect.apply(value, target, args);
      };
    },
  });
  return { watched: { ...env, FORUM_DB: db }, queries: () => count };
}
