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

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { partOf } from "./e2e/parts.ts";

const workflow = readFileSync(new URL("../.github/workflows/browser-check.yml", import.meta.url), "utf8");
const specs = readdirSync(new URL("./e2e/", import.meta.url)).filter((name) => name.endsWith(".e2e.ts")).sort();

test("the parts GitHub runs hold every browser spec exactly once", () => {
  const listed = [...(/^ +part: \[(.+)\]$/m.exec(workflow)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? "");
  assert.ok(listed.length > 1, "browser-check.yml lists its parts");
  assert.deepEqual(listed, listed.map((_, at) => `${at + 1}/${listed.length}`));
  assert.deepEqual(listed.flatMap((part) => partOf(specs, part)).sort(), specs);
});

test("a part that doesn't exist is refused, so nothing is skipped quietly", () => {
  for (const part of ["0/5", "6/5", "5", "a/b", ""]) assert.throws(() => partOf(specs, part), /--part takes/);
  assert.throws(() => partOf(["one.e2e.ts"], "2/2"), /has no specs/);
});

test("the job the release train reads always runs and fails unless every part passed", () => {
  const job = workflow.slice(workflow.indexOf("\n  browser-check:"));
  assert.match(job, /\n {4}name: Browser check\n/);
  assert.match(job, /\n {4}needs: parts\n/);
  assert.match(job, /\n {4}if: always\(\)\n/);
  assert.match(job, /RESULT: \$\{\{ needs\.parts\.result \}\}/);
  assert.match(job, /test "\$RESULT" = success/);
});
