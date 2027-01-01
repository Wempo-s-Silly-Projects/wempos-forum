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

// Beacons: small reports a page sends without waiting for an answer. Anyone
// can send one, so a bad, oversized, cross-site or too frequent one is dropped
// and the sender always gets the same empty 204.
import { assertSameOrigin } from "./auth.js";
import { HttpError, rateLimit, readLimitedBody } from "./http.js";

// The page names a report may carry (public/js/shared/routes.js makes them).
const PAGE_NAMES = new Set([
  "setup", "home", "admin", "notifications", "bookmarks", "category", "mine", "leaderboard", "rules", "join", "tags", "tag",
  "signin", "register", "post", "profile", "search", "settings", "full-search", "about", "mcp-setup", "users", "filter", "top",
  "published-page", "terms", "privacy", "copyright", "take-it-down",
]);
export const isPageName = (value) => PAGE_NAMES.has(value);

/** Is it a JSON object with these keys and no others? */
export const hasExactly = (value, keys) =>
  value !== null && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

// sendBeacon posts plain text, so the body is read as JSON either way.
const BODY_TYPE = /^(?:application\/json|text\/plain)/i;

async function readBeacon(request, maxBytes) {
  if (!BODY_TYPE.test(request.headers.get("Content-Type") ?? "")) return null;
  const bytes = await readLimitedBody(request, maxBytes);
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

/** A route for beacons. `keep(env, body)` checks the body and saves what it's for. */
export const beaconRoute = (maxBytes, keep) => async (request, env) => {
  try {
    assertSameOrigin(request);
    await rateLimit(request, env, "vitals");
    await keep(env, await readBeacon(request, maxBytes));
  } catch (error) {
    // An HttpError is a refusal, as planned. The rest is ours to fix.
    if (!(error instanceof HttpError)) console.error("beacon dropped:", error instanceof Error ? error.name : "unknown");
  }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
};
