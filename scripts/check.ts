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

// The checks that have to pass before a PR, made quick enough to run at the
// end of every turn. scripts/check.sh installs the packages and starts this.
//
//   node scripts/check.ts           what the change can reach
//   node scripts/check.ts --full    everything, whatever changed
//
// Lint, licences, types and tests run side by side; lint waits for the type
// check because both write .tsbuild/. With no records (a fresh clone, CI) the
// quick check is the full check.

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(ROOT, "node_modules", ".cache", "forum-check");
const PASSED = join(CACHE, "passed.json");
const MAX_AGE_MS = 24 * 60 * 60 * 1000; // some tests look at the calendar
const PUBLISHED = ["origin/development", "origin/production"];

interface Step { name: string; command: string; args: string[] }
interface StepResult { name: string; ok: boolean; ms: number; output: string }

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
}

// What is at a path: a link's target, a file's content, or the reason there is
// neither (deleted, a folder).
function contentOf(path: string): string | Buffer {
  try { return `link ${readlinkSync(path)}`; } catch { /* not a link */ }
  try { return readFileSync(path); } catch (error) { return `none ${String(Reflect.get(Object(error), "code"))}`; }
}

// One hash for the commit plus every edit and new file on top of it.
function workTree(): { id: string; clean: boolean } | null {
  try {
    const changed = git("status", "--porcelain=v1", "-uall", "--no-renames", "-z").split("\0").filter(Boolean);
    const hash = createHash("sha256").update(process.version).update(git("rev-parse", "HEAD"));
    for (const line of changed) {
      hash.update(`\0${line}\0`).update(contentOf(join(ROOT, line.slice(3))));
    }
    return { id: hash.digest("hex"), clean: changed.length === 0 };
  } catch {
    return null; // not a git checkout: always check
  }
}

function alreadyChecked(tree: { id: string; clean: boolean }): string | null {
  try {
    const passed = JSON.parse(readFileSync(PASSED, "utf8")) as { id?: unknown; at?: unknown };
    const age = Date.now() - Number(passed.at);
    if (passed.id === tree.id && age >= 0 && age < MAX_AGE_MS) return "nothing changed since the last check passed";
  } catch { /* no pass on record */ }
  if (!tree.clean) return null;
  const published = PUBLISHED.some((branch) => {
    try { git("merge-base", "--is-ancestor", "HEAD", branch); return true; } catch { return false; }
  });
  return published ? "no changes on top of a published branch" : null;
}

function run({ name, command, args }: Step): Promise<StepResult> {
  return new Promise((done) => {
    const started = performance.now();
    const chunks: Buffer[] = [];
    const child = spawn(command, args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => chunks.push(chunk));
    const finish = (ok: boolean, extra = ""): void =>
      done({ name, ok, ms: Math.round(performance.now() - started), output: Buffer.concat(chunks).toString("utf8") + extra });
    child.on("error", (error) => finish(false, error.message));
    child.on("close", (code) => finish(code === 0));
  });
}

const script = (name: string, file: string, ...args: string[]): Step =>
  ({ name, command: process.execPath, args: ["--no-warnings", join("scripts", file), ...args] });

// Runs steps one after the other and stops at the first that fails.
async function inOrder(...steps: Step[]): Promise<StepResult[]> {
  const results: StepResult[] = [];
  for (const step of steps) {
    const result = await run(step);
    results.push(result);
    if (!result.ok) break;
  }
  return results;
}

// One line per check, so its real speed can be read back later.
function logTime(entry: Record<string, unknown>): void {
  const dir = process.env.FORUM_CHECK_LOG ?? CACHE;
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, `check-times-${hostname()}.jsonl`), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  } catch (error) {
    process.stderr.write(`check: couldn't log the time: ${error instanceof Error ? error.message : String(error)}\n`);
  }
}

async function main(argv: readonly string[]): Promise<number> {
  const started = performance.now();
  const full = argv.includes("--full");
  const all = full ? ["--all"] : [];
  const tree = workTree();
  const skip = tree && !full ? alreadyChecked(tree) : null;
  if (skip) {
    logTime({ ms: Math.round(performance.now() - started), ok: true, skipped: true });
    process.stdout.write(`check: skipped, ${skip}\n`);
    return 0;
  }
  const results = (await Promise.all([
    inOrder({ name: "types", command: "pnpm", args: ["run", "typecheck"] }, script("lint", "lint-changed.ts", ...all)),
    inOrder(script("licences", "run-licensee.ts")),
    inOrder(script("browser libraries", "vendor-fetch.ts"), script("tests", "affected-tests.ts", ...all)),
  ])).flat();
  for (const { name, ok, ms, output } of results) {
    process.stdout.write(`== ${name}: ${ok ? "passed" : "FAILED"} in ${(ms / 1000).toFixed(1)} s\n${output.trim() ? `${output.trim()}\n` : ""}`);
  }
  const failed = results.filter((result) => !result.ok).map((result) => result.name);
  const ms = Math.round(performance.now() - started);
  logTime({ ms, ok: failed.length === 0, skipped: false, full, steps: Object.fromEntries(results.map((result) => [result.name, result.ms])) });
  if (failed.length > 0) {
    process.stdout.write(`\ncheck: failed: ${failed.join(", ")} (${(ms / 1000).toFixed(1)} s)\n`);
    return 1;
  }
  // Only remember the pass if nobody edited anything while it ran.
  if (tree && workTree()?.id === tree.id) {
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(PASSED, JSON.stringify({ id: tree.id, at: Date.now() }));
  }
  process.stdout.write(`check: everything passed in ${(ms / 1000).toFixed(1)} s\n`);
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
