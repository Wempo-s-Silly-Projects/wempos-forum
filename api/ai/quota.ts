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

// Workers AI free-quota guard, shared by every forum AI feature (WempoGPT,
// WemposClaude + its AutoMod review, auto-translate, the Clef sorter).
//
// The account gets 10,000 free neurons a day and we never pay for more (NO
// Workers Paid). Going over answers every call with 3036 ("daily free
// allocation", documented) or 4006 (undocumented; Community reports say the
// block can last 10-16 hours PAST the 00:00 UTC reset, maybe a rolling 24h
// window). So two locks:
//
// 1. A soft daily budget. Every call adds an estimate of its neurons (real
//    token counts when the model returns them) to a per-UTC-day counter; at
//    AI_DAILY_NEURON_BUDGET (default 6,000, leaving room for side jobs on the
//    same account) the forum's AI rests until the next UTC day.
// 2. A pause. A quota error from the model pauses ALL forum AI. The next try
//    is the earlier of 00:10 UTC tomorrow or 3 hours from now, and only ONE
//    caller makes it (it claims the slot in D1 first); a failed probe pauses
//    again. Failed calls cost no neurons, so a lingering block costs a few
//    free probes a day, never a retry loop.
//
// State lives in site_settings (key/value, no migration, no KV), with a
// 60-second in-memory copy so most checks cost no D1 read.
//
// Prompt-prefix caching / x-session-affinity (checked 2026-12-17): Workers
// AI only discounts cached input on models with a "cached input" price
// (https://developers.cloudflare.com/workers-ai/platform/pricing/). Our
// WempoGPT (gpt-oss-20b) and WemposClaude (granite-4.0-h-micro) models have
// none, so the header would save nothing. Revisit if a model changes.

import { wroteRow } from "../core/write-result.ts";
import { forumDb, type ForumDb } from "../core/forum-db.ts";
import { nowSeconds } from "../core/crypto.ts";

export const AI_DAILY_NEURON_BUDGET_DEFAULT = 6000;
export const AI_QUOTA_PROBE_SECONDS = 3 * 3600;
export const AI_QUOTA_RESET_MARGIN_SECONDS = 600;
// How long a claimed probe holds the slot before someone else may try.
export const AI_QUOTA_PROBE_CLAIM_SECONDS = 120;
export const AI_PAUSE_KEY = "ai.quota_paused_until";
export const AI_SPENT_KEY_PREFIX = "ai.neurons_day.";
const MEMO_MS = 60_000;
const DAY = 86400;

// Neurons per million tokens [input, output], from the Workers AI pricing
// page (2026-12-17). Unknown models use a dear rate, so a missing row
// over-counts rather than under-counts.
const NEURON_RATES: Readonly<Record<string, readonly [number, number]>> = Object.freeze({
  "@cf/openai/gpt-oss-20b": [18182, 27273],
  "@cf/ibm-granite/granite-4.0-h-micro": [1542, 10158],
  "@cf/meta/m2m100-1.2b": [31050, 31050],
  "@cf/google/gemma-4-26b-a4b-it": [9091, 27273],
  "@cf/cloudflare/clef-flash": [3455, 0],
  "@cf/cloudflare/clef": [21818, 0],
});
const UNKNOWN_RATE: readonly [number, number] = [31818, 68182];

export interface AiQuotaEnv {
  FORUM_DB: ForumDb;
  AI_DAILY_NEURON_BUDGET?: string | undefined;
}

// Thrown instead of calling the model while the AI is resting.
export class AiRestingError extends Error {
  readonly until: number;
  constructor(until: number) {
    super("Workers AI is resting until " + new Date(until * 1000).toISOString() + " (free quota).");
    this.name = "AiRestingError";
    this.until = until;
  }
}

export const isAiResting = (error: unknown): error is AiRestingError => error instanceof AiRestingError;

const QUOTA_CODES = new Set(["3036", "4006"]);
const QUOTA_CODE_IN_TEXT = /(?:^|\D)(?:3036|4006)(?:\D|$)/;
const QUOTA_TEXT = /daily free allocation/i;

// True for the free-quota errors (3036, 4006), however the binding or AI
// Gateway words them. 3040 (out of capacity) is a momentary busy signal and
// is NOT a quota error.
export function isAiQuotaError(error: unknown): boolean {
  if (!error || isAiResting(error)) return false;
  const fields = error as { code?: unknown; message?: unknown };
  if (fields.code !== undefined && QUOTA_CODES.has(String(fields.code))) return true;
  const text = typeof fields.message === "string" ? fields.message : String(error);
  return QUOTA_CODE_IN_TEXT.test(text) || QUOTA_TEXT.test(text);
}

export function dailyNeuronBudget(env: AiQuotaEnv): number {
  const raw = Number(env.AI_DAILY_NEURON_BUDGET);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : AI_DAILY_NEURON_BUDGET_DEFAULT;
}

export function estimateNeurons(model: string, inputTokens: number, outputTokens: number): number {
  const [input, output] = NEURON_RATES[model] ?? UNKNOWN_RATE;
  const tokens = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
  return (tokens(inputTokens) * input + tokens(outputTokens) * output) / 1_000_000;
}

// Rough tokens for text we never got a count for (about 4 chars a token).
export const tokensForChars = (chars: number): number => Math.ceil(Math.max(0, chars) / 4);

// Token counts from a model answer: OpenAI-style (prompt/completion) or
// Workers AI-style (input/output). Null when the answer has no usage.
export function usageTokens(result: unknown): { input: number; output: number } | null {
  const usage = (result as { usage?: Record<string, unknown> } | null | undefined)?.usage;
  if (!usage || typeof usage !== "object") return null;
  const input = Number(usage.prompt_tokens ?? usage.input_tokens);
  const output = Number(usage.completion_tokens ?? usage.output_tokens ?? 0);
  return Number.isFinite(input) && input >= 0 ? { input, output: Number.isFinite(output) ? output : 0 } : null;
}

const utcDay = (at: number) => Math.floor(at / DAY);
const spentKey = (day: number) => AI_SPENT_KEY_PREFIX + day;
const nextResetAt = (at: number) => (utcDay(at) + 1) * DAY + AI_QUOTA_RESET_MARGIN_SECONDS;
export const nextProbeAt = (at: number): number => Math.min(nextResetAt(at), at + AI_QUOTA_PROBE_SECONDS);

interface Memo { day: number; pausedUntil: number; spent: number; readAt: number }
// One copy per database binding (an isolate has one; tests make many).
let memos = new WeakMap<ForumDb, Memo>();

// Tests (and nothing else) start each case from a clean isolate.
export function resetAiQuotaMemo(): void {
  memos = new WeakMap();
}

async function readState(env: AiQuotaEnv, at: number): Promise<Memo> {
  const day = utcDay(at);
  const cached = memos.get(forumDb(env));
  if (cached && cached.day === day && Date.now() - cached.readAt < MEMO_MS) return cached;
  const { results } = await forumDb(env).prepare("SELECT key, value FROM site_settings WHERE key IN (?, ?)")
    .bind(AI_PAUSE_KEY, spentKey(day)).all<{ key: string; value: string }>();
  const value = (key: string) => Number(results?.find((row) => row.key === key)?.value) || 0;
  const memo = { day, pausedUntil: value(AI_PAUSE_KEY), spent: value(spentKey(day)), readAt: Date.now() };
  memos.set(forumDb(env), memo);
  return memo;
}

// The probe slot: only the caller whose UPDATE moves the stored pause on
// gets to try the model; everyone else keeps resting.
async function claimProbe(env: AiQuotaEnv, pausedUntil: number, at: number): Promise<boolean> {
  const hold = at + AI_QUOTA_PROBE_CLAIM_SECONDS;
  const claimed = await forumDb(env).prepare(
    "UPDATE site_settings SET value = ?, updated_at = ? WHERE key = ? AND value = ?",
  ).bind(String(hold), at, AI_PAUSE_KEY, String(pausedUntil)).run();
  const memo = memos.get(forumDb(env));
  if (!wroteRow(claimed)) {
    if (memo) memo.readAt = 0;
    return false;
  }
  if (memo) memo.pausedUntil = hold;
  return true;
}

export interface AiGate { until: number; probe: boolean }

// When the AI may be called: until 0 = go ahead (probe true when this caller
// holds the one probe after a pause), otherwise resting until that time.
// A D1 failure never blocks the AI: the model call itself is the backstop.
export async function aiGate(env: AiQuotaEnv, at: number = nowSeconds()): Promise<AiGate> {
  let state: Memo;
  try {
    state = await readState(env, at);
  } catch (error) {
    console.error("ai quota: state read failed", error instanceof Error ? error.message : error);
    return { until: 0, probe: false };
  }
  if (state.spent >= dailyNeuronBudget(env)) return { until: nextResetAt(at), probe: false };
  if (!state.pausedUntil) return { until: 0, probe: false };
  if (state.pausedUntil > at) return { until: state.pausedUntil, probe: false };
  try {
    return (await claimProbe(env, state.pausedUntil, at))
      ? { until: 0, probe: true }
      : { until: at + AI_QUOTA_PROBE_CLAIM_SECONDS, probe: false };
  } catch (error) {
    console.error("ai quota: probe claim failed", error instanceof Error ? error.message : error);
    return { until: at + AI_QUOTA_PROBE_CLAIM_SECONDS, probe: false };
  }
}

// Seconds-since-epoch the forum AI rests until, or 0 when it may run. For
// callers that skip early (before claiming a cap slot). It never takes the
// probe, so the real call still goes through guardAiCall.
export async function aiRestingUntil(env: AiQuotaEnv, at: number = nowSeconds()): Promise<number> {
  try {
    const state = await readState(env, at);
    if (state.spent >= dailyNeuronBudget(env)) return nextResetAt(at);
    return state.pausedUntil > at ? state.pausedUntil : 0;
  } catch {
    return 0;
  }
}

export async function pauseAi(env: AiQuotaEnv, at: number = nowSeconds()): Promise<number> {
  const until = nextProbeAt(at);
  await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(AI_PAUSE_KEY, String(until), at).run();
  const day = utcDay(at);
  const memo = memos.get(forumDb(env));
  memos.set(forumDb(env), { day, pausedUntil: until, spent: memo?.day === day ? memo.spent : 0, readAt: Date.now() });
  console.warn("ai quota: Workers AI free quota hit; forum AI resting until " + new Date(until * 1000).toISOString());
  return until;
}

async function clearPause(env: AiQuotaEnv): Promise<void> {
  await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(AI_PAUSE_KEY).run();
  const memo = memos.get(forumDb(env));
  if (memo) memo.pausedUntil = 0;
  console.log("ai quota: Workers AI answered again; forum AI back on");
}

// Adds an estimate to today's counter (one upsert) and drops older days'
// counters (a primary-key range, so it reads nothing when there are none).
export async function chargeAiNeurons(env: AiQuotaEnv, neurons: number, at: number = nowSeconds()): Promise<void> {
  const amount = Math.ceil(neurons);
  if (!(amount > 0)) return;
  const day = utcDay(at);
  const db = forumDb(env);
  try {
    await db.batch([
      db.prepare(
        "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET " +
        "value = CAST(CAST(site_settings.value AS INTEGER) + CAST(excluded.value AS INTEGER) AS TEXT), " +
        "updated_at = excluded.updated_at",
      ).bind(spentKey(day), String(amount), at),
      db.prepare("DELETE FROM site_settings WHERE key >= ? AND key < ?").bind(AI_SPENT_KEY_PREFIX, spentKey(day)),
    ]);
    const memo = memos.get(db);
    if (memo && memo.day === day) memo.spent += amount;
  } catch (error) {
    console.error("ai quota: neuron count failed", error instanceof Error ? error.message : error);
  }
}

// Runs one model call under the guard: refuses (AiRestingError) while the
// AI rests, turns a quota error into a pause, counts neurons on success.
// `neurons` prices the answer; return 0 to skip counting (a caller that
// counts a whole batch itself, like translation).
// Without a database (unit tests of a single prompt) the call runs unguarded.
export async function guardAiCall<T>(
  maybeEnv: { readonly FORUM_DB?: ForumDb | undefined; readonly AI_DAILY_NEURON_BUDGET?: string | undefined } | null | undefined,
  call: () => Promise<T>, neurons: (result: T) => number,
  at: number = nowSeconds(),
): Promise<T> {
  if (!maybeEnv?.FORUM_DB) return call();
  const env: AiQuotaEnv = { FORUM_DB: maybeEnv.FORUM_DB, AI_DAILY_NEURON_BUDGET: maybeEnv.AI_DAILY_NEURON_BUDGET };
  const gate = await aiGate(env, at);
  if (gate.until) throw new AiRestingError(gate.until);
  let result: T;
  try {
    result = await call();
  } catch (error) {
    if (isAiQuotaError(error)) throw new AiRestingError(await pauseAi(env, at).catch(() => nextProbeAt(at)));
    throw error;
  }
  if (gate.probe) await clearPause(env).catch(() => {});
  await chargeAiNeurons(env, neurons(result), at);
  return result;
}
