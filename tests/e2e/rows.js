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

// Rows a spec can't make by clicking: a link that arrives by mail, an account
// from years ago. They go in through the forum's own Worker
// (worker-with-door.js), so nothing else ever writes to its database file.
import assert from "node:assert/strict";
import { OFF_AT_FIRST } from "../../api/core/modules.js";

const shared = () => ({ baseUrl: process.env.E2E_BASE_URL, setupSecret: process.env.E2E_SETUP_SECRET });

async function changeRowsOf({ baseUrl, setupSecret }, statements) {
  assert.ok(baseUrl && setupSecret, "no forum to change: run the check with `pnpm e2e`");
  const { protocol, port } = new URL(baseUrl);
  const answer = await fetch(`${protocol}//127.0.0.1:${port}/e2e-rows`, {
    method: "POST",
    headers: { "X-E2E-Secret": setupSecret },
    body: JSON.stringify(statements),
  });
  assert.equal(answer.status, 200, `changing rows: ${await answer.clone().text()}`);
  return await answer.json();
}

/** Runs statements like ["UPDATE ... WHERE id = ?", 7] together; answers [{ rows, changes }]. */
export const changeRows = (...statements) => changeRowsOf(shared(), statements);

/**
 * A new forum starts with a few features off. The checks want them all, so this
 * goes before the first-time setup. forum: one the spec started itself.
 */
export const everythingOn = (forum = shared()) => changeRowsOf(forum,
  [["INSERT INTO instance_modules (id, enabled, updated_at) SELECT value, 1, 1 FROM json_each(?) WHERE true ON CONFLICT(id) DO UPDATE SET enabled = 1", JSON.stringify(OFF_AT_FIRST)]]);
