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

// Proof that the quick check misses nothing the full one catches. It compares
// scripts/affected-tests.ts (records, selection) with every test file run
// plainly, with no recorder:
//
//   node scripts/check-proof.ts replay --count 500 --shard 1/12
//       walks the last commits in order, keeping records from one to the next
//       the way a real session does
//   node scripts/check-proof.ts seed --count 300 --shard 1/12 --seed TEXT
//       plants one random bug at a time in api/, src/client/, migrations/ or
//       public/locales/; the places come from the seed, so pick one afterwards
//
// It checks out commits and edits files in --root (a scratch clone, never your
// working copy) and writes one JSON line per case to --out.

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { choose, findTests, Hasher, runTests } from "./affected-tests.ts";
import type { Options } from "./affected-tests.ts";

const TOOL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FAILED_TEST = /^\s*✖ (.+?) \([\d.]+ms\)/gm;
const RETRIES = 4;

type Failures = Map<string, string[]>; // test file -> names of its failing tests
interface Comparison { selected: number; total: number; fastMs: number; fullMs: number; failures: number; missed: string[]; extra: string[]; flaky: string[] }

const names = (output: string): string[] => [...new Set([...output.matchAll(FAILED_TEST)].map((match) => match[1] ?? ""))].sort();

function runPlain(root: string, file: string): Promise<{ passed: boolean; output: string }> {
  return new Promise((done) => {
    const child = spawn(process.execPath, ["--no-warnings", "--test-reporter=spec", file], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
    child.on("close", (code) => done({ passed: code === 0, output }));
  });
}

async function fullFailures(root: string, files: readonly string[]): Promise<Failures> {
  const failures: Failures = new Map();
  const queue = [...files];
  await Promise.all(Array.from({ length: availableParallelism() }, async () => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      const { passed, output } = await runPlain(root, file);
      if (!passed) failures.set(file, names(output));
    }
  }));
  return failures;
}

async function fastFailures(options: Options, files: readonly string[]): Promise<{ failures: Failures; selected: number }> {
  const hasher = new Hasher(options);
  const selected = choose(options, files, hasher).filter((choice) => choice.run).map((choice) => choice.file);
  const outcomes = await runTests(options, selected, hasher);
  return { selected: selected.length, failures: new Map(outcomes.filter((outcome) => !outcome.passed).map((outcome) => [outcome.file, names(outcome.output)])) };
}

// A difference only counts if it stays: a test that fails now and then by
// itself is reported as flaky, with its name, and never dropped in silence.
async function settle(options: Options, file: string, fastFailed: boolean): Promise<"real" | "flaky"> {
  const results = new Set<boolean>();
  for (let attempt = 0; attempt < RETRIES; attempt += 1) results.add((await runPlain(options.root, file)).passed);
  return results.size === 1 && results.has(fastFailed) ? "real" : "flaky";
}

async function compare(options: Options): Promise<Comparison> {
  const files = findTests(options.root);
  const t0 = performance.now();
  const fast = await fastFailures(options, files);
  const t1 = performance.now();
  const full = await fullFailures(options.root, files);
  const t2 = performance.now();
  const missed: string[] = [], extra: string[] = [], flaky: string[] = [];
  for (const file of new Set([...fast.failures.keys(), ...full.keys()])) {
    const inFast = fast.failures.get(file), inFull = full.get(file);
    if (inFast && inFull && inFast.join("\0") === inFull.join("\0")) continue;
    const label = `${file}: ${(inFull ?? inFast ?? []).join(" | ")}`;
    if (inFast && inFull) flaky.push(`${label} (different tests in the same file)`);
    else if (await settle(options, file, inFast !== undefined) === "flaky") flaky.push(label);
    else (inFull ? missed : extra).push(label);
  }
  return { selected: fast.selected, total: files.length, fastMs: Math.round(t1 - t0), fullMs: Math.round(t2 - t1), failures: full.size, missed, extra, flaky };
}

// --- replay ------------------------------------------------------------------

const git = (root: string, ...args: string[]): string => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] }).trim();

// A file's text; empty when an older commit doesn't have the file.
function textOf(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (Reflect.get(Object(error), "code") === "ENOENT") return "";
    throw error;
  }
}

function prepare(root: string, state: { lock: string }): void {
  const lockfile = textOf(join(root, "pnpm-lock.yaml"));
  const lock = lockfile === "" ? "none" : createHash("sha256").update(lockfile).digest("hex");
  if (lock !== state.lock && lock !== "none") {
    execFileSync("pnpm", ["install", "--frozen-lockfile"], { cwd: root, stdio: "pipe" });
    git(root, "checkout", "--", "."); // pnpm tidies pnpm-workspace.yaml
    state.lock = lock;
  }
  const fetcher = ["scripts/vendor-fetch.ts", "scripts/vendor-fetch.mjs"].find((path) => existsSync(join(root, path)));
  if (fetcher) execFileSync(process.execPath, [fetcher], { cwd: root, stdio: "pipe" });
}

// Older commits have a database helper that doesn't tell the recorder when it
// is only preparing a database, so their migrations would count file by file.
// Say it for them. The full run uses the same helper, so the two still compare.
const TELLS = `
export function loadSchema(...args) {
  const recorder = Reflect.get(process, Symbol.for("forum.trace-inputs"));
  const schema = Reflect.get(Object(recorder), "schema");
  if (args.length > 0 || typeof schema !== "function") return loadSchemaAsWritten(...args);
  const made = schema(() => loadSchemaAsWritten());
  return { ...made, get files() { readdirSync(MIGRATIONS_DIR); return made.files; } };
}
`;

function teachHelper(root: string): void {
  for (const path of ["tests/helpers/d1.ts", "tests/helpers/d1.mjs"].map((name) => join(root, name))) {
    const text = textOf(path);
    if (!text.includes("export function loadSchema(") || text.includes("forum.trace-inputs")) continue;
    writeFileSync(path, text.replace("export function loadSchema(", "function loadSchemaAsWritten(") + TELLS);
  }
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 500);

async function replay(options: Options, shard: readonly string[], report: (line: object) => void): Promise<void> {
  const { root } = options;
  const state = { lock: "" };
  const go = (commit: string): void => {
    git(root, "checkout", "--force", "--detach", commit);
    git(root, "clean", "-fd");
    prepare(root, state);
    teachHelper(root);
  };
  let at = "";
  for (const commit of shard) {
    try {
      // The records a session would have before this change. Branches run side
      // by side in the history, so the last commit isn't always the parent.
      const [parent = "", ...others] = git(root, "log", "-1", "--format=%P", commit).split(" ");
      if (at !== parent) {
        go(parent);
        await fastFailures(options, findTests(root));
      }
      at = "";
      go(commit);
      const files = git(root, "diff", "--name-only", parent, commit).split("\n").length;
      report({ commit, files, merge: others.length > 0, ...await compare(options) });
      at = commit;
    } catch (error) {
      report({ commit, error: message(error) });
    }
  }
}

// --- seeded bugs ---------------------------------------------------------------

function random(seed: string): () => number {
  let counter = 0;
  return () => createHash("sha256").update(`${seed}:${counter++}`).digest().readUInt32BE(0) / 2 ** 32;
}

type Edit = readonly [string, RegExp, string];
const CODE_EDITS: readonly Edit[] = [
  ["=== to !==", / === /, " !== "], ["!== to ===", / !== /, " === "], ["&& to ||", / && /, " || "], ["|| to &&", / \|\| /, " && "],
  ["< to <=", / < /, " <= "], ["> to >=", / > /, " >= "], ["+ to -", / \+ /, " - "], ["true to false", /\btrue\b/, "false"], ["false to true", /\bfalse\b/, "true"],
  ["number + 1", /(?<![\w.#-])(\d{1,6})(?![\w.])/, "($1 + 1)"], ["await dropped", /\bawait /, ""], ["negation dropped", /\(!(?=\w)/, "("],
  ["async dropped", /\basync (?=function|\()/, ""], ["async added", /^export function /, "export async function "], ["early return", /^( {2,})return .+;$/, "$1return;"],
  ["statement deleted", /^ {2,}[\w.]+\(.*\);$/, ""], ["SQL word", /\b(ASC|DESC)\b/, "ASC, 1"], ["text changed", /"([a-z][a-z_ ]{3,})"/, '"$1x"'],
];
const SQL_EDITS: readonly Edit[] = [
  ["NOT NULL dropped", / NOT NULL/, ""], ["default changed", /DEFAULT (\d+)/, "DEFAULT 7$1"], ["UNIQUE dropped", /\bUNIQUE\b/, ""], ["index column", /\bDESC\b/, "ASC"],
  ["table renamed", /CREATE (TABLE|INDEX|TRIGGER)( IF NOT EXISTS)? (\w+)/, "CREATE $1$2 $3_x"], ["condition flipped", / = (?=[\w'(])/, " <> "], ["cascade dropped", / ON DELETE CASCADE/, ""],
];
const LOCALE_EDITS: readonly Edit[] = [
  ["key renamed", /^(\s*")([^"]+)(": )/, "$1$2x$3"], ["value emptied", /(": )".+"/, '$1""'], ["placeholder broken", /\{(\w+)\}/, "{$1x}"],
  ["markup added", /(": ")/, "$1<b>"], ["comma lost", /,$/, ""], ["value changed", /(": ")/, "$1zz "],
];
const PLACES: readonly { pattern: RegExp; edits: readonly Edit[]; share: number }[] = [
  { pattern: /^api\/.*\.ts$/, edits: CODE_EDITS, share: 0.45 },
  { pattern: /^src\/client\/.*(?<!\.d)\.ts$/, edits: CODE_EDITS, share: 0.3 },
  { pattern: /^migrations\/.*\.sql$/, edits: SQL_EDITS, share: 0.1 },
  { pattern: /^public\/locales\/.*\.json$/, edits: LOCALE_EDITS, share: 0.15 },
];

export interface Bug { path: string; line: number; edit: string; text: string }

export function plantBug(root: string, files: readonly string[], next: () => number): Bug {
  for (;;) {
    let roll = next();
    const place = PLACES.find(({ share }) => (roll -= share) < 0) ?? PLACES[0];
    if (!place) throw new Error("no places to plant a bug");
    const candidates = files.filter((file) => place.pattern.test(file));
    const path = candidates[Math.floor(next() * candidates.length)];
    if (path === undefined) continue;
    const lines = readFileSync(join(root, path), "utf8").split("\n");
    const line = Math.floor(next() * lines.length);
    const before = lines[line] ?? "";
    if (/^\s*(\/\/|\/?\*|--)/.test(before)) continue;
    const edits = place.edits.filter(([, pattern]) => pattern.test(before));
    const edit = edits[Math.floor(next() * edits.length)];
    if (!edit) continue;
    const after = before.replace(edit[1], edit[2]);
    if (after === before) continue;
    return { path, line: line + 1, edit: edit[0], text: lines.with(line, after).join("\n") };
  }
}

// Lint, compared the same way: errors by file and rule.
function lintErrors(root: string, command: readonly string[]): string[] {
  let output: string;
  try {
    output = execFileSync(process.execPath, ["--no-warnings", ...command], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    output = String(Reflect.get(Object(error), "stdout"));
  }
  let file = "";
  return output.split("\n").flatMap((line) => {
    if (line.startsWith("/")) { file = line.trim(); return []; }
    return /^\s+\d+:\d+\s+error\b/.test(line) ? [`${file.slice(root.length + 1)} ${line.trim().replace(/\s+/g, " ")}`] : [];
  }).sort();
}

async function seedBugs(options: Options, count: number, seed: string, report: (line: object) => void): Promise<void> {
  const { root, cache } = options;
  const next = random(seed);
  const files = git(root, "ls-files").split("\n");
  const saved = join(cache, "..", "forum-proof-saved");
  const lintCache = join(root, "node_modules", ".cache", "forum-lint", "clean.json");
  prepare(root, { lock: "" });
  await fastFailures(options, findTests(root));
  lintErrors(root, ["scripts/lint-changed.ts"]);
  rmSync(saved, { recursive: true, force: true });
  cpSync(join(cache, "records"), join(saved, "records"), { recursive: true });
  cpSync(lintCache, join(saved, "clean.json"));
  for (let index = 0; index < count; index += 1) {
    const bug = plantBug(root, files, next);
    const { text, ...about } = bug;
    try {
      writeFileSync(join(root, bug.path), text);
      // Browser code ships as public/js, so build it as its author would.
      if (bug.path.startsWith("src/client/")) {
        try { execFileSync(process.execPath, ["--no-warnings", "scripts/build-client.ts"], { cwd: root, stdio: "pipe" }); } catch { /* the bug broke the build: tests see the old output */ }
      }
      const tests = await compare(options);
      const code = /\.ts$/.test(bug.path);
      const fastLint = code ? lintErrors(root, ["scripts/lint-changed.ts"]) : [];
      const fullLint = code ? lintErrors(root, ["node_modules/eslint/bin/eslint.js", "."]) : [];
      report({ ...about, ...tests, lintErrors: fullLint.length, lintMissed: fullLint.filter((error) => !fastLint.includes(error)), lintExtra: fastLint.filter((error) => !fullLint.includes(error)) });
    } catch (error) {
      report({ ...about, error: message(error) });
    } finally {
      git(root, "checkout", "--", "api", "src", "migrations", "public");
      rmSync(join(cache, "records"), { recursive: true, force: true });
      cpSync(join(saved, "records"), join(cache, "records"), { recursive: true });
      cpSync(join(saved, "clean.json"), lintCache);
    }
  }
}

// --- command line --------------------------------------------------------------

async function main(argv: readonly string[]): Promise<number> {
  const value = (flag: string, fallback: string): string => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] ?? fallback : fallback);
  const root = resolve(value("--root", "."));
  if (root === TOOL_ROOT && !process.env.CI) {
    process.stderr.write("check-proof: this checks out commits and plants bugs, so point --root at a scratch clone\n");
    return 1;
  }
  const count = Number(value("--count", "10"));
  const [shard = 1, shards = 1] = value("--shard", "1/1").split("/").map(Number);
  const out = resolve(value("--out", "check-proof.jsonl"));
  mkdirSync(dirname(out), { recursive: true });
  let bad = 0;
  const report = (line: object): void => {
    const lists = ["missed", "lintMissed"].flatMap((key) => (Reflect.get(line, key) as string[] | undefined) ?? []);
    if (lists.length > 0 || "error" in line) bad += 1;
    appendFileSync(out, `${JSON.stringify(line)}\n`);
    process.stdout.write(`${JSON.stringify(line)}\n`);
  };
  const options: Options = { root, cache: join(root, "node_modules", ".cache", "forum-tests") };
  const from = Math.floor((count * (shard - 1)) / shards), to = Math.floor((count * shard) / shards);
  if (argv[0] === "replay") await replay(options, git(root, "rev-list", "--reverse", "-n", String(count), value("--tip", "HEAD")).split("\n").slice(from, to), report);
  else if (argv[0] === "seed") await seedBugs(options, to - from, `${value("--seed", "forum")}/${shard}`, report);
  else return 1;
  process.stdout.write(`check-proof: ${to - from} cases, ${bad} with a missed failure or an error\n`);
  return bad > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
