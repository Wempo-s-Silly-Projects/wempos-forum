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

// Tells whoever keeps finished pages that something in a packed forum changed:
// one row in page_changes for each change visitors can see, written in the same
// batch as the change itself. That table has a migration of its own, which may
// come later, so until it is there nothing is written.
import { db, nowSeconds, unlessTableMissing } from "../core/db.js";

const REMEMBER_MS = 60_000;
const known = new WeakMap(); // database -> { until, isThere }

async function hasPageChanges(database) {
  const cached = known.get(database);
  if (cached && cached.until > Date.now()) return cached.isThere;
  const isThere = (await unlessTableMissing("page_changes", database.prepare("SELECT 1 FROM page_changes WHERE 0").all())) !== undefined;
  // A table that is there stays there.
  known.set(database, { until: isThere ? Infinity : Date.now() + REMEMBER_MS, isThere });
  return isThere;
}

/**
 * The statements that write down these changes: none, or one. Each change is
 * { kind, ref, root, word }: 'post' (ref is the post, root its thread, word the
 * board), 'user' (ref is the member, word their name in lower case) or 'all' (a
 * whole forum came or went: ref, root and word are empty). `bumps` says that the
 * same batch raises guest_cache_gen by one; exactly one row carries that.
 */
export async function changeStatements(env, changes, { bumps = false } = {}) {
  const database = db(env);
  if (!changes.length || !(await hasPageChanges(database))) return [];
  const rows = changes.map(({ kind, ref = null, root = null, word = null }, index) => [kind, ref, root, word, bumps && index === 0 ? 1 : 0]);
  return [database.prepare(
    "INSERT INTO page_changes (kind, ref, root, word, bumps, at) SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, ? FROM json_each(?) ORDER BY key",
  ).bind(nowSeconds(), JSON.stringify(rows))];
}
