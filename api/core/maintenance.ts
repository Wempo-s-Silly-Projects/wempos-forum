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

import { type ForumDb } from "./forum-db.ts";
import { LibsqlForumDb } from "./forum-db-libsql.ts";

const FAILURE_THRESHOLD = 3;
const RECOVERY_THRESHOLD = 3;
const CACHE_TTL_MS = 5_000;
const CHECKED_LATELY_MS = 10 * 60_000;
// How old the stored check time may get on a calm forum. Well under
// CHECKED_LATELY_MS, so healthCheckedLately() keeps seeing the minute cron.
const CALM_WRITE_MS = 5 * 60_000;
const READ_STATE_SQL = `
  SELECT active, failure_streak, success_streak, last_checked_at, last_transition_at, quota_hold
  FROM automatic_maintenance_state
  WHERE id = 1
  LIMIT 1
`;
// Before migration 0124 the quota_hold column is missing; keep working.
const READ_STATE_SQL_BEFORE_0124 = READ_STATE_SQL.replace(", quota_hold", "");

interface MaintenanceState {
  // The monitor's own state or the Turso quota hold (either shows the page).
  active: boolean;
  // The health monitor's own switch, without the quota hold.
  monitorActive: boolean;
  quotaHold: boolean;
  failureStreak: number;
  successStreak: number;
  lastCheckedAt: string | null;
  lastTransitionAt: string | null;
}
type MaintenanceEnv = { readonly FORUM_DB?: ForumDb } | null | undefined;

let cachedDatabase: ForumDb | null = null;
let cachedState: MaintenanceState | null = null;
let cachedUntil = 0;
let cacheGeneration = 0;

function emptyState(): MaintenanceState {
  return {
    active: false,
    monitorActive: false,
    quotaHold: false,
    failureStreak: 0,
    successStreak: 0,
    lastCheckedAt: null,
    lastTransitionAt: null,
  };
}

function normaliseState(row: Record<string, unknown> | null): MaintenanceState {
  if (!row) return emptyState();
  return {
    active: Number(row.active) === 1 || Number(row.quota_hold) === 1,
    monitorActive: Number(row.active) === 1,
    quotaHold: Number(row.quota_hold) === 1,
    failureStreak: Number.isInteger(Number(row.failure_streak)) && Number(row.failure_streak) > 0
      ? Number(row.failure_streak)
      : 0,
    successStreak: Number.isInteger(Number(row.success_streak)) && Number(row.success_streak) > 0
      ? Number(row.success_streak)
      : 0,
    lastCheckedAt: typeof row.last_checked_at === "string" ? row.last_checked_at : null,
    lastTransitionAt: typeof row.last_transition_at === "string" ? row.last_transition_at : null,
  };
}

async function readState(database: ForumDb): Promise<MaintenanceState> {
  try {
    return normaliseState(await database.prepare(READ_STATE_SQL).first());
  } catch (error) {
    if (!/quota_hold/.test(String(error))) throw error;
    return normaliseState(await database.prepare(READ_STATE_SQL_BEFORE_0124).first());
  }
}

function forgetCachedState(): void {
  cacheGeneration += 1;
  cachedDatabase = null;
  cachedState = null;
  cachedUntil = 0;
}

// The Turso usage guard's switch. Returns whether the hold changed.
export async function setQuotaHold(env: MaintenanceEnv, hold: boolean): Promise<boolean> {
  const database = env?.FORUM_DB;
  if (!database) return false;
  const result = await database.prepare(
    "UPDATE automatic_maintenance_state SET quota_hold = ? WHERE id = 1 AND quota_hold <> ?",
  ).bind(hold ? 1 : 0, hold ? 1 : 0).run();
  const changed = Number(result.meta?.changes ?? 0) > 0;
  if (changed) forgetCachedState();
  return changed;
}

// On Turso every request has its own view of one shared handle.
const cacheKey = (database: ForumDb): ForumDb => database instanceof LibsqlForumDb ? database.origin : database;

export async function isAutoMaintenanceActive(env: MaintenanceEnv): Promise<boolean> {
  const database = env?.FORUM_DB;
  if (!database) return false;

  const now = Date.now();
  if (cachedDatabase === cacheKey(database) && cachedState && now < cachedUntil) {
    return cachedState.active;
  }

  const generation = cacheGeneration;
  try {
    const state = await readState(database);
    // A scheduled update may have completed while this read was in flight.
    // Do not let that older read repopulate the cache after invalidation.
    if (generation === cacheGeneration) {
      cachedDatabase = cacheKey(database);
      cachedState = state;
      cachedUntil = now + CACHE_TTL_MS;
    }
    return state.active;
  } catch {
    // The monitor's own D1 state must not take the forum offline. The manual
    // override remains available if the monitor table cannot be read.
    return false;
  }
}

// Is another cron already checking every minute? A copy of the forum may have
// only the daily one, and that one has to do it then.
export async function healthCheckedLately(env: MaintenanceEnv, now: number = Date.now()): Promise<boolean> {
  const database = env?.FORUM_DB;
  if (!database) return false;
  const { lastCheckedAt } = await readState(database);
  return lastCheckedAt !== null && now - Date.parse(lastCheckedAt) < CHECKED_LATELY_MS;
}

export async function recordMaintenanceHealth(
  env: MaintenanceEnv, healthy: unknown, now: number = Date.now(),
): Promise<MaintenanceState | null> {
  const database = env?.FORUM_DB;
  if (!database) return null;
  // A healthy check on a calm forum (page off, no failure streak) changes
  // only the check time, so it writes every five minutes (cost work
  // 2026-12-26: the monitor wrote its row 1,440 times a day). The stored row decides, never this isolate's
  // memory: another isolate may have counted a failure or put the page up.
  if (healthy) {
    const stored = await readState(database);
    const fresh = stored.lastCheckedAt !== null && now - Date.parse(stored.lastCheckedAt) < CALM_WRITE_MS;
    if (fresh && !stored.monitorActive && stored.failureStreak === 0) return stored;
  }

  const checkedAt = new Date(now).toISOString();
  const failed = healthy ? 0 : 1;
  const succeeded = healthy ? 1 : 0;

  // A single D1 UPSERT is an atomic read/modify/write. Concurrent scheduled
  // invocations are serialised by SQLite, so every observation contributes
  // exactly once and stale reads cannot overwrite a later transition.
  await database.prepare(`
    INSERT INTO automatic_maintenance_state (
      id, active, failure_streak, success_streak, last_checked_at, last_transition_at
    )
    VALUES (1, 0, ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      last_transition_at = CASE
        WHEN automatic_maintenance_state.active = 0
          AND excluded.failure_streak = 1
          AND automatic_maintenance_state.failure_streak + 1 >= ?
          THEN excluded.last_checked_at
        WHEN automatic_maintenance_state.active = 1
          AND excluded.success_streak = 1
          AND automatic_maintenance_state.success_streak + 1 >= ?
          THEN excluded.last_checked_at
        ELSE automatic_maintenance_state.last_transition_at
      END,
      active = CASE
        WHEN automatic_maintenance_state.active = 0
          AND excluded.failure_streak = 1
          AND automatic_maintenance_state.failure_streak + 1 >= ? THEN 1
        WHEN automatic_maintenance_state.active = 1
          AND excluded.success_streak = 1
          AND automatic_maintenance_state.success_streak + 1 >= ? THEN 0
        ELSE automatic_maintenance_state.active
      END,
      failure_streak = CASE
        WHEN automatic_maintenance_state.active = 0 AND excluded.failure_streak = 1
          AND automatic_maintenance_state.failure_streak + 1 < ?
          THEN automatic_maintenance_state.failure_streak + 1
        ELSE 0
      END,
      success_streak = CASE
        WHEN automatic_maintenance_state.active = 1 AND excluded.success_streak = 1
          AND automatic_maintenance_state.success_streak + 1 < ?
          THEN automatic_maintenance_state.success_streak + 1
        ELSE 0
      END,
      last_checked_at = excluded.last_checked_at
  `).bind(
    failed,
    succeeded,
    checkedAt,
    FAILURE_THRESHOLD,
    RECOVERY_THRESHOLD,
    FAILURE_THRESHOLD,
    RECOVERY_THRESHOLD,
    FAILURE_THRESHOLD,
    RECOVERY_THRESHOLD,
  ).run();

  forgetCachedState();
  return readState(database);
}
