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

/* global process */
// Builds on disk, and the recorder that runs a build in parallel runner
// processes and merges their recordings in catalogue order.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, rmSync, symlinkSync, writeFileSync, writeSync } from "node:fs";
import { cpus, homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { applyMigrations, migrationsIn, openDatabase } from "./d1.js";
import { readJsonLines, readLines } from "./lines.js";
import { mergeCoverage } from "./coverage.js";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REFEREE_DIR = resolve(HERE, "..");
export const REPO = resolve(REFEREE_DIR, "..");
// Outside the repo on purpose: whole builds are unpacked here, and inside it
// eslint, node --test and git apply would all pick those copies up.
export const WORK = resolve(process.env.REFEREE_WORK ?? join(homedir(), ".cache", "wempo-referee"));

function git(...args) {
  return execFileSync("git", ["-C", REPO, ...args], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
}

// A git ref becomes a plain copy of that commit (git archive), with the
// repo's node_modules linked in. A directory is used as it is.
const materialized = new Map();

// Each name is looked up once per process: development can move mid-run, and
// a self-check that fetched it twice would compare two different commits.
export function materialize(build) {
  if (!materialized.has(build)) materialized.set(build, unpack(build));
  return materialized.get(build);
}

function unpack(build) {
  if (existsSync(build) && existsSync(join(build, "api"))) return { dir: resolve(build), label: resolve(build), sha: null };
  // A branch name means the remote branch (what everyone sees), so fetch it
  // first; a sha or a local-only ref is used as given.
  let sha;
  try {
    if (!/^[0-9a-f]{7,40}$/.test(build) && !build.includes("/")) {
      try { execFileSync("git", ["-C", REPO, "fetch", "-q", "origin", build], { stdio: "ignore", timeout: 60000 }); } catch { /* offline */ }
    }
    sha = git("rev-parse", "--verify", "origin/" + build + "^{commit}");
  } catch {
    sha = git("rev-parse", "--verify", build + "^{commit}");
  }
  const dir = join(WORK, "builds", sha.slice(0, 12));
  if (!existsSync(join(dir, ".ready"))) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const tar = execFileSync("git", ["-C", REPO, "archive", sha], { maxBuffer: 1 << 30 });
    execFileSync("tar", ["-x", "-C", dir], { input: tar, maxBuffer: 1 << 30 });
    if (existsSync(join(REPO, "node_modules")) && !existsSync(join(dir, "node_modules"))) symlinkSync(join(REPO, "node_modules"), join(dir, "node_modules"));
    writeFileSync(join(dir, ".ready"), sha + "\n");
  }
  return { dir, label: build + "@" + sha.slice(0, 8), sha };
}

function runChild(job) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, ["--no-warnings", "--stack-size=4000", join(HERE, "runner.js"), job.jobFile], { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-4000); });
    child.on("exit", (code) => (code === 0 ? resolvePromise() : reject(new Error(`runner ${job.shard} exited ${code}: ${stderr}`))));
  });
}

// Shard n holds cases n, n + shards, ...: taking one line from each in turn
// puts the recordings back in catalogue order.
function mergeShards(files, out) {
  const readers = files.map((file) => readLines(file));
  const fd = openSync(out, "w");
  let total = 0;
  for (;;) {
    const next = readers[total % readers.length].next();
    if (next.done) break;
    writeSync(fd, next.value + "\n");
    total += 1;
  }
  closeSync(fd);
  return total;
}

// The seeded databases as the build would find them after its deploy: with
// the migrations it brings that the base doesn't have. Without any, the
// base's own databases will do.
export function templatesFor({ baseDir, buildDir, templatesDir, outDir }) {
  const known = new Set(migrationsIn(join(baseDir, "migrations")));
  const extra = migrationsIn(join(buildDir, "migrations")).filter((file) => !known.has(file));
  if (!extra.length) return { templatesDir, extra };
  const upgraded = join(outDir, "templates");
  mkdirSync(upgraded, { recursive: true });
  for (const file of readdirSync(templatesDir)) {
    copyFileSync(join(templatesDir, file), join(upgraded, file));
    if (!file.endsWith(".sqlite") || file.endsWith(".search.sqlite")) continue;
    const sqlite = openDatabase(join(upgraded, file));
    const { skipped } = applyMigrations(sqlite, join(buildDir, "migrations"), extra);
    sqlite.close();
    if (skipped.length) throw new Error(`${file}: ${skipped[0].file} failed: ${skipped[0].error}`);
  }
  return { templatesDir: upgraded, extra };
}

export async function record({ buildDir, templatesDir, casesFile, outDir, reverse = false, coverage = false, shards = Math.max(1, Math.min(cpus().length, 8)) }) {
  mkdirSync(outDir, { recursive: true });
  const started = Date.now();
  const jobs = [];
  for (let shard = 0; shard < shards; shard += 1) {
    const job = { buildDir, templatesDir, casesFile, shard, shards, reverse, out: join(outDir, `shard-${shard}.jsonl`), coverage: coverage ? join(outDir, `functions-${shard}`) : null };
    job.jobFile = join(outDir, `shard-${shard}.job.json`);
    writeFileSync(job.jobFile, JSON.stringify(job));
    jobs.push(job);
  }
  await Promise.all(jobs.map(runChild));
  const total = mergeShards(jobs.map((job) => job.out), join(outDir, "recordings.jsonl"));
  if (coverage) {
    mergeCoverage(jobs.map((job) => job.coverage), join(outDir, "functions"));
    for (const job of jobs) for (const kind of [".json", ".bin"]) rmSync(job.coverage + kind, { force: true });
  }
  for (const job of jobs) { rmSync(job.out, { force: true }); rmSync(job.jobFile, { force: true }); }
  return { total, seconds: (Date.now() - started) / 1000 };
}

// Recordings one at a time, in catalogue order.
export function recordingsOf(outDir) {
  return readJsonLines(join(outDir, "recordings.jsonl"));
}
