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

// Conditional GET for documents the Worker builds (feeds, llms.txt,
// robots.txt, sitemaps, markdown pages). The ETag is a hash of the exact
// body, so it only changes when the content does; a matching If-None-Match
// gets a body-less 304.

import { fresh } from "fresh";
import { sha256Hex } from "./crypto.js";

export async function contentEtag(text) {
  return 'W/"' + (await sha256Hex(text)).slice(0, 32) + '"';
}

/** 200 with the body (none for HEAD) or 304, both with the ETag and the caller's headers. */
export async function conditionalResponse(request, text, headers) {
  const etag = await contentEtag(text);
  headers.set("ETag", etag);
  const cacheControl = request.headers.get("Cache-Control") || undefined;
  // fresh v3 no longer treats a no-cache reload as stale, so that rule is here.
  const reload = /(?:^|,)\s*no-cache\s*(?:,|$)/i.test(cacheControl ?? "");
  const requestHeaders = { "if-none-match": request.headers.get("If-None-Match") || undefined, "cache-control": cacheControl };
  const responseHeaders = { getHeader: (name) => (name.toLowerCase() === "etag" ? etag : undefined) };
  if (!reload && fresh(requestHeaders, responseHeaders)) return new Response(null, { status: 304, headers });
  return new Response(request.method.toUpperCase() === "HEAD" ? null : text, { status: 200, headers });
}
