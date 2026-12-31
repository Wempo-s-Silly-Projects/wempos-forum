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
//   node scripts/check.js           what the change can reach
//   node scripts/check.js --full    everything, whatever changed
//
// Lint, licences and tests run side by side. The tests are both runs, `pnpm test`
// and `pnpm run test:server`. With no records (a fresh clone, CI) the quick check
// is the full check.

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

function git(...args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
}

// What is at a path: a link's target, a file's content, or the reason there is
// neither (deleted, a folder).
function contentOf(path) {
  try { return `link ${readlinkSync(path)}`; } catch { /* not a link */ }
  try { return readFileSync(path); } catch (error) { return `none ${String(Reflect.get(Object(error), "code"))}`; }
}

// One hash for the commit plus every edit and new file on top of it.
function workTree() {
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

function passedBefore(tree) {
  try {
    const passed = JSON.parse(readFileSync(PASSED, "utf8"));
    const age = Date.now() - Number(passed.at);
    return passed.id === tree.id && age >= 0 && age < MAX_AGE_MS;
  } catch {
    return false; // no pass on record
  }
}

function isPublished(tree) {
  if (!tree.clean) return false;
  return PUBLISHED.some((branch) => {
    try { git("merge-base", "--is-ancestor", "HEAD", branch); return true; } catch { return false; }
  });
}

function run({ name, command, args }) {
  return new Promise((done) => {
    const started = performance.now();
    const chunks = [];
    const child = spawn(command, args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stderr.on("data", (chunk) => chunks.push(chunk));
    const finish = (ok, extra = "") =>
      done({ name, ok, ms: Math.round(performance.now() - started), output: Buffer.concat(chunks).toString("utf8") + extra });
    child.on("error", (error) => finish(false, error.message));
    child.on("close", (code) => finish(code === 0));
  });
}

const script = (name, file, ...args) =>
  ({ name, command: process.execPath, args: ["--no-warnings", join("scripts", file), ...args] });

// One line per check, so its real speed can be read back later.
function logTime(entry) {
  const dir = process.env.FORUM_CHECK_LOG ?? CACHE;
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, `check-times-${hostname()}.jsonl`), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  } catch (error) {
    process.stderr.write(`check: couldn't log the time: ${error instanceof Error ? error.message : String(error)}\n`);
  }
}

async function main(argv) {
  const started = performance.now();
  // On GitHub always everything: a cache of records there must never turn it into the quick check.
  const full = argv.includes("--full") || Boolean(process.env.CI);
  const tree = workTree();
  if (tree && !full && isPublished(tree)) {
    logTime({ ms: Math.round(performance.now() - started), ok: true, skipped: true });
    process.stdout.write("check: skipped, no changes on top of a published branch\n");
    return 0;
  }
  // The same files give the same lint and licences. The tests are asked again:
  // each knows what it depends on that git doesn't see (packages, settings, its
  // own last pass), and with none of that changed this takes a moment.
  const same = tree !== null && !full && passedBefore(tree);
  if (same) process.stdout.write("check: lint and licences skipped, nothing changed since they passed\n");
  const results = await Promise.all([
    { name: "lint", command: process.execPath, args: ["node_modules/eslint/bin/eslint.js", "."] },
    script("licences", "check-licenses.js"),
    script("tests", "affected-tests.js", ...(full ? ["--all"] : [])),
  ].filter(({ name }) => !same || name === "tests").map(run));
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
  if (tree && !same && workTree()?.id === tree.id) {
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(PASSED, JSON.stringify({ id: tree.id, at: Date.now() }));
  }
  process.stdout.write(`check: everything passed in ${(ms / 1000).toFixed(1)} s\n`);
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
