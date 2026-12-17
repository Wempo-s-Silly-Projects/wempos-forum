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

// The binding the forum needs. Env satisfies it.
export interface ForumDbEnv {
  readonly FORUM_DB: ForumDb;
}

// For callers that tolerate a missing binding (settings reads, gags): null
// when the database isn't bound.
export function boundForumDb(env: { readonly FORUM_DB?: ForumDb | undefined } | null | undefined): ForumDb | null {
  return env?.FORUM_DB ? forumDb({ FORUM_DB: env.FORUM_DB }) : null;
}

// The one place a driver is chosen. Today that is always the D1 binding.
export function forumDb(env: ForumDbEnv): ForumDb {
  return env.FORUM_DB;
}
