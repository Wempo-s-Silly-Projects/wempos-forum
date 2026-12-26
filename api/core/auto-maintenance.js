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

// The automatic maintenance switch, one row in D1. The minute cron records
// whether the forum works: three failures in a row put the upkeep page up,
// three good checks take it down. The Turso usage guard's quota hold shows
// the same page.
import { boundDb, wroteRow } from "./db.js";

const CHECKS_TO_FLIP = 3;
const CACHE_MS = 5000;
const CHECKED_LATELY_MS = 10 * 60_000;
// A calm forum's check changes nothing but the time, so that is written this
// often and not 1,440 times a day.
const CALM_WRITE_MS = 5 * 60_000;

const EMPTY_STATE = Object.freeze({
  active: false, monitorActive: false, quotaHold: false, failureStreak: 0, successStreak: 0, lastCheckedAt: null, lastTransitionAt: null,
});

let cached = null;
let generation = 0;

function forgetCached() {
  generation += 1;
  cached = null;
}

async function readState(database) {
  const row = await database.prepare("SELECT * FROM automatic_maintenance_state WHERE id = 1 LIMIT 1").first();
  if (!row) return EMPTY_STATE;
  const quotaHold = Number(row.quota_hold) === 1;
  return {
    active: Number(row.active) === 1 || quotaHold,
    monitorActive: Number(row.active) === 1,
    quotaHold,
    failureStreak: Number(row.failure_streak),
    successStreak: Number(row.success_streak),
    lastCheckedAt: row.last_checked_at,
    lastTransitionAt: row.last_transition_at,
  };
}

// Turso requests each get their own handle around one shared client; D1 hands
// every request the same binding.
const sourceOf = (database) => database.client ?? database;

export async function isAutoMaintenanceActive(env) {
  const database = boundDb(env);
  if (!database) return false;
  if (cached?.source === sourceOf(database) && Date.now() < cached.until) return cached.active;
  const started = generation;
  try {
    const { active } = await readState(database);
    // A check that finished while this read was on its way wins.
    if (started === generation) cached = { source: sourceOf(database), active, until: Date.now() + CACHE_MS };
    return active;
  } catch {
    // The monitor's own row must never take the forum down.
    return false;
  }
}

// "This check is the third in a row that disagrees with the switch."
const FLIPS = `(old.active = 0 AND excluded.failure_streak = 1 AND old.failure_streak + 1 >= ${CHECKS_TO_FLIP}
  OR old.active = 1 AND excluded.success_streak = 1 AND old.success_streak + 1 >= ${CHECKS_TO_FLIP})`;

// One statement, so checks that overlap each count exactly once.
const RECORD_CHECK = `
  INSERT INTO automatic_maintenance_state AS old (id, active, failure_streak, success_streak, last_checked_at)
  VALUES (1, 0, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    active = CASE WHEN ${FLIPS} THEN 1 - old.active ELSE old.active END,
    last_transition_at = CASE WHEN ${FLIPS} THEN excluded.last_checked_at ELSE old.last_transition_at END,
    failure_streak = CASE WHEN old.active = 0 AND excluded.failure_streak = 1 AND NOT ${FLIPS} THEN old.failure_streak + 1 ELSE 0 END,
    success_streak = CASE WHEN old.active = 1 AND excluded.success_streak = 1 AND NOT ${FLIPS} THEN old.success_streak + 1 ELSE 0 END,
    last_checked_at = excluded.last_checked_at`;

/** Has some check run in the last few minutes? */
export async function healthCheckedLately(env, now = Date.now()) {
  const database = boundDb(env);
  if (!database) return false;
  const { lastCheckedAt } = await readState(database);
  return lastCheckedAt !== null && now - Date.parse(lastCheckedAt) < CHECKED_LATELY_MS;
}

// Decided by the stored row, not by what this Worker remembers: another one
// may have counted a failure or put the page up.
const isCalm = ({ monitorActive, failureStreak, lastCheckedAt }, now) =>
  !monitorActive && failureStreak === 0 && lastCheckedAt !== null && now - Date.parse(lastCheckedAt) < CALM_WRITE_MS;

/** Records one health check and returns the new state. */
export async function recordMaintenanceHealth(env, healthy, now = Date.now()) {
  const database = boundDb(env);
  if (!database) return null;
  if (healthy) {
    const stored = await readState(database);
    if (isCalm(stored, now)) return stored;
  }
  await database.prepare(RECORD_CHECK).bind(healthy ? 0 : 1, healthy ? 1 : 0, new Date(now).toISOString()).run();
  forgetCached();
  return readState(database);
}

/** The usage guard's switch. True when it changed something. */
export async function setQuotaHold(env, hold) {
  const database = boundDb(env);
  if (!database) return false;
  const value = hold ? 1 : 0;
  const changed = wroteRow(await database.prepare(
    "UPDATE automatic_maintenance_state SET quota_hold = ? WHERE id = 1 AND quota_hold <> ?",
  ).bind(value, value).run());
  if (changed) forgetCached();
  return changed;
}
