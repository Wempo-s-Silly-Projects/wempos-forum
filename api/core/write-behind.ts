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

// Write-behind counters (cost work 2026-12-26). Counting a guest's read used
// to cost a D1 row write on the spot: a thread view bumped posts.view_count,
// a page view bumped page_view_counts (+ referrer_counts), a vitals beacon
// bumped web_vitals_daily. The free plan allows 100,000 rows written a day,
// so every reader wrote into the members' share. Now each count is added
// here, in this isolate's memory, and goes out in a D1 batch later: on
// the next cron tick that lands in this isolate, or on whichever request
// first finds the oldest pending count FLUSH_AFTER_MS old (or more than
// FLUSH_AT_KEYS different counters waiting). The request that counts never
// writes; the batch adds `n` at once, so a post viewed 40 times costs one
// row write instead of 40.
//
// What changes for people: a count shown by the isolate that took the view
// includes it at once (pendingCount); another isolate shows it once the
// batch is in, at most FLUSH_AFTER_MS later. A count still in memory when an
// isolate is shut down is lost (Cloudflare gives no shutdown hook).
import { forumDb, type ForumDb, type ForumDbEnv, type ForumStatement } from "./forum-db.ts";

export const FLUSH_AFTER_MS = 60_000;
export const FLUSH_AT_KEYS = 500;
// After a failed batch the counts are kept and tried again after this long,
// and one kind never holds more counters than this, so a table that can't be
// written neither makes every request retry nor crowds out the other kinds.
export const RETRY_AFTER_MS = 60_000;
export const MAX_KEYS_PER_KIND = 1_000;

type Build = (db: ForumDb, amount: number) => ForumStatement;
interface Counter { amount: number; build: Build }

const state = {
  counters: new Map<string, Counter>(),
  oldestAt: 0,
  retryAt: 0,
  perKind: new Map<string, number>(),
};

const kindOf = (key: string): string => key.slice(0, key.indexOf(":"));

// Adds `amount` to the counter `key` ("kind:what", one kind per table); `build` makes the statement that adds
// a total to the database (bound values only, never interpolated input).
export function addCount(key: string, build: Build, amount = 1, now = Date.now()): void {
  const current = state.counters.get(key);
  if (current) {
    current.amount += amount;
    return;
  }
  const held = state.perKind.get(kindOf(key)) ?? 0;
  if (held >= MAX_KEYS_PER_KIND) return;
  state.perKind.set(kindOf(key), held + 1);
  if (state.counters.size === 0) state.oldestAt = now;
  state.counters.set(key, { amount, build });
}

// What this isolate holds for `key` and has not written yet.
export function pendingCount(key: string): number {
  return state.counters.get(key)?.amount ?? 0;
}

export function pendingKeys(): number {
  return state.counters.size;
}

// Writes everything pending, one batch per kind of count (D1 counts a batch
// as one query, and rolls it all back when one statement fails, so a missing
// table can only hold up its own kind). Returns how many counters went out; a
// failed batch puts its counts back for the next try. The counters are taken before the first await, so two flushes
// can never send the same count, and neither waits for the other: a request
// that waits on another request's D1 call can hang when that one is cancelled.
export async function flushCounts(env: ForumDbEnv): Promise<number> {
  if (state.counters.size === 0) return 0;
  const kinds = Map.groupBy(state.counters, ([key]) => kindOf(key));
  state.counters = new Map();
  state.perKind = new Map();
  state.oldestAt = 0;
  const written = await Promise.all([...kinds].map(([kind, sent]) => writeKind(env, kind, sent)));
  return written.reduce((sum, count) => sum + count, 0);
}

async function writeKind(env: ForumDbEnv, kind: string, sent: readonly (readonly [string, Counter])[]): Promise<number> {
  try {
    const db = forumDb(env);
    await db.batch(sent.map(([, counter]) => counter.build(db, counter.amount)));
    return sent.length;
  } catch (error) {
    for (const [key, counter] of sent) addCount(key, counter.build, counter.amount);
    state.retryAt = Date.now() + RETRY_AFTER_MS;
    console.error("write-behind flush failed (" + kind + "):", error instanceof Error ? error.name : "unknown");
    return 0;
  }
}

// The request path's check: hands a flush to waitUntil only when one is due.
export function maybeFlushCounts(
  env: ForumDbEnv, ctx: Pick<ExecutionContext, "waitUntil"> | null | undefined, now = Date.now(),
): void {
  if (state.counters.size === 0 || now < state.retryAt) return;
  if (state.counters.size < FLUSH_AT_KEYS && now - state.oldestAt < FLUSH_AFTER_MS) return;
  const running = flushCounts(env);
  try {
    ctx?.waitUntil?.(running);
  } catch (error) {
    console.error("write-behind flush could not be scheduled:", error instanceof Error ? error.name : "unknown");
  }
}

// Tests and the cost harness.
export function resetCounts(): void {
  state.counters = new Map();
  state.perKind = new Map();
  state.retryAt = 0;
  state.oldestAt = 0;
}
