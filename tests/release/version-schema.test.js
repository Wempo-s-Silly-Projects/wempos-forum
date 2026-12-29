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
// release smoke (scripts/release/smoke.js). Names only, read by name; open
// during maintenance and login_required, like /api/version next to it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { forum } from "../helpers/forum.js";

const NAMES = ["0001_first.sql", "0002_second.sql"];

// The server runtime's test database already has its own list; start without one.
async function withMigrations() {
  const site = await forum();
  site.run("DROP TABLE IF EXISTS d1_migrations");
  site.run("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP)");
  // Applied out of order on purpose: the answer is sorted by name.
  for (const name of [...NAMES].reverse()) site.run("INSERT INTO d1_migrations (name, applied_at) VALUES (?, 'then')", name);
  return site;
}

test("lists the applied migration names and nothing else", async () => {
  const { status, headers, body } = await (await withMigrations()).guest("version/schema");
  assert.equal(status, 200);
  assert.match(headers.get("Content-Type") ?? "", /application\/json/);
  assert.deepEqual(body, { migrations: NAMES });
});

test("a database with no migrations table is an error, never an empty list", async () => {
  const site = await withMigrations();
  site.run("DROP TABLE d1_migrations");
  assert.equal((await site.guest("version/schema")).status, 500);
});

test("stays open while the forum is in maintenance or needs a login", async () => {
  for (const key of ["maintenance_mode", "login_required"]) {
    const site = await withMigrations();
    site.setting(key, "1");
    assert.notEqual((await site.guest("posts")).status, 200, `${key} is really on`);
    assert.equal((await site.guest("version/schema")).status, 200, key);
  }
});

test("is rate limited, and only answers GET", async () => {
  const site = await withMigrations();
  assert.equal((await site.owner("version/schema", "POST", {})).status, 404);
  for (const [name, value] of Object.entries(site.env)) {
    if (typeof value?.limit === "function") site.env[name] = { limit: async () => ({ success: false }) };
  }
  assert.equal((await site.guest("version/schema")).status, 429);
});
