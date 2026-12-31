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
// exec(). D1 satisfies it as-is. With TURSO_DATABASE_URL set (and the
// TURSO_AUTH_TOKEN secret), the forum uses Turso through the libSQL driver
// (api/core/db-libsql.js) instead; FORUM_DB stays bound so a rollback is just
// unsetting the URL. The Postgres driver (api/core/db-postgres.js) isn't
// picked here yet.
import { createClient } from "@libsql/client/web";
import { LibsqlForumDb } from "./db-libsql.js";

/** @typedef {{ FORUM_DB?: object, TURSO_DATABASE_URL?: string, TURSO_AUTH_TOKEN?: string }} DbEnv */

/** @type {Array<(env: DbEnv) => object | null>} */
const drivers = [];

/**
 * Adds an alternative driver. It answers a database for an env it handles
 * and null otherwise. Drivers registered later are asked first.
 */
export function registerDriver(pick) {
  drivers.unshift(pick);
}

// One HTTP client per database URL per isolate: the web client holds no
// connection, so sharing it across requests is safe.
const tursoByUrl = new Map();

function tursoDriver(env) {
  const url = env.TURSO_DATABASE_URL;
  if (!url) return null;
  const key = url + "\n" + (env.TURSO_AUTH_TOKEN ?? "");
  if (!tursoByUrl.has(key)) {
    const auth = env.TURSO_AUTH_TOKEN ? { authToken: env.TURSO_AUTH_TOKEN } : {};
    tursoByUrl.set(key, new LibsqlForumDb(createClient({ url, intMode: "number", ...auth })));
  }
  return tursoByUrl.get(key);
}

registerDriver(tursoDriver);

/**
 * Called once at the top of each request and cron run. With Turso on, the
 * request gets its own handle that answers repeated identical config reads
 * from memory, which keeps a page under the free plan's 50 fetches. With D1
 * (the default) env comes back unchanged.
 */
export function withRequestDb(env) {
  if (!env?.FORUM_DB) return env;
  const shared = boundDb(env);
  if (!(shared instanceof LibsqlForumDb)) return env;
  return { ...env, FORUM_DB: LibsqlForumDb.requestView(shared), TURSO_DATABASE_URL: undefined };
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
  if (!env?.FORUM_DB) return null;
  for (const pick of drivers) {
    const picked = pick(env);
    if (picked) return picked;
  }
  return env.FORUM_DB ?? null;
}

/** Whether this env reads and writes Turso, a per-request handle included. */
export const usesTurso = (env) => boundDb(env) instanceof LibsqlForumDb;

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

/**
 * Did this write hit its row? D1's meta.changes is the difference in SQLite's
 * total_changes(), so rows written by triggers and foreign-key cascades count
 * too (an edited post reports 2). Always ask "at least one", never "exactly
 * one", and never use the number as a count of the statement's own rows: use
 * RETURNING for that. Zero still means the guard refused, because triggers
 * only fire when the statement itself changed something.
 */
export function wroteRow(result) {
  return Number(result?.meta?.changes) >= 1;
}

/** For code that can be live before its migration: the work, or undefined while a table whose name starts like that is missing. */
export const unlessTableMissing = (name, work) => work.catch((error) => {
  if (!String(error?.message ?? error).replace("main.", "").includes(`no such table: ${name}`)) throw error;
});

/** A Unix timestamp in seconds. */
export function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

/** Seconds as an ISO time; null stays null. */
export const isoTime = (seconds) => (seconds === null || seconds === undefined ? null : new Date(Number(seconds) * 1000).toISOString());

/** The object a site_settings row holds, or {} for a row that can't be read. */
export function parsedRow(value) {
  try {
    const data = JSON.parse(value);
    return data !== null && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

/** Saves one site_settings row, new or not. A statement, so it can go in a batch. */
export const saveSettingRow = (database, key, value, now = nowSeconds()) => database.prepare(
  "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
).bind(key, value, now);
