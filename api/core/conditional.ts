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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck.json (docs/typescript.md)
// Conditional GET for Worker-built documents (feeds, llms.txt, robots.txt,
// sitemap, markdown renderings). The ETag is a hash of the exact body, so it
// changes only when the content does, never just because the page was
// rebuilt. A matching If-None-Match gets a body-less 304, which is what
// crawlers revisiting an unchanged page should cost.
import { fresh } from "fresh";
import { sha256Hex } from "./crypto.ts";

const ETAG_HEX_LENGTH = 32;

export async function contentEtag(documentText) {
  return 'W/"' + (await sha256Hex(documentText)).slice(0, ETAG_HEX_LENGTH) + '"';
}

// conditionalResponse(request, documentText, headers) -> 200 with the body (none for
// HEAD) or 304, both carrying the ETag and the caller's headers.
export async function conditionalResponse(request, documentText, headers) {
  const etag = await contentEtag(documentText);
  headers.set("ETag", etag);
  const conditional = {
    "if-none-match": request.headers.get("If-None-Match") || undefined,
    "cache-control": request.headers.get("Cache-Control") || undefined,
  };
  // fresh v3 reads response headers through getHeader() and no longer
  // treats a no-cache reload as stale, so that rule lives here now.
  const reload = /(?:^|,)\s*no-cache\s*(?:,|$)/i.test(conditional["cache-control"] ?? "");
  const response = { getHeader: (name) => (name.toLowerCase() === "etag" ? etag : undefined) };
  if (!reload && fresh(conditional, response)) return new Response(null, { status: 304, headers });
  const isHead = request.method.toUpperCase() === "HEAD";
  return new Response(isHead ? null : documentText, { status: 200, headers });
}
