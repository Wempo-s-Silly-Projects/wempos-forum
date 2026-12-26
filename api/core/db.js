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

// The forum's database port. Code reaches the database only through db(env),
// never the raw binding, so another engine can be plugged in at one place.
//
// The shape is the slice of the D1 API the forum uses: prepare(sql) ->
// bind(...) -> first() / all() / run(), plus batch() (one transaction) and
// exec(). D1 satisfies it as-is. The libSQL (Turso) and Postgres drivers
// implement the same shape (api/core/db-libsql.js, api/core/db-postgres.js)
// and land with their phase of the rebuild.

/** @typedef {{ FORUM_DB?: object, TURSO_DATABASE_URL?: string, TURSO_AUTH_TOKEN?: string }} DbEnv */

/** @type {Array<(env: DbEnv) => object | null>} */
const drivers = [];

/**
 * Adds an alternative driver. It answers a database for an env it handles
 * (for example one with TURSO_DATABASE_URL set) and null otherwise.
 */
export function registerDriver(pick) {
  drivers.push(pick);
}

/**
 * The forum database for this env. Throws when nothing is bound.
 * @param {DbEnv} env
 */
export function db(env) {
  const found = boundDb(env);
  if (!found) throw new Error("the forum database is not bound");
  return found;
}

/** The database, or null when none is bound (callers that can do without). */
export function boundDb(env) {
  if (!env) return null;
  for (const pick of drivers) {
    const picked = pick(env);
    if (picked) return picked;
  }
  return env.FORUM_DB ?? null;
}

/** The first column of the first row, or null. */
export async function scalar(statement, column) {
  const row = await statement.first();
  if (!row) return null;
  return column ? row[column] ?? null : Object.values(row)[0] ?? null;
}

/** All rows of a statement as an array (never undefined). */
export async function rows(statement) {
  const result = await statement.all();
  return result?.results ?? [];
}

/** Rows changed by a run() result. */
export function changes(result) {
  return Number(result?.meta?.changes) || 0;
}

/** A Unix timestamp in seconds. */
export function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}
