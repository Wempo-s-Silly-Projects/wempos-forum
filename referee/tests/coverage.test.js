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
/* global process */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { affectedChecks, changedLines, mergeCoverage } from "../lib/coverage.js";

const RUNNER = resolve(import.meta.dirname, "../lib/runner.js");
const WORKER = `import { greet, SIZE } from "./api/greet.js";
export default { async fetch(request) {
  const path = new URL(request.url).pathname;
  return Response.json(path === "/greet" ? greet() : SIZE);
} };`;
const GREET = `export const SIZE = 3;
export function greet() {
  return "hi";
}
export function unused() {
  return "nobody asks";
}
`;
const dir = mkdtempSync(join(tmpdir(), "referee-coverage-"));
const patch = (line, from, to) => `--- a/api/greet.js\n+++ b/api/greet.js\n@@ -${line},1 +${line},1 @@\n-${from}\n+${to}\n`;
const affected = (text) => affectedChecks(join(dir, "build"), join(dir, "functions"), text);

before(() => {
  mkdirSync(join(dir, "build/public"), { recursive: true });
  mkdirSync(join(dir, "build/api"));
  mkdirSync(join(dir, "templates"));
  writeFileSync(join(dir, "build/package.json"), '{"type":"module"}');
  writeFileSync(join(dir, "build/worker.js"), WORKER);
  writeFileSync(join(dir, "build/api/greet.js"), GREET);
  const sqlite = new DatabaseSync(join(dir, "templates/base.sqlite"));
  sqlite.exec("CREATE TABLE sessions (expires_at INTEGER); CREATE TABLE things (id INTEGER PRIMARY KEY AUTOINCREMENT)");
  sqlite.close();
  const cases = ["/other", "/greet", "/other", "/greet", "/greet"].map((path, i) => ({ id: `${i}`, world: "default", viewer: "guest", method: "GET", path }));
  writeFileSync(join(dir, "cases.jsonl"), cases.map((c) => JSON.stringify(c)).join("\n"));
  const shards = [0, 1].map((shard) => {
    const coverage = join(dir, `functions-${shard}`);
    writeFileSync(join(dir, "job.json"), JSON.stringify({ buildDir: join(dir, "build"), templatesDir: join(dir, "templates"), casesFile: join(dir, "cases.jsonl"), shard, shards: 2, out: join(dir, `out-${shard}.jsonl`), coverage }));
    execFileSync(process.execPath, ["--no-warnings", RUNNER, join(dir, "job.json")], { stdio: "pipe" });
    return coverage;
  });
  mergeCoverage(shards, join(dir, "functions"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

test("a change inside a function is played against exactly the checks that ran it", () => {
  assert.deepEqual(affected(patch(3, '  return "hi";', '  return "ho";')), [1, 3, 4]);
});

test("a function no check runs has nothing to play", () => {
  assert.deepEqual(affected(patch(6, '  return "nobody asks";', "  return 1;")), []);
});

test("a changed constant, or a file outside the server code, is played against everything", () => {
  assert.equal(affected(patch(1, "export const SIZE = 3;", "export const SIZE = 4;")), null);
  assert.equal(affected(patch(3, "x", "y").replaceAll("api/greet.js", "public/app.js")), null);
});

test("changed lines are read from the old side, insertions as the lines around them", () => {
  const text = "--- a/api/x.ts\n+++ b/api/x.ts\n@@ -10,4 +10,5 @@\n a\n-b\n-c\n+B\n d\n+e\n f\n";
  assert.deepEqual(changedLines(text), [["api/x.ts", 11, 12], ["api/x.ts", 13, 14]]);
});
