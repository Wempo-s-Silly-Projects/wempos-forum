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

// There is no way in that the rulebook doesn't know. What stands in front of the
// ways it does know is in areas.js.
import assert from "node:assert/strict";
import test from "node:test";
import { asked } from "./asked.js";
import { covers, writeRoutes } from "./inventory.js";
import { RULES } from "./rulebook.js";

const found = await asked(writeRoutes);

test("there's no way to change something that the rulebook doesn't know", (t) => {
  const routes = found();
  const actions = Object.keys(RULES);
  const unlisted = routes.filter((route) => !actions.some((action) => covers(action, route)));
  t.diagnostic(`${routes.length} addresses take a write`);
  assert.ok(routes.length > 200, "the search for addresses found hardly any, so it's broken");
  assert.equal(unlisted.length, 0, `\nnot in rulebook.js:\n${unlisted.map(({ method, path, status }) => `${method} ${path} (${status})`).join("\n")}`);
});
