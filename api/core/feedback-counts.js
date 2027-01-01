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

// Visitors in Australia (and its territories) are never sent like, dislike,
// reaction, vote or view counts: a logged-in "feedback" feature is part of
// what its under-16 social media rule covers. Reacting and voting still work,
// and reply and post counts stay, since those are activity and not feedback.
//
// This runs last, after the guest page cache, so cached answers are the same
// for every country.
import { isMarkedReady } from "../ready/mark.js";
import { visitorCountry } from "./signup-consent.js";

// With Christmas Island, the Cocos Islands, Norfolk Island, Heard and McDonald.
export const FEEDBACK_HIDDEN_COUNTRIES = Object.freeze(["AU", "CX", "CC", "NF", "HM"]);

const COUNT_KEYS = new Set([
  "likeCount", "dislikeCount", "viewCount", "score", "likes", "dislikes", "likesReceived", "likesGiven", "reactionsReceived",
  "like_count", "dislike_count", "view_count", "likes_received", "likes_given", "reactions_received",
]);
const JSON_TYPE = /^application\/(?:[\w.+-]+\+)?json\b/i;

export const hidesFeedbackCounts = (request) => isMarkedReady(request) || FEEDBACK_HIDDEN_COUNTRIES.includes(visitorCountry(request));

const isNumber = (value) => typeof value === "number";

function isFeedback(key, value, owner) {
  // Only numbers: a switch called "likes" is not a count.
  if (COUNT_KEYS.has(key)) return isNumber(value);
  // { emoji, count }: one emoji's reactions.
  if (key === "count") return isNumber(value) && typeof owner.emoji === "string";
  // { "12": 3, "13": -1 }: post votes by post id.
  return key === "scores" && value !== null && typeof value === "object" && !Array.isArray(value) && Object.values(value).every(isNumber);
}

/** A copy of any JSON value with the feedback counts left out. */
export function stripFeedbackCounts(value) {
  if (Array.isArray(value)) return value.map(stripFeedbackCounts);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key, entry]) => !isFeedback(key, entry, value))
    .map(([key, entry]) => [key, stripFeedbackCounts(entry)]));
}

/** The answer as this visitor may see it. Anything that isn't JSON passes through. */
export async function withoutFeedbackCounts(request, response) {
  if (!hidesFeedbackCounts(request) || !response.body || !JSON_TYPE.test(response.headers.get("Content-Type") ?? "")) return response;
  const { status, statusText } = response;
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return new Response(text, { status, statusText, headers: response.headers });
  }
  // These described the full answer; keeping them could bring it back from a cache.
  const headers = new Headers(response.headers);
  for (const name of ["Content-Length", "ETag", "Last-Modified"]) headers.delete(name);
  return new Response(JSON.stringify(stripFeedbackCounts(data)), { status, statusText, headers });
}
