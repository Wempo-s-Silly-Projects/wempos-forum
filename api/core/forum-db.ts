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

// The forum's database port. Business logic reaches the database only
// through forumDb(env), never through the raw Cloudflare binding, so a
// different engine (libSQL now, PostgreSQL later) can be plugged in at one
// place. See docs/off-cloudflare.md for the plan.
//
// The shape below is the slice of the D1 API the forum really uses. D1 is the
// default driver and satisfies it as-is, so there is no wrapper at runtime.
// A new driver implements ForumDb and returns it from forumDb(); nothing else
// in the codebase changes.

import { createClient } from "@libsql/client/web";
import { LibsqlForumDb } from "./forum-db-libsql.ts";

export interface ForumMeta {
  readonly changes?: number | undefined;
  readonly last_row_id?: number | undefined;
  readonly rows_read?: number | undefined;
  readonly rows_written?: number | undefined;
  readonly [key: string]: unknown;
}

export interface ForumResult<T = Record<string, unknown>> {
  readonly success: boolean;
  readonly results: T[];
  readonly meta: ForumMeta;
}

export interface ForumStatement {
  bind(...values: unknown[]): ForumStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  first<T = unknown>(column: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<ForumResult<T>>;
  run<T = Record<string, unknown>>(): Promise<ForumResult<T>>;
}

export interface ForumDb {
  prepare(sql: string): ForumStatement;
  // One implicit transaction: any failure rolls every statement back.
  batch<T = unknown>(statements: ForumStatement[]): Promise<ForumResult<T>[]>;
  exec(sql: string): Promise<unknown>;
}

// The binding the forum needs. Env satisfies it. With TURSO_DATABASE_URL
// set (and the TURSO_AUTH_TOKEN secret), the forum reads and writes Turso
// instead of the D1 binding; FORUM_DB stays bound so a rollback is just
// unsetting the URL.
export interface ForumDbEnv {
  readonly FORUM_DB: ForumDb;
  readonly TURSO_DATABASE_URL?: string | undefined;
  readonly TURSO_AUTH_TOKEN?: string | undefined;
}

// For callers that tolerate a missing binding (settings reads, gags): null
// when the database isn't bound.
export function boundForumDb(
  env: { readonly FORUM_DB?: ForumDb | undefined; readonly TURSO_DATABASE_URL?: string | undefined; readonly TURSO_AUTH_TOKEN?: string | undefined } | null | undefined,
): ForumDb | null {
  if (!env?.FORUM_DB) return null;
  return forumDb({ FORUM_DB: env.FORUM_DB, TURSO_DATABASE_URL: env.TURSO_DATABASE_URL, TURSO_AUTH_TOKEN: env.TURSO_AUTH_TOKEN });
}

// One HTTP client per database URL per isolate: the web client holds no
// connection, so sharing it across requests is safe.
const tursoByUrl = new Map<string, ForumDb>();

// Called once at the top of each request and cron run. With Turso on, the
// request gets its own database handle that answers repeated identical reads
// from memory, which keeps a page under the free plan's 50 fetches. With D1
// (the default) env comes back unchanged.
export function withRequestDb<E extends Partial<ForumDbEnv>>(env: E): E {
  if (!env.FORUM_DB) return env;
  const shared = forumDb({ FORUM_DB: env.FORUM_DB, TURSO_DATABASE_URL: env.TURSO_DATABASE_URL, TURSO_AUTH_TOKEN: env.TURSO_AUTH_TOKEN });
  if (!(shared instanceof LibsqlForumDb)) return env;
  return { ...env, FORUM_DB: LibsqlForumDb.requestView(shared), TURSO_DATABASE_URL: undefined };
}

// The one place a driver is chosen: Turso when TURSO_DATABASE_URL is set,
// otherwise the D1 binding.
export function forumDb(env: ForumDbEnv): ForumDb {
  const url = env.TURSO_DATABASE_URL;
  if (!url) return env.FORUM_DB;
  const key = url + "\n" + (env.TURSO_AUTH_TOKEN ?? "");
  const cached = tursoByUrl.get(key);
  if (cached) return cached;
  const db = new LibsqlForumDb(createClient({ url, intMode: "number", ...(env.TURSO_AUTH_TOKEN ? { authToken: env.TURSO_AUTH_TOKEN } : {}) }));
  tursoByUrl.set(key, db);
  return db;
}

// An id list written straight into the SQL, for `IN (...)`. Safe because every
// value must be a whole number. Bound parameters stop at 100 per D1 query,
// and json_each(?) bills extra rows read for every id.
export const intList = (values: Iterable<number>): string => {
  const out: string[] = [];
  for (const value of values) {
    if (!Number.isSafeInteger(value)) throw new Error("expected an integer id, got " + String(value));
    out.push(String(value));
  }
  return out.join(", ");
};
