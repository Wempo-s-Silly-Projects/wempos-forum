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

// The gate run against a throwaway repository, for the gate-*.test.ts files.
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { createGate, formatGate, type GateOptions } from "../../scripts/release/gate.ts";
import type { CheckResult } from "../../scripts/release/types.ts";
import { CONFIG, fakeClock, fakeGitHub, GREEN, makeRepo, type Repo } from "./gate-fixtures.ts";

export const TABLE = "CREATE TABLE posts (id INTEGER PRIMARY KEY, body TEXT);\n";
const START = { "wrangler.toml": CONFIG, "migrations/0001_a.sql": TABLE, ".gitignore": "/public/js/vendor/*\n*.tmp\n", "public/a.txt": "a" };

export interface Setup { readonly repo: Repo; readonly live: string }

export function setup(t: TestContext): Setup {
  const repo = makeRepo(t);
  return { repo, live: repo.commit(START) };
}

export function run({ repo, live }: Setup, commit: string, options: GateOptions = {}, env: Record<string, string> = {}): Promise<readonly CheckResult[]> {
  const gate = createGate(options, { fetch: fakeGitHub(() => GREEN), clock: fakeClock(), env });
  return gate({ app: "forum", root: repo.root, commit, liveCommit: live });
}

export function assertStops(results: readonly CheckResult[], name: string, detail: RegExp): void {
  const stopped = results.filter(({ ok }) => !ok);
  assert.deepEqual(stopped.map((result) => result.name), [name], formatGate(results));
  assert.match(stopped[0]?.detail ?? "", detail);
}
