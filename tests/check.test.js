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

// scripts/check.js decides which checks a turn needs. Here it runs in a small repo
// where every check only writes down that it was started.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

const CHECKS = { lint: "node_modules/eslint/bin/eslint.js", licences: "scripts/check-licenses.js", tests: "scripts/affected-tests.js" };

function makeRepo(t) {
  const root = mkdtempSync(join(tmpdir(), "check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  for (const [name, path] of Object.entries(CHECKS)) {
    write(path, `import { appendFileSync, existsSync } from "node:fs"; appendFileSync("node_modules/log", "${name}\\n"); process.exitCode = existsSync("node_modules/broken-${name}") ? 1 : 0;`);
  }
  write("package.json", '{"type":"module"}');
  write("node_modules/package.json", '{"type":"module"}');
  write(".gitignore", "node_modules\n");
  copyFileSync(new URL("../scripts/check.js", import.meta.url), join(root, "scripts/check.js"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root, stdio: "pipe" });
  git("init", "-q");
  git("add", ".");
  git("commit", "-q", "-m", "start");
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !["CI", "FORUM_CHECK_LOG"].includes(name)));
  const check = (...args) => {
    rmSync(join(root, "node_modules/log"), { force: true });
    const { status, stdout } = spawnSync(process.execPath, ["scripts/check.js", ...args], { cwd: root, env, encoding: "utf8" });
    const started = existsSync(join(root, "node_modules/log")) ? readFileSync(join(root, "node_modules/log"), "utf8").trim().split("\n").sort() : [];
    return { status, stdout, started };
  };
  return { write, check };
}

const ALL = Object.keys(CHECKS).sort();

test("with nothing changed since the last pass, only the tests are asked again", (t) => {
  const repo = makeRepo(t);
  assert.deepEqual(repo.check().started, ALL);
  const again = repo.check();
  assert.deepEqual([again.status, again.started], [0, ["tests"]]);
  assert.match(again.stdout, /lint and licences/);
  // What git doesn't see (packages, settings, the day) can still break a test.
  repo.write("node_modules/broken-tests", "");
  assert.equal(repo.check().status, 1);
  assert.deepEqual(repo.check("--full").started, ALL);
});

test("an edit brings every check back, and a failed one isn't remembered as a pass", (t) => {
  const repo = makeRepo(t);
  assert.equal(repo.check().status, 0);
  repo.write("new.js", "1;");
  repo.write("node_modules/broken-lint", "");
  assert.equal(repo.check().status, 1);
  assert.deepEqual(repo.check().started, ALL);
});
