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

// `node scripts/vendor-importmap.ts`: rewrites the import map in
// public/index.html (and the offline reader, public/offline.html) from
// public/js/vendor-cdn.js, and the CSP hash that admits
// it (VENDOR_IMPORT_MAP_HASH in constants.ts). Run it after changing a pin;
// tests/vendor-cdn.test.ts fails while either is stale.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { vendorImportMap } from "../src/client/vendor-cdn.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const INDEX = join(ROOT, "public", "index.html");
export const OFFLINE_PAGE = join(ROOT, "public", "offline.html");
const CONSTANTS = join(ROOT, "constants.ts");
export const IMPORT_MAP_PATTERN = /(<script type="importmap">)([\s\S]*?)(<\/script>)/;

// The exact text between the tags: one entry per line, indented to sit
// inside <head>.
export function importMapText() {
  const json = JSON.stringify(vendorImportMap(), null, 2).replace(/\n/g, "\n    ");
  return "\n    " + json + "\n    ";
}

export const importMapHash = (text: string): string => "sha256-" + createHash("sha256").update(text, "utf8").digest("base64");

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = importMapText();
  const html = readFileSync(INDEX, "utf8");
  if (!IMPORT_MAP_PATTERN.test(html)) throw new Error("public/index.html has no <script type=\"importmap\">");
  writeFileSync(INDEX, html.replace(IMPORT_MAP_PATTERN, (whole, open, body, close) => open + text + close));
  const offline = readFileSync(OFFLINE_PAGE, "utf8");
  if (!IMPORT_MAP_PATTERN.test(offline)) throw new Error("public/offline.html has no <script type=\"importmap\">");
  writeFileSync(OFFLINE_PAGE, offline.replace(IMPORT_MAP_PATTERN, (whole, open, body, close) => open + text + close));
  const constants = readFileSync(CONSTANTS, "utf8");
  const next = constants.replace(/export const VENDOR_IMPORT_MAP_HASH = "[^"]*";/, `export const VENDOR_IMPORT_MAP_HASH = "${importMapHash(text)}";`);
  if (next === constants && !constants.includes(importMapHash(text))) throw new Error("constants.ts has no VENDOR_IMPORT_MAP_HASH");
  writeFileSync(CONSTANTS, next);
  console.log("import map: " + Object.keys(vendorImportMap().imports).length + " modules, " + importMapHash(text));
}
