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

// Proves the safeguard list: for every row in
// docs/online-safety/source/safeguards.json, its test has to pass on the code
// as it is and fail once the row's `proof` takes the safeguard out. Runs in
// throwaway copies of the working tree, never in the tree itself.
//
//   pnpm run safety:prove                    # every row
//   pnpm run safety:prove --id S-csrf        # one row (repeat --id for more)
//   pnpm run safety:prove --jobs 2           # fewer at a time
//
// `--source DIR` adds the rows of another folder, like safety:file does.

import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs, promisify } from "node:util";
import { ROOT, checkRegistry, foldersFrom, loadRegistry, type Safeguard } from "./online-safety.ts";

const run = promisify(execFile);
const TEST_TIMEOUT_MS = 180_000;
const MAX_OUTPUT = 32 * 1024 * 1024;
const MAX_JOBS = 6;
const VENDOR_DIR = "public/js/vendor";

interface Ran { readonly output: string; readonly passed: number; readonly failed: number }

async function node(args: readonly string[], cwd: string): Promise<{ ok: boolean; output: string }> {
  // The test runner marks its children; a fresh run must not look like one.
  const env = { ...process.env, NODE_TEST_CONTEXT: undefined };
  try {
    const { stdout, stderr } = await run(process.execPath, [...args], { cwd, env, timeout: TEST_TIMEOUT_MS, maxBuffer: MAX_OUTPUT });
    return { ok: true, output: stdout + stderr };
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, output: `${failed.stdout ?? ""}${failed.stderr ?? ""}` || String(failed.message) };
  }
}

const count = (output: string, name: string): number => Number(output.match(new RegExp(`^# ${name} ([0-9]+)$`, "m"))?.[1] ?? 0);

async function runTest(row: Safeguard, cwd: string): Promise<Ran> {
  const exact = `^${row.test.name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`;
  const { output } = await node(["--test", "--test-reporter=tap", `--test-name-pattern=${exact}`, row.test.file], cwd);
  return { output, passed: count(output, "pass"), failed: count(output, "fail") };
}

const tail = (output: string): string => output.split("\n").filter((line) => line.trim()).slice(0, 40).join("\n");

// null when the row is proven, else what went wrong.
async function prove(row: Safeguard, cwd: string): Promise<string | null> {
  const before = await runTest(row, cwd);
  if (before.passed < 1 || before.failed > 0) return `the test doesn't pass on the code as it is\n${tail(before.output)}`;
  const path = join(cwd, row.proof.file);
  const original = readFileSync(path, "utf8");
  try {
    writeFileSync(path, original.replace(row.proof.find, () => row.proof.replace));
    if (/\.(?:ts|js|mjs)$/.test(path)) {
      const parsed = await node(["--check", path], cwd);
      if (!parsed.ok) return `the changed file doesn't parse\n${tail(parsed.output)}`;
    }
    const after = await runTest(row, cwd);
    if (after.failed < 1) return "the test still passes without the safeguard";
    if (!after.output.includes("ERR_ASSERTION")) return `the test broke instead of failing an assertion\n${tail(after.output)}`;
    return null;
  } finally {
    writeFileSync(path, original);
  }
}

async function copyTree(files: readonly string[], into: string): Promise<void> {
  for (const file of files) {
    if (!existsSync(join(ROOT, file))) continue;
    mkdirSync(dirname(join(into, file)), { recursive: true });
    cpSync(join(ROOT, file), join(into, file), { verbatimSymlinks: true });
  }
  // Git ignores the downloaded browser libraries, but some tests import them.
  if (existsSync(join(ROOT, VENDOR_DIR))) cpSync(join(ROOT, VENDOR_DIR), join(into, VENDOR_DIR), { recursive: true });
  symlinkSync(join(ROOT, "node_modules"), join(into, "node_modules"), "dir");
}

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((arg) => arg !== "--");
  const { values } = parseArgs({ args, options: { id: { type: "string", multiple: true }, jobs: { type: "string" }, source: { type: "string" } } });
  const registry = loadRegistry(values.source ? foldersFrom({ source: values.source, out: values.source }) : undefined);
  const problems = checkRegistry(registry);
  if (problems.length) throw new Error(`fix the registry first (pnpm run safety:file):\n${problems.join("\n")}`);
  const unknown = (values.id ?? []).filter((id) => !registry.safeguards.some((row) => row.id === id));
  if (unknown.length) throw new Error(`no such row: ${unknown.join(", ")}`);
  const rows = registry.safeguards.filter((row) => !values.id || values.id.includes(row.id));
  const wanted = Number(values.jobs ?? Math.min(MAX_JOBS, availableParallelism()));
  if (!Number.isInteger(wanted) || wanted < 1) throw new Error("--jobs has to be a whole number, 1 or more");

  const { stdout } = await run("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, maxBuffer: MAX_OUTPUT });
  const files = stdout.split("\0").filter(Boolean);
  const temp = mkdtempSync(join(tmpdir(), "online-safety-"));
  const queue = [...rows];
  const failures: string[] = [];
  try {
    await Promise.all(Array.from({ length: Math.min(wanted, rows.length) }, async (_, index) => {
      const cwd = join(temp, String(index));
      await copyTree(files, cwd);
      for (let row = queue.shift(); row; row = queue.shift()) {
        const problem = await prove(row, cwd);
        if (problem) failures.push(row.id);
        process.stdout.write(`${problem ? "NOT PROVEN" : "proven    "} ${row.id}${problem ? `: ${problem}` : ""}\n`);
      }
    }));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  process.stdout.write(`\n${rows.length - failures.length} of ${rows.length} proven\n`);
  if (failures.length) {
    process.stdout.write(`not proven: ${failures.sort().join(", ")}\n`);
    process.exitCode = 1;
  }
}

await main();
