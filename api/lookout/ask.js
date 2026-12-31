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

// Lookout's AI calls and what they may cost: its own daily cap
// (LOOKOUT_DAILY_NEURONS, 3,000 unless set) inside the forum's shared budget
// (api/ai/quota.js). A post the AI couldn't get to is "pending" and is caught
// up later; one whose call or answer broke is "failed" and is tried again for
// a few minutes. Neither ever counts as fine.
import { hasAi, neuronsFor, runModel, tokensIn } from "../ai/model.js";
import { isAiResting } from "../ai/quota.js";
import { db, scalar } from "../core/db.js";
import {
  AI_MAX_CHARS, JUDGE_BATCH_MAX, JUDGE_MODEL, RAID_MAX_CHARS, SCREEN_BATCH_MAX, SCREEN_MODEL,
  buildJudgeInput, buildScreenInput, clipForAi, inputTokens, parseJudge, parseScreen,
} from "./ai.js";
import { needsJudge } from "./decide.js";

const DEFAULT_DAILY_NEURONS = 3000;
const DAY = 86400;
const SPENT_PREFIX = "lookout.neurons_day.";
// Why an asking round ended early.
const STOPPED = Symbol("no more AI for now");

function dailyCap(env) {
  const wanted = Number(env.LOOKOUT_DAILY_NEURONS ?? NaN);
  return Number.isFinite(wanted) && wanted >= 0 ? Math.floor(wanted) : DEFAULT_DAILY_NEURONS;
}

/** Today's spending: { allows(neurons), charge(neurons), spent() }. */
export async function loadBudget(env, at) {
  const key = SPENT_PREFIX + Math.floor(at / DAY);
  const cap = dailyCap(env);
  let spent = Number(await scalar(db(env).prepare("SELECT value FROM site_settings WHERE key = ?").bind(key))) || 0;
  return Object.freeze({
    allows: (neurons) => spent + neurons <= cap,
    spent: () => spent,
    async charge(neurons) {
      const amount = Math.ceil(neurons);
      if (!(amount > 0)) return;
      spent += amount;
      await db(env).batch([
        db(env).prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET " +
          "value = CAST(CAST(site_settings.value AS INTEGER) + CAST(excluded.value AS INTEGER) AS TEXT), updated_at = excluded.updated_at")
          .bind(key, String(amount), at),
        db(env).prepare("DELETE FROM site_settings WHERE key >= ? AND key < ?").bind(SPENT_PREFIX, key),
      ]);
    },
  });
}

/** The model's answer, null when the call broke, or STOPPED. */
async function ask(env, budget, model, input) {
  const guess = { input: tokensIn(JSON.stringify(input).length), output: 0 };
  const estimate = neuronsFor(model, guess.input, 0);
  if (!budget.allows(estimate)) return STOPPED;
  try {
    const result = await runModel(env, model, input, { guess });
    await budget.charge(neuronsFor(model, inputTokens(result) ?? guess.input, 0));
    return result;
  } catch (error) {
    if (isAiResting(error)) return STOPPED;
    // It may still have cost something: counting it keeps an outage from spending in a loop.
    await budget.charge(estimate);
    console.error("lookout: a model call failed", model, error?.message ?? error);
    return null;
  }
}

const batches = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

const forAi = ({ postId, text, raid }) => ({ key: String(postId), text: clipForAi(text, raid ? RAID_MAX_CHARS : AI_MAX_CHARS) });

/** Asks `model` about `verdicts`, a batch at a time: a Map of post id to its new fields, and whether it had to stop. */
async function askAbout(env, budget, verdicts, { model, size, build, parse, answered }) {
  const changes = new Map();
  for (const batch of batches(verdicts, size)) {
    const posts = batch.map(forAi);
    const result = await ask(env, budget, model, build(posts));
    if (result === STOPPED) return { changes, stopped: true };
    const answers = parse(result, posts);
    for (const { postId } of batch) changes.set(postId, answered(answers.get(String(postId))));
  }
  return { changes, stopped: false };
}

const SCREEN = Object.freeze({
  model: SCREEN_MODEL, size: SCREEN_BATCH_MAX, build: buildScreenInput, parse: parseScreen,
  answered: (screen) => (screen === undefined ? { aiStatus: "failed" } : { screen, aiStatus: "done" }),
});
const JUDGE = Object.freeze({
  model: JUDGE_MODEL, size: JUDGE_BATCH_MAX, build: buildJudgeInput, parse: parseJudge,
  answered: (judge) => (judge ? { judge, aiStatus: "judged" } : { aiStatus: "failed" }),
});

const applied = (verdicts, changes) => verdicts.map((verdict) => ({ ...verdict, ...changes.get(verdict.postId) }));

/**
 * The verdicts with their AI part filled in: the screen reads every pending
 * one, the judge the risky ones, also when only a rule found them risky.
 */
export async function askAi(env, budget, verdicts) {
  if (!hasAi(env)) return verdicts;
  const screening = await askAbout(env, budget, verdicts.filter(({ aiStatus }) => aiStatus === "pending"), SCREEN);
  const screened = applied(verdicts, screening.changes);
  const risky = screened.filter((verdict) => ["done", "failed"].includes(verdict.aiStatus) && !verdict.judge && needsJudge(verdict));
  // Risky and not judged is unfinished, never "done".
  const waiting = new Map(risky.map(({ postId }) => [postId, { aiStatus: "pending" }]));
  if (screening.stopped) return applied(screened, waiting);
  const judging = await askAbout(env, budget, risky, JUDGE);
  return applied(screened, new Map([...waiting, ...judging.changes]));
}
