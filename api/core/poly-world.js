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

// Polytoria worlds (.poly files) on posts. The server never opens one: that's
// for the reader's browser (public/js/text/poly-world.js). Here a file has to
// be named .poly, fit in 2 MB and start like one of the formats the viewer
// reads. A packed project (a zip) is refused: it can carry pictures and other
// files that the viewer never shows, so staff would say yes to something they
// couldn't see. It goes out as a download under a policy that runs nothing, so a
// world that happens to be XML can never be drawn as a page.
import { securityHeaders } from "./http.js";

export const POLY_WORLD_MIME = "application/x-poly-world";
export const MAX_POLY_WORLD_BYTES = 2 * 1024 * 1024;

const ZSTD = [0x28, 0xb5, 0x2f, 0xfd];
const BYTE_ORDER_MARK = [0xef, 0xbb, 0xbf];
const [OPEN_BRACE, OPEN_ANGLE] = [0x7b, 0x3c];
const MIN_BYTES = 2;

/**
 * 1 when this row of attachments is a world. SQL looks a bare name up in the
 * nearest table first and then further out, so on a database without the
 * column (0280_poly_worlds.sql) `world` is the 0 beside it, not an error.
 */
export const worldSql = (table) =>
  `(SELECT (SELECT world FROM attachments w WHERE w.id = ${table}.id) FROM (SELECT 0 AS world) no_column)`;

/** The type of a row in attachments: a world keeps a flag, not a type. */
export const mimeSql = (table) => `CASE WHEN ${worldSql(table)} = 1 THEN '${POLY_WORLD_MIME}' ELSE ${table}.mime END`;

const startsWith = (bytes, start) => start.every((byte, index) => bytes[index] === byte);

export const isPolyWorldName = (name) => /\.poly$/i.test(String(name ?? "").trim());

/** Do these bytes start like a zstd, JSON or XML world? */
export function sniffPolyWorld(bytes) {
  if (bytes.length < MIN_BYTES || bytes.length > MAX_POLY_WORLD_BYTES) return false;
  if (startsWith(bytes, ZSTD)) return true;
  const first = bytes[startsWith(bytes, BYTE_ORDER_MARK) ? BYTE_ORDER_MARK.length : 0];
  return first === OPEN_BRACE || first === OPEN_ANGLE;
}

/** Stored bytes as a download, or null when they no longer look like a world. */
export function polyWorldResponse(bytes, cacheControl) {
  if (!sniffPolyWorld(bytes)) return null;
  const headers = securityHeaders();
  headers.set("Content-Type", POLY_WORLD_MIME);
  headers.set("Cache-Control", cacheControl);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Disposition", 'attachment; filename="world.poly"');
  headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
  headers.set("Content-Length", String(bytes.length));
  return new Response(bytes, { status: 200, headers });
}
