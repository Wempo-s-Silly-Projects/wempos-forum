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

/* global Response */
// Cloudflare's per-city cache (the Workers Cache API), kept in memory for one
// check: what a guest was served a moment ago may be served again, so a page
// that ought to have been dropped (hidden, edited, banned) shows up here.
const MAX_AGE = /(?:s-maxage|max-age)=(\d+)/;

export function pretendCache(now, outbound) {
  const kept = new Map();
  const keyOf = (request) => (typeof request === "string" ? request : request.url);
  const store = {
    async match(request) {
      const hit = kept.get(keyOf(request));
      if (!hit || hit.until <= now()) return undefined;
      return new Response(hit.body.slice(0), { status: hit.status, headers: hit.headers });
    },
    async put(request, response) {
      const headers = [...response.headers];
      const rule = response.headers.get("Cache-Control") ?? "";
      outbound.push({ method: "CACHE", url: `${response.status} ${rule}` });
      const body = await response.arrayBuffer();
      const seconds = Number(MAX_AGE.exec(rule)?.[1] ?? 0);
      if (seconds > 0 && !/no-store|private/.test(rule)) kept.set(keyOf(request), { body, headers, status: response.status, until: now() + seconds * 1000 });
    },
    async delete(request) { return kept.delete(keyOf(request)); },
  };
  return { caches: { default: store, open: async () => store }, forget: () => kept.clear() };
}
