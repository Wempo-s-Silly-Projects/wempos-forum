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

// `pnpm vendor:importmap`: run it after changing the import map in
// public/index.html, the list of other people's libraries (which version, and
// its hash). The page's security policy admits the map by the map's own hash,
// so this writes that hash into api/core/config.js. A test fails while it's
// stale. docs/vendor-libraries.md has the licences.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const INDEX = new URL("../public/index.html", import.meta.url);
const CONFIG = new URL("../api/core/config.js", import.meta.url);
const IMPORT_MAP = /<script type="importmap">([\s\S]*?)<\/script>/;
const HASH_LINE = /(export const VENDOR_IMPORT_MAP_HASH = ")[^"]*(";)/;
// One exact version of one file: never a range or "latest".
const PINNED = /^https:\/\/cdn\.jsdelivr\.net\/npm\/(?:@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+(?:-[\w.]+)?\/[\w./-]+$/;
const SRI = /^sha384-[A-Za-z0-9+/]{64}$/;

export const importMapText = (html) => {
  const [, text] = IMPORT_MAP.exec(html) ?? [];
  if (text === undefined) throw new Error('public/index.html has no <script type="importmap">');
  return text;
};

export const importMapHash = (text) => `sha256-${createHash("sha256").update(text, "utf8").digest("base64")}`;

/** The addresses that aren't one exact file with its hash. */
export function unpinned({ imports, integrity }) {
  const listed = [...new Set([...Object.values(imports), ...Object.keys(integrity)])];
  return listed.filter((url) => !PINNED.test(url) || !SRI.test(integrity[url] ?? ""));
}

function main() {
  const text = importMapText(readFileSync(INDEX, "utf8"));
  const map = JSON.parse(text);
  const loose = unpinned(map);
  if (loose.length > 0) throw new Error(`these need an exact version and a sha384 hash: ${loose.join(", ")}`);
  const config = readFileSync(CONFIG, "utf8");
  if (!HASH_LINE.test(config)) throw new Error("api/core/config.js has no VENDOR_IMPORT_MAP_HASH");
  const hash = importMapHash(text);
  writeFileSync(CONFIG, config.replace(HASH_LINE, (_, before, after) => before + hash + after));
  console.log(`import map: ${Object.keys(map.imports).length} modules, ${hash}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
