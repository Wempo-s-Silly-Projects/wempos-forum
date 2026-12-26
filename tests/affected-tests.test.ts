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

// scripts/affected-tests.ts decides which tests may be skipped, so every way
// a test can depend on the repo has to bring it back. Each case runs a small
// made-up repo in a temp folder.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { choose, findTests, Hasher, runTests } from "../scripts/affected-tests.ts";
import type { Options } from "../scripts/affected-tests.ts";

const HEAD = 'import test from "node:test"; import assert from "node:assert/strict";';

function makeRepo(t: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "affected-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const options: Options = { root, cache: join(root, "node_modules", ".cache", "t") };
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  for (const [path, text] of Object.entries({ "package.json": '{"type":"module"}', ...files })) write(path, text);
  const selected = (now?: number): string[] =>
    choose(options, findTests(root), new Hasher(root), now).filter((choice) => choice.run).map((choice) => choice.file);
  const run = async (): Promise<{ ran: string[]; failed: string[] }> => {
    // A record is only kept when its inputs are older than the run.
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    const ran = selected();
    const outcomes = await runTests(options, ran, new Hasher(root));
    return { ran, failed: outcomes.filter((outcome) => !outcome.passed).map((outcome) => outcome.file) };
  };
  return { root, options, write, selected, run };
}

test("an import, a file read, a folder listing and an existence check each bring back only their own test", async (t) => {
  const repo = makeRepo(t, {
    "src/deep.ts": "export const deep: number = 1;",
    "src/mid.ts": 'export { deep } from "./deep.ts";',
    "data/list.json": "[1]",
    "folder/one.txt": "x",
    "tests/import.test.ts": `${HEAD} import { deep } from "../src/mid.ts"; test("i", () => { assert.ok(deep); });`,
    "tests/read.test.js": `${HEAD} import { readFileSync } from "node:fs"; test("r", () => { assert.ok(readFileSync("data/list.json", "utf8")); });`,
    "tests/promise.test.js": `${HEAD} import { readFile } from "node:fs/promises"; test("p", async () => { assert.ok(await readFile(new URL("../data/list.json", import.meta.url), "utf8")); });`,
    "tests/list.test.js": `${HEAD} import { readdirSync } from "node:fs"; test("l", () => { assert.ok(readdirSync("folder").length > 0); });`,
    "tests/exists.test.js": `${HEAD} import { existsSync } from "node:fs"; test("e", () => { assert.equal(existsSync("gone.txt"), false); });`,
    "tests/alone.test.js": `${HEAD} test("a", () => { assert.ok(true); });`,
  });
  assert.equal((await repo.run()).ran.length, 6);
  assert.deepEqual(repo.selected(), []);

  repo.write("src/deep.ts", "export const deep: number = 2;");
  assert.deepEqual(repo.selected(), ["tests/import.test.ts"]);
  await repo.run();
  repo.write("data/list.json", "[2]");
  assert.deepEqual(repo.selected(), ["tests/promise.test.js", "tests/read.test.js"]);
  await repo.run();
  repo.write("folder/two.txt", "x");
  assert.deepEqual(repo.selected(), ["tests/list.test.js"]);
  await repo.run();
  repo.write("folder/two.txt", "a listing doesn't depend on content");
  assert.deepEqual(repo.selected(), []);
  repo.write("gone.txt", "back");
  assert.deepEqual(await repo.run(), { ran: ["tests/exists.test.js"], failed: ["tests/exists.test.js"] });
  assert.deepEqual(repo.selected(), ["tests/exists.test.js"], "a failed test keeps running until it passes");
});

test("a new test, an edited test and a nested package.json always run what they touch", async (t) => {
  const plain = `${HEAD} test("a", () => { assert.ok(true); });`;
  const repo = makeRepo(t, { "tests/a.test.js": plain, "tests/b.test.js": plain });
  await repo.run();
  repo.write("tests/c.test.js", plain);
  repo.write("tests/a.test.js", `${plain}\n`);
  assert.deepEqual(repo.selected(), ["tests/a.test.js", "tests/c.test.js"]);
  await repo.run();
  repo.write("tests/package.json", '{"type":"commonjs"}');
  assert.equal(repo.selected().length, 3);
});

test("what a Node child process reads counts; any other program makes the test always run", async (t) => {
  const repo = makeRepo(t, {
    "data.txt": "1",
    "child.js": 'import { readFileSync } from "node:fs"; readFileSync("data.txt");',
    "tests/child.test.js": `${HEAD} import { execFileSync } from "node:child_process"; test("c", () => { execFileSync(process.execPath, ["child.js"]); });`,
    "tests/bare.test.js": `${HEAD} import { execFileSync } from "node:child_process"; test("b", () => { execFileSync(process.execPath, ["child.js"], { env: {} }); });`,
    "tests/shell.test.js": `${HEAD} import { execFileSync } from "node:child_process"; test("s", () => { execFileSync("sh", ["-c", "cat data.txt"]); });`,
  });
  await repo.run();
  assert.deepEqual(repo.selected(), ["tests/bare.test.js", "tests/shell.test.js"]);
  repo.write("data.txt", "2");
  assert.deepEqual(repo.selected(), ["tests/bare.test.js", "tests/child.test.js", "tests/shell.test.js"]);
});

test("a changed environment variable the code asks for, and a day going by, bring a test back", async (t) => {
  const name = "AFFECTED_TESTS_PROBE";
  t.after(() => { Reflect.deleteProperty(process.env, name); });
  const repo = makeRepo(t, {
    "tests/env.test.js": `${HEAD} test("e", () => { assert.notEqual(process.env.${name}, "bad"); });`,
    "tests/other.test.js": `${HEAD} test("o", () => { assert.ok(true); });`,
  });
  await repo.run();
  process.env[name] = "bad";
  assert.deepEqual(await repo.run(), { ran: ["tests/env.test.js"], failed: ["tests/env.test.js"] });
  assert.equal(repo.selected(Date.now() + 25 * 60 * 60 * 1000).length, 2);
});

test("a file edited while its test runs is not taken for the version that passed", async (t) => {
  const repo = makeRepo(t, {
    "value.txt": "good",
    "tests/slow.test.js": `${HEAD} import { readFileSync } from "node:fs"; test("s", async () => { assert.equal(readFileSync("value.txt", "utf8"), "good"); await new Promise((r) => setTimeout(r, 400)); });`,
  });
  const running = repo.run();
  await new Promise((resolve) => { setTimeout(resolve, 300); });
  repo.write("value.txt", "bad");
  assert.deepEqual((await running).failed, []);
  assert.deepEqual(repo.selected(), ["tests/slow.test.js"]);
});

test("records copied to another folder still hold: paths in them are relative", async (t) => {
  const plain = `${HEAD} test("a", () => { assert.ok(true); });`;
  const first = makeRepo(t, { "tests/a.test.js": plain });
  const second = makeRepo(t, { "tests/a.test.js": plain });
  await first.run();
  cpSync(first.options.cache, second.options.cache, { recursive: true });
  assert.deepEqual(second.selected(), []);
});
