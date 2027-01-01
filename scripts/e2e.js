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

// `pnpm e2e`: the browser check. It starts throwaway forums on the real local
// engine (tests/e2e/server.js) and runs every tests/e2e/*.e2e.js in a browser.
// Any failed action fails the run. Never points at beta or the live site.
//   pnpm e2e                 every spec
//   pnpm e2e posts           only specs whose file name contains "posts"
//   pnpm e2e --part 2/12     the second of twelve shares (GitHub runs them all at once)
// Writing a check? Keep one forum running and re-run a spec in seconds:
//   pnpm e2e --serve me      starts a forum and leaves it up (Ctrl+C stops it)
//   pnpm e2e --use me posts  runs specs against it
// Then run it a few times with E2E_LATE_MS=400: every answer comes up to that
// much late and the pages are slower, so a check that looks too early fails here and not on GitHub.
//
// There are two kinds of spec. Most try every action as a visitor, member,
// admin or owner, on one forum whose people are made first (tests/e2e/people.js).
// The walks (the ones that import tests/e2e/visitor.js) look closely at one
// part of the site, one after the other on a second, empty forum.
// E2E_HAND_OVER_AFTER_S=120 (GitHub sets it) stops with code 75 when the forum
// wasn't ready by then: that machine crawls, and another one takes the whole part.
// It is decided before the first spec, so a failed spec never gets a second try.
// E2E_BROWSER=firefox or webkit runs only the walks, in that browser; WebKit
// gets https, and E2E_HTTPS=1 does that for the others too.
import { spawnSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { readCoverage } from "../tests/e2e/coverage.js";
import { fetchLibraries } from "../tests/e2e/libraries.js";
import { isWalk, partOf } from "../tests/e2e/parts.js";
import { madeUpCertificate, ROOT, startForum } from "../tests/e2e/server.js";

const TIME_LIMIT_MS = 9 * 60_000;
const CONCURRENCY = Math.max(1, Number(process.env.E2E_CONCURRENCY ?? 4));
const OUT_DIR = join(ROOT, ".e2e-out");
const HAND_OVER_AFTER_S = Number(process.env.E2E_HAND_OVER_AFTER_S || Infinity);
const HAND_OVER_CODE = 75;

class CrawlingMachine extends Error {}

function step(label, command, args) {
  const result = spawnSync(command, args, { cwd: ROOT, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`${label} failed`);
}

function specsFor(filter) {
  const specs = readdirSync(join(ROOT, "tests", "e2e"))
    .filter((name) => name.endsWith(".e2e.js") && name.includes(filter))
    .sort()
    .map((name) => join("tests", "e2e", name));
  if (specs.length === 0) throw new Error(`no spec matches "${filter}"`);
  return specs;
}

// Runs one call from people.js in its own process, with a browser of its own.
function asPeople(call, env) {
  const run = spawnSync(process.execPath, ["--input-type=module", "-e",
    "import { buildWorld, switchExtras } from './tests/e2e/people.js'; import { closeBrowser } from './tests/e2e/browser.js';" +
    `void buildWorld; void switchExtras; try { await ${call}; } finally { await closeBrowser(); }`],
  { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env } });
  if (run.status !== 0) throw new Error(`${call} failed`);
}

// The captcha is off here (tests/e2e/server.js), so its program never runs: a
// stand-in saves compiling it. One that was built already stays.
function buildAnubis() {
  const built = existsSync(join(ROOT, "anubis", "build", "stamp"));
  step("anubis build", process.execPath, ["scripts/build-anubis.js", built ? "--optional" : "--placeholder"]);
}

// A fresh forum with its owner, members and admin in place.
async function openForum(touchedDir) {
  await fetchLibraries();
  const forum = await startForum({}, null, { adminHost: true });
  const stateDir = join(forum.persistDir, "people");
  mkdirSync(stateDir, { recursive: true });
  const env = {
    E2E_BASE_URL: forum.baseUrl, E2E_ADMIN_URL: forum.adminUrl,
    E2E_SETUP_SECRET: forum.setupSecret, E2E_STATE_DIR: stateDir,
  };
  try {
    asPeople("buildWorld()", { ...env, E2E_COVERAGE_DIR: touchedDir ?? join(stateDir, "touched") });
  } catch (error) {
    await forum.stop();
    throw error;
  }
  return { forum, env };
}

async function runPhase(specs, concurrency, env, deadline) {
  if (specs.length === 0) return 0;
  return await new Promise((resolveCode, reject) => {
    // Its own process group: killing only the test runner leaves its workers
    // clicking on while the next phase starts.
    const run = spawn(process.execPath, ["--test", `--test-concurrency=${concurrency}`, ...specs],
      { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env }, detached: true });
    let stopped = null;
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
// one switched on (extras-*.e2e.js), then one at a time the specs that change
// the whole forum while they run (solo-*.e2e.js).
async function runSpecs(specs, env, deadline, usedForum) {
  const inPhase = (prefix) => specs.filter((spec) => basename(spec).startsWith(prefix));
  const extras = inPhase("extras-");
  const solo = inPhase("solo-");
  const asShipped = specs.filter((spec) => !extras.includes(spec) && !solo.includes(spec));
  // Every phase runs even after a failure, so one run shows all of them.
  let code = await runPhase(asShipped, CONCURRENCY, env, deadline);
  if (extras.length + solo.length === 0) return code;
  try {
    asPeople("switchExtras(true)", env);
    code = await runPhase(extras, CONCURRENCY, env, deadline) || code;
    return await runPhase(solo, 1, env, deadline) || code;
  } finally {
    // A kept forum goes back to how it ships, also when a switch failed.
    if (usedForum) asPeople("switchExtras(false)", env);
  }
}

// Which buttons, forms and writes a run touched, on screen and in .e2e-out.
async function counted(name, run) {
  const dir = mkdtempSync(join(tmpdir(), "wempos-e2e-touched-"));
  try {
    const code = await run(dir);
    const coverage = readCoverage([dir]);
    for (const { kind, touched, total } of coverage.tallies) process.stdout.write(`touched ${kind}: ${touched} of ${total}\n`);
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(join(OUT_DIR, `${name}.json`), JSON.stringify(coverage, null, 1));
    return code;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The walks set up their own owner and use fetch() from the page, so they get an
// empty forum with one plain address.
async function runWalks(specs, touchedDir, deadline) {
  const folder = mkdtempSync(join(tmpdir(), "wempos-e2e-cert-"));
  let forum = null;
  try {
    // startForum reads these too, so they go into this process's settings.
    if (process.env.E2E_BROWSER === "webkit" || process.env.E2E_HTTPS === "1") Object.assign(process.env, madeUpCertificate(folder));
    forum = await startForum();
    return await runPhase(specs, 1, { E2E_BASE_URL: forum.baseUrl, E2E_SETUP_SECRET: forum.setupSecret, E2E_COVERAGE_DIR: touchedDir }, deadline);
  } finally {
    await forum?.stop();
    rmSync(folder, { recursive: true, force: true });
  }
}

async function runWithPeople(specs, touchedDir, deadline) {
  const started = Date.now();
  const seconds = () => Math.round((Date.now() - started) / 1000);
  const crawling = () => new CrawlingMachine(`this machine crawls (${seconds()} s to get a forum ready), another one has to take this part`);
  const { forum, env } = await openForum(touchedDir).catch((error) => { throw seconds() > HAND_OVER_AFTER_S ? crawling() : error; });
  try {
    process.stdout.write(`the forum and its people were ready in ${seconds()} s\n`);
    if (seconds() > HAND_OVER_AFTER_S) throw crawling();
    return await runSpecs(specs, { ...env, E2E_COVERAGE_DIR: touchedDir }, deadline);
  } finally {
    await forum.stop();
  }
}

async function runOnce(specs, touchedDir, deadline) {
  const others = specs.filter((spec) => !isWalk(spec));
  const walks = specs.filter(isWalk);
  // Both run after a failure too, so one run shows everything.
  const code = others.length > 0 ? await runWithPeople(others, touchedDir, deadline) : 0;
  return walks.length > 0 ? await runWalks(walks, touchedDir, deadline) || code : code;
}

async function serve(name) {
  const { forum, env } = await openForum();
  const file = join(OUT_DIR, `serve-${name}.json`);
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(file, JSON.stringify(env));
  process.stdout.write(`forum "${name}" is up at ${forum.baseUrl}\n`);
  await new Promise((done) => { process.once("SIGINT", () => { done(); }); process.once("SIGTERM", () => { done(); }); });
  rmSync(file, { force: true });
  await forum.stop();
  return 0;
}

async function main() {
  const started = Date.now();
  const deadline = started + TIME_LIMIT_MS;
  const { values, positionals } = parseArgs({ options: { part: { type: "string" }, serve: { type: "string" }, use: { type: "string" } }, allowPositionals: true });
  buildAnubis();
  if (values.serve) return await serve(values.serve);
  const filter = positionals[0] ?? "";
  const otherBrowser = (process.env.E2E_BROWSER || "chromium") !== "chromium";
  const found = specsFor(filter).filter((spec) => !otherBrowser || isWalk(spec));
  const specs = values.part === undefined ? found : partOf(found, values.part);
  let code;
  if (values.use) {
    const env = JSON.parse(readFileSync(join(OUT_DIR, `serve-${values.use}.json`), "utf8"));
    if (specs.some(isWalk)) throw new Error("a walk starts its own forum, so leave out --use");
    code = await counted(`coverage-${values.use}`, (dir) => runSpecs(specs, { ...env, E2E_COVERAGE_DIR: dir }, deadline, true));
  } else {
    code = await counted("coverage", (dir) => runOnce(specs, dir, deadline));
  }
  process.stdout.write(`browser check: ${code === 0 ? "pass" : "FAIL"} in ${Math.round((Date.now() - started) / 1000)} s\n`);
  return code;
}

main().then((code) => { process.exitCode = code; }, (error) => {
  process.stderr.write(`browser check: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = error instanceof CrawlingMachine ? HAND_OVER_CODE : 1;
});
