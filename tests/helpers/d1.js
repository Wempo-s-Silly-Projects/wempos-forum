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

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statfsSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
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

// Running every migration takes about 200 ms, and nearly every test wants its
// own database. So it happens once, into a file that each test gets a copy of.
// tests/d1-template.test.js holds a copy to a full run, table by table.
const TEMPLATES = fileURLToPath(new URL("../../node_modules/.cache/forum-test-db/", import.meta.url));
// Memory is the quickest place for those, where there is plenty of it: Docker
// gives /dev/shm 64 MB unless told otherwise.
const ROOM_FOR_COPIES = 2 ** 30;
const freeIn = (folder) => { const { bavail, bsize } = statfsSync(folder); return bavail * bsize; };
const COPIES = existsSync("/dev/shm") && freeIn("/dev/shm") >= ROOM_FOR_COPIES ? "/dev/shm" : tmpdir();
// What decides how a database is made, besides the migrations.
const MAKERS = ["./d1.js", "../../deploy/host/migrate.js", "../../deploy/host/sqlite-d1.js"].map((path) => new URL(path, import.meta.url));

const migrationNames = () => readdirSync(MIGRATIONS).filter((name) => name.endsWith(".sql")).sort();

function templateFile(kind, makers, build) {
  const hash = createHash("sha256").update(process.versions.sqlite).update(kind);
  for (const text of makers) hash.update("\0").update(text);
  for (const name of migrationNames()) hash.update(`\0${name}\0`).update(readFileSync(new URL(name, MIGRATIONS)));
  const path = join(TEMPLATES, `${hash.digest("hex").slice(0, 32)}.sqlite`);
  if (existsSync(path)) return path;
  // Test files run side by side: build under a private name, then rename.
  mkdirSync(TEMPLATES, { recursive: true });
  const draft = `${path}.${process.pid}`;
  build(draft);
  renameSync(draft, path);
  return path;
}

// When scripts/trace-inputs.js is watching, a test is tied to the tables its
// SQL can reach instead of to every migration, so a new table only brings back
// the tests that use it. What `prepare` reads is the same for every test.
function prepared(prepare) {
  const { schema } = Reflect.get(process, Symbol.for("forum.trace-inputs")) ?? {};
  return typeof schema === "function" ? schema(prepare) : prepare();
}

// The migrations write down when they ran. For a test that is now.
const CLOCKS = {
  fake: "UPDATE mod_v4_reset SET cutoff = CAST(strftime('%s', 'now') AS INTEGER), armed_at = CAST(strftime('%s', 'now') AS INTEGER) WHERE completed_at IS NULL",
};
CLOCKS.server = `${CLOCKS.fake}; UPDATE d1_migrations SET applied_at = CURRENT_TIMESTAMP`;

const templates = new Map();
let copies = 0;

// A connection to a fresh copy. The file is unlinked as soon as it is open, so
// it goes away with the connection, the way an in-memory database does.
function openCopy(kind, build) {
  // Read out here, where it counts as something the test depends on.
  if (!templates.has(kind)) {
    const makers = MAKERS.map((url) => readFileSync(url));
    templates.set(kind, prepared(() => templateFile(kind, makers, build)));
  }
  return prepared(() => {
    copies += 1;
    const path = join(COPIES, `forum-test-${process.pid}-${copies}-${Math.random().toString(36).slice(2)}.sqlite`);
    copyFileSync(templates.get(kind), path);
    try {
      const database = new DatabaseSync(path);
      database.exec("PRAGMA journal_mode = MEMORY; PRAGMA synchronous = OFF; PRAGMA foreign_keys = ON");
      database.exec(CLOCKS[kind]);
      return database;
    } finally {
      rmSync(path, { force: true });
    }
  });
}

const isEmpty = (database) => prepared(() => database.prepare("SELECT count(*) AS n FROM sqlite_master").get().n === 0);

function replay(database, through) {
  for (const name of migrationNames().filter((file) => /^\d{4}_/.test(file))) {
    if (Number(name.slice(0, 4)) > through) break;
    database.exec(readFileSync(new URL(name, MIGRATIONS), "utf8"));
  }
}

function buildFake(path) {
  const database = new DatabaseSync(path);
  database.exec("PRAGMA foreign_keys = ON");
  replay(database, Infinity);
  database.close();
}

function buildServer(path) {
  const database = new SqliteD1(path);
  applyMigrations(database, fileURLToPath(MIGRATIONS));
  database.sqlite.exec("PRAGMA journal_mode = DELETE"); // one file, no log beside it
  database.close();
}

function normalize(value) {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value === undefined) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  return value;
}

// SQLite compiles a statement each time it's prepared, and the forum asks the
// same few hundred over and over. So each database keeps the ones it knows.
const statements = new WeakMap();

function prepareOnce(database, sql) {
  const known = statements.get(database) ?? new Map();
  statements.set(database, known);
  if (!known.has(sql)) known.set(sql, database.prepare(sql));
  return known.get(sql);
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
    return prepareOnce(this.database, this.sql);
  }

  async first(column) {
    const row = this.#prepared().get(...this.values);
    if (!row) return null;
    return column ? row[column] ?? null : { ...row };
  }

  #totalChanges() {
    return Number(prepareOnce(this.database, "SELECT total_changes() AS n").get().n);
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
    if (through === Infinity && isEmpty(this.database)) {
      this.database.close();
      this.database = openCopy("fake", buildFake);
    } else replay(this.database, through);
    return this;
  }
}

class ServerD1 extends SqliteD1 {
  #used = false;

  constructor() {
    super(":memory:");
  }

  get database() {
    return this.sqlite;
  }

  statement(sql) {
    this.#used = true;
    return super.statement(sql);
  }

  migrate(through = Infinity) {
    if (through !== Infinity) replay(this.sqlite, through);
    else if (!this.#used && isEmpty(this.sqlite)) {
      this.sqlite.close();
      this.sqlite = openCopy("server", buildServer);
    } else applyMigrations(this, fileURLToPath(MIGRATIONS));
    return this;
  }
}

export const TestD1 = ON_SERVER ? ServerD1 : FakeD1;

/** A rate limiter that always lets the call through. */
export const openLimiter = Object.freeze({ limit: async () => ({ success: true }) });

// The real limiters with a lot more room: tests knock far more often than one
// visitor may. tests/selfhost-parts.test.js checks the exact numbers.
const SERVER_ROOM = 1000;

let rules;

function serverLimiters() {
  rules ??= readLimitRules(readFileSync(new URL("../../wrangler.toml", import.meta.url), "utf8"));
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
  // Opening a database for a test that brings its own would only take time.
  const own = Object.hasOwn(extra, "FORUM_DB") ? {} : { FORUM_DB: new TestD1() };
  return { ...own, CRAWLER_BUDGET: "off", ...limiters, ...server, ...extra };
}
