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
// Security audit #12: the SessionStart hook installs claude-setup from one
// pinned, checked commit, never whatever its main branch holds today.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const hook = readFileSync(new URL("../.claude/hooks/claude-setup.sh", import.meta.url), "utf8");

test("the claude-setup hook fetches a pinned commit and checks it", () => {
  const pin = hook.match(/^pin=([0-9a-f]{40})$/m);
  assert.ok(pin, "a 40-hex pin");
  assert.match(hook, /fetch -q --depth 1 "\$repo" "\$pin"/);
  assert.match(hook, /rev-parse HEAD\)" = "\$pin"/);
  assert.doesNotMatch(hook, /git clone/);
});
