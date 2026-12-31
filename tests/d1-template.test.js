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

// A test database starts as a copy of a ready-made one (tests/helpers/d1.js).
// It has to be the same database that running every migration makes.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import { TestD1 } from "./helpers/d1.js";

const LAST = Math.max(...readdirSync(new URL("../migrations/", import.meta.url)).map((name) => Number(name.slice(0, 4)) || 0));

const objects = (db) => db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE '%d1_migrations%' ORDER BY type, name").all();

function rows(db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%d1_migrations%' ORDER BY name").all()
    .filter(({ name }) => name !== "sqlite_sequence");
  return Object.fromEntries(tables.map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all()]));
}

// `migrate(number)` always runs the files themselves.
const copied = () => new TestD1().migrate().database;
const replayed = () => new TestD1().migrate(LAST).database;
const stamp = (db) => db.prepare("SELECT cutoff FROM mod_v4_reset").get().cutoff;

test("a copied database has the schema and rows of a full run", () => {
  // Arrange: the clock can tick in between, so take a pair from one second
  let pair = [copied(), replayed()];
  for (let tries = 0; stamp(pair[0]) !== stamp(pair[1]) && tries < 50; tries += 1) {
    const replay = replayed();
    pair = [copied(), replay];
  }

  // Assert
  const [copy, replay] = pair;
  assert.deepEqual(objects(copy), objects(replay));
  assert.deepEqual(rows(copy), rows(replay));
  assert.ok(objects(copy).length > 100);
  for (const pragma of ["foreign_keys", "user_version", "encoding"]) {
    assert.deepEqual(copy.prepare(`PRAGMA ${pragma}`).get(), replay.prepare(`PRAGMA ${pragma}`).get());
  }
});

test("copies don't share rows, and say they were made now", () => {
  const [first, second] = [copied(), copied()];
  first.exec("UPDATE mod_v4_reset SET legacy_max_ban_id = 77");
  for (const db of [second, copied()]) {
    assert.equal(db.prepare("SELECT legacy_max_ban_id AS n FROM mod_v4_reset").get().n, 0);
    assert.ok(Math.abs(stamp(db) - Date.now() / 1000) < 60);
  }
});

test("a database that already has something in it isn't replaced", async () => {
  const db = new TestD1();
  await db.prepare("CREATE TABLE mine (n INTEGER)").run();
  db.migrate();
  assert.equal(db.database.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'mine'").get().n, 1);
  assert.equal(db.database.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'users'").get().n, 1);
});
