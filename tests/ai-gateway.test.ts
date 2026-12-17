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

// AI Gateway routing (owner yes 2026-12-17): every Workers AI call goes
// through the free "default" gateway with logging pinned off (prompts are
// members' posts), and only translations opt into caching.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_GATEWAY_ID, cachedGatewayOptions, gatewayOptions } from "../api/ai/gateway.ts";
import { runAiProfile } from "../api/ai/engine.ts";
import { TRANSLATION_GATEWAY_CACHE_TTL, TRANSLATION_MODEL, translateBody } from "../api/post-translations.ts";
import { makeEnv } from "./helpers/d1.ts";

interface AiInput { text: string; target_lang: string; [key: string]: unknown }
interface AiCall { model: string; input: AiInput; options: GatewayOpts }
type GatewayOpts = Awaited<ReturnType<typeof cachedGatewayOptions>>;
function gw(options: GatewayOpts) {
  assert.ok(options.gateway);
  return options.gateway;
}
function recordingAi(answer: (input: AiInput) => unknown) {
  const calls: AiCall[] = [];
  return { calls, run: async (model: string, input: AiInput, options: GatewayOpts) => { calls.push({ model, input, options }); return answer(input); } };
}

test("uncached calls use the default gateway, never log, and skip the cache", () => {
  assert.equal(AI_GATEWAY_ID, "default");
  assert.deepEqual(gatewayOptions(), { gateway: { id: "default", collectLog: false, skipCache: true } });
});

test("cached options log nothing, carry the TTL, and hash the key so no post text is in it", async () => {
  const secret = "my private post about something";
  const a = await cachedGatewayOptions(["m", "es", "en", secret], 60);
  const b = await cachedGatewayOptions(["m", "es", "en", secret], 60);
  const other = await cachedGatewayOptions(["m", "es", "fr", secret], 60);
  assert.equal(gw(a).id, "default");
  assert.equal(gw(a).collectLog, false);
  assert.equal(gw(a).cacheTtl, 60);
  assert.match(String(gw(a).cacheKey), /^[0-9a-f]{64}$/);
  assert.ok(!String(gw(a).cacheKey).includes("private"));
  assert.equal(gw(a).cacheKey, gw(b).cacheKey);
  assert.notEqual(gw(a).cacheKey, gw(other).cacheKey);
});

test("the AI engine (WempoGPT, WemposClaude, automod) routes through the gateway uncached", async () => {
  const ai = recordingAi(() => ({ response: "ok" }));
  await runAiProfile({ AI: ai }, "wemposclaude", [{ role: "user", content: "hi" }]);
  assert.deepEqual(ai.calls[0]?.options, gatewayOptions());
});

test("translations route through the gateway, logging off, cached for 6 hours per language pair", async () => {
  const ai = recordingAi((input) => ({ translated_text: "[" + input.target_lang + "]" + input.text }));
  const env = makeEnv({ AI: ai });
  await translateBody(env, "Hola a todos, ¿cómo están hoy?", "spanish", "english");
  assert.ok(ai.calls.length > 0);
  for (const call of ai.calls) {
    assert.equal(call.model, TRANSLATION_MODEL);
    assert.equal(gw(call.options).id, "default");
    assert.equal(gw(call.options).collectLog, false);
    assert.equal(gw(call.options).cacheTtl, TRANSLATION_GATEWAY_CACHE_TTL);
    const expected = await cachedGatewayOptions([TRANSLATION_MODEL, "spanish", "english", call.input.text], TRANSLATION_GATEWAY_CACHE_TTL);
    assert.equal(gw(call.options).cacheKey, gw(expected).cacheKey);
  }
  assert.equal(TRANSLATION_GATEWAY_CACHE_TTL, 21600);
});

test("guard: every Workers AI call in api/ passes gateway options (no ungated or logged calls)", async () => {
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const root = new URL("../api/", import.meta.url).pathname;
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|mjs|js)$/.test(name)) files.push(full);
    }
  };
  walk(root);
  const offenders = [];
  let seen = 0;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/\bAI\.run\(/g)) {
      // Find the end of this call by balancing parentheses.
      let depth = 0;
      let end = match.index + match[0].length - 1;
      for (; end < source.length; end += 1) {
        if (source[end] === "(") depth += 1;
        else if (source[end] === ")" && --depth === 0) break;
      }
      const call = source.slice(match.index, end + 1);
      seen += 1;
      if (!/(gatewayOptions\(\)|\boptions\)$)/.test(call.replace(/\s+/g, ""))) offenders.push(file + ": " + call.slice(0, 80));
    }
  }
  assert.ok(seen >= 3, "expected the engine, translation and Clef calls");
  assert.deepEqual(offenders, []);
});
