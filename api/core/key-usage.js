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

// How many requests API keys made today. The free plan's 100,000 requests a
// day are shared by everybody, so the keys of one member get a share of them,
// and all keys together a bigger one. Past it they wait until 00:00 UTC.
//
// A Worker counts in memory and adds that to the day's row every FLUSH_EVERY
// requests or FLUSH_EVERY_MS, so the cut-off is close, not exact. The count
// belongs to the member, not only the key: a new key doesn't start at zero.
import { db, unlessTableMissing } from "./db.js";
import { secondsUntilUtcMidnight, utcDay } from "./utc-day.js";

export const MEMBER_REQUESTS_PER_DAY = 5_000;
export const ALL_KEYS_REQUESTS_PER_DAY = 20_000;
export const FLUSH_EVERY = 25;
export const FLUSH_EVERY_MS = 60_000;
const KEEP_DAYS = 35;
const DAY_MS = 86_400_000;

const fresh = (day) => ({ day, total: 0, members: new Map() });
let state = fresh("");

export const resetKeyUsage = () => {
  state = fresh("");
};

const emptyMember = () => ({ known: 0, pending: new Map(), unsaved: 0, savedAt: -Infinity, saving: null });

function memberFor(userId) {
  if (!state.members.has(userId)) state.members.set(userId, emptyMember());
  return state.members.get(userId);
}

async function save(env, userId, member, now) {
  const { day } = state;
  const sent = member.pending;
  member.pending = new Map();
  member.unsaved = 0;
  member.savedAt = now;
  const database = db(env);
  try {
    const results = await database.batch([
      ...[...sent].map(([keyId, requests]) => database.prepare(
        "INSERT INTO api_key_usage (day, user_id, key_id, requests) VALUES (?, ?, ?, ?) " +
          "ON CONFLICT(day, user_id, key_id) DO UPDATE SET requests = requests + excluded.requests",
      ).bind(day, userId, keyId, requests)),
      database.prepare(
        "SELECT COALESCE(SUM(requests), 0) AS everyone, COALESCE(SUM(CASE WHEN user_id = ? THEN requests END), 0) AS mine FROM api_key_usage WHERE day = ?",
      ).bind(userId, day),
    ]);
    if (state.day !== day) return;
    const { everyone, mine } = results.at(-1).results[0];
    member.known = Number(mine);
    state.total = Number(everyone);
  } catch (error) {
    // The next request tries again with these on top.
    for (const [keyId, requests] of sent) member.pending.set(keyId, (member.pending.get(keyId) ?? 0) + requests);
    member.savedAt = -Infinity;
    throw error;
  }
}

/** Counts one request. Answers 0 when it may go on, else how many seconds to wait. */
export async function countKeyRequest(env, userId, keyId, now = Date.now()) {
  const day = utcDay(now);
  if (day !== state.day) state = fresh(day);
  const member = memberFor(userId);
  await member.saving;
  const isSpent = () => member.known + member.unsaved >= MEMBER_REQUESTS_PER_DAY || state.total >= ALL_KEYS_REQUESTS_PER_DAY;
  if (isSpent()) return secondsUntilUtcMidnight(now);
  member.pending.set(keyId, (member.pending.get(keyId) ?? 0) + 1);
  member.unsaved += 1;
  if (member.unsaved < FLUSH_EVERY && now - member.savedAt < FLUSH_EVERY_MS) return 0;
  member.saving = save(env, userId, member, now).finally(() => {
    member.saving = null;
  });
  await member.saving;
  // This request is in the count already, so only what's past the limit waits.
  return member.known > MEMBER_REQUESTS_PER_DAY || state.total > ALL_KEYS_REQUESTS_PER_DAY ? secondsUntilUtcMidnight(now) : 0;
}

/** key id -> requests today, for the settings page. */
export async function requestsToday(env, userId, now = Date.now()) {
  const { results } = await db(env).prepare("SELECT key_id, requests FROM api_key_usage WHERE day = ? AND user_id = ?").bind(utcDay(now), userId).all();
  return new Map(results.map((row) => [Number(row.key_id), Number(row.requests)]));
}

/** The daily job. It runs with the module off too, so also before the table is there. */
export const pruneKeyUsage = (env, now = Date.now()) => unlessTableMissing("api_key_usage",
  db(env).prepare("DELETE FROM api_key_usage WHERE day < ?").bind(utcDay(now - KEEP_DAYS * DAY_MS)).run());
