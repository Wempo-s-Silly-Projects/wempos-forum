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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// translator.yml (adapted from Discourse) lists the files that hold the
// forum's translatable text. Nothing reads it until Weblate lands, so this
// keeps it honest in the meantime: every listed file must exist.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// The file is plain YAML with one flat list, so a line parser is enough and
// keeps the suite free of a YAML dependency.
function readEntries() {
  const text = readFileSync(join(root, "translator.yml"), "utf8");
  const entries = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/#.*$/, "").trimEnd();
    const match = line.match(/^\s*(-\s+)?(source_path|destination_path|label):\s*(\S.*)$/);
    if (!match) continue;
    if (match[1]) entries.push({});
    assert.ok(entries.length > 0, `key outside a list entry: ${raw}`);
    entries[entries.length - 1] = { ...entries[entries.length - 1], [match[2]]: match[3] };
  }
  return entries;
}

test("translator.yml lists the English source table first", () => {
  const entries = readEntries();
  assert.ok(entries.length > 0);
  assert.equal(entries[0].source_path, "public/locales/en.json");
});

test("every translator.yml source_path exists", () => {
  for (const entry of readEntries()) {
    assert.ok(existsSync(join(root, entry.source_path)), `missing ${entry.source_path}`);
  }
});

test("every translator.yml entry has a destination_path and a label", () => {
  for (const entry of readEntries()) {
    assert.ok(entry.destination_path, `no destination_path for ${entry.source_path}`);
    assert.ok(entry.label, `no label for ${entry.source_path}`);
  }
});
