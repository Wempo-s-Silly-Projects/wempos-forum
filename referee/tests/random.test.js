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

import assert from "node:assert/strict";
import { test } from "node:test";
import { openDatabase } from "../lib/d1.js";
import { installDeterminism, resetDeterminism } from "../lib/determinism.js";

// Swaps this process's clock and dice, so it lives in a file of its own.
installDeterminism();

test("SQL random() repeats for the same case seed and still varies within a case", () => {
  const db = openDatabase(":memory:");
  const roll = () => {
    resetDeterminism(7);
    return db.prepare("SELECT CAST(random() AS TEXT) AS a, CAST(random() AS TEXT) AS b, hex(randomblob(4)) AS c").get();
  };
  const first = roll();
  assert.deepEqual({ ...roll() }, { ...first });
  assert.notEqual(first.a, first.b);
  assert.equal(first.c.length, 8);
  db.close();
});
