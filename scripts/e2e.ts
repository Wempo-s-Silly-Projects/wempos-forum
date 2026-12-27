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

// `pnpm e2e`: the browser check. Starts its own throwaway forum on the real
// local engine (tests/e2e/server.ts), makes the owner, two members and an
// admin through the real sign-up screens, then runs every
// tests/e2e/*.e2e.ts file against it in Chromium. Any failed action fails
// the run. Never points at beta or the live site.
//   pnpm e2e                 every spec
//   pnpm e2e:phone           the slow-phone gate and the notification check
//                            (tests/e2e/*.phone.ts), one at a time
//   pnpm e2e posts           only specs whose file name contains "posts"
//   pnpm e2e --part 2/5      the second of five shares (GitHub runs seven at once)
// Writing a check? Keep one forum running and re-run a spec in seconds:
//   pnpm e2e --serve me      starts a forum and leaves it up (Ctrl+C stops it)
//   pnpm e2e --use me posts  runs specs against it
import { execFileSync, spawnSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { readCoverage } from "../tests/e2e/coverage.ts";
import { partOf } from "../tests/e2e/parts.ts";
import { ROOT, startForum, type Forum } from "../tests/e2e/server.ts";

const TIME_LIMIT_MS = 9 * 60_000;
const CONCURRENCY = Math.max(1, Number(process.env.E2E_CONCURRENCY ?? 4));
const OUT_DIR = join(ROOT, ".e2e-out");

type ForumEnv = Record<string, string>;

function step(label: string, command: string, args: string[]): void {
  const result = spawnSync(command, args, { cwd: ROOT, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`${label} failed`);
}

const headCommit = (): string =>
  execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();

function specsFor(filter: string, ending: string): string[] {
  const specs = readdirSync(join(ROOT, "tests", "e2e"))
    .filter((name) => name.endsWith(ending) && name.includes(filter))
    .sort()
    .map((name) => join("tests", "e2e", name));
  if (specs.length === 0) throw new Error(`no spec matches "${filter}"`);
  return specs;
}

// Runs one call from people.ts in its own process, with a browser of its own.
function asPeople(call: string, env: ForumEnv): void {
  const run = spawnSync(process.execPath, ["--input-type=module", "-e",
    "import { buildWorld, switchExtras } from './tests/e2e/people.ts'; import { closeBrowser } from './tests/e2e/browser.ts';" +
    `void buildWorld; void switchExtras; try { await ${call}; } finally { await closeBrowser(); }`],
  { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env } });
  if (run.status !== 0) throw new Error(`${call} failed`);
}

// A fresh forum with its owner, members and admin in place.
async function openForum(phone = false): Promise<{ forum: Forum; env: ForumEnv }> {
  step("vendor cache", process.execPath, ["scripts/vendor-fetch.ts"]);
  // The captcha is off here (tests/e2e/server.ts), so its program never runs:
  // a stand-in saves compiling it. One that was built already stays.
  const built = existsSync(join(ROOT, "anubis", "build", "stamp"));
  step("anubis build", process.execPath, ["scripts/build-anubis.ts", built ? "--optional" : "--placeholder"]);
  const forum = await startForum(phone ? { commit: headCommit() } : {});
  const stateDir = join(forum.persistDir, "people");
  mkdirSync(stateDir, { recursive: true });
  const env = {
    E2E_BASE_URL: forum.baseUrl, E2E_ADMIN_URL: forum.adminUrl,
    E2E_SETUP_SECRET: forum.setupSecret, E2E_STATE_DIR: stateDir,
  };
  try {
    asPeople("buildWorld()", { ...env, E2E_COVERAGE_DIR: join(stateDir, "touched") });
  } catch (error) {
    await forum.stop();
    throw error;
  }
  return { forum, env };
}

async function runPhase(specs: readonly string[], concurrency: number, env: ForumEnv, deadline: number): Promise<number> {
  if (specs.length === 0) return 0;
  return await new Promise<number>((resolveCode, reject) => {
    // Its own process group: killing only the test runner leaves its workers
    // clicking on while the next phase starts.
    const run = spawn(process.execPath, ["--test", `--test-concurrency=${concurrency}`, ...specs],
      { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env }, detached: true });
    let stopped: Error | null = null;
    const killAll = () => { try { if (run.pid) process.kill(-run.pid, "SIGKILL"); } catch { /* already gone */ } };
    const interrupt = () => { stopped = new Error("stopped"); killAll(); };
    const timer = setTimeout(() => { process.stderr.write("browser check ran past its time limit\n"); killAll(); }, deadline - Date.now());
    const tidy = () => {
      clearTimeout(timer);
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", interrupt);
    };
    process.once("SIGINT", interrupt);
    process.once("SIGTERM", interrupt);
    run.on("error", (error) => { tidy(); reject(error); });
    run.on("exit", (status) => { tidy(); if (stopped) reject(stopped); else resolveCode(status ?? 1); });
  });
}

// Three phases on one forum: the features as they ship, then every optional
// one switched on (extras-*.e2e.ts), then one at a time the specs that change
// the whole forum while they run (solo-*.e2e.ts).
async function runSpecs(specs: readonly string[], env: ForumEnv, limitMs: number, usedForum?: string): Promise<number> {
  const coverageDir = mkdtempSync(join(tmpdir(), "wempos-e2e-touched-"));
  try {
    const deadline = Date.now() + limitMs;
    const inPhase = (prefix: string) => specs.filter((spec) => basename(spec).startsWith(prefix));
    const extras = inPhase("extras-");
    const solo = inPhase("solo-");
    const asShipped = specs.filter((spec) => !extras.includes(spec) && !solo.includes(spec));
    // Every phase runs even after a failure, so one run shows all of them.
    let code = await runPhase(asShipped, CONCURRENCY, { ...env, E2E_COVERAGE_DIR: coverageDir }, deadline);
    if (extras.length + solo.length > 0) {
      try {
        asPeople("switchExtras(true)", env);
        code = await runPhase(extras, CONCURRENCY, { ...env, E2E_COVERAGE_DIR: coverageDir }, deadline) || code;
        code = await runPhase(solo, 1, { ...env, E2E_COVERAGE_DIR: coverageDir }, deadline) || code;
      } finally {
        // A kept forum goes back to how it ships, also when a switch failed.
        if (usedForum) asPeople("switchExtras(false)", env);
      }
    }
    // Written once, while the forum's people were set up; no run adds to it.
    const worldTouched = join(env.E2E_STATE_DIR ?? "", "touched");
    const coverage = readCoverage([coverageDir, worldTouched].filter((dir) => existsSync(dir)));
    for (const { kind, touched, total } of coverage.tallies) process.stdout.write(`touched ${kind}: ${touched} of ${total}\n`);
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(join(OUT_DIR, usedForum ? `coverage-${usedForum}.json` : "coverage.json"), JSON.stringify(coverage, null, 1));
    return code;
  } finally {
    rmSync(coverageDir, { recursive: true, force: true });
  }
}

async function serve(name: string): Promise<number> {
  const { forum, env } = await openForum();
  const file = join(OUT_DIR, `serve-${name}.json`);
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(file, JSON.stringify(env));
  process.stdout.write(`forum "${name}" is up at ${forum.baseUrl}\n`);
  await new Promise<void>((done) => { process.once("SIGINT", () => { done(); }); process.once("SIGTERM", () => { done(); }); });
  rmSync(file, { force: true });
  await forum.stop();
  return 0;
}

async function main(): Promise<number> {
  const started = Date.now();
  const { values, positionals } = parseArgs({ options: { phone: { type: "boolean" }, part: { type: "string" }, serve: { type: "string" }, use: { type: "string" } }, allowPositionals: true });
  if (values.serve) return await serve(values.serve);
  const filter = positionals[0] ?? "";
  // The slow-phone gate wants the machine to itself and a stamped forum (that
  // turns the service worker on), so it is its own run.
  const phone = values.phone === true;
  if (phone && values.use) throw new Error("--phone starts its own forum, so leave out --use");
  if (phone && values.part !== undefined) throw new Error("--phone is one run of its own, so leave out --part");
  const found = specsFor(filter, phone ? ".phone.ts" : ".e2e.ts");
  const specs = values.part === undefined ? found : partOf(found, values.part);
  let code: number;
  if (values.use) {
    const env = JSON.parse(readFileSync(join(OUT_DIR, `serve-${values.use}.json`), "utf8")) as ForumEnv;
    code = await runSpecs(specs, env, TIME_LIMIT_MS, values.use);
  } else {
    const { forum, env } = await openForum(phone);
    try {
      code = phone
        ? await runPhase(specs, 1, env, started + TIME_LIMIT_MS)
        : await runSpecs(specs, env, TIME_LIMIT_MS - (Date.now() - started));
    } finally {
      await forum.stop();
    }
  }
  process.stdout.write(`browser check: ${code === 0 ? "pass" : "FAIL"} in ${Math.round((Date.now() - started) / 1000)} s\n`);
  return code;
}

main().then((code) => { process.exitCode = code; }, (error: unknown) => {
  process.stderr.write(`browser check: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
