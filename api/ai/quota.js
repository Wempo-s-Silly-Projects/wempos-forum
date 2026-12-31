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

// Keeps all of the forum's AI inside the free Workers AI allowance: 10,000
// neurons a day for the whole account, and we never pay for more. Two locks:
//
// 1. A daily budget. Every call adds its neurons to a counter per UTC day, and
//    past AI_DAILY_NEURON_BUDGET (6,000 unless set, which leaves room for other
//    Workers) the forum's AI rests until the next day.
// 2. A pause. When a model says the allowance is used up (error 3036, or the
//    undocumented 4006, which can last for hours after midnight), all AI rests
//    until 00:10 UTC or three hours from now, whichever is first. Then one
//    caller, and only one, tries again. A refused call costs nothing. The same
//    goes for an AI Gateway that wants prepaid credits (its Workers AI billing
//    is on "Unified"): we have none and never buy any.
//
// Both live in site_settings, with a copy in memory for a minute. A database
// that can't be read never stops the AI: the model says no by itself.
import { boundDb, db, nowSeconds, rows, saveSettingRow, wroteRow } from "../core/db.js";

const DEFAULT_BUDGET = 6000;
const DAY = 86400;
const RESET_MARGIN = 600;
const RETRY_AFTER = 3 * 3600;
// How long the one caller that tries again has the turn to itself.
const TRY_SECONDS = 120;
const REMEMBER_MS = 60_000;
export const PAUSE_KEY = "ai.quota_paused_until";
export const SPENT_KEY_PREFIX = "ai.neurons_day.";

/** Thrown instead of asking a model while the AI rests. */
export class AiRestingError extends Error {
  constructor(until) {
    super(`Workers AI is resting until ${new Date(until * 1000).toISOString()} (free quota).`);
    this.name = "AiRestingError";
    this.until = until;
  }
}

export const isAiResting = (error) => error instanceof AiRestingError;

const USED_UP_CODES = Object.freeze(["3036", "4006"]);
const USED_UP_TEXT = /(?:^|\D)(?:3036|4006)(?:\D|$)|daily free allocation/i;

// developers.cloudflare.com/ai-gateway/reference/troubleshooting, 2026-12-31
const CREDIT_CODES = Object.freeze(["2021", "2049", "2052"]);
const CREDIT_TEXT = /unified billing|AI Gateway credits|wholesale credits/i;

const says = (error, codes, text) => codes.includes(String(error?.code)) || text.test(String(error?.message ?? error));

const wantsCredits = (error) => says(error, CREDIT_CODES, CREDIT_TEXT);

/** Says there's no free AI to be had right now, however it's worded. 3040 ("out of capacity") is only a busy moment. */
export const isQuotaError = (error) =>
  Boolean(error) && !isAiResting(error) && (says(error, USED_UP_CODES, USED_UP_TEXT) || wantsCredits(error));

function budgetOf(env) {
  const wanted = Number(env.AI_DAILY_NEURON_BUDGET);
  return Number.isFinite(wanted) && wanted > 0 ? Math.floor(wanted) : DEFAULT_BUDGET;
}

const dayOf = (now) => Math.floor(now / DAY);
const spentKey = (day) => SPENT_KEY_PREFIX + day;
const nextReset = (now) => (dayOf(now) + 1) * DAY + RESET_MARGIN;
const nextTry = (now) => Math.min(nextReset(now), now + RETRY_AFTER);

// ---- what we know -----------------------------------------------------------------

// One copy per database: { day, pausedUntil, spent, readAt }.
const known = new WeakMap();

const remember = (env, changes) => known.set(boundDb(env), { day: 0, pausedUntil: 0, spent: 0, readAt: Date.now(), ...known.get(boundDb(env)), ...changes });
const forget = (env) => known.delete(boundDb(env));

async function readState(env, now) {
  const day = dayOf(now);
  const copy = known.get(boundDb(env));
  if (copy?.day === day && Date.now() - copy.readAt < REMEMBER_MS) return copy;
  const stored = new Map((await rows(db(env).prepare("SELECT key, value FROM site_settings WHERE key IN (?, ?)").bind(PAUSE_KEY, spentKey(day))))
    .map(({ key, value }) => [key, Number(value) || 0]));
  remember(env, { day, pausedUntil: stored.get(PAUSE_KEY) ?? 0, spent: stored.get(spentKey(day)) ?? 0, readAt: Date.now() });
  return known.get(boundDb(env));
}

/** Until when the AI rests, or 0. For whoever wants to know before using up a turn of their own. */
export async function aiRestsUntil(env, now = nowSeconds()) {
  try {
    const { spent, pausedUntil } = await readState(env, now);
    if (spent >= budgetOf(env)) return nextReset(now);
    return pausedUntil > now ? pausedUntil : 0;
  } catch (error) {
    console.error("ai quota: reading it failed", error?.message ?? error);
    return 0;
  }
}

// ---- pausing and trying again -------------------------------------------------------

async function pause(env, now, error) {
  const until = nextTry(now);
  remember(env, { pausedUntil: until });
  await saveSettingRow(db(env), PAUSE_KEY, String(until), now).run();
  const why = wantsCredits(error)
    ? "AI Gateway wants paid credits; set its Workers AI billing to Standard billing"
    : "the free allowance is used up";
  console.warn(`ai quota: ${why}; the forum's AI rests until`, new Date(until * 1000).toISOString());
  return until;
}

/** After a pause: only the caller whose update moves the stored time gets to try. */
async function takeTheTry(env, pausedUntil, now) {
  const hold = now + TRY_SECONDS;
  try {
    const taken = await db(env).prepare("UPDATE site_settings SET value = ?, updated_at = ? WHERE key = ? AND value = ?")
      .bind(String(hold), now, PAUSE_KEY, String(pausedUntil)).run();
    if (wroteRow(taken)) {
      remember(env, { pausedUntil: hold });
      return true;
    }
    forget(env);
  } catch (error) {
    console.error("ai quota: taking the try failed", error?.message ?? error);
  }
  return false;
}

async function endPause(env) {
  remember(env, { pausedUntil: 0 });
  await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(PAUSE_KEY).run()
    .catch((error) => console.error("ai quota: ending the pause failed", error?.message ?? error));
}

/** Adds to today's count and drops the counts of days gone by. */
export async function countNeurons(env, neurons, now = nowSeconds()) {
  const amount = Math.ceil(neurons);
  if (!(amount > 0)) return;
  const day = dayOf(now);
  const database = db(env);
  try {
    await database.batch([
      database.prepare(
        "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET " +
          "value = CAST(CAST(site_settings.value AS INTEGER) + CAST(excluded.value AS INTEGER) AS TEXT), updated_at = excluded.updated_at",
      ).bind(spentKey(day), String(amount), now),
      database.prepare("DELETE FROM site_settings WHERE key >= ? AND key < ?").bind(SPENT_KEY_PREFIX, spentKey(day)),
    ]);
    const copy = known.get(boundDb(env));
    if (copy?.day === day) remember(env, { spent: copy.spent + amount });
  } catch (error) {
    console.error("ai quota: counting neurons failed", error?.message ?? error);
  }
}

/**
 * Runs one model call, `call`, unless the AI rests (AiRestingError). An answer
 * is counted at `neurons(result)`; "used up" and "pay with credits" pause all AI.
 */
export async function withinQuota(env, call, neurons, now = nowSeconds()) {
  const until = await aiRestsUntil(env, now);
  if (until) throw new AiRestingError(until);
  const pausedUntil = known.get(boundDb(env))?.pausedUntil ?? 0;
  if (pausedUntil && !(await takeTheTry(env, pausedUntil, now))) throw new AiRestingError(now + TRY_SECONDS);
  let result;
  try {
    result = await call();
  } catch (error) {
    if (!isQuotaError(error)) throw error;
    throw new AiRestingError(await pause(env, now, error).catch(() => nextTry(now)));
  }
  if (pausedUntil) await endPause(env);
  await countNeurons(env, neurons(result), now);
  return result;
}
