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

// Shared in-Worker AI execution boundary. Consumers choose a named profile;
// callers cannot supply model IDs, bindings, tools, or arbitrary run options.
// All model calls stay on the existing Workers AI binding in this Worker.
import {
  WEMPOSCLAUDE_MAX_INPUT_CHARS,
  WEMPOSCLAUDE_MAX_TOKENS,
  WEMPOSCLAUDE_MODEL,
  WEMPOSCLAUDE_TEMPERATURE,
} from "../../constants.mjs";

const PROFILES = Object.freeze({
  wemposclaude: Object.freeze({
    model: WEMPOSCLAUDE_MODEL,
    maxTokens: WEMPOSCLAUDE_MAX_TOKENS,
    temperature: WEMPOSCLAUDE_TEMPERATURE,
    maxMessages: 2,
    maxInputChars: WEMPOSCLAUDE_MAX_INPUT_CHARS + 1200,
  }),
  // AutoMod starts on the same already-approved, low-cost model. Its own
  // profile keeps its output budget and sampling separate from chat replies.
  automod: Object.freeze({
    model: WEMPOSCLAUDE_MODEL,
    maxTokens: 180,
    temperature: 0.1,
    maxMessages: 4,
    maxInputChars: 7000,
  }),
});

const ROLES = new Set(["system", "user", "assistant"]);

function validateMessages(messages, profile) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > profile.maxMessages) {
    throw new TypeError("AI messages do not fit this profile.");
  }
  let total = 0;
  const clean = messages.map((message) => {
    if (!message || !ROLES.has(message.role) || typeof message.content !== "string") {
      throw new TypeError("AI messages must contain a supported role and text content.");
    }
    total += message.content.length;
    return { role: message.role, content: message.content };
  });
  if (total > profile.maxInputChars) {
    throw new RangeError("AI input exceeds this profile's limit.");
  }
  return clean;
}

export function aiProfileAvailable(env, name) {
  return Boolean(PROFILES[name] && env?.AI && typeof env.AI.run === "function");
}

export async function runAiProfile(env, name, messages) {
  const profile = PROFILES[name];
  if (!profile) throw new TypeError("Unknown AI profile.");
  if (!env?.AI || typeof env.AI.run !== "function") {
    throw new Error("Workers AI is unavailable.");
  }
  const cleanMessages = validateMessages(messages, profile);
  return env.AI.run(profile.model, {
    messages: cleanMessages,
    max_tokens: profile.maxTokens,
    temperature: profile.temperature,
  });
}

export function aiProfileConfig(name) {
  const profile = PROFILES[name];
  if (!profile) return null;
  return Object.freeze({
    model: profile.model,
    maxTokens: profile.maxTokens,
    temperature: profile.temperature,
    maxMessages: profile.maxMessages,
    maxInputChars: profile.maxInputChars,
  });
}
