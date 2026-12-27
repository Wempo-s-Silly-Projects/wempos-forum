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
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { choose, findTests, Hasher, runTests } from "../scripts/affected-tests.ts";
import type { Options, TestRecord } from "../scripts/affected-tests.ts";
import { canFollow } from "../scripts/program-trace.ts";
import { wordsOf } from "../scripts/sql-words.ts";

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
    choose(options, findTests(root), new Hasher(options), now).filter((choice) => choice.run).map((choice) => choice.file);
  const run = async (): Promise<{ ran: string[]; failed: string[] }> => {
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
    "src/deep.ts": "export const deep: number = 1;",
    "src/mid.ts": 'export { deep } from "./deep.ts";',
    "data/list.json": "[1]",
    "folder/one.txt": "x",
    "tests/import.test.ts": `${HEAD} import { deep } from "../src/mid.ts"; test("i", () => { assert.ok(deep); });`,
    "tests/read.test.js": `${HEAD} import { readFileSync } from "node:fs"; test("r", () => { assert.ok(readFileSync("data/list.json", "utf8")); });`,
    "tests/promise.test.js": `${HEAD} import { readFile } from "node:fs/promises"; test("p", async () => { assert.ok(await readFile(new URL("../data/list.json", import.meta.url), "utf8")); });`,
    "tests/list.test.js": `${HEAD} import { readdirSync } from "node:fs"; test("l", () => { assert.ok(readdirSync("folder").length > 0); });`,
    "tests/exists.test.js": `${HEAD} import { existsSync } from "node:fs"; test("e", () => { assert.equal(existsSync("gone.txt"), false); assert.equal(existsSync("a".repeat(5000)), false); });`,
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

test("a package update brings back only the tests that use the package", async (t) => {
  const lock = (one: string, two: string, extra = ""): string => `lockfileVersion: '9.0'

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
    "src/one.ts": 'export { one } from "one";',
    "tests/none.test.js": `${HEAD} test("n", () => { assert.ok(true); });`,
    "tests/one.test.ts": `${HEAD} import { one } from "../src/one.ts"; test("1", () => { assert.equal(one, 1); });`,
    "tests/two.test.js": `${HEAD} import { createRequire } from "node:module"; test("2", () => { assert.equal(createRequire(import.meta.url)("two").two, 2); });`,
    "tests/missing.test.js": `${HEAD} test("m", async () => { await assert.rejects(import("three")); });`,
    "tests/read.test.js": `${HEAD} import { readFileSync } from "node:fs"; test("r", () => { assert.ok(readFileSync("node_modules/two/package.json", "utf8")); });`,
    "tests/list.test.js": `${HEAD} import { readdirSync } from "node:fs"; test("l", () => { assert.ok(readdirSync("node_modules").length); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  repo.write(INSTALLED, lock("1.0.1", "1.0.0"));
  assert.deepEqual(repo.selected(), ["tests/list.test.js", "tests/one.test.ts"]);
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
  const record = JSON.parse(readFileSync(path, "utf8")) as TestRecord;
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
const PROGRAMS: Record<string, string> = {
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
    "child.js": 'import { readFileSync } from "node:fs"; readFileSync("data.txt");',
    ...Object.fromEntries(files),
  });
  const everyone = Object.keys(PROGRAMS).map((name) => `tests/${name}.test.js`).sort();
  await repo.run(); // the first run finds out which tests need it
  assert.deepEqual(repo.selected(), everyone);
  await repo.run();
  const back = (...names: string[]): string[] => (canFollow() ? [...names, "writes"].map((name) => `tests/${name}.test.js`).sort() : everyone);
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
  // The two wait for each other through files outside the repo, so a slow
  // machine can't put the edit before the read.
  const signals = mkdtempSync(join(tmpdir(), "affected-signals-"));
  t.after(() => rmSync(signals, { recursive: true, force: true }));
  const [hasRead, edited] = [join(signals, "read"), join(signals, "edited")];
  const until = 'const until = async (path) => { while (!existsSync(path)) await new Promise((r) => setTimeout(r, 5)); };';
  const repo = makeRepo(t, {
    "value.txt": "good",
    "tests/slow.test.js": `${HEAD} import { existsSync, readFileSync, writeFileSync } from "node:fs"; ${until} test("s", { timeout: 20_000 }, async () => { assert.equal(readFileSync("value.txt", "utf8"), "good"); writeFileSync(${JSON.stringify(hasRead)}, ""); await until(${JSON.stringify(edited)}); });`,
  });
  const running = repo.run();
  for (const end = Date.now() + 20_000; !existsSync(hasRead) && Date.now() < end;) await new Promise((resolve) => { setTimeout(resolve, 5); });
  repo.write("value.txt", "bad");
  writeFileSync(edited, "");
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

// A module with a function each test does or doesn't run, and what one edit to
// it brings back. "used" runs shout(); "idle" only imports the module.
const LIB = [
  'import { mark } from "./mark.ts";',
  "const LOUD = 2;",
  "const QUIET = 1;",
  "export const LIMITS = { max: 10 };",
  "export function shout(text: string): string { return String(text).toUpperCase() + mark(LOUD); }",
  "export function whisper(text: string): string { return text.toLowerCase() + mark(QUIET); }",
  "", // a function that ends where the file does can't be told from the file
].join("\n");
const USED = "tests/used.test.ts";
const IDLE = "tests/idle.test.ts";
const EDITS: readonly { name: string; edit: (lib: string) => string; back: readonly string[] }[] = [
  { name: "nothing but comments, layout and types", edit: (lib) => `// new\n${lib.replace("(text: string)", "( text: string | String )")}`, back: [] },
  { name: "a function neither test runs", edit: (lib) => lib.replace("toLowerCase()", "trim()"), back: [] },
  { name: "a function one test runs", edit: (lib) => lib.replace("toUpperCase()", "trim()"), back: [USED] },
  { name: "a constant that function mentions", edit: (lib) => lib.replace("LOUD = 2", "LOUD = 3"), back: [USED] },
  { name: "a constant only the other function mentions", edit: (lib) => lib.replace("QUIET = 1", "QUIET = 0"), back: [] },
  { name: "exported data, which only code that never ran in the other test reads", edit: (lib) => lib.replace("max: 10", "max: 11"), back: [IDLE] },
  { name: "a new private helper", edit: (lib) => lib.replace("export function whisper", "const extra = (): number => 1;\nexport function whisper"), back: [] },
  { name: "a new helper named like a global that function uses", edit: (lib) => `${lib}\nfunction String(): string { return ""; }`, back: [USED] },
  { name: "a new export", edit: (lib) => `${lib}\nexport const MORE = 1;`, back: ["tests/whole.test.ts"] },
  { name: "a removed export", edit: (lib) => lib.replace("export const LIMITS", "const LIMITS"), back: [IDLE, USED] },
  { name: "code that runs on load", edit: (lib) => `${lib}\nglobalThis.name = "x";`, back: [IDLE, USED] },
  { name: "a list wrapped over lines, with a last comma", edit: (lib) => lib.replaceAll("(text: string)", "(\n  text: string,\n)"), back: [] },
  { name: "constants worked out from plain text", edit: (lib) => `${lib}\nconst A = "a";\nconst B = \`${"$"}{A}b\`.length + A.length;\nconst C = Object.freeze({ list: Object.freeze([B]), all: [A, "x"].join(" ") });`, back: [] },
  { name: "a constant frozen from outside", edit: (lib) => `${lib}\nconst frozen = Object.freeze(LIMITS);`, back: [IDLE, USED] },
  { name: "a constant from something named like a built-in", edit: (lib) => `${lib}\nconst Set = shout;\nconst made = new Set([1]);`, back: [IDLE, USED] },
  { name: "a line break that ends a statement", edit: (lib) => lib.replace("return String(text)", "return\n String(text)"), back: [USED] },
  { name: "a constant that has to be worked out", edit: (lib) => `${lib}\nconst now = Date.now();`, back: [IDLE, USED] },
  { name: "an import of a module they already load", edit: (lib) => `import { side } from "./side.ts";\n${lib}`, back: [] },
  { name: "an import of a name that isn't there", edit: (lib) => `import { gone } from "./side.ts";\n${lib}`, back: [IDLE, USED] },
  { name: "an import of a module they don't load", edit: (lib) => `import { fresh } from "./fresh.ts";\n${lib}`, back: [IDLE, USED] },
  { name: "an import that closes a circle", edit: (lib) => `import { round } from "./round.ts";\n${lib}`, back: [IDLE, USED] },
  { name: "a syntax error in a function nobody runs", edit: (lib) => lib.replace("text.toLowerCase()", "text."), back: [IDLE, USED] },
];

test("an edit to a shared module brings back only the tests whose code it can change", async (t) => {
  const repo = makeRepo(t, {
    "src/lib.ts": LIB,
    "src/mark.ts": 'export function mark(count: number): string { return "!".repeat(count); }',
    "src/side.ts": "export const side = 1;",
    "src/fresh.ts": "export const fresh = 1; globalThis.fresh = true;",
    "src/round.ts": 'import { LIMITS } from "./lib.ts"; export const round = (): number => LIMITS.max;',
    [USED]: `${HEAD} import { shout } from "../src/lib.ts"; import "../src/side.ts"; import "../src/round.ts"; test("u", () => { assert.equal(shout("a"), "A!!"); });`,
    [IDLE]: `${HEAD} import { LIMITS } from "../src/lib.ts"; import "../src/side.ts"; import "../src/round.ts"; test("i", () => { assert.equal(LIMITS.max, 10); });`,
    "tests/whole.test.ts": `${HEAD} test("w", async () => { assert.equal("MORE" in await import("../src/lib.ts"), false); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  for (const { name, edit, back } of EDITS) {
    repo.write("src/lib.ts", edit(LIB));
    const picked = repo.selected();
    assert.deepEqual(picked.filter((file) => file !== "tests/whole.test.ts" || name === "a new export"), back, name);
  }
  repo.write("src/lib.ts", LIB);
  assert.deepEqual(repo.selected(), []);
});

// Four ways to load a module, and which of its exports each one can see.
const DATA = "export const ONE = 1;\nexport const TWO = 2;\nexport function three(): number { return 3; }\n";
const NAMED = "tests/named.test.ts";
const LAZY = "tests/lazy.test.ts";
const SPACE = "tests/space.test.ts";
const PASSED_ON = "tests/passed-on.test.ts";
const TYPED = "tests/typed.test.ts";

test("a new or dropped import counts only when loading that file does something", async (t) => {
  const page = (imports: string, body = "1"): string => `${imports}\nexport const used = () => 1;\nexport const spare = () => ${body};\n`;
  const repo = makeRepo(t, {
    "src/page.ts": page("// none"),
    "src/calm.ts": 'import { deep } from "./calm-deep.ts"; export const calm = () => deep(); export const LIST = ["a"];',
    "src/calm-deep.ts": "export function deep(): number { return 1; }",
    "src/loud.ts": "export const loud = () => 1; globalThis.seen = true;",
    "src/built.ts": "export const built = () => 1; export const MADE = new Set([built()]);",
    "src/leads.ts": 'import { loud } from "./loud.ts"; export const leads = () => loud();',
    "src/borrows.ts": 'import { MADE } from "./built.ts"; export const TEXT = "a" + MADE;',
    "tests/used.test.ts": `${HEAD} import { used } from "../src/page.ts"; test("u", () => { assert.equal(used(), 1); });`,
    "tests/spare.test.ts": `${HEAD} import { spare } from "../src/page.ts"; test("s", () => { assert.equal(spare(), 1); });`,
  });
  await repo.run();
  repo.write("src/page.ts", page('import { calm } from "./calm.ts";', "calm()"));
  assert.deepEqual(repo.selected(), ["tests/spare.test.ts"]);
  for (const name of ["loud", "built", "leads", "borrows"]) {
    repo.write("src/page.ts", page(`import * as it from "./${name}.ts";`));
    assert.deepEqual(repo.selected(), ["tests/spare.test.ts", "tests/used.test.ts"], name);
  }

  // The other way round, and a name that comes from another file now.
  repo.write("src/page.ts", page('import { calm } from "./calm.ts"; import { leads } from "./leads.ts";', "calm() && leads()"));
  await repo.run();
  repo.write("src/page.ts", page('import { leads } from "./leads.ts";', "leads()"));
  assert.deepEqual(repo.selected(), ["tests/spare.test.ts"]);
  repo.write("src/page.ts", page('import { calm } from "./calm.ts";', "calm()"));
  assert.deepEqual(repo.selected(), ["tests/spare.test.ts", "tests/used.test.ts"], "leads.ts brought loud.ts in");
  repo.write("src/calm-too.ts", "export const calm = () => 1;");
  repo.write("src/page.ts", page('import { calm } from "./calm-too.ts"; import { leads } from "./leads.ts";', "calm() && leads()"));
  assert.deepEqual(repo.selected(), ["tests/spare.test.ts"]);
});

test("exported data brings back the tests that can read it", async (t) => {
  const repo = makeRepo(t, {
    "src/data.ts": DATA,
    [NAMED]: `${HEAD} import { ONE } from "../src/data.ts"; test("n", () => { assert.equal(ONE, 1); });`,
    [LAZY]: `${HEAD} test("l", async () => { const { ONE } = await import("../src/data.ts"); assert.equal(ONE + (await import("../src/data.ts")).three(), 4); });`,
    [SPACE]: `${HEAD} import * as data from "../src/data.ts"; test("s", async () => { const again = await import("../src/data.ts"); assert.equal(data.ONE + again.three(), 4); });`,
    [PASSED_ON]: `${HEAD} import * as data from "../src/data.ts"; test("p", () => { assert.equal(Object.values(data).length, 3); });`,
    [TYPED]: `${HEAD} import { execFileSync } from "node:child_process"; import { ONE } from "../src/data.ts"; test("t", () => { assert.ok(execFileSync(process.execPath, ["--input-type=module", "-e", 'import { TWO } from "./src/data.ts"; console.log(TWO)'])); assert.ok(ONE); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  repo.write("src/data.ts", DATA.replace("ONE = 1", "ONE = 10"));
  assert.deepEqual(repo.selected(), [LAZY, NAMED, PASSED_ON, SPACE, TYPED].sort());
  repo.write("src/data.ts", DATA.replace("TWO = 2", "TWO = 20"));
  assert.deepEqual(repo.selected(), [PASSED_ON, TYPED]);
  repo.write("src/data.ts", `${DATA}export const FOUR = 4;\n`);
  assert.deepEqual(repo.selected(), [PASSED_ON, TYPED]);
  // One that goes can only be missed by who asked for it.
  repo.write("src/data.ts", DATA.replace("export const TWO = 2;\n", ""));
  assert.deepEqual(repo.selected(), [PASSED_ON, TYPED]);
  repo.write("src/data.ts", DATA.replace("export const ONE = 1;\n", ""));
  assert.deepEqual(repo.selected(), [LAZY, NAMED, PASSED_ON, SPACE, TYPED].sort());
});

test("exported data counts when the code that mentions it ran", async (t) => {
  const user = `import { LIMIT as MOST, START } from "./data.ts"; export { NAME } from "./data.ts"; const first = START;
    export function most(on: boolean): number { if (on) { return MOST; } return first; }
    export function other(): number { return 0; }`;
  const uses = (code: string): string => `${HEAD} import { most, other } from "../src/user.ts"; test("u", () => { assert.ok(${code} >= 0); });`;
  const [ran, notThere, never] = ["tests/a-ran.test.ts", "tests/b-not-there.test.ts", "tests/c-never.test.ts"];
  const data = 'export const LIMIT = 50;\nexport const START = 1;\nexport const NAME = "x";\n';
  const repo = makeRepo(t, { "src/data.ts": data, "src/user.ts": user, [ran]: uses("most(true)"), [notThere]: uses("most(false)"), [never]: uses("other()") });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  repo.write("src/data.ts", data.replace("50", "60"));
  assert.deepEqual(repo.selected(), [ran]);
  repo.write("src/data.ts", data.replace("START = 1", "START = 2"));
  assert.deepEqual(repo.selected(), [ran, notThere, never], "read while the module loads");
  repo.write("src/data.ts", data.replace('"x"', '"y"'));
  assert.deepEqual(repo.selected(), [ran, notThere, never], "handed on to who knows whom");
  repo.write("src/data.ts", data.replace("export const LIMIT = 50;\n", ""));
  assert.deepEqual(repo.selected(), [ran, notThere, never], "its import no longer works");
});

test("text joined by a small helper counts only for who reads it, and only while the helper is that simple", async (t) => {
  const sql = 'const MOST = 5;\nexport const NAME = "users";\nexport const isBanned = (column: string): string => "banned = " + column + " LIMIT " + MOST;\nexport function trim(who: string): string { return `DELETE ${who}`; }\nexport const loud = (text: string): string => text.toUpperCase();\n';
  const user = (...lines: string[]): string => `import { isBanned, loud, NAME, trim } from "./sql.ts";\n${lines.join("\n")}\nexport function list(): string { return LIST; }\nexport function other(): string { return [isBanned("x"), loud("x"), NAME, trim("x")].join(" "); }\n`;
  const uses = (code: string): string => `${HEAD} import { list, other } from "../src/user.ts"; test("u", () => { assert.ok(${code}); });`;
  const [lists, others] = ["tests/lists.test.ts", "tests/others.test.ts"];
  const LIST = 'const LIST = "SELECT 1 FROM " + NAME + " WHERE " + isBanned("u.id");';
  const repo = makeRepo(t, { "src/sql.ts": sql, "src/user.ts": user(LIST), [lists]: uses("list()"), [others]: uses("other()") });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  repo.write("src/user.ts", user(LIST.replace("SELECT 1", "SELECT 2")));
  assert.deepEqual(repo.selected(), [lists]);
  repo.write("src/user.ts", user(LIST, 'const EXTRA = trim(NAME);'));
  assert.deepEqual(repo.selected(), [], "a new constant nobody reads");
  // Anything these could do on load reaches everyone.
  for (const line of ['const EXTRA = loud("x");', "const EXTRA = isBanned(other);", "const EXTRA = isBanned(...[]);", "const EXTRA = NAME();", "const EXTRA = trim;", "let EXTRA = trim(NAME);", "const EXTRA = later(NAME); const later = (a: string): string => a;"]) {
    repo.write("src/user.ts", user(LIST, line));
    assert.deepEqual(repo.selected(), [lists, others], line);
  }
  repo.write("src/user.ts", user(LIST));
  repo.write("src/sql.ts", sql.replace("banned = ", "blocked = "));
  assert.deepEqual(repo.selected(), [lists, others], "the helper ran for both");
  // In a circle of imports, the helper may not be there yet.
  repo.write("src/sql.ts", `import "./user.ts";\n${sql}`);
  repo.write("src/user.ts", user(LIST, "const EXTRA = trim(NAME);"));
  assert.deepEqual(repo.selected(), [lists, others]);
});

test("what ran is believed only when it is known: a killed process or a read of source text counts whole files", async (t) => {
  const lib = "export function used(): number { return 1; }\nexport function unused(): number { return 2; }\n";
  const repo = makeRepo(t, {
    "src/lib.ts": lib,
    "child.ts": 'import { used } from "./src/lib.ts"; used(); process.kill(process.pid, "SIGKILL");',
    "late.ts": 'import { unused } from "./src/lib.ts"; process.on("exit", () => { unused(); });',
    "tests/killed.test.ts": `${HEAD} import { spawnSync } from "node:child_process"; test("k", () => { assert.equal(spawnSync(process.execPath, ["child.ts"]).signal, "SIGKILL"); });`,
    "tests/late.test.ts": `${HEAD} import { spawnSync } from "node:child_process"; test("l", () => { assert.equal(spawnSync(process.execPath, ["late.ts"]).status, 0); });`,
    "tests/plain.test.ts": `${HEAD} import { used } from "../src/lib.ts"; test("p", () => { assert.equal(used(), 1); });`,
    "tests/text.test.ts": `${HEAD} import { unused } from "../src/lib.ts"; test("t", () => { assert.match(unused.toString(), /return 2/); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  repo.write("src/lib.ts", lib.replace("return 2", "return 3"));
  assert.deepEqual(repo.selected(), ["tests/killed.test.ts", "tests/late.test.ts", "tests/text.test.ts"]);
});

// Like the forum's own handlers: every request passes through, few get far.
const HANDLER = `
export function handle(path: string, late: boolean): string | null {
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
const PASSES = "tests/passes.test.ts";
const STAYS = "tests/stays.test.ts";
const BRANCH_EDITS: readonly { name: string; from: string; to: string; back: readonly string[] }[] = [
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
    "src/handler.ts": HANDLER,
    [PASSES]: `${HEAD} import { handle } from "../src/handler.ts"; test("p", () => { assert.equal(handle("/else", false), null); });`,
    [STAYS]: `${HEAD} import { handle } from "../src/handler.ts"; test("s", () => { assert.equal(handle("/mine", false), "ans"); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  for (const { name, from, to, back } of BRANCH_EDITS) {
    assert.ok(HANDLER.includes(from), name);
    repo.write("src/handler.ts", HANDLER.replace(from, to));
    assert.deepEqual(repo.selected(), back, name);
  }
});

test("a .js module is known by what ran of it too, unless the test reads its text or it isn't a module", async (t) => {
  const lib = "export function used() { return 1; }\nexport function unused() { return 2; }\n";
  const repo = makeRepo(t, {
    "public/lib.js": lib,
    "old.cjs": "exports.used = () => 1;\nexports.unused = () => 2;\n",
    "tests/old.test.ts": `${HEAD} import old from "../old.cjs"; test("o", () => { assert.equal(old.used(), 1); });`,
    "tests/plain.test.ts": `${HEAD} import { used } from "../public/lib.js"; test("p", () => { assert.equal(used(), 1); });`,
    "tests/reads.test.ts": `${HEAD} import { readFileSync } from "node:fs"; import { used } from "../public/lib.js"; test("r", () => { assert.equal(used(), 1); assert.match(readFileSync("public/lib.js", "utf8"), /unused/); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  repo.write("public/lib.js", lib.replace("return 2", "return 3"));
  assert.deepEqual(repo.selected(), ["tests/reads.test.ts"]);
  repo.write("public/lib.js", lib.replace("return 1", "return 0 + 1"));
  assert.deepEqual(repo.selected(), ["tests/plain.test.ts", "tests/reads.test.ts"]);
  repo.write("public/lib.js", lib);
  repo.write("old.cjs", "exports.used = () => 1;\nexports.unused = () => 3;\n");
  assert.deepEqual(repo.selected(), ["tests/old.test.ts"]);
});

// What the forum's own helper (tests/helpers/d1.ts) does, in short.
const DATABASE = `
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
export function open(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  const build = (): void => { for (const file of readdirSync("migrations").sort()) db.exec(readFileSync("migrations/" + file, "utf8")); };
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
const [ASKS, POSTS, STAMPS, USERS] = ["tests/asks.test.ts", "tests/posts.test.ts", "tests/stamps.test.ts", "tests/users.test.ts"];
const MIGRATIONS: readonly { name: string; sql: string; back: readonly string[] }[] = [
  { name: "a new table", sql: "CREATE TABLE polls (id INTEGER PRIMARY KEY);", back: [ASKS] },
  { name: "a new table whose rows go with a user", sql: "CREATE TABLE polls (id INTEGER PRIMARY KEY, owner INTEGER REFERENCES users(id) ON DELETE CASCADE);", back: [ASKS] },
  { name: "the same, with a row in it already", sql: "INSERT INTO users VALUES (9, 'z'); CREATE TABLE polls (owner INTEGER REFERENCES users(id)); INSERT INTO polls VALUES (9);", back: [ASKS, POSTS, USERS] },
  { name: "a new table that points at a column SQLite can't use", sql: "CREATE TABLE polls (owner TEXT REFERENCES users(name));", back: [ASKS, POSTS, USERS] },
  { name: "a new table one test already asked for", sql: "CREATE TABLE drafts (id INTEGER PRIMARY KEY);", back: [ASKS, STAMPS] },
  { name: "a column", sql: "ALTER TABLE posts ADD COLUMN title TEXT;", back: [ASKS, POSTS] },
  { name: "a column of a parent table", sql: "ALTER TABLE users ADD COLUMN age INTEGER;", back: [ASKS, POSTS, USERS] },
  { name: "an index", sql: "CREATE INDEX by_author ON posts (author);", back: [ASKS, POSTS] },
  { name: "a trigger", sql: "CREATE TRIGGER shout AFTER INSERT ON users BEGIN UPDATE users SET name = upper(name); END;", back: [ASKS, POSTS, USERS] },
  { name: "a row a trigger works on", sql: "UPDATE tally SET n = 5;", back: [ASKS, POSTS] },
  { name: "nothing but a comment", sql: "-- nothing", back: [] },
  { name: "a mistake", sql: "CREATE TABL oops;", back: [ASKS, POSTS, STAMPS, USERS] },
];

test("a migration brings back only the tests whose SQL can reach what it changed", async (t) => {
  const head = `${HEAD} import { open } from "../db.ts"; const db = open();`;
  const repo = makeRepo(t, {
    "db.ts": DATABASE,
    "migrations/1.sql": BASE,
    [ASKS]: `${head} test("a", () => { assert.ok(db.prepare("SELECT count(*) AS n FROM sqlite_master").get()); });`,
    [POSTS]: `${head} test("p", () => { db.exec("INSERT INTO posts (body) VALUES ('hi')"); });`,
    [STAMPS]: `${head} test("s", () => { assert.ok(db.prepare("SELECT at FROM stamps").get()); assert.throws(() => db.prepare("SELECT * FROM drafts")); });`,
    [USERS]: `${head} test("u", () => { db.exec("DELETE FROM users"); });`,
  });
  assert.deepEqual((await repo.run()).failed, []);
  assert.deepEqual(repo.selected(), []);
  for (const { name, sql, back } of MIGRATIONS) {
    repo.write("migrations/2.sql", sql);
    assert.deepEqual(repo.selected(), back, name);
  }
});

test("only SQL that names its tables is tied to them", () => {
  assert.deepEqual(wordsOf('SELECT u."Name" FROM users u -- x'), ["select", "u", "name", "from", "users", "x"]);
  assert.deepEqual(wordsOf("PRAGMA foreign_keys = ON"), ["pragma", "foreign_keys", "on"]);
  assert.deepEqual(wordsOf("PRAGMA table_info(users)"), ["pragma", "table_info", "users"]);
  assert.deepEqual(wordsOf("SELECT * FROM pragma_table_info('users')"), ["select", "from", "pragma_table_info", "users"]);
  for (const sql of ["PRAGMA table_list", "PRAGMA foreign_key_check", "PRAGMA main.user_version", "SELECT * FROM pragma_table_list", "VACUUM", "select * from SQLITE_SCHEMA", "ATTACH 'x' AS y"]) {
    assert.deepEqual(wordsOf(sql), ["*"], sql);
  }
});
