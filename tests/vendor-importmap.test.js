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

// The list of other people's libraries (the import map in public/index.html)
// and the page policy that admits it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { VENDOR_IMPORT_MAP_HASH } from "../api/core/config.js";
import { importMapHash, importMapText, unpinned } from "../scripts/vendor-importmap.js";

const TEXT = importMapText(readFileSync(new URL("../public/index.html", import.meta.url), "utf8"));
const FILE = "https://cdn.jsdelivr.net/npm/lib@1.2.3/index.js";
const HASH = `sha384-${"a".repeat(64)}`;

test("the page policy admits the import map as it is now (run pnpm vendor:importmap)", () => {
  assert.equal(VENDOR_IMPORT_MAP_HASH, importMapHash(TEXT));
});

test("every library is one exact version, with its hash", () => {
  assert.deepEqual(unpinned(JSON.parse(TEXT)), []);
});

test("a range, another host, or a missing or weaker hash is spotted", () => {
  const map = (url, hash) => ({ imports: { x: url }, integrity: hash ? { [url]: hash } : {} });
  assert.deepEqual(unpinned(map(FILE, HASH)), []);
  for (const url of [FILE.replace("1.2.3", "1"), FILE.replace("1.2.3", "latest"), FILE.replace("cdn.jsdelivr.net", "evil.example"), FILE.replace("https", "http")]) {
    assert.deepEqual(unpinned(map(url, HASH)), [url]);
  }
  assert.deepEqual(unpinned(map(FILE)), [FILE]);
  assert.deepEqual(unpinned(map(FILE, "sha256-abc")), [FILE]);
});
