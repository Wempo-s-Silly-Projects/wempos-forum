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
import { judgeCoverage } from "./e2e/judge-coverage.ts";
import { partOf } from "./e2e/parts.ts";
import { e2eConfigText } from "./e2e/server.ts";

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

test("the last job counts as many lists as there are parts", () => {
  const parts = /^ +part: \[(.+)\]$/m.exec(workflow)?.[1]?.split(",").length;
  assert.match(workflow, new RegExp(`e2e-coverage\\.ts covered ${parts}\\n`));
});

test("an action no part tried fails the check unless its reason is written down", () => {
  const tallies = [{ kind: "write", total: 4 }, { kind: "form", total: 1 }];
  const parts = [
    { tallies, missing: ["write a", "write b", "write c", "form f"] },
    { tallies, missing: ["write b", "write c", "write d"] },
  ];
  const verdict = judgeCoverage(parts, { "write c": "needs a real phone", "write a": "old line" });
  assert.deepEqual(verdict.unexplained, ["write b"]);
  assert.deepEqual(verdict.outdated, ["write a"]);
  assert.deepEqual(verdict.lines, ["touched write: 2 of 4", "touched form: 1 of 1"]);
  assert.deepEqual(judgeCoverage(parts, { "write b": " ", "write c": "ok" }).unexplained, ["write b"], "an empty reason isn't one");
  assert.throws(() => judgeCoverage([], {}), /no part left/);
});

test("the check's forum has the live connection beta has, once, whatever wrangler.toml says", () => {
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  const topLevel = (text: string) => text.slice(0, text.search(/^\[env\./m));
  const made = e2eConfigText(toml);
  assert.equal([...topLevel(made).matchAll(/^name = "LIVE_HUB"$/gm)].length, 1);
  assert.equal([...topLevel(made).matchAll(/^new_sqlite_classes = \["LiveHub"\]$/gm)].length, 1);
  assert.equal(e2eConfigText(made), made, "a site that already has it is left alone");
  assert.throws(() => e2eConfigText("name = \"x\"\n"), /no top-level v1 migration/);
});
