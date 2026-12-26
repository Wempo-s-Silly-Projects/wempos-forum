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

/* global console, process */
// Would the referee notice what the old tests notice? Takes a seeded random
// sample of the old tests and, for each, looks for a one-line change to the
// server code that makes that very test fail. The changes are written as
// patches for `referee.js mutants`; tests no server line can fail (browser
// code, checks on the source text) are listed as out of reach.
//
//   node referee/bin/old-tests.js --tree <checkout with node_modules>
//     --out <dir> [--count 200] [--seed 20261226] [--workers 3] [--tries 25]
import { execFile } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TEST_TIMEOUT_MS = 60_000;
const SUITE_TIMEOUT_MS = 20 * 60_000;
const REPORTER = `export default async function* (source) {
  for await (const { type, data } of source) {
    if (type === "test:pass" || type === "test:fail") yield JSON.stringify({ ok: type === "test:pass", name: data.name, file: data.file, nesting: data.nesting, skip: Boolean(data.skip ?? data.todo), type: data.details?.type, error: String(data.details?.error?.cause?.message ?? data.details?.error?.message ?? "").slice(0, 300) }) + "\\n";
  }
}`;

const UNSOLVED = "no change made it fail";

// One small change each: the slips a rewrite makes.
const CHANGES = [
  [/HttpError\((4\d\d)/, (all, status) => all.replace(status, status === "404" ? "403" : "404")],
  [/ >= /, () => " > "], [/ <= /, () => " < "], [/ < /, () => " <= "], [/ > /, () => " >= "],
  [/ === /, () => " !== "], [/ !== /, () => " === "], [/ && /, () => " || "], [/ \|\| /, () => " && "],
  [/ DESC/, () => " ASC"], [/ AND NOT /, () => " AND "], [/ LIMIT 1\b/, () => " LIMIT 0"],
  [/\.trim\(\)/, () => ""], [/\.toLowerCase\(\)/, () => ""], [/return true;/, () => "return false;"], [/return false;/, () => "return true;"],
  [/return null;/, () => "return undefined;"], [/\bif \(!/, () => "if ("], [/ \+ 1\b/, () => " + 2"], [/ - 1\b/, () => " - 2"],
  [/^(\s*)await [\w.]+\(.*\);$/, (all, indent) => indent], [/"([a-z][a-z ,.']{6,})"/, (all, text) => `"${text}x"`],
  [/ = (\d+);/, (all, number) => ` = ${Number(number) + 1};`], [/\b(\w+): (\w+\.\w+)/, (all, key) => `${key}: null`],
];

const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1];
};

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export function seededPicker(seed0) {
  let seed = seed0 >>> 0;
  return (length) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * length);
  };
}

export function shuffled(list, pick) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = pick(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function run(tree, args, env = {}) {
  return new Promise((done) => {
    execFile(process.execPath, ["--no-warnings", ...args], { cwd: tree, env: { ...process.env, ...env }, timeout: args.includes("--test") ? SUITE_TIMEOUT_MS : TEST_TIMEOUT_MS, maxBuffer: 1 << 28 },
      (error, stdout) => done(stdout.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line))));
  });
}

const exactly = (name) => `^${name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`;
const runOne = (tree, reporter, test, env) => run(tree, ["--test-reporter", reporter, "--test-name-pattern", exactly(test.name), test.file], env);

// Server lines this one test ran, from V8's own coverage. Node strips types
// in place, so offsets match the source.
export function linesRun(coverage, tree) {
  const found = [];
  for (const script of coverage.result) {
    if (!script.url.startsWith("file://")) continue;
    const file = relative(tree, fileURLToPath(script.url));
    if (!/^(api\/|worker\.ts$|constants\.ts$)/.test(file)) continue;
    const text = readFileSync(join(tree, file), "utf8");
    const ran = new Uint8Array(text.length);
    for (const fn of script.functions) {
      if (fn.functionName === "" && fn.ranges[0].startOffset === 0) continue; // the module itself
      for (const range of fn.ranges) ran.fill(range.count > 0 ? 1 : 0, range.startOffset, range.endOffset);
    }
    let offset = 0;
    text.split("\n").forEach((line, index) => {
      const start = offset + (line.length - line.trimStart().length);
      if (line.trim() && ran[start]) found.push({ file, index, line });
      offset += line.length + 1;
    });
  }
  return found;
}

export function changesFor(lines) {
  const out = [];
  for (const at of lines) {
    if (/^\s*(?:\/\/|\*|import|type|interface)/.test(at.line) || at.line.includes("console.")) continue;
    for (const [pattern, change] of CHANGES) {
      const next = at.line.replace(pattern, change);
      if (next !== at.line) out.push({ ...at, next });
    }
  }
  return out;
}

async function findBreak(tree, reporter, test, pick, tries) {
  const dir = mkdtempSync(join(tmpdir(), "referee-cov-"));
  try {
    const clean = await runOne(tree, reporter, test, { NODE_V8_COVERAGE: dir });
    if (!clean.some((result) => result.name === test.name && result.ok)) return { status: "does not pass alone" };
    const lines = readdirSync(dir).flatMap((name) => linesRun(JSON.parse(readFileSync(join(dir, name), "utf8")), tree));
    const candidates = shuffled(changesFor(lines), pick);
    if (candidates.length === 0) return { status: "no server code" };
    for (const change of candidates.slice(0, tries)) {
      const path = join(tree, change.file);
      const before = readFileSync(path, "utf8");
      const rows = before.split("\n");
      rows[change.index] = change.next;
      writeFileSync(path, rows.join("\n"));
      const results = await runOne(tree, reporter, test);
      writeFileSync(path, before);
      const failed = results.find((result) => result.name === test.name && !result.ok);
      if (failed) return { status: "broken", change, error: failed.error };
    }
    return { status: UNSOLVED, tried: Math.min(tries, candidates.length) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const patchText = ({ file, index, line, next }) => `--- a/${file}\n+++ b/${file}\n@@ -${index + 1},1 +${index + 1},1 @@\n-${line}\n+${next}\n`;

async function main() {
  const tree = resolve(arg("tree"));
  const out = resolve(arg("out"));
  const seed = Number(arg("seed", "20261226"));
  mkdirSync(join(out, "patches"), { recursive: true });
  const reporter = join(out, "reporter.mjs");
  writeFileSync(reporter, REPORTER);
  const listFile = join(out, "all-tests.json");
  let listed = readJson(listFile);
  if (!listed) {
    const results = await run(tree, ["--test", "--test-reporter", reporter, `--test-concurrency=${arg("workers", "3")}`]);
    listed = results.map((r) => ({ ...r, file: r.file && relative(tree, r.file) }));
    writeFileSync(listFile, JSON.stringify(listed));
  }
  const all = listed.filter((r) => r.nesting === 0 && r.type !== "suite" && !r.skip && r.file);
  const failing = all.filter((r) => !r.ok);
  console.log(`${all.length} old tests, ${failing.length} fail on the unchanged code`);
  for (const r of failing.slice(0, 10)) console.log(`  ${r.file}: ${r.name.slice(0, 90)} :: ${r.error.split("\n")[0].slice(0, 120)}`);
  const sample = shuffled(all.filter((r) => r.ok), seededPicker(seed)).slice(0, Number(arg("count", "200")));
  // Run again with more --tries: only the unsolved ones are looked at again.
  const sampleFile = join(out, "sample.json");
  const earlier = readJson(sampleFile) ?? [];
  const results = new Array(sample.length);
  let next = 0;
  await Promise.all(Array.from({ length: Number(arg("workers", "3")) }, async (_, worker) => {
    const copy = join(out, `tree-${worker}`);
    rmSync(copy, { recursive: true, force: true });
    cpSync(tree, copy, { recursive: true, verbatimSymlinks: true });
    while (next < sample.length) {
      const at = next;
      next += 1;
      const id = `o${String(at + 1).padStart(3, "0")}`;
      if (earlier[at] && earlier[at].status !== UNSOLVED) {
        results[at] = earlier[at];
        continue;
      }
      const found = await findBreak(copy, reporter, sample[at], seededPicker(seed + at), Number(arg("tries", "25")));
      if (found.change) writeFileSync(join(out, "patches", `${id}.patch`), patchText(found.change));
      results[at] = { id, file: sample[at].file, name: sample[at].name, ...found };
      console.log(`${id} ${found.status} ${basename(sample[at].file)}`);
    }
    rmSync(copy, { recursive: true, force: true });
  }));
  writeFileSync(sampleFile, JSON.stringify(results, null, 1));
  const count = {};
  for (const { status } of results) count[status] = (count[status] ?? 0) + 1;
  console.log(JSON.stringify(count));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
