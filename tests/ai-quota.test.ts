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

// Workers AI free-quota guard (2026-12-17): a 3036/4006 answer pauses all
// forum AI until one probe at the earlier of 00:10 UTC or 3 hours on, a soft
// daily neuron budget stops the forum before it reaches the account's 10k,
// and every AI feature skips quietly ("resting") instead of failing or
// burning its caps.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { now, seedPost, seedUser } from "./helpers/seed.ts";
import {
  AI_DAILY_NEURON_BUDGET_DEFAULT, AI_PAUSE_KEY, AI_QUOTA_PROBE_CLAIM_SECONDS, AI_SPENT_KEY_PREFIX,
  AiRestingError, aiGate, aiRestingUntil, chargeAiNeurons, estimateNeurons, guardAiCall, isAiQuotaError,
  nextProbeAt, pauseAi, resetAiQuotaMemo, usageTokens,
} from "../api/ai/quota.ts";
import { runAiProfile } from "../api/ai/engine.ts";
import { runClefSort } from "../api/ai/clef-sorter.ts";
import { translateBody } from "../api/post-translations.ts";

const DAY = 86400;
// 2026-12-17 20:00 UTC, a fixed clock for the pure timing cases.
const EVENING = Date.UTC(2026, 11, 17, 20) / 1000;

let env: TestEnv;

const settingIn = (target: TestEnv, key: string): string | undefined =>
  (target.__sqlite.prepare("SELECT value FROM site_settings WHERE key = ?").get(key) as { value?: string } | undefined)?.value;
const setting = (key: string) => settingIn(env, key);
const spentToday = (target: TestEnv, at: number) => Number(settingIn(target, AI_SPENT_KEY_PREFIX + Math.floor(at / DAY)) ?? 0);

function quotaError(code: number) {
  return new Error("AiError: " + code + ": you have used up your daily free allocation of 10,000 neurons.");
}

interface Recorder { calls: number; run: (model: string, input: unknown, options?: unknown) => Promise<unknown> }
function fakeAi(answer: () => unknown): Recorder {
  const ai: Recorder = {
    calls: 0,
    run: async () => {
      ai.calls += 1;
      return answer();
    },
  };
  return ai;
}

beforeEach(() => {
  resetAiQuotaMemo();
  env = makeEnv({ AUTOMOD_ENABLED: "true" });
});

test("3036 and 4006 are quota errors in any wording; 3040 (busy) and others are not", () => {
  assert.ok(isAiQuotaError(quotaError(3036)));
  assert.ok(isAiQuotaError(new Error("InferenceUpstreamError: 4006")));
  assert.ok(isAiQuotaError(new Error("AiGatewayError: 4006: account limited")));
  assert.ok(isAiQuotaError(Object.assign(new Error("limited"), { code: 3036 })));
  assert.ok(isAiQuotaError(new Error("You have used up your daily free allocation")));
  assert.ok(!isAiQuotaError(new Error("3040: Capacity temporarily exceeded, please try again.")));
  assert.ok(!isAiQuotaError(new Error("post 130366 not found")));
  assert.ok(!isAiQuotaError(new Error("network down")));
  assert.ok(!isAiQuotaError(new AiRestingError(EVENING)));
  assert.ok(!isAiQuotaError(null));
});

test("a pause probes at the earlier of 3 hours on or 00:10 UTC the next day", () => {
  assert.equal(nextProbeAt(EVENING), EVENING + 3 * 3600);
  assert.equal(nextProbeAt(EVENING + 3 * 3600), Date.UTC(2026, 11, 18, 0, 10) / 1000);
});

test("a normal call runs and adds its neurons to today's counter", async () => {
  const at = now();
  assert.equal(await guardAiCall(env, async () => "ok", () => 12.2, at), "ok");
  assert.equal(spentToday(env, at), 13);
  await guardAiCall(env, async () => "ok", () => 7, at);
  assert.equal(spentToday(env, at), 20);
});

test("a quota error pauses every AI feature and the model isn't called again", async () => {
  const at = now();
  const ai = fakeAi(() => { throw quotaError(4006); });
  await assert.rejects(guardAiCall(env, () => ai.run("m", {}), () => 1, at), AiRestingError);
  assert.equal(Number(setting(AI_PAUSE_KEY)), nextProbeAt(at));
  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(guardAiCall(env, () => ai.run("m", {}), () => 1, at + 60), AiRestingError);
  }
  assert.equal(ai.calls, 1);
  assert.equal(spentToday(env, at), 0, "failed calls cost nothing");
  resetAiQuotaMemo();
  assert.equal(await aiRestingUntil(env, at + 60), nextProbeAt(at), "the pause is shared through D1");
});

test("after the pause only one caller probes; a good answer turns AI back on", async () => {
  const at = now();
  const until = await pauseAi(env, at);
  resetAiQuotaMemo();
  const gates = await Promise.all([aiGate(env, until + 1), aiGate(env, until + 1), aiGate(env, until + 1)]);
  assert.equal(gates.filter((gate) => gate.probe).length, 1);
  assert.equal(gates.filter((gate) => gate.until === until + 1 + AI_QUOTA_PROBE_CLAIM_SECONDS).length, 2);

  resetAiQuotaMemo();
  await pauseAi(env, at);
  resetAiQuotaMemo();
  assert.equal(await guardAiCall(env, async () => "back", () => 1, until + 1), "back");
  assert.equal(setting(AI_PAUSE_KEY), undefined);
  assert.equal(await aiRestingUntil(env, until + 2), 0);
});

test("a failed probe pauses again instead of retrying", async () => {
  const at = now();
  const until = await pauseAi(env, at);
  resetAiQuotaMemo();
  const ai = fakeAi(() => { throw quotaError(3036); });
  await assert.rejects(guardAiCall(env, () => ai.run("m", {}), () => 1, until + 1), AiRestingError);
  assert.equal(Number(setting(AI_PAUSE_KEY)), nextProbeAt(until + 1));
  await assert.rejects(guardAiCall(env, () => ai.run("m", {}), () => 1, until + 2), AiRestingError);
  assert.equal(ai.calls, 1);
});

test("the daily neuron budget rests the AI until the next UTC day (and can be set)", async () => {
  const at = now();
  await chargeAiNeurons(env, AI_DAILY_NEURON_BUDGET_DEFAULT - 1, at);
  assert.equal(await aiRestingUntil(env, at), 0);
  await chargeAiNeurons(env, 1, at);
  const nextDay = (Math.floor(at / DAY) + 1) * DAY;
  const resting = await aiRestingUntil(env, at);
  assert.ok(resting > nextDay && resting <= nextDay + 3600, "rests until just after the UTC reset");
  await assert.rejects(guardAiCall(env, async () => "no", () => 1, at), AiRestingError);

  resetAiQuotaMemo();
  const small = makeEnv({ AI_DAILY_NEURON_BUDGET: "50" });
  await chargeAiNeurons(small, 50, at);
  assert.ok((await aiRestingUntil(small, at)) > 0);
});

test("only today's counter is kept", async () => {
  const at = now();
  await chargeAiNeurons(env, 5, at - 2 * DAY);
  await chargeAiNeurons(env, 5, at - DAY);
  await chargeAiNeurons(env, 5, at);
  const keys = (env.__sqlite.prepare("SELECT key FROM site_settings WHERE key LIKE 'ai.neurons_day.%'").all() as { key: string }[])
    .map((row) => row.key);
  assert.deepEqual(keys, [AI_SPENT_KEY_PREFIX + Math.floor(at / DAY)]);
});

test("neuron estimates use the pricing table and the answer's token counts", () => {
  assert.equal(estimateNeurons("@cf/openai/gpt-oss-20b", 1_000_000, 0), 18182);
  assert.equal(estimateNeurons("@cf/cloudflare/clef-flash", 1_000_000, 500), 3455);
  assert.ok(estimateNeurons("@cf/unknown/model", 1_000_000, 0) > 18182, "unknown models over-count");
  assert.deepEqual(usageTokens({ usage: { prompt_tokens: 10, completion_tokens: 4 } }), { input: 10, output: 4 });
  assert.deepEqual(usageTokens({ usage: { input_tokens: 9 } }), { input: 9, output: 0 });
  assert.equal(usageTokens({ translated_text: "hola" }), null);
});

test("WempoGPT/WemposClaude calls go through the guard", async () => {
  const ai = fakeAi(() => ({ response: "hi", usage: { prompt_tokens: 1000, completion_tokens: 100 } }));
  const withAi = makeEnv({ AI: ai });
  await runAiProfile(withAi, "wempogpt", [{ role: "user", content: "hello" }]);
  assert.ok(spentToday(withAi, now()) >= 1);
  await pauseAi(withAi);
  await assert.rejects(runAiProfile(withAi, "wempogpt", [{ role: "user", content: "hello" }]), AiRestingError);
  assert.equal(ai.calls, 1);
});

test("the Clef sorter skips while resting, before claiming a cap slot", async () => {
  const ai = fakeAi(() => ({ answers: { verdict: { probabilities: { fine: 1, spam: 0, abuse: 0 } } } }));
  const sorter = makeEnv({ AUTOMOD_ENABLED: "true", AI: ai });
  for (const id of ["wempogpt", "clef-sorter"]) {
    sorter.__sqlite.prepare("INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at, updated_by) VALUES (?, 1, ?, NULL)")
      .run(id, now());
  }
  const member = await seedUser(sorter.__sqlite, { username: "member1" });
  const postId = seedPost(sorter.__sqlite, { authorId: member, body: "buy cheap watches now at my shop" });
  await pauseAi(sorter);
  assert.equal(await runClefSort(sorter, null, { kind: "post", id: postId }), "resting");
  assert.equal(ai.calls, 0);
  assert.equal((sorter.__sqlite.prepare("SELECT COUNT(*) AS n FROM clef_sorts").get() as { n: number }).n, 0);
});

test("translation keeps the original on a quota error and stops calling the model", async () => {
  const ai = fakeAi(() => { throw quotaError(3036); });
  const translator = makeEnv({ AI: ai });
  const body = Array.from({ length: 8 }, (_, i) => "Hola a todos, esta es la frase número " + i + ".").join("\n\n");
  const first = await translateBody(translator, body, "spanish", "english");
  assert.equal(first.translated, 0);
  assert.ok(first.body.includes("Hola a todos"));
  const callsAfterFirst = ai.calls;
  const second = await translateBody(translator, body, "spanish", "english");
  assert.equal(second.translated, 0);
  assert.equal(ai.calls, callsAfterFirst, "no model calls while resting");
});

test("translation charges the request once, priced by the text it sent", async () => {
  const ai = fakeAi(() => ({ translated_text: "Hello everyone, how are you today?" }));
  const translator = makeEnv({ AI: ai });
  const { translated } = await translateBody(translator, "Hola a todos, ¿cómo están hoy?", "spanish", "english");
  assert.ok(translated > 0);
  const spent = spentToday(translator, now());
  assert.ok(spent >= 1 && spent < 5, "a short post costs a few neurons, got " + spent);
});
