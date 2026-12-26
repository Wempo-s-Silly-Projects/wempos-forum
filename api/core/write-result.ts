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

// How to read a D1 write's meta.changes.
//
// D1 reports meta.changes as the difference in SQLite's total_changes()
// before and after the statement (Cloudflare's D1 API docs: "as provided by
// SQLite's sqlite3_total_changes()"; local workerd/Miniflare does the same).
// So it also counts every row a trigger or a foreign-key cascade wrote: an
// UPDATE of a post's body that fires guest_cache_gen_post_update (0116)
// reports 2, a DELETE of a post with replies and reactions reports many.
// libSQL (the self-hosted adapter) reports sqlite3_changes() instead, which
// leaves those rows out. Code that asks "did my statement hit its row?"
// must therefore ask "at least one", never "exactly one": a trigger or a
// cascade only fires when the statement itself changed a row, so 0 still
// means the guard refused, on every engine.
//
// Never use meta.changes as a count of the statement's own rows (for "hid 3
// posts" or an audit log): use RETURNING and count the returned rows.

interface WriteMeta { readonly meta?: { readonly changes?: unknown } | null }

// True when the statement changed at least one row of its own.
export function wroteRow(result: WriteMeta | null | undefined): boolean {
  return Number(result?.meta?.changes) >= 1;
}
