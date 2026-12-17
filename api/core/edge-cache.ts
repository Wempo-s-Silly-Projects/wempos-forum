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

// Edge cache for anonymous, D1-built text documents (markdown renderings,
// RSS feeds, sitemap). 12-17: a burst of ~1k agent requests used up the
// free D1 5M rows/day; with this, each colo builds a document at most once
// per EDGE_TEXT_TTL_SECONDS. Only the body text is cached: the caller still
// wraps it per request, so ETag/304 and HEAD behave as before.

export const EDGE_TEXT_TTL_SECONDS = 300;
const KEY_PREFIX = "/__edge-text";

// `key` must name every input of `build` (path, board, Accept variant).
// `build` may return null (not found); null is not cached.
export async function edgeCachedText<T extends string | null>(
  request: Request,
  key: string,
  build: () => Promise<T>,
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
        headers: { "Cache-Control": "public, max-age=" + EDGE_TEXT_TTL_SECONDS, "Content-Type": "text/plain; charset=utf-8" },
      }));
    } catch {
      // Serving matters more than caching.
    }
  }
  return body;
}
