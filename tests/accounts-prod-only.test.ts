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
// Wempo Accounts is production-only (security audit 2026-12-17): it signs in
// against prod's users table, so beta (own D1) and preview must not redeem
// its tickets or link to it. Production keeps both.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");

// The text of one [env.<name>...] family, up to the next env family.
function envBlock(name) {
  const lines = toml.split("\n");
  const start = lines.findIndex((line) => line.trim() === `[env.${name}]`);
  assert.ok(start >= 0, name);
  const out = [];
  for (const line of lines.slice(start)) {
    const header = line.match(/^\[\[?env\.([a-z]+)/);
    if (header && header[1] !== name) break;
    out.push(line);
  }
  return out.join("\n");
}

const topLevel = toml.slice(0, toml.search(/^\[env\./m));

test("production keeps the Accounts binding and origin", () => {
  assert.match(topLevel, /^\[\[services\]\]\nbinding = "ACCOUNTS_WORKER"$/m);
  assert.match(topLevel, /^ACCOUNTS_ORIGIN = "https:\/\/accounts\.wempos-forum\.com"$/m);
});

for (const name of ["beta", "preview"]) {
  test(`${name} has no Accounts binding and no Accounts origin`, () => {
    const block = envBlock(name);
    assert.doesNotMatch(block, /^binding = "ACCOUNTS_WORKER"$/m);
    assert.doesNotMatch(block, /^ACCOUNTS_ORIGIN\s*=/m);
  });
}
