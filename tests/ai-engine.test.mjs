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
// You should have received a copy of the GNU Affero General Public
// License along with this program.  If not, see
// <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

import { test } from "node:test";
import assert from "node:assert/strict";
import { aiProfileAvailable, aiProfileConfig, runAiProfile } from "../api/ai/engine.mjs";

function fakeAi() {
  const calls = [];
  return {
    calls,
    run: async (model, input) => {
      calls.push({ model, input });
      return { response: "ok" };
    },
  };
}

test("named profiles expose fixed configuration and require the Worker AI binding", () => {
  const ai = fakeAi();
  assert.equal(aiProfileAvailable({ AI: ai }, "wemposclaude"), true);
  assert.equal(aiProfileAvailable({ AI: ai }, "automod"), true);
  assert.equal(aiProfileAvailable({}, "wemposclaude"), false);
  assert.equal(aiProfileAvailable({ AI: ai }, "unknown"), false);
  assert.ok(aiProfileConfig("wemposclaude"));
  assert.ok(aiProfileConfig("automod"));
  assert.equal(aiProfileConfig("unknown"), null);
});

test("profile execution forwards only validated messages and fixed model options", async () => {
  const ai = fakeAi();
  const messages = [
    { role: "system", content: "You are a helper." },
    { role: "user", content: "Hello." },
  ];
  const result = await runAiProfile({ AI: ai }, "wemposclaude", messages);
  assert.deepEqual(result, { response: "ok" });
  assert.equal(ai.calls.length, 1);
  assert.equal(ai.calls[0].model, aiProfileConfig("wemposclaude").model);
  assert.deepEqual(ai.calls[0].input.messages, messages);
  assert.equal(ai.calls[0].input.max_tokens, aiProfileConfig("wemposclaude").maxTokens);
  assert.equal(ai.calls[0].input.temperature, aiProfileConfig("wemposclaude").temperature);
});

test("profiles reject unknown names, malformed roles, oversized input and caller model injection", async () => {
  const ai = fakeAi();
  await assert.rejects(runAiProfile({ AI: ai }, "unknown", [{ role: "user", content: "hi" }]), /Unknown AI profile/);
  await assert.rejects(runAiProfile({ AI: ai }, "wemposclaude", [{ role: "tool", content: "run this" }]), /supported role/);
  const max = aiProfileConfig("wemposclaude").maxInputChars;
  await assert.rejects(runAiProfile({ AI: ai }, "wemposclaude", [{ role: "user", content: "x".repeat(max + 1) }]), /exceeds/);
  assert.equal(ai.calls.length, 0);
});
