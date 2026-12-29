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

// The answer to a request for a written document: a feed, a sitemap, a
// markdown page. Anyone may read them from any site, a shared cache may keep
// them, and a reader that already has the same bytes gets a 304.
import { conditionalResponse } from "./conditional.js";
import { securityHeaders } from "./http.js";

/** Made from posts: a minute in a browser, five in a shared cache. */
export const LIVE_CACHE = "public, max-age=60, s-maxage=300";
/** Only changes with a release or a setting. */
export const FIXED_CACHE = "public, max-age=300, s-maxage=3600";

export const PLAIN_TEXT = "text/plain; charset=utf-8";
export const MARKDOWN = "text/markdown; charset=utf-8";

/** Only a 200 has an ETag. */
export async function documentReply(request, text, type, { status = 200, cache = FIXED_CACHE, headers = {} } = {}) {
  const all = securityHeaders(headers);
  all.set("Content-Type", type);
  all.set("Cache-Control", cache);
  all.set("Access-Control-Allow-Origin", "*");
  if (status === 200) return conditionalResponse(request, text, all);
  return new Response(request.method === "HEAD" ? null : text, { status, headers: all });
}

export const jsonDocument = (request, data, type = "application/json") => documentReply(request, JSON.stringify(data, null, 2), type);

export const noDatabase = (request) =>
  documentReply(request, "The forum database is not configured.\n", PLAIN_TEXT, { status: 503, cache: "no-store" });
