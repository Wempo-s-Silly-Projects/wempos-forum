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

// Community import: the daily write budget and the database size guard.
//
// The free plan allows 100,000 written rows a day across the whole forum,
// and D1 counts every index entry as a written row. An import keeps to its
// own share (DEFAULT_DAILY_ROW_BUDGET, or settings_json.dailyRowBudget) so
// the forum keeps working while it runs. The budget is per UTC day: a new
// day starts at zero. The writer asks canSpend() before each post and
// records what D1 really wrote (meta.rows_written) after each batch.
//
// Size guard: the free database tops out at 500 MB. Image bytes are refused
// once the database would pass MAX_DATABASE_BYTES, leaving room for the
// forum's own growth; those images become 'over_size_budget' missing items.
import type { ForumDb, ForumResult } from "../core/forum-db.ts";

export const DEFAULT_DAILY_ROW_BUDGET = 60_000;
export const MAX_DATABASE_BYTES = 450 * 1024 * 1024;

export interface ImportBudget {
  readonly jobId: number;
  /** UTC day the count belongs to, "YYYY-MM-DD". */
  readonly day: string;
  /** Rows written today, including earlier runs today. */
  readonly used: number;
  readonly limit: number;
  /** Database size ceiling for image bytes. */
  readonly maxBytes: number;
}

/** "YYYY-MM-DD" for the UTC day of nowMs. */
export function utcDay(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function positiveInteger(value: unknown, fallback: number): number {
  const number = typeof value === "number" ? value : Number.NaN;
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

/** settings_json, read defensively: bad JSON means "no settings". */
export function readSettings(raw: unknown): Readonly<Record<string, unknown>> {
  if (typeof raw !== "string" || raw === "") return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/** Today's budget for a job. A stored count from an earlier day is dropped. */
export async function loadBudget(db: ForumDb, jobId: number, nowMs: number = Date.now()): Promise<ImportBudget> {
  const row = await db.prepare(
    "SELECT settings_json, budget_day, budget_used FROM import_jobs WHERE id = ? LIMIT 1",
  ).bind(jobId).first<{ settings_json: unknown; budget_day: unknown; budget_used: unknown }>();
  if (!row) throw new Error("import job " + jobId + " does not exist");
  const settings = readSettings(row.settings_json);
  const day = utcDay(nowMs);
  return {
    jobId,
    day,
    used: row.budget_day === day ? Number(row.budget_used) || 0 : 0,
    limit: positiveInteger(settings.dailyRowBudget, DEFAULT_DAILY_ROW_BUDGET),
    maxBytes: positiveInteger(settings.maxDatabaseBytes, MAX_DATABASE_BYTES),
  };
}

/** True when `estimate` more rows still fit in today's budget. */
export function canSpend(budget: ImportBudget, estimate: number): boolean {
  return budget.used + Math.max(0, estimate) <= budget.limit;
}

/** A new budget with `rows` more spent (budgets are never changed in place). */
export function spend(budget: ImportBudget, rows: number): ImportBudget {
  return { ...budget, used: budget.used + Math.max(0, rows) };
}

/** What a batch really wrote: D1's meta.rows_written when the driver reports
 *  it, otherwise the writer's own estimate (the test database and libSQL
 *  don't count index rows). */
export function rowsWritten(results: readonly ForumResult<unknown>[], estimate: number): number {
  let total = 0;
  for (const result of results) {
    const written = result?.meta?.rows_written;
    if (typeof written !== "number" || !Number.isFinite(written)) return estimate;
    total += written;
  }
  return total;
}

/** Stores today's count (and adds to the lifetime total) on the job row. */
export async function saveBudget(db: ForumDb, budget: ImportBudget, rowsAdded: number, cursor: unknown, nowSeconds: number): Promise<void> {
  await db.prepare(
    "UPDATE import_jobs SET budget_day = ?, budget_used = ?, rows_written_total = rows_written_total + ?, " +
      "cursor_json = ?, updated_at = ? WHERE id = ?",
  ).bind(budget.day, budget.used, Math.max(0, rowsAdded), JSON.stringify(cursor), nowSeconds, budget.jobId).run();
}

/** The database's size in bytes, or null when the driver won't say.
 *  SQLite (and the test database) answer the page pragmas; D1 reports
 *  meta.size_after on every result, so the writer passes the last one in. */
export async function databaseBytes(db: ForumDb, lastSizeAfter: number | null = null): Promise<number | null> {
  try {
    const row = await db.prepare(
      "SELECT c.page_count * s.page_size AS bytes FROM pragma_page_count() c, pragma_page_size() s",
    ).first<{ bytes: unknown }>();
    const bytes = Number(row?.bytes);
    if (Number.isFinite(bytes) && bytes > 0) return Math.max(bytes, lastSizeAfter ?? 0);
  } catch {
    // D1 may refuse the pragma functions: fall back to meta.size_after.
  }
  return lastSizeAfter;
}

/** meta.size_after from the last result that has one, else null. */
export function sizeAfter(results: readonly ForumResult<unknown>[]): number | null {
  for (let index = results.length - 1; index >= 0; index -= 1) {
    const size = results[index]?.meta?.size_after;
    if (typeof size === "number" && Number.isFinite(size)) return size;
  }
  return null;
}
