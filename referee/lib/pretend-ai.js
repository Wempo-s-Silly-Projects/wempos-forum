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

// A pretend AI. Its answer depends only on what it is asked: a message that
// says "suspicious" is reviewed and scored as spam, "borderline" lands just
// under the line, everything else is fine.
const answer = "referee ai answer @alice, zorkblocked or not";

const SCORES = [
  [/suspicious/i, { fine: 0.05, spam: 0.9, abuse: 0.05 }, { decision: "review", confidence: 0.95, category: "spam", reason: "looks like an advert" }],
  [/nasty/i, { fine: 0.05, spam: 0.05, abuse: 0.9 }, { decision: "review", confidence: 0.99, category: "harassment", reason: "aimed at a member" }],
  [/borderline/i, { fine: 0.15, spam: 0.84, abuse: 0.01 }, { decision: "review", confidence: 0.6, category: "spam", reason: "maybe an advert" }],
];
const FINE = [null, { fine: 0.97, spam: 0.02, abuse: 0.01 }, { decision: "allow", confidence: 0.9, category: "none", reason: "ordinary chat" }];

export function pretendAi(input) {
  const asked = JSON.stringify(input ?? null);
  const said = JSON.stringify(input?.state ?? input?.messages?.at(-1) ?? input ?? null);
  const [, scores, review] = SCORES.find(([pattern]) => pattern.test(said)) ?? FINE;
  if (input?.questions) return { answers: { verdict: { probabilities: scores } }, usage: { input_tokens: said.length } };
  const response = /\\"decision\\"/.test(asked) ? JSON.stringify(review) : answer;
  return { response, translated_text: "referee translation", result: { response }, usage: { prompt_tokens: asked.length, completion_tokens: response.length } };
}
