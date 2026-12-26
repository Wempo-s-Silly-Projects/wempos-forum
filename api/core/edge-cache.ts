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

import { forumDb, type ForumDb, type ForumDbEnv } from "./forum-db.ts";

// Edge cache for anonymous, D1-built text documents (markdown renderings,
// RSS feeds, sitemap). 12-17: a burst of ~1k agent requests used up the
// free D1 5M rows/day; with this, each colo builds a document at most once
// per EDGE_TEXT_TTL_SECONDS. Only the body text is cached: the caller still
// wraps it per request, so ETag/304 and HEAD behave as before.

export const EDGE_TEXT_TTL_SECONDS = 300;
// Guest JSON (feed pages, thread reply trees) changes more often than a
// sitemap, so it keeps a short window, the same as Discourse's anonymous
// cache. A burst of guest/agent reads still costs D1 one build per colo
// per minute instead of one per request.
export const EDGE_GUEST_JSON_TTL_SECONDS = 60;
const KEY_PREFIX = "/__edge-text";

// Crawler copies (docs/crawler-budget.md). A request the crawler budget put
// in the bot class (api/core/crawler-budget.ts) gets the same guest text from
// a copy that ignores guest_cache_gen and lives CRAWLER_EDGE_TTL_SECONDS:
// on a busy day every new post bumps the generation, and each bump used to
// make the next crawler request per colo rebuild a 4-5k-row sitemap or feed.
// No D1 read on a hit, not even the generation. The documents already say
// public, max-age=60, so a crawler could see a minute-old copy before too.
// People (members and guests) never read or write these copies.
export const CRAWLER_EDGE_TTL_SECONDS = 60;
const crawlerRequests = new WeakSet<Request>();

export function markCrawlerRequest(request: Request): void {
  crawlerRequests.add(request);
}

export function isCrawlerRequest(request: Request): boolean {
  return crawlerRequests.has(request);
}

// `key` must name every input of `build` (path, board, Accept variant).
// `build` may return null (not found); null is not cached.
export async function edgeCachedText<T extends string | null>(
  request: Request,
  key: string,
  build: () => Promise<T>,
  ttlSeconds: number = EDGE_TEXT_TTL_SECONDS,
): Promise<T | string> {
  // `caches` is the Workers global; absent in Node tests unless faked.
  const cache = typeof caches === "undefined" ? undefined : caches.default;
  if (!cache) return build();
  const cacheKey = new Request(new URL(KEY_PREFIX + key, request.url).toString());
  try {
    const hit = await cache.match(cacheKey);
    if (hit) return await hit.text();
  } catch {
    // Fall through to D1.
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

// Guest JSON cache. The key has no viewer in it, so whatever is cached here
// is what every guest gets: NEVER call this for a signed-in viewer unless the
// caller has checked that their answer is exactly a guest's (no blocks, no
// hidden profile; see leaderboard.ts and user-directory.ts).
// edgeCachedText for guest-visible documents (markdown, RSS, sitemap,
// directory pages): the generation (migration 0116) goes into the key, so a
// hide, removal, edit, ban or unlist drops them in every colo at once.
// Unlike edgeCachedJson, a missing generation keeps the plain 5-minute
// cache these documents already had (it's what protects D1 from bursts).
export async function edgeCachedGuestText<T extends string | null>(
  request: Request,
  env: ForumDbEnv,
  key: string,
  build: () => Promise<T>,
  ttlSeconds: number = EDGE_TEXT_TTL_SECONDS,
): Promise<T | string> {
  if (isCrawlerRequest(request)) return edgeCachedText(request, "/crawler" + key, build, CRAWLER_EDGE_TTL_SECONDS);
  const generation = await guestCacheGeneration(forumDb(env));
  const fullKey = generation === null ? key : "/g" + generation + key;
  return edgeCachedText(request, fullKey, build, ttlSeconds);
}

// The generation (migration 0116) goes into the key: any hide, removal,
// edit, ban or unlist bumps it through D1 triggers, so moderation takes a
// cached page out of every colo at once. One PK read per guest request.
// If it can't be read (table missing before the migration), skip the cache
// rather than risk serving something a moderator just took down.
export async function edgeCachedJson<T>(
  request: Request,
  env: { readonly FORUM_DB: ForumDb },
  key: string,
  build: () => Promise<T>,
  ttlSeconds: number = EDGE_GUEST_JSON_TTL_SECONDS,
): Promise<T> {
  const crawler = isCrawlerRequest(request);
  const generation = crawler ? null : await guestCacheGeneration(forumDb(env));
  if (generation === null && !crawler) return build();
  let built: T | undefined;
  let didBuild = false;
  const cacheKey = crawler ? "/crawler/json" + key : "/json/g" + generation + key;
  const text = await edgeCachedText(request, cacheKey, async () => {
    built = await build();
    didBuild = true;
    return JSON.stringify(built);
  }, crawler ? Math.min(ttlSeconds, CRAWLER_EDGE_TTL_SECONDS) : ttlSeconds);
  return didBuild ? built as T : JSON.parse(text) as T;
}

// A stable key for a guest read: only the params that change the output go
// in, one value each (what URLSearchParams.get, and so the handler, reads),
// in a fixed order. Anything else (?x=random) is ignored, so junk params
// can't split the cache or force a D1 build per request.
export function guestQueryKey(path: string, params: URLSearchParams, allowed: readonly string[]): string {
  const kept = new URLSearchParams();
  for (const name of [...allowed].sort()) {
    const value = params.get(name);
    if (value !== null && value !== "") kept.set(name, value);
  }
  const search = kept.toString();
  return search ? path + "?" + search : path;
}

export async function guestCacheGeneration(db: ForumDb): Promise<number | null> {
  try {
    const row = await db.prepare("SELECT gen FROM guest_cache_gen WHERE id = 1").first<{ gen: unknown }>();
    const gen = Number(row?.gen);
    return row && Number.isSafeInteger(gen) ? gen : null;
  } catch {
    return null;
  }
}

// For changes the 0116 triggers don't watch (a hidden profile, a site
// setting): drops every shared guest copy in every colo. The change itself is
// already saved, so a failure here only leaves the copies to run out.
export async function dropGuestCopies(db: ForumDb): Promise<void> {
  try {
    await db.prepare("UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1").run();
  } catch (error) {
    console.error("Could not drop the shared guest copies:", error);
  }
}
