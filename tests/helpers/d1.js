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

// A D1 stand-in for tests, backed by Node's built-in SQLite. It keeps D1's
// shape: prepare().bind().first()/all()/run(), batch() as one transaction,
// exec(). Migrations can be loaded so tests run against the real schema.
//
// FORUM_TEST_RUNTIME=server (`pnpm run test:server`) runs the suite on the
// parts a self-hosted forum is made of instead (deploy/host/): its database,
// its migration runner and its rate limiters.

import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { RATE_LIMIT_BINDINGS } from "../../api/core/config.js";
import { makeLimiter, readLimitRules } from "../../deploy/host/limiter.js";
import { applyMigrations } from "../../deploy/host/migrate.js";
import { SqliteD1 } from "../../deploy/host/sqlite-d1.js";

const ON_SERVER = process.env.FORUM_TEST_RUNTIME === "server";

const MIGRATIONS = new URL("../../migrations/", import.meta.url);

// D1 takes at most 100 bound parameters per query
// (https://developers.cloudflare.com/d1/platform/limits/, read 2026-12-26).
// Plain SQLite takes thousands, which would hide "too many SQL variables".
const MAX_BOUND_PARAMETERS = 100;

function normalize(value) {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  return value;
}

class Statement {
  constructor(database, sql, values = []) {
    this.database = database;
    this.sql = sql;
    this.values = values;
  }

  bind(...values) {
    return new Statement(this.database, this.sql, values.map(normalize));
  }

  #prepared() {
    if (this.values.length > MAX_BOUND_PARAMETERS) {
      throw new Error("D1_ERROR: too many SQL variables at offset 0: SQLITE_ERROR");
    }
    return this.database.prepare(this.sql);
  }

  async first(column) {
    const row = this.#prepared().get(...this.values);
    if (!row) return null;
    return column ? row[column] ?? null : { ...row };
  }

  #totalChanges() {
    return Number(this.database.prepare("SELECT total_changes() AS n").get().n);
  }

  // meta.changes counts like D1 does (hosted and local): the difference in
  // total_changes(), so trigger and cascade rows are in it. node:sqlite's own
  // `changes` leaves them out and would hide "exactly one row" bugs.
  runSync() {
    const statement = this.#prepared();
    const before = this.#totalChanges();
    if (statement.columns().length > 0) {
      const results = statement.all(...this.values).map((row) => ({ ...row }));
      return { success: true, results, meta: { changes: this.#totalChanges() - before, last_row_id: 0, rows_read: results.length } };
    }
    const info = statement.run(...this.values);
    return {
      success: true,
      results: [],
      meta: { changes: this.#totalChanges() - before, last_row_id: Number(info.lastInsertRowid), rows_read: 0 },
    };
  }

  async all() {
    return this.runSync();
  }

  async run() {
    return this.runSync();
  }
}

class FakeD1 {
  constructor() {
    this.database = new DatabaseSync(":memory:");
    this.database.exec("PRAGMA foreign_keys = ON");
  }

  prepare(sql) {
    return new Statement(this.database, sql);
  }

  // Runs without a pause, so two batches sent together can't end up inside
  // each other's transaction (D1 runs them one after the other).
  async batch(statements) {
    this.database.exec("BEGIN");
    try {
      const results = [];
      for (const statement of statements) results.push(statement.runSync());
      this.database.exec("COMMIT");
      return results;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  async exec(sql) {
    this.database.exec(sql);
    return { count: 1 };
  }

  /** Applies every migration file in order (or up to `through`, inclusive). */
  migrate(through = Infinity) {
    const files = readdirSync(MIGRATIONS).filter((name) => /^\d{4}_.*\.sql$/.test(name)).sort();
    for (const name of files) {
      if (Number(name.slice(0, 4)) > through) break;
      this.database.exec(readFileSync(join(MIGRATIONS.pathname, name), "utf8"));
    }
    return this;
  }
}

class ServerD1 extends SqliteD1 {
  constructor() {
    super(":memory:");
    this.database = this.sqlite;
  }

  migrate(through = Infinity) {
    if (through !== Infinity) return FakeD1.prototype.migrate.call(this, through);
    applyMigrations(this, MIGRATIONS.pathname);
    return this;
  }
}

export const TestD1 = ON_SERVER ? ServerD1 : FakeD1;

/** A rate limiter that always lets the call through. */
export const openLimiter = Object.freeze({ limit: async () => ({ success: true }) });

// The real limiters with a lot more room: tests knock far more often than one
// visitor may. tests/selfhost-parts.test.js checks the exact numbers.
const SERVER_ROOM = 1000;

function serverLimiters() {
  const rules = readLimitRules(readFileSync(new URL("../../wrangler.toml", import.meta.url), "utf8"));
  return Object.fromEntries([...rules].map(([name, { limit, period }]) => [name, makeLimiter({ limit: limit * SERVER_ROOM, period })]));
}

/**
 * A minimal env: a fresh database, an open limiter for every rate-limit
 * binding, and any extra bindings (which win).
 */
export function testEnv(extra = {}) {
  const limiters = Object.fromEntries([...new Set(Object.values(RATE_LIMIT_BINDINGS))].map((name) => [name, openLimiter]));
  // Test requests carry no user agent, which the crawler budget counts as a
  // robot, so it's off unless a test turns it on.
  const server = ON_SERVER ? { ...serverLimiters(), SELF_HOSTED: "true" } : {};
  return { FORUM_DB: new TestD1(), CRAWLER_BUDGET: "off", ...limiters, ...server, ...extra };
}
