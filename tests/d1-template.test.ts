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

// loadSchema() hands out copies of a prebuilt database; a copy has to be the
// same database a full replay of migrations/*.sql makes.
import assert from "node:assert/strict";
import test from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { loadSchema, replayMigrations } from "./helpers/d1.ts";

const objects = (db: DatabaseSync) => db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name").all();

function rows(db: DatabaseSync): Record<string, unknown[]> {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  return Object.fromEntries(tables.map(({ name }) => [String(name), db.prepare(`SELECT * FROM "${String(name)}"`).all()]));
}

test("a copied database has the schema and rows of a full replay", () => {
  // Arrange: the clock can tick between the two, so take a pair from one second
  const sameSecond = () => {
    for (;;) {
      const before = Math.floor(Date.now() / 1000);
      const pair = { copy: loadSchema(), replay: replayMigrations() };
      const stamped = [pair.copy.sqlite, pair.replay.sqlite].map((db) => db.prepare("SELECT cutoff FROM mod_v4_reset").get()?.cutoff);
      if (stamped[0] === stamped[1] && Math.floor(Date.now() / 1000) === before) return pair;
    }
  };
  const { copy, replay } = sameSecond();

  // Assert
  assert.deepEqual(replay.skipped, []);
  assert.deepEqual(objects(copy.sqlite), objects(replay.sqlite));
  assert.deepEqual(rows(copy.sqlite), rows(replay.sqlite));
  assert.equal(copy.sqlite.prepare("PRAGMA foreign_keys").get()?.foreign_keys, 1);
});

test("copies don't share rows", () => {
  const [first, second] = [loadSchema().sqlite, loadSchema().sqlite];
  first.exec("UPDATE mod_v4_reset SET legacy_max_ban_id = 77");
  assert.equal(second.prepare("SELECT legacy_max_ban_id AS n FROM mod_v4_reset").get()?.n, 0);
  assert.equal(loadSchema().sqlite.prepare("SELECT legacy_max_ban_id AS n FROM mod_v4_reset").get()?.n, 0);
});
