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

// scripts/affected-tests.js decides which tests may be skipped, so every way
// a test can depend on the repo has to bring it back. Each case runs a small
// made-up repo in a temp folder.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { choose, findTests, Hasher, plan, runJobs, runsOf, runTests } from "../scripts/affected-tests.js";
import { shareOf, stepsBeforeTests, verdict } from "../scripts/check-proof.js";
import { canFollow } from "../scripts/program-trace.js";
import { wordsOf } from "../scripts/sql-words.js";

const HEAD = 'import test from "node:test"; import assert from "node:assert/strict";';

function makeRepo(t, files) {
  const root = mkdtempSync(join(tmpdir(), "affected-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const options = { root, cache: join(root, "node_modules", ".cache", "t") };
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  for (const [path, text] of Object.entries({ "package.json": '{"type":"module"}', ...files })) write(path, text);
  const selected = (now) =>
    choose(options, findTests(root), new Hasher(options), now).filter((choice) => choice.run).map((choice) => choice.file);
  const run = async () => {
    // A record is only kept when its inputs are older than the run.
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    const ran = selected();
    const outcomes = await runTests(options, ran, new Hasher(options));
    return { ran, failed: outcomes.filter((outcome) => !outcome.passed).map((outcome) => outcome.file) };
  };
  return { root, options, write, selected, run };
}

test("an import, a file read, a folder listing and an existence check each bring back only their own test", async (t) => {
  const repo = makeRepo(t, {
    "src/deep.js": "export const deep = 1;",
    "src/mid.js": 'export { deep } from "./deep.js";',
    "data/list.json": "[1]",
    "folder/one.txt": "x",
    "tests/import.test.js": `${HEAD} import { deep } from "../src/mid.js"; test("i", () => { assert.ok(deep); });`,
    "tests/read.test.js": `${HEAD} import { readFileSync } from "node:fs"; test("r", () => { assert.ok(readFileSync("data/list.json", "utf8")); });`,
    "tests/promise.test.js": `${HEAD} import { readFile } from "node:fs/promises"; test("p", async () => { assert.ok(await readFile(new URL("../data/list.json", import.meta.url), "utf8")); });`,
    "tests/list.test.js": `${HEAD} import { readdirSync } from "node:fs"; test("l", () => { assert.ok(readdirSync("folder").length > 0); });`,
    "tests/exists.test.js": `${HEAD} import { existsSync } from "node:fs"; test("e", () => { assert.equal(existsSync("gone.txt"), false); assert.equal(existsSync("a".repeat(5000)), false); });`,
    "tests/alone.test.js": `${HEAD} test("a", () => { assert.ok(true); });`,
  });
  assert.equal((await repo.run()).ran.length, 6);
  assert.deepEqual(repo.selected(), []);

  repo.write("src/deep.js", "export const deep = 2;");
  assert.deepEqual(repo.selected(), ["tests/import.test.js"]);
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

test("a package update brings back only the tests that use the package", async (t) => {
  const lock = (one, two, extra = "") => `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      one:
        specifier: '*'
        version: ${one}
      two:
        specifier: '*'
        version: ${two}
${extra}
packages:

  one@${one}:
    resolution: {integrity: a}

  two@${two}:
    resolution: {integrity: b}

snapshots:

  one@${one}: {}

  two@${two}: {}
`;
  const INSTALLED = "node_modules/.pnpm/lock.yaml";
  const repo = makeRepo(t, {
    [INSTALLED]: lock("1.0.0", "1.0.0"),
    "node_modules/one/package.json": '{"name":"one","type":"module","exports":"./index.js"}',
    "node_modules/one/index.js": "export const one = 1;",
    "node_modules/two/package.json": '{"name":"two"}',
    "node_modules/two/index.js": "exports.two = 2;",
    "src/one.js": 'export { one } from "one";',
    "tests/none.test.js": `${HEAD} test("n", () => { assert.ok(true); });`,
    "tests/one.test.js": `${HEAD} import { one } from "../src/one.js"; test("1", () => { assert.equal(one, 1); });`,
    "tests/two.test.js": `${HEAD} import { createRequire } from "node:module"; test("2", () => { assert.equal(createRequire(import.meta.url)("two").two, 2); });`,
    "tests/missing.test.js": `${HEAD} test("m", async () => { await assert.rejects(import("three")); });`,
    "tests/read.test.js": `${HEAD} import { readFileSync } from "node:fs"; test("r", () => { assert.ok(readFileSync("node_modules/two/package.json", "utf8")); });`,
    "tests/list.test.js": `${HEAD} import { readdirSync } from "node:fs"; test("l", () => { assert.ok(readdirSync("node_modules").length); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  repo.write(INSTALLED, lock("1.0.1", "1.0.0"));
  assert.deepEqual(repo.selected(), ["tests/list.test.js", "tests/one.test.js"]);
  repo.write(INSTALLED, lock("1.0.0", "1.0.1"));
  assert.deepEqual(repo.selected(), ["tests/list.test.js", "tests/read.test.js", "tests/two.test.js"]);
  repo.write(INSTALLED, lock("1.0.0", "1.0.0", "      three:\n        specifier: '*'\n        version: 1.0.0\n"));
  assert.equal(repo.selected().length, 6, "another package to choose from");
  repo.write(INSTALLED, lock("1.0.0", "1.0.0").replace("9.0", "10.0"));
  assert.equal(repo.selected().length, 6, "a layout nobody knows yet");
});

test("a test that mostly waits gets a lane of its own, and every test still runs once", async (t) => {
  const plain = `${HEAD} test("a", () => { assert.ok(true); });`;
  const files = ["tests/a.test.js", "tests/b.test.js", "tests/c.test.js", "tests/d.test.js"];
  const repo = makeRepo(t, Object.fromEntries(files.map((file) => [file, plain])));
  await repo.run();
  const path = join(repo.options.cache, "records", "tests+c.test.js.json");
  const record = JSON.parse(readFileSync(path, "utf8"));
  assert.ok(record.busyMs > 0);
  writeFileSync(path, JSON.stringify({ ...record, ms: 60_000, busyMs: 1 }));
  for (const jobs of [1, 2]) {
    const outcomes = await runTests(repo.options, files, new Hasher(repo.options), undefined, jobs);
    assert.deepEqual(outcomes.map(({ file, passed }) => `${file} ${passed}`).sort(), files.map((file) => `${file} true`), `${jobs} jobs`);
  }
});

test("what a Node child process reads counts; without strace any other program makes the test always run", async (t) => {
  process.env.FORUM_FOLLOW_PROGRAMS = "off";
  t.after(() => { Reflect.deleteProperty(process.env, "FORUM_FOLLOW_PROGRAMS"); });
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

// Each test starts something the recorder can't look into. Where strace doesn't
// work they all run every time, which is safe too.
const PROGRAMS = {
  bare: 'execFileSync(process.execPath, ["child.js"], { env: {} });',
  shell: 'execFileSync("sh", ["-c", "cat data.txt"]);',
  looks: 'execFileSync("sh", ["-c", "test ! -e missing.txt"]);',
  lists: 'execFileSync("ls", ["folder"]);',
  link: 'const dir = mkdtempSync(join(tmpdir(), "link-")); symlinkSync(process.cwd(), join(dir, "repo")); execFileSync("sh", ["-c", "test ! -e repo/missing.txt"], { cwd: dir }); rmSync(dir, { recursive: true });',
  worker: 'return new Promise((done) => { new Worker("./child.js").on("exit", done); });',
  idle: 'execFileSync("true");',
  writes: 'execFileSync("sh", ["-c", "echo 1 > written.txt"]);',
};

test("with strace, what any program looks at counts", async (t) => {
  const imports = 'import { execFileSync } from "node:child_process"; import { mkdtempSync, rmSync, symlinkSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { Worker } from "node:worker_threads";';
  const files = Object.entries(PROGRAMS).map(([name, code]) => [`tests/${name}.test.js`, `${HEAD} ${imports} test("p", () => { ${code} });`]);
  const repo = makeRepo(t, {
    "data.txt": "1", "folder/a.txt": "1", "unused.txt": "1",
    "written.txt": "0", // there from the start: a new file would change the folder while the others run
    "child.js": 'import { readFileSync } from "node:fs"; readFileSync("data.txt");',
    ...Object.fromEntries(files),
  });
  const everyone = Object.keys(PROGRAMS).map((name) => `tests/${name}.test.js`).sort();
  await repo.run(); // the first run guesses which tests need it
  const back = (...names) => (canFollow() ? [...names, "writes"].map((name) => `tests/${name}.test.js`).sort() : everyone);
  assert.deepEqual(repo.selected(), back());
  await repo.run();
  assert.deepEqual(repo.selected(), back());
  // A full run doesn't follow the ones that are known already, and still knows them after.
  assert.ok((await runTests(repo.options, everyone, new Hasher(repo.options))).every(({ passed }) => passed));
  assert.deepEqual(repo.selected(), back());
  repo.write("unused.txt", "2");
  assert.deepEqual(repo.selected(), back());
  repo.write("data.txt", "2");
  assert.deepEqual(repo.selected(), back("bare", "shell", "worker"));
  await repo.run();
  repo.write("missing.txt", "here");
  assert.deepEqual(repo.selected(), back("link", "looks"));
  repo.write("folder/b.txt", "1");
  assert.deepEqual(repo.selected(), back("link", "lists", "looks"));
});

test("a test that only looks like it starts programs is followed once, and one that hides it is found out", async (t) => {
  const repo = makeRepo(t, {
    "data.txt": "1",
    "helper.js": 'import { execFileSync } from "node:child_process"; export const start = () => execFileSync("cat", ["data.txt"]);',
    "hidden.js": 'const { execFileSync } = await import(["node:child", "process"].join("_")); export const start = () => execFileSync("cat", ["data.txt"]);',
    "tests/looks.test.js": `${HEAD} import "../helper.js"; test("l", () => { assert.ok(true); });`,
    "tests/hides.test.js": `${HEAD} import { start } from "../hidden.js"; test("h", () => { assert.ok(start()); });`,
  });
  const note = (name) => readFileSync(join(repo.options.cache, "records", `tests+${name}.test.js.json.programs`), "utf8").split("\n")[0];
  await repo.run();
  assert.equal(note("hides"), "follow");
  if (canFollow()) assert.equal(note("looks"), "none");
  assert.deepEqual(repo.selected(), ["tests/hides.test.js"]);
  await repo.run();
  assert.deepEqual(repo.selected(), canFollow() ? [] : ["tests/hides.test.js"]);
  repo.write("data.txt", "2");
  assert.deepEqual(repo.selected(), ["tests/hides.test.js"]);
});

test("the self-hosted run waits for the normal one until it's known to differ, and is left out where it doesn't", async (t) => {
  // Put together, or the picker takes this very file for one that differs there.
  const setting = ["FORUM_TEST", "RUNTIME"].join("_");
  const outer = process.env[setting];
  Reflect.deleteProperty(process.env, setting);
  t.after(() => { if (outer !== undefined) process.env[setting] = outer; });
  const repo = makeRepo(t, {
    "package.json": '{"type":"module","scripts":{"test:server":"node --test"}}',
    "data.txt": "1",
    "tests/both.test.js": `${HEAD} import { readFileSync } from "node:fs"; test("b", () => { assert.ok(readFileSync("data.txt", "utf8") !== "bad" || process.env.${setting} !== "server"); });`,
    "tests/same.test.js": `${HEAD} import { readFileSync } from "node:fs"; test("s", () => { assert.ok(readFileSync("data.txt", "utf8")); });`,
    "tests/taken.test.js": `${HEAD} const { ${setting}: runtime } = process.env; test("t", () => { assert.notEqual(runtime, "other"); });`,
  });
  const round = async () => {
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    const runs = runsOf(repo.options);
    const planned = plan(runs, findTests(repo.root));
    const outcomes = await runJobs(runs, planned);
    const labels = (list) => list.map(({ file, label = file }) => label.replace(/^tests\/|\.test\.js/g, "")).sort();
    return { atOnce: labels(planned.now), ran: labels(outcomes), failed: labels(outcomes.filter(({ passed }) => !passed)) };
  };
  assert.deepEqual(await round(), { atOnce: ["both", "same", "taken"], ran: ["both", "both (server)", "same", "taken", "taken (server)"], failed: [] });
  assert.deepEqual(await round(), { atOnce: [], ran: [], failed: [] });
  repo.write("data.txt", "2");
  assert.deepEqual(await round(), { atOnce: ["both", "both", "same"], ran: ["both", "both (server)", "same"], failed: [] });
  repo.write("data.txt", "bad");
  assert.deepEqual((await round()).failed, ["both (server)"]);
  assert.deepEqual(await round(), { atOnce: ["both"], ran: ["both (server)"], failed: ["both (server)"] });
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

test("code that takes the whole environment, or picks from it by a name made up on the way, counts with all of it", async (t) => {
  const name = "AFFECTED_TESTS_ODD_PROBE";
  t.after(() => { Reflect.deleteProperty(process.env, name); });
  const ways = {
    copied: "const all = { ...process.env };",
    computed: 'const key = "A"; const all = process.env[key];',
    imported: 'import { env } from "node:process"; const all = env.A;',
    taken: "const { env } = process; const all = env.A;",
    quoted: 'const all = process["env"].A;',
  };
  const named = "tests/named.test.js";
  const repo = makeRepo(t, {
    [named]: `${HEAD} test("n", () => { assert.equal(process.env.A_NAME_NOBODY_USES, undefined); });`,
    ...Object.fromEntries(Object.entries(ways).map(([way, code]) => [`tests/${way}.test.js`, `${HEAD} ${code} test("w", () => { assert.ok(all !== null); });`])),
  });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  process.env[name] = "1";
  assert.deepEqual(repo.selected(), Object.keys(ways).map((way) => `tests/${way}.test.js`).sort());
});

// Code for a test that does `look`, then waits until this process has changed
// something. They wait for each other through files next to the repo, so a slow
// machine can't put the change before the look.
const waits = (id, look) => `${HEAD} import { existsSync, readFileSync, writeFileSync } from "node:fs"; const until = async (path) => { while (!existsSync(path)) await new Promise((r) => setTimeout(r, 5)); }; test("w", { timeout: 20_000 }, async () => { ${look} writeFileSync(process.cwd() + "-looked-${id}", ""); await until(process.cwd() + "-changed"); });`;

async function runWhile(t, repo, ids, change) {
  const [looked, changed] = [ids.map((id) => `${repo.root}-looked-${id}`), `${repo.root}-changed`];
  t.after(() => { for (const file of [...looked, changed]) rmSync(file, { force: true }); });
  const running = repo.run();
  for (const end = Date.now() + 20_000; !looked.every((file) => existsSync(file)) && Date.now() < end;) await new Promise((resolve) => { setTimeout(resolve, 5); });
  change();
  writeFileSync(changed, "");
  return running;
}

test("a file edited while its test runs is not taken for the version that passed", async (t) => {
  const repo = makeRepo(t, { "value.txt": "good", "tests/slow.test.js": waits("slow", 'assert.equal(readFileSync("value.txt", "utf8"), "good");') });
  assert.deepEqual((await runWhile(t, repo, ["slow"], () => repo.write("value.txt", "bad"))).failed, []);
  assert.deepEqual(repo.selected(), ["tests/slow.test.js"]);
});

test("a file that turns up or goes away while a test runs that looked for it brings the test back; an edit to it doesn't", async (t) => {
  const looks = { gone: "gone/old.txt", late: "late/new.txt", still: "still/there.txt" };
  const repo = makeRepo(t, {
    "gone/old.txt": "x", "late/other.txt": "x", "still/there.txt": "x",
    ...Object.fromEntries(Object.entries(looks).map(([id, path]) => [`tests/${id}.test.js`, waits(id, `existsSync("${path}");`)])),
  });
  const { failed } = await runWhile(t, repo, Object.keys(looks), () => {
    rmSync(join(repo.root, "gone/old.txt"));
    repo.write("late/new.txt", "x");
    repo.write("still/there.txt", "y");
  });
  assert.deepEqual(failed, []);
  assert.deepEqual(repo.selected(), ["tests/gone.test.js", "tests/late.test.js"]);
});

test("records copied to another folder still hold: paths in them are relative", async (t) => {
  const plain = `${HEAD} test("a", () => { assert.ok(true); });`;
  const first = makeRepo(t, { "tests/a.test.js": plain });
  const second = makeRepo(t, { "tests/a.test.js": plain });
  await first.run();
  cpSync(first.options.cache, second.options.cache, { recursive: true });
  assert.deepEqual(second.selected(), []);
});

// A module with a function each test does or doesn't run, and what one edit to
// it brings back. "used" runs shout(); "idle" only imports the module.
const LIB = [
  'import { mark } from "./mark.js";',
  "const LOUD = 2;",
  "const QUIET = 1;",
  "export const LIMITS = { max: 10 };",
  "export function shout(text) { return String(text).toUpperCase() + mark(LOUD); }",
  "export function whisper(text) { return text.toLowerCase() + mark(QUIET); }",
  "", // a function that ends where the file does can't be told from the file
].join("\n");
const USED = "tests/used.test.js";
const IDLE = "tests/idle.test.js";
const EDITS = [
  { name: "nothing but comments and layout", edit: (lib) => `// new\n${lib.replace("(text)", "( text )")}`, back: [] },
  { name: "a function neither test runs", edit: (lib) => lib.replace("toLowerCase()", "trim()"), back: [] },
  { name: "a function one test runs", edit: (lib) => lib.replace("toUpperCase()", "trim()"), back: [USED] },
  { name: "a constant that function mentions", edit: (lib) => lib.replace("LOUD = 2", "LOUD = 3"), back: [USED] },
  { name: "a constant only the other function mentions", edit: (lib) => lib.replace("QUIET = 1", "QUIET = 0"), back: [] },
  { name: "exported data, which only code that never ran in the other test reads", edit: (lib) => lib.replace("max: 10", "max: 11"), back: [IDLE] },
  { name: "a new private helper", edit: (lib) => lib.replace("export function whisper", "const extra = () => 1;\nexport function whisper"), back: [] },
  { name: "a new helper named like a global that function uses", edit: (lib) => `${lib}\nfunction String() { return ""; }`, back: [USED] },
  { name: "a new export", edit: (lib) => `${lib}\nexport const MORE = 1;`, back: ["tests/whole.test.js"] },
  { name: "a removed export", edit: (lib) => lib.replace("export const LIMITS", "const LIMITS"), back: [IDLE, USED] },
  { name: "code that runs on load", edit: (lib) => `${lib}\nglobalThis.name = "x";`, back: [IDLE, USED] },
  { name: "a list wrapped over lines, with a last comma", edit: (lib) => lib.replaceAll("(text)", "(\n  text,\n)"), back: [] },
  { name: "constants worked out from plain text", edit: (lib) => `${lib}\nconst A = "a";\nconst B = \`${"$"}{A}b\`.length + A.length;\nconst C = Object.freeze({ list: Object.freeze([B]), all: [A, "x"].join(" ") });`, back: [] },
  { name: "a constant frozen from outside", edit: (lib) => `${lib}\nconst frozen = Object.freeze(LIMITS);`, back: [IDLE, USED] },
  { name: "a constant from something named like a built-in", edit: (lib) => `${lib}\nconst Set = shout;\nconst made = new Set([1]);`, back: [IDLE, USED] },
  { name: "a line break that ends a statement", edit: (lib) => lib.replace("return String(text)", "return\n String(text)"), back: [USED] },
  { name: "a constant that has to be worked out", edit: (lib) => `${lib}\nconst now = Date.now();`, back: [IDLE, USED] },
  { name: "an import of a module they already load", edit: (lib) => `import { side } from "./side.js";\n${lib}`, back: [] },
  { name: "an import of a name that isn't there", edit: (lib) => `import { gone } from "./side.js";\n${lib}`, back: [IDLE, USED] },
  { name: "an import of a module they don't load", edit: (lib) => `import { fresh } from "./fresh.js";\n${lib}`, back: [IDLE, USED] },
  { name: "an import that closes a circle", edit: (lib) => `import { round } from "./round.js";\n${lib}`, back: [IDLE, USED] },
  { name: "a syntax error in a function nobody runs", edit: (lib) => lib.replace("text.toLowerCase()", "text."), back: [IDLE, USED] },
];

test("an edit to a shared module brings back only the tests whose code it can change", async (t) => {
  const repo = makeRepo(t, {
    "src/lib.js": LIB,
    "src/mark.js": 'export function mark(count) { return "!".repeat(count); }',
    "src/side.js": "export const side = 1;",
    "src/fresh.js": "export const fresh = 1; globalThis.fresh = true;",
    "src/round.js": 'import { LIMITS } from "./lib.js"; export const round = () => LIMITS.max;',
    [USED]: `${HEAD} import { shout } from "../src/lib.js"; import "../src/side.js"; import "../src/round.js"; test("u", () => { assert.equal(shout("a"), "A!!"); });`,
    [IDLE]: `${HEAD} import { LIMITS } from "../src/lib.js"; import "../src/side.js"; import "../src/round.js"; test("i", () => { assert.equal(LIMITS.max, 10); });`,
    "tests/whole.test.js": `${HEAD} test("w", async () => { assert.equal("MORE" in await import("../src/lib.js"), false); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  for (const { name, edit, back } of EDITS) {
    repo.write("src/lib.js", edit(LIB));
    const picked = repo.selected();
    assert.deepEqual(picked.filter((file) => file !== "tests/whole.test.js" || name === "a new export"), back, name);
  }
  repo.write("src/lib.js", LIB);
  assert.deepEqual(repo.selected(), []);
});

// Four ways to load a module, and which of its exports each one can see.
const DATA = "export const ONE = 1;\nexport const TWO = 2;\nexport function three() { return 3; }\n";
const NAMED = "tests/named.test.js";
const LAZY = "tests/lazy.test.js";
const SPACE = "tests/space.test.js";
const PASSED_ON = "tests/passed-on.test.js";
const TYPED = "tests/typed.test.js";

test("a new or dropped import counts only when loading that file does something", async (t) => {
  const page = (imports, body = "1") => `${imports}\nexport const used = () => 1;\nexport const spare = () => ${body};\n`;
  const repo = makeRepo(t, {
    "src/page.js": page("// none"),
    "src/calm.js": 'import { deep } from "./calm-deep.js"; export const calm = () => deep(); export const LIST = ["a"];',
    "src/calm-deep.js": "export function deep() { return 1; }",
    "src/loud.js": "export const loud = () => 1; globalThis.seen = true;",
    "src/built.js": "export const built = () => 1; export const MADE = new Set([built()]);",
    "src/leads.js": 'import { loud } from "./loud.js"; export const leads = () => loud();',
    "src/borrows.js": 'import { MADE } from "./built.js"; export const TEXT = "a" + MADE;',
    "tests/used.test.js": `${HEAD} import { used } from "../src/page.js"; test("u", () => { assert.equal(used(), 1); });`,
    "tests/spare.test.js": `${HEAD} import { spare } from "../src/page.js"; test("s", () => { assert.equal(spare(), 1); });`,
  });
  await repo.run();
  repo.write("src/page.js", page('import { calm } from "./calm.js";', "calm()"));
  assert.deepEqual(repo.selected(), ["tests/spare.test.js"]);
  for (const name of ["loud", "built", "leads", "borrows"]) {
    repo.write("src/page.js", page(`import * as it from "./${name}.js";`));
    assert.deepEqual(repo.selected(), ["tests/spare.test.js", "tests/used.test.js"], name);
  }

  // The other way round, and a name that comes from another file now.
  repo.write("src/page.js", page('import { calm } from "./calm.js"; import { leads } from "./leads.js";', "calm() && leads()"));
  await repo.run();
  repo.write("src/page.js", page('import { leads } from "./leads.js";', "leads()"));
  assert.deepEqual(repo.selected(), ["tests/spare.test.js"]);
  repo.write("src/page.js", page('import { calm } from "./calm.js";', "calm()"));
  assert.deepEqual(repo.selected(), ["tests/spare.test.js", "tests/used.test.js"], "leads.js brought loud.js in");
  repo.write("src/calm-too.js", "export const calm = () => 1;");
  repo.write("src/page.js", page('import { calm } from "./calm-too.js"; import { leads } from "./leads.js";', "calm() && leads()"));
  assert.deepEqual(repo.selected(), ["tests/spare.test.js"]);
});

test("exported data brings back the tests that can read it", async (t) => {
  const repo = makeRepo(t, {
    "src/data.js": DATA,
    [NAMED]: `${HEAD} import { ONE } from "../src/data.js"; test("n", () => { assert.equal(ONE, 1); });`,
    [LAZY]: `${HEAD} test("l", async () => { const { ONE } = await import("../src/data.js"); assert.equal(ONE + (await import("../src/data.js")).three(), 4); });`,
    [SPACE]: `${HEAD} import * as data from "../src/data.js"; test("s", async () => { const again = await import("../src/data.js"); assert.equal(data.ONE + again.three(), 4); });`,
    [PASSED_ON]: `${HEAD} import * as data from "../src/data.js"; test("p", () => { assert.equal(Object.values(data).length, 3); });`,
    [TYPED]: `${HEAD} import { execFileSync } from "node:child_process"; import { ONE } from "../src/data.js"; test("t", () => { assert.ok(execFileSync(process.execPath, ["--input-type=module", "-e", 'import { TWO } from "./src/data.js"; console.log(TWO)'])); assert.ok(ONE); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  repo.write("src/data.js", DATA.replace("ONE = 1", "ONE = 10"));
  assert.deepEqual(repo.selected(), [LAZY, NAMED, PASSED_ON, SPACE, TYPED].sort());
  repo.write("src/data.js", DATA.replace("TWO = 2", "TWO = 20"));
  assert.deepEqual(repo.selected(), [PASSED_ON, TYPED]);
  repo.write("src/data.js", `${DATA}export const FOUR = 4;\n`);
  assert.deepEqual(repo.selected(), [PASSED_ON, TYPED]);
  // One that goes can only be missed by who asked for it.
  repo.write("src/data.js", DATA.replace("export const TWO = 2;\n", ""));
  assert.deepEqual(repo.selected(), [PASSED_ON, TYPED]);
  repo.write("src/data.js", DATA.replace("export const ONE = 1;\n", ""));
  assert.deepEqual(repo.selected(), [LAZY, NAMED, PASSED_ON, SPACE, TYPED].sort());
});

test("exported data counts when the code that mentions it ran", async (t) => {
  const user = `import { LIMIT as MOST, START } from "./data.js"; export { NAME } from "./data.js"; const first = START;
    export function most(on) { if (on) { return MOST; } return first; }
    export function other() { return 0; }`;
  const uses = (code) => `${HEAD} import { most, other } from "../src/user.js"; test("u", () => { assert.ok(${code} >= 0); });`;
  const [ran, notThere, never] = ["tests/a-ran.test.js", "tests/b-not-there.test.js", "tests/c-never.test.js"];
  const data = 'export const LIMIT = 50;\nexport const START = 1;\nexport const NAME = "x";\n';
  const repo = makeRepo(t, { "src/data.js": data, "src/user.js": user, [ran]: uses("most(true)"), [notThere]: uses("most(false)"), [never]: uses("other()") });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  repo.write("src/data.js", data.replace("50", "60"));
  assert.deepEqual(repo.selected(), [ran]);
  repo.write("src/data.js", data.replace("START = 1", "START = 2"));
  assert.deepEqual(repo.selected(), [ran, notThere, never], "read while the module loads");
  repo.write("src/data.js", data.replace('"x"', '"y"'));
  assert.deepEqual(repo.selected(), [ran, notThere, never], "handed on to who knows whom");
  repo.write("src/data.js", data.replace("export const LIMIT = 50;\n", ""));
  assert.deepEqual(repo.selected(), [ran, notThere, never], "its import no longer works");
});

test("text joined by a small helper counts only for who reads it, and only while the helper is that simple", async (t) => {
  const sql = 'const MOST = 5;\nexport const NAME = "users";\nexport const isBanned = (column) => "banned = " + column + " LIMIT " + MOST;\nexport function trim(who) { return `DELETE ${who}`; }\nexport const loud = (text) => text.toUpperCase();\n';
  const user = (...lines) => `import { isBanned, loud, NAME, trim } from "./sql.js";\n${lines.join("\n")}\nexport function list() { return LIST; }\nexport function other() { return [isBanned("x"), loud("x"), NAME, trim("x")].join(" "); }\n`;
  const uses = (code) => `${HEAD} import { list, other } from "../src/user.js"; test("u", () => { assert.ok(${code}); });`;
  const [lists, others] = ["tests/lists.test.js", "tests/others.test.js"];
  const LIST = 'const LIST = "SELECT 1 FROM " + NAME + " WHERE " + isBanned("u.id");';
  const repo = makeRepo(t, { "src/sql.js": sql, "src/user.js": user(LIST), [lists]: uses("list()"), [others]: uses("other()") });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  repo.write("src/user.js", user(LIST.replace("SELECT 1", "SELECT 2")));
  assert.deepEqual(repo.selected(), [lists]);
  repo.write("src/user.js", user(LIST, 'const EXTRA = trim(NAME);'));
  assert.deepEqual(repo.selected(), [], "a new constant nobody reads");
  // Anything these could do on load reaches everyone.
  for (const line of ['const EXTRA = loud("x");', "const EXTRA = isBanned(other);", "const EXTRA = isBanned(...[]);", "const EXTRA = NAME();", "const EXTRA = trim;", "let EXTRA = trim(NAME);", "const EXTRA = later(NAME); const later = (a) => a;",
    "const EXTRA = isBanned();", "const EXTRA = trim();", "const joined = (a, b) => a + b; const EXTRA = joined(NAME);", "const BARE = { __proto__: null }; const EXTRA = BARE + 1;", "const EXTRA = [] + 1;", "const EXTRA = -1 + (() => 1);"]) {
    repo.write("src/user.js", user(LIST, line));
    assert.deepEqual(repo.selected(), [lists, others], line);
  }
  repo.write("src/user.js", user(LIST, "const SIZE = 60 * 60 * MOST_EVER; const EXTRA = SIZE + 1;").replace("const LIST", "const MOST_EVER = 5;\nconst LIST"));
  assert.deepEqual(repo.selected(), [], "sums with numbers can't go wrong");
  repo.write("src/user.js", user(LIST));
  repo.write("src/sql.js", sql.replace("banned = ", "blocked = "));
  assert.deepEqual(repo.selected(), [lists, others], "the helper ran for both");
  // In a circle of imports, the helper may not be there yet.
  repo.write("src/sql.js", `import "./user.js";\n${sql}`);
  repo.write("src/user.js", user(LIST, "const EXTRA = trim(NAME);"));
  assert.deepEqual(repo.selected(), [lists, others]);
});

test("what ran is believed only when it is known: a killed process or a read of source text counts whole files", async (t) => {
  const lib = "export function used() { return 1; }\nexport function unused() { return 2; }\n";
  const repo = makeRepo(t, {
    "src/lib.js": lib,
    "child.js": 'import { used } from "./src/lib.js"; used(); process.kill(process.pid, "SIGKILL");',
    "late.js": 'import { unused } from "./src/lib.js"; process.on("exit", () => { unused(); });',
    "tests/killed.test.js": `${HEAD} import { spawnSync } from "node:child_process"; test("k", () => { assert.equal(spawnSync(process.execPath, ["child.js"]).signal, "SIGKILL"); });`,
    "tests/late.test.js": `${HEAD} import { spawnSync } from "node:child_process"; test("l", () => { assert.equal(spawnSync(process.execPath, ["late.js"]).status, 0); });`,
    "tests/plain.test.js": `${HEAD} import { used } from "../src/lib.js"; test("p", () => { assert.equal(used(), 1); });`,
    "tests/text.test.js": `${HEAD} import { unused } from "../src/lib.js"; test("t", () => { assert.match(unused.toString(), /return 2/); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  repo.write("src/lib.js", lib.replace("return 2", "return 3"));
  assert.deepEqual(repo.selected(), ["tests/killed.test.js", "tests/late.test.js", "tests/text.test.js"]);
});

// Like the forum's own handlers: every request passes through, few get far.
const HANDLER = `
export function handle(path, late) {
  const limit = Number("3");
  if (path !== "/mine") return null;
  if (late) {
    return "late".slice(0, limit);
  }
  try {
    path.at(0);
  } catch {
    return "broken";
  }
  switch (path) {
    case "/other": return "never";
    default: break;
  }
  const answer = "answer";
  return answer.slice(0, limit);
}
`;
const PASSES = "tests/passes.test.js";
const STAYS = "tests/stays.test.js";
const BRANCH_EDITS = [
  { name: "the part after the check", from: '"answer"', to: '"changed"', back: [STAYS] },
  { name: "a new line in that part", from: "  const answer", to: "  const more = 1;\n  const answer", back: [STAYS] },
  { name: "a branch nobody takes", from: '"late".slice', to: '"later".slice', back: [] },
  { name: "a catch nobody needed", from: '"broken"', to: '"fixed"', back: [] },
  { name: "a case nobody reaches", from: '"never"', to: '"ever"', back: [] },
  { name: "the check itself", from: '"/mine"', to: '"/ours"', back: [PASSES, STAYS] },
  { name: "code before the check", from: 'Number("3")', to: 'Number("4")', back: [PASSES, STAYS] },
  { name: "a name in that part that code before it also uses", from: "  const answer", to: "  const Number = 1;\n  const answer", back: [PASSES, STAYS] },
  { name: "a var that reaches out of its branch", from: '    return "late"', to: '    var Number = 1;\n    return "late"', back: [PASSES, STAYS] },
];

test("an edit in a branch brings back only the tests that got into it", async (t) => {
  const repo = makeRepo(t, {
    "src/handler.js": HANDLER,
    [PASSES]: `${HEAD} import { handle } from "../src/handler.js"; test("p", () => { assert.equal(handle("/else", false), null); });`,
    [STAYS]: `${HEAD} import { handle } from "../src/handler.js"; test("s", () => { assert.equal(handle("/mine", false), "ans"); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  for (const { name, from, to, back } of BRANCH_EDITS) {
    assert.ok(HANDLER.includes(from), name);
    repo.write("src/handler.js", HANDLER.replace(from, to));
    assert.deepEqual(repo.selected(), back, name);
  }
});

test("a .js module is known by what ran of it too, unless the test reads its text or it isn't a module", async (t) => {
  const lib = "export function used() { return 1; }\nexport function unused() { return 2; }\n";
  const repo = makeRepo(t, {
    "public/lib.js": lib,
    "old.cjs": "exports.used = () => 1;\nexports.unused = () => 2;\n",
    "tests/old.test.js": `${HEAD} import old from "../old.cjs"; test("o", () => { assert.equal(old.used(), 1); });`,
    "tests/plain.test.js": `${HEAD} import { used } from "../public/lib.js"; test("p", () => { assert.equal(used(), 1); });`,
    "tests/reads.test.js": `${HEAD} import { readFileSync } from "node:fs"; import { used } from "../public/lib.js"; test("r", () => { assert.equal(used(), 1); assert.match(readFileSync("public/lib.js", "utf8"), /unused/); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  repo.write("public/lib.js", lib.replace("return 2", "return 3"));
  assert.deepEqual(repo.selected(), ["tests/reads.test.js"]);
  repo.write("public/lib.js", lib.replace("return 1", "return 0 + 1"));
  assert.deepEqual(repo.selected(), ["tests/plain.test.js", "tests/reads.test.js"]);
  repo.write("public/lib.js", lib);
  repo.write("old.cjs", "exports.used = () => 1;\nexports.unused = () => 3;\n");
  assert.deepEqual(repo.selected(), ["tests/old.test.js"]);
});

// What the forum's own helper (tests/helpers/d1.js) does, in short.
const DATABASE = `
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
export function open() {
  const db = new DatabaseSync(":memory:");
  const build = () => { for (const file of readdirSync("migrations").sort()) db.exec(readFileSync("migrations/" + file, "utf8")); };
  Reflect.get(process, Symbol.for("forum.trace-inputs")).schema(build);
  return db;
}
`;
const BASE = `
CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE posts (id INTEGER PRIMARY KEY, author INTEGER REFERENCES users(id) ON DELETE CASCADE, body TEXT);
CREATE TABLE tally (n INTEGER);
CREATE TABLE stamps (at INTEGER);
INSERT INTO tally VALUES (0);
INSERT INTO stamps VALUES (CAST(strftime('%s', 'now') AS INTEGER));
CREATE TRIGGER count_posts AFTER INSERT ON posts BEGIN UPDATE tally SET n = n + 1; END;
`;
const [ASKS, POSTS, STAMPS, USERS] = ["tests/asks.test.js", "tests/posts.test.js", "tests/stamps.test.js", "tests/users.test.js"];
const MIGRATIONS = [
  { name: "a new table", sql: "CREATE TABLE polls (id INTEGER PRIMARY KEY);", back: [ASKS] },
  { name: "a new table whose rows go with a user", sql: "CREATE TABLE polls (id INTEGER PRIMARY KEY, owner INTEGER REFERENCES users(id) ON DELETE CASCADE);", back: [ASKS] },
  { name: "the same, with a row in it already", sql: "INSERT INTO users VALUES (9, 'z'); CREATE TABLE polls (owner INTEGER REFERENCES users(id)); INSERT INTO polls VALUES (9);", back: [ASKS, POSTS, USERS] },
  { name: "a new table that points at a column SQLite can't use", sql: "CREATE TABLE polls (owner TEXT REFERENCES users(name));", back: [ASKS, POSTS, USERS] },
  { name: "an empty table that goes with a user and also points at a table that isn't there", sql: "CREATE TABLE polls (owner INTEGER REFERENCES users(id) ON DELETE CASCADE, list INTEGER REFERENCES lists(id));", back: [ASKS, POSTS, USERS] },
  { name: "the same, one table further away", sql: "CREATE TABLE polls (id INTEGER PRIMARY KEY, owner INTEGER REFERENCES users(id) ON DELETE CASCADE); CREATE TABLE votes (poll INTEGER REFERENCES polls(id) ON DELETE CASCADE, list INTEGER REFERENCES lists(id));", back: [ASKS, POSTS, USERS] },
  { name: "an empty table that goes with a user and has a trigger that can't run", sql: "CREATE TABLE polls (owner INTEGER REFERENCES users(id) ON DELETE CASCADE); CREATE TRIGGER gone AFTER DELETE ON polls BEGIN DELETE FROM lists; END;", back: [ASKS, POSTS, USERS] },
  { name: "a new table one test already asked for", sql: "CREATE TABLE drafts (id INTEGER PRIMARY KEY);", back: [ASKS, STAMPS] },
  { name: "a column", sql: "ALTER TABLE posts ADD COLUMN title TEXT;", back: [ASKS, POSTS] },
  { name: "a column of a parent table", sql: "ALTER TABLE users ADD COLUMN age INTEGER;", back: [ASKS, POSTS, USERS] },
  { name: "an index", sql: "CREATE INDEX by_author ON posts (author);", back: [ASKS, POSTS] },
  { name: "a trigger", sql: "CREATE TRIGGER shout AFTER INSERT ON users BEGIN UPDATE users SET name = upper(name); END;", back: [ASKS, POSTS, USERS] },
  { name: "a row a trigger works on", sql: "UPDATE tally SET n = 5;", back: [ASKS, POSTS] },
  { name: "nothing but a comment", sql: "-- nothing", back: [] },
  { name: "a trigger that differs only in the spaces of its text", sql: "DROP TRIGGER count_posts; CREATE TRIGGER count_posts AFTER INSERT ON posts BEGIN UPDATE tally SET n = n + length('a  b'); END;", before: "DROP TRIGGER count_posts; CREATE TRIGGER count_posts AFTER INSERT ON posts BEGIN UPDATE tally SET n = n + length('a b'); END;", back: [ASKS, POSTS] },
  { name: "a mistake", sql: "CREATE TABL oops;", back: [ASKS, POSTS, STAMPS, USERS] },
];

test("a migration brings back only the tests whose SQL can reach what it changed", async (t) => {
  const head = `${HEAD} import { open } from "../db.js"; const db = open();`;
  const repo = makeRepo(t, {
    "db.js": DATABASE,
    "migrations/1.sql": BASE,
    [ASKS]: `${head} test("a", () => { assert.ok(db.prepare("SELECT count(*) AS n FROM sqlite_master").get()); });`,
    [POSTS]: `${head} test("p", () => { db.exec("INSERT INTO posts (body) VALUES ('hi')"); });`,
    [STAMPS]: `${head} test("s", () => { assert.ok(db.prepare("SELECT at FROM stamps").get()); assert.throws(() => db.prepare("SELECT * FROM drafts")); });`,
    [USERS]: `${head} test("u", () => { db.exec("DELETE FROM users"); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  for (const { name, sql, back } of MIGRATIONS.filter(({ before }) => !before)) {
    repo.write("migrations/2.sql", sql);
    assert.deepEqual(repo.selected(), back, name);
  }
  for (const { name, before, sql, back } of MIGRATIONS.filter((migration) => migration.before)) {
    repo.write("migrations/2.sql", before);
    assert.deepEqual((await repo.run()).failed, [], name);
    repo.write("migrations/2.sql", sql);
    assert.deepEqual(repo.selected(), back, name);
  }
});

test("only SQL that names its tables is tied to them", () => {
  assert.deepEqual(wordsOf('SELECT u."Name" FROM users u -- x'), ["select", "u", "name", "from", "users", "x"]);
  assert.deepEqual(wordsOf("PRAGMA foreign_keys = ON"), ["pragma", "foreign_keys", "on"]);
  assert.deepEqual(wordsOf("PRAGMA table_info(users)"), ["pragma", "table_info", "users"]);
  assert.deepEqual(wordsOf("SELECT * FROM pragma_table_info('users')"), ["select", "from", "pragma_table_info", "users"]);
  assert.deepEqual(wordsOf("SELECT 'it''s \"odd-name\" [x-y]' FROM [users] -- don't"), ["select", "it", "s", "odd", "name", "x", "y", "from", "users", "don", "t"]);
  for (const sql of ["PRAGMA table_list", "PRAGMA foreign_key_check", "PRAGMA main.user_version", "SELECT * FROM pragma_table_list", "VACUUM", "select * from SQLITE_SCHEMA", "ATTACH 'x' AS y",
    'PRAGMA "table_list"', "PRAGMA /* all */ table_list", 'SELECT * FROM "odd-name"', "SELECT * FROM `odd name`", "SELECT * FROM [odd-name]"]) {
    assert.deepEqual(wordsOf(sql), ["*"], sql);
  }
});

test("a test that never ends is stopped and fails", async (t) => {
  const { root, options } = makeRepo(t, {
    "tests/loop.test.js": "for (;;);",
    // The program it leaves behind keeps the output open, also when it's gone.
    "tests/left-behind.test.js": 'import { spawn } from "node:child_process"; spawn("sleep", ["30"], { stdio: "inherit" }); for (;;);',
  });
  const started = performance.now();
  const limited = { ...options, limitMs: 1000 };
  const outcomes = await runTests(limited, findTests(root), new Hasher(limited));
  assert.ok(performance.now() - started < 25_000);
  assert.equal(outcomes.length, 2);
  for (const { file, passed, output } of outcomes) {
    assert.equal(passed, false, file);
    assert.match(output, /stopped: it was still going after 1 seconds/, file);
  }
});

test("the proof first does what an old commit's own test command did", () => {
  const steps = (command) => stepsBeforeTests(JSON.stringify({ scripts: { test: command } }));
  assert.deepEqual(steps("node scripts/vendor-fetch.mjs && node --test"), ["node scripts/vendor-fetch.mjs"]);
  assert.deepEqual(steps("node --test"), []);
  assert.deepEqual(steps("node --no-warnings --test tests/"), []);
  assert.deepEqual(stepsBeforeTests("{}"), []);
});

test("the proof counts a test as missed when it fails every time and the quick check didn't say so", () => {
  const always = (names) => [names, names, names];
  assert.equal(verdict(null, always(["a"])), "missed");
  assert.equal(verdict(null, always([])), "missed", "a file that breaks before its first test");
  assert.equal(verdict(["a"], always(["a", "b"])), "missed", "another test in the same file");
  assert.equal(verdict(["a"], [["a", "b"], ["b"], ["b", "c"]]), "missed");
  assert.equal(verdict(["a", "b"], always(["a"])), "extra");
  assert.equal(verdict(["a"], always(null)), "extra");
  assert.equal(verdict(null, [["a"], null, ["a"]]), "flaky");
  assert.equal(verdict(["a"], [["a"], ["a", "b"], ["a"]]), "flaky");
});

test("the proof refuses a count or a share it can't make sense of", () => {
  assert.deepEqual(shareOf("500", "1/12"), { count: 500, shard: 1, shards: 12 });
  assert.deepEqual(shareOf("10", "3/3"), { count: 10, shard: 3, shards: 3 });
  for (const [count, share] of [["0", "1/1"], ["-3", "1/1"], ["ten", "1/1"], ["1.5", "1/1"], ["5", "0/2"], ["5", "3/2"], ["5", "1"], ["5", "1/x"], ["5", "1/2/3"]]) {
    assert.equal(shareOf(count, share), null, `${count} ${share}`);
  }
});
