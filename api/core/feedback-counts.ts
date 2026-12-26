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

// Feedback counts off for Australian visitors (Wempo, 2026-12-20).
//
// Australia's under-16 social media rule (Online Safety Act 2021 Part 4A, and
// the March 2026 amended Rules) only covers a platform with a recommender or a
// logged-in "feedback" feature. Our like/dislike, vote, emoji-reaction and view
// counts are the likely "feedback", so for requests whose Cloudflare country is
// Australia (or one of its external territories) the server never sends those
// numbers. Reacting and voting still work; only the numbers go. Everyone else
// sees no change. Research notes: /mnt/project-files/legal/oceania-sweep.md
// (project files, not in the repo).
//
// It runs on the way out (after the guest edge cache), so cached JSON stays
// country-neutral and every API, A2A and MCP reply goes through the same strip.

import { visitorCountry } from "./signup-consent.ts";

// AU plus the inhabited external territories Australian law covers
// (Christmas Island, Cocos (Keeling) Islands, Norfolk Island) and Heard and
// McDonald Islands, which Cloudflare can also report.
export const FEEDBACK_HIDDEN_COUNTRIES: readonly string[] = Object.freeze(["AU", "CX", "CC", "NF", "HM"]);

// Keys that hold a feedback number. Only a NUMBER under one of these is
// dropped, so a setting or flag that happens to share a name ("likes": true)
// is left alone. Reply and post counts are activity, not feedback, and stay.
const FEEDBACK_COUNT_KEYS: ReadonlySet<string> = new Set([
  "likeCount", "dislikeCount", "viewCount", "score",
  "likes", "dislikes", "likesReceived", "likesGiven", "reactionsReceived",
  "like_count", "dislike_count", "view_count", "likes_received", "likes_given", "reactions_received",
]);

type CountryRequest = Parameters<typeof visitorCountry>[0];
type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

export function hidesFeedbackCounts(request: CountryRequest): boolean {
  return FEEDBACK_HIDDEN_COUNTRIES.includes(visitorCountry(request));
}

const isPlainObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

// An emoji reaction tally ({ emoji, count, mine }, posts and DMs).
const isReactionTally = (value: Readonly<Record<string, unknown>>): boolean =>
  typeof value.emoji === "string" && typeof value.count === "number";

// The post-votes map ({ "12": 3, "13": -1 }): every value a number.
const isNumberMap = (value: unknown): boolean =>
  isPlainObject(value) && Object.values(value).every((entry) => typeof entry === "number");

function dropsKey(key: string, value: unknown, owner: Readonly<Record<string, unknown>>): boolean {
  if (FEEDBACK_COUNT_KEYS.has(key) && typeof value === "number") return true;
  if (key === "count" && isReactionTally(owner)) return true;
  return key === "scores" && isNumberMap(value);
}

// A copy of value with every feedback number removed (the input is untouched).
export function stripFeedbackCounts<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item: unknown) => stripFeedbackCounts(item)) as T;
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!dropsKey(key, entry, value)) out[key] = stripFeedbackCounts(entry);
  }
  return out as T;
}

const isJsonType = (contentType: string | null): boolean =>
  /^application\/(?:[\w.+-]+\+)?json\b/i.test(contentType ?? "");

// The response as an Australian visitor should get it: JSON bodies stripped,
// everything else (HTML, streams, images, empty bodies) passed through.
export async function withoutFeedbackCounts(request: CountryRequest, response: Response): Promise<Response> {
  if (!hidesFeedbackCounts(request) || !response.body || !isJsonType(response.headers.get("Content-Type"))) return response;
  const text = await response.text();
  let parsed: Json;
  try {
    parsed = JSON.parse(text) as Json;
  } catch {
    return new Response(text, { status: response.status, statusText: response.statusText, headers: response.headers });
  }
  const headers = new Headers(response.headers);
  // The validators described the full body; a stripped one gets none, so a
  // later conditional request can't revalidate it into the unstripped copy.
  headers.delete("Content-Length");
  headers.delete("ETag");
  headers.delete("Last-Modified");
  return new Response(JSON.stringify(stripFeedbackCounts(parsed)), { status: response.status, statusText: response.statusText, headers });
}
