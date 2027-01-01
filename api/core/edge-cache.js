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

// Edge cache for what guests and agents read, so a burst of anonymous
// requests costs the database one build per colo per window instead of one
// per request (on 12-17 a burst of ~1k agent requests used up the free D1
// 5M rows/day). Only the body text is cached; callers still wrap it per
// request, so ETag/304 and HEAD behave as before.
//
// Moderation must reach cached copies at once: the guest generation
// (guest_cache_gen, migration 0116) is bumped by database triggers on any
// hide, removal, edit, ban or unlist, and it goes into every guest key.
// Picture take-downs and staff notices don't bump it: a guest's list can name
// those for up to a minute more, but the picture itself is a 404 at once.

import { isMarkedReady } from "../ready/mark.js";
import { db } from "./db.js";

export const EDGE_TEXT_TTL_SECONDS = 300;
export const EDGE_GUEST_JSON_TTL_SECONDS = 60;
const KEY_PREFIX = "/__edge-text";

/**
 * The cached text for `key`, else `build()` (cached unless it's null).
 * `key` must name every input of `build`.
 */
export async function edgeCachedText(request, key, build, ttlSeconds = EDGE_TEXT_TTL_SECONDS) {
  const cache = typeof caches === "undefined" ? undefined : caches.default;
  if (!cache || isMarkedReady(request)) return build();
  const cacheKey = new Request(new URL(KEY_PREFIX + key, request.url).toString());
  try {
    const hit = await cache.match(cacheKey);
    if (hit) return await hit.text();
  } catch {
    // Fall through to the database.
  }
  const body = await build();
  if (typeof body === "string") {
    try {
      await cache.put(cacheKey, new Response(body, {
        headers: { "Cache-Control": "public, max-age=" + ttlSeconds, "Content-Type": "text/plain; charset=utf-8" },
      }));
    } catch {
      // Serving matters more than caching.
    }
  }
  return body;
}

/** The current guest generation, or null when it can't be read. */
export async function guestCacheGeneration(database) {
  try {
    const row = await database.prepare("SELECT gen FROM guest_cache_gen WHERE id = 1").first();
    const gen = Number(row?.gen);
    return row && Number.isSafeInteger(gen) ? gen : null;
  } catch {
    return null;
  }
}

const BUMP = "UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1";

/**
 * The drop as a statement, for a change that must not be saved without it. Its
 * batch writes the page_changes row itself (packed/changes.js, `bumps`).
 */
export const dropGuestCopiesStatement = (database) => database.prepare(BUMP);

/**
 * Makes every guest copy old at once, for a change no trigger watches. `why`
 * goes into the change log for the ready-made pages (migration 0310): "all"
 * takes every one away, "presence" none, because they never say who's online.
 * The change itself is already saved, so a failure here is only logged: the
 * copies still run out by themselves.
 */
export async function dropGuestCopies(database, why = "all") {
  try {
    await database.batch([
      database.prepare(BUMP),
      database.prepare("INSERT INTO page_changes (kind, bumps, at) VALUES (?, 1, unixepoch())").bind(why),
    ]).catch(() => database.prepare(BUMP).run()); // a database without 0310
  } catch (error) {
    console.error("dropping the guest copies failed:", error instanceof Error ? error.message : "unknown");
  }
}

/**
 * Guest documents (markdown, RSS, sitemap): keyed by generation. Without a
 * generation they keep the plain five-minute cache.
 */
export async function edgeCachedGuestText(request, env, key, build, ttlSeconds = EDGE_TEXT_TTL_SECONDS) {
  const generation = await guestCacheGeneration(db(env));
  return edgeCachedText(request, generation === null ? key : "/g" + generation + key, build, ttlSeconds);
}

/**
 * Guest-only JSON. NEVER call this for a signed-in viewer: the key has no
 * viewer in it. Without a generation it skips the cache rather than risk
 * serving something a moderator just took down.
 */
export async function edgeCachedJson(request, env, key, build, ttlSeconds = EDGE_GUEST_JSON_TTL_SECONDS) {
  const generation = await guestCacheGeneration(db(env));
  if (generation === null) return build();
  let built;
  let didBuild = false;
  const text = await edgeCachedText(request, "/json/g" + generation + key, async () => {
    built = await build();
    didBuild = true;
    return JSON.stringify(built);
  }, ttlSeconds);
  return didBuild ? built : JSON.parse(text);
}

/**
 * A stable key from only the params that change the output, one value each,
 * in a fixed order, so junk params can't split the cache.
 */
export function guestQueryKey(path, params, allowed) {
  const kept = new URLSearchParams();
  for (const name of [...allowed].sort()) {
    const value = params.get(name);
    if (value !== null && value !== "") kept.set(name, value);
  }
  const search = kept.toString();
  return search ? path + "?" + search : path;
}
