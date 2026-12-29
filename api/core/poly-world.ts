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

// `.poly` world attachments (Polytoria's world/model files, owner-approved
// for beta). The Worker never parses one: reading a world is the reader's
// browser's job, in a module worker with a timeout (src/client/embeds/
// poly-world.ts). Here a file only has to be named .poly, stay within 2 MB
// and start the way the four formats the viewer reads start (zip, zstd, a
// JSON object or legacy XML, optionally after a UTF-8 byte order mark). It is
// served as an opaque download: its own type, nosniff, attachment
// disposition and a policy that runs nothing, so a world that happens to be
// XML or JSON can never render as a document.
import { MAX_POLY_WORLD_BYTES, POLY_WORLD_MIME } from "../../constants.ts";
import { securityHeaders } from "./http.ts";

export { MAX_POLY_WORLD_BYTES, POLY_WORLD_MIME };

const POLY_EXTENSION = /\.poly$/i;
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const ZSTD = [0x28, 0xb5, 0x2f, 0xfd];
const BOM = [0xef, 0xbb, 0xbf];
const OPEN_BRACE = 0x7b;
const OPEN_ANGLE = 0x3c;
const MIN_WORLD_BYTES = 2;

const startsWith = (bytes: Uint8Array, prefix: readonly number[], at = 0): boolean =>
  bytes.length >= at + prefix.length && prefix.every((byte, index) => bytes[at + index] === byte);

export function isPolyWorldName(name: unknown): boolean {
  return typeof name === "string" && POLY_EXTENSION.test(name.trim());
}

// True when the bytes open like one of the formats the viewer reads.
export function sniffPolyWorld(bytes: unknown): boolean {
  if (!(bytes instanceof Uint8Array) || bytes.length < MIN_WORLD_BYTES || bytes.length > MAX_POLY_WORLD_BYTES) return false;
  if (startsWith(bytes, ZIP) || startsWith(bytes, ZSTD)) return true;
  const at = startsWith(bytes, BOM) ? BOM.length : 0;
  return bytes[at] === OPEN_BRACE || bytes[at] === OPEN_ANGLE;
}

// Egress: the stored bytes must still open like a world, or the caller's 404.
export function polyWorldResponse(bytes: Uint8Array, cacheControl: string): Response | null {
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
