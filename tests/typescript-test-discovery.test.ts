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

// Test discovery guard (docs/typescript.md, phase 6). `pnpm test` runs plain
// `node --test`, which finds tests by Node's default name patterns, so a test
// file that doesn't match them is silently never run. This pins the shape:
// every top-level tests/*.ts is a *.test.ts (the runner picks it up), no
// helper matches a test pattern (the runner would run it as a test), and no
// old .test.mjs / .test.js file is left behind.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TESTS = fileURLToPath(new URL("./", import.meta.url).href);
const HELPERS = fileURLToPath(new URL("./helpers/", import.meta.url).href);
const PACKAGE_JSON = fileURLToPath(new URL("../package.json", import.meta.url).href);
// Node's default test-runner globs, as basename checks (nodejs.org/api/test.html).
const RUNNER_PATTERNS: readonly RegExp[] = [
  /\.test\.[cm]?[jt]s$/, /-test\.[cm]?[jt]s$/, /_test\.[cm]?[jt]s$/, /^test-.+\.[cm]?[jt]s$/, /^test\.[cm]?[jt]s$/,
];
const runnerFinds = (name: string): boolean => RUNNER_PATTERNS.some((pattern) => pattern.test(name));
const topLevel = readdirSync(TESTS, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);

test("pnpm test is plain node --test, so the default patterns decide what runs", () => {
  const pkg = JSON.parse(readFileSync(PACKAGE_JSON, "utf8")) as { scripts?: unknown };
  const scripts = pkg.scripts;
  const run = typeof scripts === "object" && scripts !== null ? Reflect.get(scripts, "test") : undefined;
  assert.match(String(run), /&& node --test$/);
});

test("every top-level test file is a *.test.ts the runner finds", () => {
  const sources = topLevel.filter((name) => /\.[cm]?[jt]s$/.test(name));
  assert.ok(sources.length > 300, `only ${sources.length} test files found`);
  for (const name of sources) {
    assert.match(name, /\.test\.ts$/, `${name} should be a .test.ts file`);
    assert.ok(runnerFinds(name), `${name} would not be run`);
  }
});

test("no helper looks like a test to the runner", () => {
  for (const name of readdirSync(HELPERS)) {
    assert.ok(!runnerFinds(name), `tests/helpers/${name} would be run as a test`);
  }
});
