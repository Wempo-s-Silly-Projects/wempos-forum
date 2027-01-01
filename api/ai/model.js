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

// Asking a Workers AI model something. Every call goes through here, so each
// one is inside the free allowance (quota.js) and through AI Gateway, which
// counts them for the dashboard. What we send is members' text: logging is off
// on every call, on top of being off for the gateway itself.
import { sha256Hex } from "../core/crypto.js";
import { maskedExcerpt } from "../core/spoilers.js";
import { withinQuota } from "./quota.js";

const GATEWAY = "default";

export const CLEF = "@cf/cloudflare/clef-flash";
export const CLEF_JUDGE = "@cf/cloudflare/clef-2";
export const M2M100 = "@cf/meta/m2m100-1.2b";
export const GEMMA = "@cf/google/gemma-4-26b-a4b-it";
const GRANITE = "@cf/ibm-granite/granite-4.0-h-micro";

// Neurons per million tokens [in, out]
// (developers.cloudflare.com/workers-ai/platform/pricing, 2026-12-17). A model
// that isn't here counts as a dear one, so we stop early rather than late.
const PRICES = Object.freeze({
  [GRANITE]: [1542, 10158],
  [M2M100]: [31050, 31050],
  [GEMMA]: [9091, 27273],
  [CLEF]: [3455, 0],
  [CLEF_JUDGE]: [21818, 0],
});
const UNKNOWN_PRICE = Object.freeze([31818, 68182]);
const CHARS_PER_TOKEN = 4;

export const hasAi = (env) => typeof env?.AI?.run === "function";

export const tokensIn = (chars) => Math.ceil(chars / CHARS_PER_TOKEN);

export function neuronsFor(model, inputTokens, outputTokens) {
  const [input, output] = PRICES[model] ?? UNKNOWN_PRICE;
  return (inputTokens * input + outputTokens * output) / 1_000_000;
}

const countOr = (value, fallback) => (Number.isFinite(Number(value ?? NaN)) && Number(value) >= 0 ? Number(value) : fallback);

/** What an answer cost: by the tokens it reports, or by our guess when it doesn't. */
function neuronsOf(model, result, guess) {
  const usage = result?.usage ?? {};
  const input = countOr(usage.prompt_tokens ?? usage.input_tokens, null);
  if (input === null) return neuronsFor(model, guess.input, guess.output);
  return neuronsFor(model, input, countOr(usage.completion_tokens ?? usage.output_tokens, 0));
}

/**
 * The model's raw answer. `guess` is { input, output } in tokens. With
 * `keepFor` the same question gets the same answer for that many seconds; its
 * key is a hash, so no text ends up in there.
 */
export async function runModel(env, model, input, { guess = null, keepFor = 0, keyParts = [] } = {}) {
  const caching = keepFor ? { cacheKey: await sha256Hex(JSON.stringify([model, ...keyParts])), cacheTtl: keepFor } : { skipCache: true };
  return withinQuota(env, () => env.AI.run(model, input, { gateway: { id: GATEWAY, collectLog: false, ...caching } }),
    (result) => (guess ? neuronsOf(model, result, guess) : 0));
}

// Who is asked what is fixed here; nothing a member writes picks a model or its limits.
const CHATS = Object.freeze({
  wemposclaude: { model: GEMMA, maxTokens: 350, temperature: 0.4, more: { chat_template_kwargs: { enable_thinking: false } } },
  review: { model: GRANITE, maxTokens: 180, temperature: 0.1 },
});

/** Asks one of the CHATS and returns its text, "" when there is none. */
export async function askChat(env, name, system, question) {
  const { model, maxTokens, temperature, more } = CHATS[name];
  const messages = [{ role: "system", content: system }, { role: "user", content: question }];
  const result = await runModel(env, model, { messages, max_tokens: maxTokens, temperature, ...more },
    { guess: { input: tokensIn(system.length + question.length), output: maxTokens } });
  const text = typeof result === "string" ? result : result?.response ?? result?.choices?.[0]?.message?.content;
  return typeof text === "string" ? text.trim() : "";
}

/** Members' text for in between two tags: spoilers masked, cut, and nothing in it can close the tag. */
export const quoted = (text, maximum) => maskedExcerpt(String(text ?? ""), maximum).replace(/</g, "‹").replace(/>/g, "›");

/** A username reduced to what one can be made of. */
export const safeName = (username) => String(username ?? "").replace(/[^A-Za-z0-9_]/g, "").slice(0, 32) || "member";
