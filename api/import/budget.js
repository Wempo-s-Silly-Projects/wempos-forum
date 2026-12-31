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

// What an import may write. The free plan gives the whole forum 100,000
// written rows a day, and D1 counts every index entry as one. An import keeps
// to its own share (settings_json.dailyRowBudget, or DAILY_ROWS), counted per
// UTC day on its job row, so the forum keeps working while it runs.
//
// The free database holds 500 MB. Pictures stop at MAX_DATABASE_BYTES, which
// leaves the forum room to grow; the ones left out are listed.
//
// Everything is written through a Run: one unit (all statements of one
// member, place or post) at a time, gathered into D1 batches. A batch is all
// or nothing, so stopping never leaves half a post.
import { db, nowSeconds, parsedRow, rows } from "../core/db.js";
import { isModuleOn } from "../core/modules.js";

export const DAILY_ROWS = 60_000;
export const MAX_DATABASE_BYTES = 450 * 1024 * 1024;
/** An owner whose databases hold more (a paid plan, a server of their own) says so in DATABASE_MB. */
export const databaseHolds = (env, fallback, share) => (Number(env.DATABASE_MB) > 500 ? Math.floor(Number(env.DATABASE_MB) * 1_000_000 * share) : fallback);
export const mostDatabaseBytes = (env) => databaseHolds(env, MAX_DATABASE_BYTES, 0.94);
const MAX_STATEMENTS = 90;
const MAX_BATCH_BYTES = 24 * 1024 * 1024;
const IDS_PER_LOOKUP = 400;

// Rows each thing costs, its indexes included. replyTally is what the
// thread_reply_tally triggers (0151) add for a reply.
export const ROWS = Object.freeze({
  post: 11, replyTally: 4, map: 1, threadTag: 2, lock: 2, missing: 2, attachment: 6, chunk: 2, dimensions: 1,
  rootBump: 4, searchPerPost: 12, user: 3, member: 1, tag: 3, place: 1, jobUpdate: 1,
});

/**
 * Do imported posts go in the search index now? With the search module off
 * (the default) that would cost 40% of the daily rows for nothing; the owner's
 * rebuild button covers them once it goes on.
 */
export const searchIndexOn = async (env) => Boolean(env.SEARCH_DB) && isModuleOn(env, "search");

const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const wholeOr = (value, fallback) => (Number.isSafeInteger(value) && value > 0 ? value : fallback);

/** Today's { jobId, day, used, limit, maxBytes }. Yesterday's count doesn't carry over. */
export async function loadBudget(database, jobId, nowMs = Date.now()) {
  const row = await database.prepare("SELECT settings_json, budget_day, budget_used FROM import_jobs WHERE id = ? LIMIT 1").bind(jobId).first();
  if (!row) throw new Error(`import job ${jobId} does not exist`);
  const settings = parsedRow(row.settings_json);
  const day = utcDay(nowMs);
  return {
    jobId, day,
    used: row.budget_day === day ? Number(row.budget_used) || 0 : 0,
    limit: wholeOr(settings.dailyRowBudget, DAILY_ROWS),
    maxBytes: wholeOr(settings.maxDatabaseBytes, MAX_DATABASE_BYTES),
  };
}

export const canSpend = ({ used, limit }, estimate) => used + Math.max(0, estimate) <= limit;

/** Is there enough left to be worth starting? A tiny budget still gets to start. */
export const worthStarting = (budget, wanted) => canSpend(budget, Math.min(wanted, Math.floor(budget.limit / 10)));

/** Stores `added` more rows on the job, and where it is. Returns the new budget. */
export async function chargeBudget(database, budget, added, cursor, now = nowSeconds()) {
  const spent = { ...budget, used: budget.used + Math.max(0, added) };
  await database.prepare(
    "UPDATE import_jobs SET budget_day = ?, budget_used = ?, rows_written_total = rows_written_total + ?, cursor_json = ?, updated_at = ? WHERE id = ?",
  ).bind(spent.day, spent.used, Math.max(0, added), JSON.stringify(cursor), now, spent.jobId).run();
  return spent;
}

/** What D1 says it wrote, or the estimate where the driver doesn't count. */
export function rowsWritten(results, estimate) {
  const counts = results.map((result) => result?.meta?.rows_written);
  return counts.every(Number.isFinite) ? counts.reduce((sum, count) => sum + count, 0) : estimate;
}

/** The last meta.size_after among these results, or null. */
export const sizeAfter = (results) => results.map((result) => result?.meta?.size_after).findLast(Number.isFinite) ?? null;

/** The database's size, or null when nobody will say. D1 may refuse the pragmas; it sends size_after instead. */
export async function databaseBytes(database, lastSize = null) {
  try {
    const bytes = Number((await database.prepare(
      "SELECT c.page_count * s.page_size AS bytes FROM pragma_page_count() c, pragma_page_size() s",
    ).first())?.bytes);
    if (Number.isFinite(bytes) && bytes > 0) return Math.max(bytes, lastSize ?? 0);
  } catch {
    // Not on this driver.
  }
  return lastSize;
}

/** Rows for these source ids. The SQL ends in "IN (SELECT value FROM json_each(?))". */
export async function lookup(database, sql, jobId, ids) {
  const wanted = [...new Set(ids)];
  const found = [];
  for (let at = 0; at < wanted.length; at += IDS_PER_LOOKUP) {
    const part = wanted.slice(at, at + IDS_PER_LOOKUP);
    found.push(...await rows(database.prepare(`${sql} LIMIT ${part.length}`).bind(jobId, JSON.stringify(part))));
  }
  return found;
}

const emptyBatch = () => ({ statements: [], estimate: 0, bytes: 0 });

/** One call of a writer: what it wrote, and the batch it is filling. */
export class Run {
  /** The writers' `beforeFlush` adds last statements to the batch; `afterFlush` runs once it is in. */
  static async start(env, jobId, nowMs = Date.now()) {
    const run = new Run();
    run.env = env;
    run.db = db(env);
    run.jobId = jobId;
    run.now = Math.floor(nowMs / 1000);
    run.budget = await loadBudget(run.db, jobId, nowMs);
    run.batch = emptyBatch();
    run.written = 0;
    run.lastSize = null;
    run.beforeFlush = () => {};
    run.afterFlush = async () => {};
    return run;
  }

  fits(estimate) {
    return canSpend(this.budget, this.batch.estimate + estimate + ROWS.jobUpdate);
  }

  queue({ statements, estimate, bytes = 0 }) {
    this.batch.statements.push(...statements);
    this.batch.estimate += estimate;
    this.batch.bytes += bytes;
  }

  /**
   * Adds a unit, writing the batch first when it is full. False, with nothing
   * added, when it doesn't fit in today's budget. `reserve` is room kept for
   * what beforeFlush will add.
   */
  async add(unit, cursor, reserve = 0) {
    const { statements, bytes } = this.batch;
    const isFull = statements.length + unit.statements.length > MAX_STATEMENTS || bytes + (unit.bytes ?? 0) > MAX_BATCH_BYTES;
    if (statements.length && (isFull || !this.fits(unit.estimate + reserve))) await this.flush(cursor);
    if (!this.fits(unit.estimate + reserve)) return false;
    this.queue(unit);
    return true;
  }

  /** Writes the batch and counts what it really cost. */
  async flush(cursor) {
    this.beforeFlush();
    const { statements, estimate } = this.batch;
    this.batch = emptyBatch();
    if (statements.length) {
      const results = await this.db.batch(statements);
      await this.charge(rowsWritten(results, estimate) + ROWS.jobUpdate, cursor);
      this.lastSize = sizeAfter(results) ?? this.lastSize;
    }
    await this.afterFlush(cursor);
  }

  async charge(added, cursor) {
    this.budget = await chargeBudget(this.db, this.budget, added, cursor, this.now);
    this.written += added;
  }
}

/**
 * Writes `items` from `startIndex`, in order. `unitFor(item, index)` gives the
 * unit, or null for one that is already there, or { isWaiting: true } for one
 * that has to be tried again later; `added(unit)` runs once it is in the batch.
 * Answers { done, nextIndex, rowsWritten, stoppedForBudget, isWaiting }.
 */
export async function writeAll(run, phase, items, startIndex, unitFor, added = () => {}) {
  const answer = (done, nextIndex, isWaiting = false) => ({ done, nextIndex, rowsWritten: run.written, stoppedForBudget: !done && !isWaiting, isWaiting });
  for (let index = startIndex; index < items.length; index += 1) {
    const unit = await unitFor(items[index], index);
    if (!unit) continue;
    const cursor = { phase, nextIndex: index };
    if (unit.isWaiting) {
      await run.flush(cursor);
      return answer(false, index, true);
    }
    if (!(await run.add(unit, cursor, unit.reserve))) {
      await run.flush(cursor);
      return answer(false, index);
    }
    added(unit);
  }
  await run.flush({ phase, nextIndex: items.length });
  return answer(true, items.length);
}

