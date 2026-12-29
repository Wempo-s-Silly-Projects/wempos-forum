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

// Counts that are allowed to be a little late (post views, page views). Every
// one of them used to be its own database write, and the free plan stops at
// 100,000 written rows a day, so they're added up in memory and saved about
// once a minute.
//
// What it costs: counts held by a Worker that is shut down first are lost.
// Never use this for anything a member did on purpose.
import { db } from "./db.js";

const HOLD_MS = 60_000;
export const RETRY_AFTER_MS = 60_000;
export const FLUSH_AT_KEYS = 500;
export const MAX_KEYS_PER_KIND = 1_000;

// kind -> { counts: Map(key -> { amount, build }), since, retryAt }
const held = new Map();

const kindOf = (key) => key.slice(0, key.indexOf(":"));

/**
 * Adds to a count. `key` is "kind:what"; `build(database, amount)` makes the
 * statement that saves it. A kind that is full (its table can't be written
 * right now) drops new keys, so it never crowds out the others.
 */
export function addCount(key, build, amount = 1, now = Date.now()) {
  const kind = kindOf(key);
  const shelf = held.get(kind) ?? { counts: new Map(), since: now, retryAt: 0 };
  held.set(kind, shelf);
  const already = shelf.counts.get(key);
  if (!already && shelf.counts.size >= MAX_KEYS_PER_KIND) return;
  shelf.counts.set(key, { amount: (already?.amount ?? 0) + amount, build });
}

/** What this Worker holds for one count and hasn't saved yet. */
export const pendingCount = (key) => held.get(kindOf(key))?.counts.get(key)?.amount ?? 0;

export const pendingKeys = () => [...held.values()].reduce((sum, { counts }) => sum + counts.size, 0);

export const resetCounts = () => held.clear();

function putBack(kind, shelf, retryAt) {
  for (const [key, { amount, build }] of shelf.counts) addCount(key, build, amount, shelf.since);
  const now = held.get(kind);
  held.set(kind, { ...now, since: Math.min(now.since, shelf.since), retryAt });
}

async function save(env, kind, shelf, now) {
  try {
    const database = db(env);
    await database.batch([...shelf.counts.values()].map(({ amount, build }) => build(database, amount)));
    return shelf.counts.size;
  } catch (error) {
    console.error(`saving the ${kind} counts failed:`, error instanceof Error ? error.message : "unknown");
    putBack(kind, shelf, now + RETRY_AFTER_MS);
    return 0;
  }
}

/**
 * Saves everything held, one batch per kind, and says how many counts went
 * in. The counts are taken off the shelf before the first wait: a save that
 * never comes back can't hold up the next one or count anything twice.
 */
export async function flushCounts(env, now = Date.now()) {
  const taken = [...held].filter(([, { retryAt }]) => retryAt <= now);
  for (const [kind] of taken) held.delete(kind);
  const saved = await Promise.all(taken.map(([kind, shelf]) => save(env, kind, shelf, now)));
  return saved.reduce((sum, count) => sum + count, 0);
}

/** After a request: saves in the background once the counts are old or many. */
export function maybeFlushCounts(env, ctx, now = Date.now()) {
  const ready = [...held.values()].filter(({ retryAt, counts }) => retryAt <= now && counts.size > 0);
  const many = ready.reduce((sum, { counts }) => sum + counts.size, 0) >= FLUSH_AT_KEYS;
  if (many || ready.some(({ since }) => now - since >= HOLD_MS)) ctx?.waitUntil?.(flushCounts(env, now));
}
