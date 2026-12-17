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
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatNotes, groupCommits } from "../scripts/release-notes.mjs";

test("commits are grouped by their conventional type, in section order", () => {
  const groups = groupCommits([
    "fix: keep long usernames inside the account menu",
    "feat: bring back post tags",
    "perf(home): stop layout shift",
    "feat!: drop the old sign-in",
  ]);
  assert.deepEqual(groups, [
    ["New stuff", ["bring back post tags", "drop the old sign-in"]],
    ["Fixes", ["keep long usernames inside the account menu"]],
    ["Faster", ["stop layout shift"]],
  ]);
});

test("subjects without a known type land in Other, untouched", () => {
  assert.deepEqual(groupCommits(["Add engine-strict setting to .npmrc", "wip: thing"]), [
    ["Other", ["Add engine-strict setting to .npmrc", "wip: thing"]],
  ]);
});

test("notes render as markdown sections", () => {
  assert.equal(formatNotes([["Fixes", ["a", "b"]]]), "### Fixes\n\n- a\n- b\n");
});
