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

// GET /api/version/schema: the migration names the live database has, for the
// release smoke (scripts/release/smoke.ts). Names only, read by name; open
// during maintenance and login_required, like /api/version next to it.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../../worker.ts";
import { makeEnv, makeLimiters, type TestEnv } from "../helpers/d1.ts";
import { call } from "../helpers/seed.ts";

const NAMES = ["0001_first.sql", "0002_second.sql"];

// The server runtime's test database already has its own list; start without one.
function withoutMigrations(env: TestEnv): TestEnv {
  env.__sqlite.exec("DROP TABLE IF EXISTS d1_migrations");
  return env;
}

function withMigrations(env: TestEnv): TestEnv {
  withoutMigrations(env);
  env.__sqlite.exec("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP)");
  // Applied out of order on purpose: the answer is sorted by name.
  for (const name of [...NAMES].reverse()) env.__sqlite.prepare("INSERT INTO d1_migrations (name, applied_at) VALUES (?, 'then')").run(name);
  return env;
}

test("lists the applied migration names and nothing else", async () => {
  const response = await call(withMigrations(makeEnv()), "/api/version/schema");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type") ?? "", /application\/json/);
  assert.deepEqual(await response.json(), { migrations: NAMES });
});

test("a database with no migrations table is an error, never an empty list", async () => {
  const response = await call(withoutMigrations(makeEnv()), "/api/version/schema");
  assert.equal(response.status, 500);
});

test("stays open while the forum is in maintenance or needs a login", async () => {
  for (const setting of ["maintenance_mode", "login_required"]) {
    const env = withMigrations(makeEnv());
    env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, '1', 0)").run(setting);
    assert.notEqual((await call(env, "/api/posts")).status, 200, setting + " is really on");
    assert.equal((await call(env, "/api/version/schema")).status, 200, setting);
  }
});

test("is rate limited, and only answers GET", async () => {
  const env = withMigrations(makeEnv({ ...makeLimiters(false).bindings }));
  assert.equal((await call(env, "/api/version/schema")).status, 429);
  const post = new Request("https://wempos-forum.com/api/version/schema", { method: "POST" });
  assert.equal((await worker.fetch(post, withMigrations(makeEnv()), {} as unknown as ExecutionContext)).status, 404);
});
