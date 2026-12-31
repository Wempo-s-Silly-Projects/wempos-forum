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
// scripts/affected-tests.js (records, selection) with every test file run
// plainly, with no recorder, each the normal way and the self-hosted way:
//
//   node scripts/check-proof.js replay --count 500 --shard 1/12
//       walks the last commits in order, keeping records from one to the next
//       the way a real session does. The weeks when the forum was TypeScript are
//       left out: this doesn't read it
//   node scripts/check-proof.js seed --count 300 --shard 1/12 --seed TEXT
//       plants one random bug at a time in api/, public/js/, migrations/ or
//       public/locales/; the places come from the seed, so pick one afterwards
//
// It checks out commits and edits files in --root (a scratch clone, never your
// working copy) and writes one JSON line per case to --out.

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findTests, finished, plan, runJobs, runsOf } from "./affected-tests.js";

const TOOL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FAILED_TEST = /^\s*✖ (.+?) \([\d.]+ms\)/gm;
const RETRIES = 4;

const names = (output) => [...new Set([...output.matchAll(FAILED_TEST)].map((match) => match[1] ?? ""))].sort();

const SERVER = " (server)"; // how affected-tests.js marks a test's self-hosted run

function runPlain(root, label) {
  const file = label.replace(SERVER, "");
  const env = label === file ? process.env : { ...process.env, FORUM_TEST_RUNTIME: "server" };
  return finished(spawn(process.execPath, ["--no-warnings", "--test-reporter=spec", file], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] }));
}

// Both give: what failed ("tests/a.test.js" or "tests/a.test.js (server)") -> names of its failing tests.
async function fullFailures(root, labels) {
  const failures = new Map();
  const queue = [...labels];
  await Promise.all(Array.from({ length: availableParallelism() }, async () => {
    for (let label = queue.shift(); label !== undefined; label = queue.shift()) {
      const { passed, output } = await runPlain(root, label);
      if (!passed) failures.set(label, names(output));
    }
  }));
  return failures;
}

async function fastFailures(options, files) {
  const runs = runsOf(options);
  const outcomes = await runJobs(runs, plan(runs, files));
  return {
    runs: runs.length, selected: new Set(outcomes.map(({ file }) => file)).size,
    failures: new Map(outcomes.filter((outcome) => !outcome.passed).map((outcome) => [outcome.label, names(outcome.output)])),
  };
}

// A difference only counts if it stays: a test that fails now and then by
// itself is reported as flaky, with its name, and never dropped in silence.
// `fast` is what failed in the quick check and `again` what failed in each new
// plain run: the names of the tests, or null when the file passed.
export function verdict(fast, again) {
  const steady = (again[0] ?? []).filter((name) => again.every((failed) => failed?.includes(name)));
  if (again.every((failed) => failed !== null) && (fast === null || steady.some((name) => !fast.includes(name)))) return "missed";
  const never = (fast ?? []).some((name) => again.every((failed) => !failed?.includes(name)));
  return fast !== null && (never || again.every((failed) => failed === null)) ? "extra" : "flaky";
}

async function settle(options, label, fast) {
  const again = [];
  for (let attempt = 0; attempt < RETRIES; attempt += 1) {
    const { passed, output } = await runPlain(options.root, label);
    again.push(passed ? null : names(output));
  }
  return verdict(fast, again);
}

async function compare(options) {
  const files = findTests(options.root);
  const t0 = performance.now();
  const fast = await fastFailures(options, files);
  const t1 = performance.now();
  const full = await fullFailures(options.root, fast.runs > 1 ? files.flatMap((file) => [file, file + SERVER]) : files);
  const t2 = performance.now();
  const found = { missed: [], extra: [], flaky: [] };
  for (const file of new Set([...fast.failures.keys(), ...full.keys()])) {
    const inFast = fast.failures.get(file), inFull = full.get(file);
    if (inFast && inFull && inFast.join("\0") === inFull.join("\0")) continue;
    const both = inFast && inFull ? ` (the quick check: ${inFast.join(" | ")})` : "";
    found[await settle(options, file, inFast ?? null)].push(`${file}: ${(inFull ?? inFast ?? []).join(" | ")}${both}`);
  }
  return { selected: fast.selected, total: files.length, fastMs: Math.round(t1 - t0), fullMs: Math.round(t2 - t1), failures: full.size, ...found };
}

// --- replay ------------------------------------------------------------------

const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] }).trim();

// Some old commits have a lockfile that doesn't fit their package.json. Any
// packages will do for those: both sides of the comparison get the same ones.
function install(root) {
  const pnpm = (...args) => execFileSync("pnpm", ["install", ...args], { cwd: root, stdio: "pipe" });
  try {
    pnpm("--frozen-lockfile");
  } catch (error) {
    if (!String(error.stdout).includes("OUTDATED_LOCKFILE")) throw error;
    pnpm("--no-frozen-lockfile");
  }
}

function prepare(root, state) {
  const hash = createHash("sha256");
  for (const name of ["pnpm-lock.yaml", "package.json"]) hash.update(readFileSync(join(root, name)));
  const lock = hash.digest("hex");
  if (lock === state.lock) return;
  install(root);
  git(root, "checkout", "--", "."); // pnpm tidies pnpm-workspace.yaml
  state.lock = lock;
}

// What a commit's own "test" command does before the tests, such as "node
// scripts/vendor-fetch.mjs && node --test". Without it those tests fail on both
// sides, and a comparison of two broken tests proves nothing.
export function stepsBeforeTests(packageJson) {
  const steps = String(JSON.parse(packageJson).scripts?.test ?? "").split(" && ");
  const tests = steps.findIndex((step) => /\bnode\b.* --test\b/.test(step));
  return steps.slice(0, Math.max(tests, 0));
}

function getReady(root) {
  for (const step of stepsBeforeTests(readFileSync(join(root, "package.json"), "utf8"))) {
    execFileSync("sh", ["-c", step], { cwd: root, stdio: "pipe" });
  }
}

// The Worker was worker.mjs once, then TypeScript for a while, and is worker.js now.
function isPlainJavaScript(root, commit) {
  const files = git(root, "ls-tree", "--name-only", commit).split("\n");
  return ["worker.js", "worker.mjs"].some((name) => files.includes(name)) && !files.includes("worker.ts");
}

function lastPlainCommits(root, tip, count) {
  const found = [];
  for (const commit of git(root, "rev-list", tip).split("\n")) {
    if (isPlainJavaScript(root, commit)) found.unshift(commit);
    if (found.length === count) break;
  }
  return found;
}

const message = (error) => (error instanceof Error ? error.message : String(error)).slice(0, 500);

async function replay(options, shard, report) {
  const { root } = options;
  const state = { lock: "" };
  const go = (commit) => {
    git(root, "checkout", "--force", "--detach", commit);
    git(root, "clean", "-fd");
    prepare(root, state);
    getReady(root);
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

function random(seed) {
  let counter = 0;
  return () => createHash("sha256").update(`${seed}:${counter++}`).digest().readUInt32BE(0) / 2 ** 32;
}

const CODE_EDITS = [
  ["=== to !==", / === /, " !== "], ["!== to ===", / !== /, " === "], ["&& to ||", / && /, " || "], ["|| to &&", / \|\| /, " && "],
  ["< to <=", / < /, " <= "], ["> to >=", / > /, " >= "], ["+ to -", / \+ /, " - "], ["true to false", /\btrue\b/, "false"], ["false to true", /\bfalse\b/, "true"],
  ["number + 1", /(?<![\w.#-])(\d{1,6})(?![\w.])/, "($1 + 1)"], ["await dropped", /\bawait /, ""], ["negation dropped", /\(!(?=\w)/, "("],
  ["async dropped", /\basync (?=function|\()/, ""], ["async added", /^export function /, "export async function "], ["early return", /^( {2,})return .+;$/, "$1return;"],
  ["statement deleted", /^ {2,}[\w.]+\(.*\);$/, ""], ["SQL word", /\b(ASC|DESC)\b/, "ASC, 1"], ["text changed", /"([a-z][a-z_ ]{3,})"/, '"$1x"'],
];
const SQL_EDITS = [
  ["NOT NULL dropped", / NOT NULL/, ""], ["default changed", /DEFAULT (\d+)/, "DEFAULT 7$1"], ["UNIQUE dropped", /\bUNIQUE\b/, ""], ["index column", /\bDESC\b/, "ASC"],
  ["table renamed", /CREATE (TABLE|INDEX|TRIGGER)( IF NOT EXISTS)? (\w+)/, "CREATE $1$2 $3_x"], ["condition flipped", / = (?=[\w'(])/, " <> "], ["cascade dropped", / ON DELETE CASCADE/, ""],
];
const LOCALE_EDITS = [
  ["key renamed", /^(\s*")([^"]+)(": )/, "$1$2x$3"], ["value emptied", /(": )".+"/, '$1""'], ["placeholder broken", /\{(\w+)\}/, "{$1x}"],
  ["markup added", /(": ")/, "$1<b>"], ["comma lost", /,$/, ""], ["value changed", /(": ")/, "$1zz "],
];
const PLACES = [
  { pattern: /^api\/.*\.js$/, edits: CODE_EDITS, share: 0.45 },
  { pattern: /^public\/js\/(?!vendor\/).*\.js$/, edits: CODE_EDITS, share: 0.3 },
  { pattern: /^migrations\/.*\.sql$/, edits: SQL_EDITS, share: 0.1 },
  { pattern: /^public\/locales\/.*\.json$/, edits: LOCALE_EDITS, share: 0.15 },
];

export function plantBug(root, files, next) {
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

async function seedBugs(options, count, seed, report) {
  const { root, cache } = options;
  const next = random(seed);
  const files = git(root, "ls-files").split("\n");
  const saved = join(cache, "..", "forum-proof-saved");
  const records = ["records", "records-server"];
  const copyRecords = (from, to) => {
    for (const folder of records) {
      rmSync(join(to, folder), { recursive: true, force: true });
      cpSync(join(from, folder), join(to, folder), { recursive: true });
    }
  };
  prepare(root, { lock: "" });
  await fastFailures(options, findTests(root));
  copyRecords(cache, saved);
  for (let index = 0; index < count; index += 1) {
    const { text, ...about } = plantBug(root, files, next);
    try {
      writeFileSync(join(root, about.path), text);
      report({ ...about, ...await compare(options) });
    } catch (error) {
      report({ ...about, error: message(error) });
    } finally {
      git(root, "checkout", "--", "api", "migrations", "public");
      copyRecords(saved, cache);
    }
  }
}

// --- command line --------------------------------------------------------------

// How many cases, and which share of them ("2/12"); null when that makes no sense.
export function shareOf(countText, shareText) {
  const [, shard, shards] = /^(\d+)\/(\d+)$/.exec(shareText)?.map(Number) ?? [];
  const count = Number(countText);
  return Number.isInteger(count) && count > 0 && shard >= 1 && shard <= shards ? { count, shard, shards } : null;
}

async function main(argv) {
  const value = (flag, fallback) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] ?? fallback : fallback);
  const root = resolve(value("--root", "."));
  if (root === TOOL_ROOT && !process.env.CI) {
    process.stderr.write("check-proof: this checks out commits and plants bugs, so point --root at a scratch clone\n");
    return 1;
  }
  const share = shareOf(value("--count", "10"), value("--shard", "1/1"));
  if (!share) {
    process.stderr.write("check-proof: --count takes a whole number above 0, and --shard one like 2/12\n");
    return 1;
  }
  const { count, shard, shards } = share;
  const out = resolve(value("--out", "check-proof.jsonl"));
  mkdirSync(dirname(out), { recursive: true });
  let bad = 0;
  const report = (line) => {
    if (line.missed?.length > 0 || "error" in line) bad += 1;
    appendFileSync(out, `${JSON.stringify(line)}\n`);
    process.stdout.write(`${JSON.stringify(line)}\n`);
  };
  const options = { root, cache: join(root, "node_modules", ".cache", "forum-tests") };
  const commits = argv[0] === "replay" ? lastPlainCommits(root, value("--tip", "HEAD"), count) : [];
  const total = argv[0] === "replay" ? commits.length : count;
  const from = Math.floor((total * (shard - 1)) / shards), to = Math.floor((total * shard) / shards);
  if (total === 0) {
    process.stderr.write("check-proof: no commits to replay\n");
    return 1;
  }
  if (argv[0] === "replay") await replay(options, commits.slice(from, to), report);
  else if (argv[0] === "seed") await seedBugs(options, to - from, `${value("--seed", "forum")}/${shard}`, report);
  else return 1;
  process.stdout.write(`check-proof: ${to - from} cases, ${bad} with a missed failure or an error\n`);
  return bad > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
