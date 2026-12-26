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

// Community import: the batch machinery the writer shares between its
// phases (members, places, posts, missing items). A phase builds one
// "unit" per item (all statements for that item), and addUnit puts units
// into one D1 batch until it's full or today's budget would run out.
import { forumDb, type ForumDb, type ForumDbEnv, type ForumResult, type ForumStatement } from "../core/forum-db.ts";
import { isModuleOn } from "../core/modules.ts";
import type { MissingItem } from "./bundle.ts";
import { canSpend, loadBudget, rowsWritten, saveBudget, sizeAfter, spend, type ImportBudget } from "./budget.ts";

export type ImportEnv = ForumDbEnv & { readonly SEARCH_DB?: ForumDb | undefined };
/** Fetches an image's bytes, or null when the source won't give them. */
/** Whether imported posts go in the search index now. With the search module
 *  off (the default) they don't: it would cost about 40% of the daily writes
 *  for nothing, and the owner's rebuild button covers them when it goes on. */
export const searchIndexOn = async (env: ImportEnv): Promise<boolean> =>
  Boolean(env.SEARCH_DB) && isModuleOn(env, "search");
export type FetchImage = (url: string) => Promise<Uint8Array | null>;

export interface WriteOptions {
  readonly startIndex?: number;
  /** Clock for the budget day (tests). */
  readonly nowMs?: number;
}

export interface WriteResult {
  readonly done: boolean;
  /** Where the next call starts. Equals the input length when done. */
  readonly nextIndex: number;
  readonly rowsWritten: number;
  /** True when the call stopped because today's budget ran out. */
  readonly stoppedForBudget: boolean;
  readonly counts: Readonly<Record<string, number>>;
}

// Written-row estimates. D1 counts each index entry as a written row, so
// these include the table's indexes (see the migrations for each table).
// replyTally is what the thread_reply_tally triggers (0151) add per reply.
export const ROWS = Object.freeze({
  post: 11, replyTally: 4, map: 1, threadTag: 2, missing: 2, attachment: 6, chunk: 2, dimensions: 1, permalink: 2,
  rootBump: 4, searchPerPost: 12, user: 3, member: 1, tag: 3, place: 1, jobUpdate: 1,
});
export const MAX_BATCH_STATEMENTS = 90;
export const MAX_BATCH_BYTES = 24 * 1024 * 1024;
export const LOOKUP_CHUNK = 400;
export const WINDOW = 200;
export const MAX_NAME_ATTEMPTS = 500;
// Same limit as the composer's quote button (src/client/quotes.ts).
export const QUOTE_SNIPPET_LIMIT = 120;
export const FORMER_MEMBER_SOURCE = "~former-member";
export const FORMER_MEMBER_NAME = "former_member";
export const PLACEHOLDER_SECRET = "!";
export const EMPTY_BODY_WITH_PICTURES = "*(picture)*";
export const MORE_PICTURES_BODY = "*(more pictures)*";
export const DETAIL_MAX = 200;

export const nowSecondsFrom = (nowMs: number): number => Math.floor(nowMs / 1000);
export const idempotencyKey = (jobId: number, sourceId: string): string => "imp:" + jobId + ":" + sourceId;

// ------------------------------------------------------------- batches

export interface Unit {
  readonly statements: readonly ForumStatement[];
  readonly estimate: number;
  readonly bytes: number;
}

export interface Batch {
  statements: ForumStatement[];
  estimate: number;
  bytes: number;
}

export const emptyBatch = (): Batch => ({ statements: [], estimate: 0, bytes: 0 });

export interface RunState {
  readonly db: ForumDb;
  readonly jobId: number;
  readonly nowS: number;
  budget: ImportBudget;
  written: number;
  lastSize: number | null;
}

export async function startRun(env: ImportEnv, jobId: number, options: WriteOptions): Promise<RunState> {
  const db = forumDb(env);
  const nowMs = options.nowMs ?? Date.now();
  return { db, jobId, nowS: nowSecondsFrom(nowMs), budget: await loadBudget(db, jobId, nowMs), written: 0, lastSize: null };
}

/** Runs the batch, records what it really wrote on the job row. */
export async function flush(run: RunState, batch: Batch, cursor: unknown): Promise<ForumResult<unknown>[]> {
  if (batch.statements.length === 0) return [];
  const results = await run.db.batch(batch.statements);
  const written = rowsWritten(results, batch.estimate) + ROWS.jobUpdate;
  run.budget = spend(run.budget, written);
  run.written += written;
  run.lastSize = sizeAfter(results) ?? run.lastSize;
  await saveBudget(run.db, run.budget, written, cursor, run.nowS);
  batch.statements = [];
  batch.estimate = 0;
  batch.bytes = 0;
  return results;
}

/** Adds a unit, flushing first when the batch is full. Returns false (and
 *  adds nothing) when the unit doesn't fit in today's budget. */
export interface FlushHooks {
  /** Last statements for the batch, added just before it runs. */
  readonly before?: () => void;
  /** Runs after the batch committed. */
  readonly after?: () => Promise<void>;
}

export async function addUnit(run: RunState, batch: Batch, unit: Unit, cursor: unknown, hooks: FlushHooks = {}): Promise<boolean> {
  const full = batch.statements.length + unit.statements.length > MAX_BATCH_STATEMENTS ||
    batch.bytes + unit.bytes > MAX_BATCH_BYTES;
  const overBudget = !canSpend(run.budget, batch.estimate + unit.estimate + ROWS.jobUpdate);
  if ((full || overBudget) && batch.statements.length > 0) {
    hooks.before?.();
    await flush(run, batch, cursor);
    if (hooks.after) await hooks.after();
  }
  if (!canSpend(run.budget, batch.estimate + unit.estimate + ROWS.jobUpdate)) return false;
  batch.statements.push(...unit.statements);
  batch.estimate += unit.estimate;
  batch.bytes += unit.bytes;
  return true;
}

export function missingStatement(db: ForumDb, jobId: number, item: MissingItem): ForumStatement {
  return db.prepare(
    "INSERT INTO import_missing (job_id, kind, reason, source_id, place, detail) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(jobId, item.kind, item.reason, String(item.sourceId ?? ""), String(item.place ?? "").slice(0, DETAIL_MAX),
    String(item.detail ?? "").slice(0, DETAIL_MAX));
}

/** json_each lookups, chunked so no bind gets huge. */
export async function lookup<T>(db: ForumDb, sql: string, jobId: number, ids: readonly string[]): Promise<T[]> {
  const unique = [...new Set(ids)];
  const rows: T[] = [];
  for (let at = 0; at < unique.length; at += LOOKUP_CHUNK) {
    const chunk = unique.slice(at, at + LOOKUP_CHUNK);
    const result = await db.prepare(sql + " LIMIT " + chunk.length).bind(jobId, JSON.stringify(chunk)).all<T>();
    rows.push(...(result.results || []));
  }
  return rows;
}

