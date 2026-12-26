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

/* global process, console */
// Mutant hunting: does the referee notice a seeded behaviour change? Each
// patch is applied to a copy of the baseline build, the copy replays the
// case list, and the hunt stops at the first difference from the baseline
// recordings. The score is caught / total. With --quiet only counts and
// ids are printed, so a held-out set stays unseen by the referee's builders.
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { affectedChecks } from "./coverage.js";

const HERE = dirname(fileURLToPath(import.meta.url));

function runChild(jobFile) {
  const child = spawn(process.execPath, ["--no-warnings", "--stack-size=4000", join(HERE, "runner.js"), jobFile], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-3000); });
  const done = new Promise((resolve) => child.on("exit", (code) => resolve({ code, stderr })));
  return { child, done };
}

export async function hunt({ baseDir, templatesDir, casesFile, baselineRun, patchFile, workDir, shards = Math.max(1, Math.min(cpus().length, 8)) }) {
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });
  const buildDir = join(workDir, "build");
  cpSync(baseDir, buildDir, { recursive: true, verbatimSymlinks: true });
  try {
    // Not `git apply`: inside the repo's work folder it would silently skip
    // every path outside the current directory and apply nothing.
    execFileSync("patch", ["-p1", "--forward", "--batch", "-i", resolve(patchFile)], { cwd: buildDir, stdio: "pipe" });
  } catch (error) {
    return { status: "patch did not apply", detail: String(error.stderr ?? error).slice(0, 300) };
  }
  const started = Date.now();
  const patch = readFileSync(patchFile, "utf8");
  const affected = affectedChecks(baseDir, join(baselineRun, "functions"), patch);
  if (affected?.length === 0) return { status: "missed", played: 0, seconds: 0 };
  const only = affected ? join(workDir, "only.json") : null;
  if (only) writeFileSync(only, JSON.stringify(affected));
  const touched = [...patch.matchAll(/^\+\+\+ b\/(\S+)/gm)].map((match) => match[1]);
  const children = [];
  for (let shard = 0; shard < shards; shard += 1) {
    const job = { buildDir, templatesDir, casesFile, shard, shards, touched, only, inventory: join(dirname(casesFile), "inventory.json"), out: join(workDir, `shard-${shard}.jsonl`), baseline: join(baselineRun, "recordings.jsonl") };
    const jobFile = join(workDir, `shard-${shard}.job.json`);
    writeFileSync(jobFile, JSON.stringify(job));
    children.push({ job, ...runChild(jobFile) });
  }
  const result = await new Promise((resolve) => {
    let left = children.length;
    const failures = [];
    for (const entry of children) {
      entry.done.then(({ code, stderr }) => {
        if (code === 3) {
          for (const other of children) if (other !== entry) other.child.kill("SIGKILL");
          resolve({ status: "caught", first: JSON.parse(readFileSync(entry.job.out + ".first-diff.json", "utf8")) });
          return;
        }
        if (code !== 0 && code !== null) failures.push(stderr);
        left -= 1;
        if (left === 0) resolve(failures.length ? { status: "build failed", detail: failures[0].slice(-600) } : { status: "missed" });
      });
    }
  });
  rmSync(buildDir, { recursive: true, force: true });
  // Close to a gigabyte per missed change: nobody reads these again.
  for (const { job } of children) rmSync(job.out, { force: true });
  return { ...result, played: affected?.length ?? "all", seconds: (Date.now() - started) / 1000 };
}

export function patchesIn(dir) {
  return readdirSync(dir).filter((name) => name.endsWith(".patch")).sort().map((name) => join(dir, name));
}

// A change that only makes the page blow up is an easy catch, so it is
// counted apart: the first difference is a new 500 or an exception.
export function isCrash(first) {
  return Boolean(first?.diffs.some((diff) => (diff.path === "status" && diff.after === 500 && diff.before !== 500) || (diff.path === "threw" && diff.after !== null)));
}

export async function huntAll({ patchDir, quiet, ...common }) {
  const results = [];
  for (const patchFile of patchesIn(patchDir)) {
    const id = patchFile.split("/").pop().replace(/\.patch$/, "");
    const result = await hunt({ ...common, patchFile, workDir: join(common.workRoot, id) });
    results.push({ id, ...result, crashed: isCrash(result.first) });
    const line = quiet ? `${id} ${result.status}${isCrash(result.first) ? " (crash)" : ""}` : `${id} ${result.status}${result.first ? ` at ${result.first.case.id} :: ${result.first.diffs[0].path}` : ""}${result.detail ? " :: " + result.detail : ""}`;
    console.log(line);
  }
  const scored = results.filter((r) => r.status === "caught" || r.status === "missed");
  const caught = scored.filter((r) => r.status === "caught").length;
  const crashes = scored.filter((r) => r.crashed).length;
  return { results, caught, crashes, scored: scored.length, rate: scored.length ? caught / scored.length : 0 };
}
