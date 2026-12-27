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

// `pnpm run deploy`: the release train, for production and for beta.
//
//   node scripts/release/deploy.ts               production (Workers Builds
//                                                runs this on `production`)
//   node scripts/release/deploy.ts --env beta    beta
//   node scripts/release/deploy.ts --doctor      what may this token do?
//   ... --app accounts --root <its checkout>     Wempo Accounts, from its `main`
//                                                (release.mjs there runs this)
//
// It ships what is checked out. Moving the `production` branch is the step
// that needs Wempo's OK; this command only makes sure that what he approved
// arrives in one piece, or not at all. Anywhere but in Workers Builds it wants
// --by-hand as well, so nobody releases by running the wrong file.
// Somebody else's forum (their own names, database and address in
// wrangler.toml) and `--env preview` get a plain, stamped deploy instead.
// Exit code: 0 shipped, 1 stopped, rolled back or incomplete, 2 stuck (look right now).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { checkAfterDeploy } from "./after-deploy.ts";
import { createGate, identityList, isGreen } from "./gate.ts";
import { createGit, resolveCommit } from "./gate/git.ts";
import { NO_FREE_SLOT, UNKNOWN_MIGRATION } from "./cloudflare/config.ts";
import { cloudflarePlatform, doctor, type CloudflareOptions } from "./platform-cf.ts";
import { acknowledged, directReason, isOurs, plainDeploy, readIdentity, SITES, type Site } from "./route.ts";
import { smoke } from "./smoke.ts";
import { VERSION_CHECK } from "./smoke/checks-deployment.ts";
import { MAINTENANCE_VAR, maintenanceIsOn, runTrain, type TrainOptions } from "./train.ts";
import type { CheckResult, Gate, Smoke, SmokeTarget, TrainEvent, TrainReport } from "./types.ts";

// Workers Builds stops a build after 20 minutes, so all of this together has
// to stay well below that.
const SECOND = 1000;
// The clock starts when this program does. A whole build, install and all, took
// 1 to 3 minutes in December 2026, so that fits in front of it. Cut off by
// Cloudflare, nobody would be left to roll back.
const BUDGET_MS = 14 * 60 * SECOND;
const BETA_WATCH_MS = 60 * SECOND;
const TIMES = { stepWatchMs: 90 * SECOND, watchMs: 180 * SECOND, pollMs: 15 * SECOND, settleMs: 90 * SECOND };
// Percentage steps need a Transform Rule on the zone that sets
// Cloudflare-Workers-Version-Key, so one visitor keeps one version. Put
// RELEASE_STEPS=10,50 in the build's variables once that rule exists.
const STEPS_VAR = "RELEASE_STEPS";
// On beta only these stop a deploy; the rest of the gate is printed there.
const BETA_GATE = ["commit", "checkout", "release settings"];
// A push straight to the live branch (a revert, or Accounts' `main`) starts the
// tests and this at the same time.
const GATE_WAIT_MS = 300 * SECOND;
// The live commit, for a release that finds a live version without a stamp
// (Accounts' first) or with one that isn't in the repository.
const LIVE_COMMIT_VAR = "RELEASE_LIVE_COMMIT";
const DIRECT_WAIT_MS = 180 * SECOND;
const EXIT = { shipped: 0, stopped: 1, "rolled-back": 1, stuck: 2 } as const;

const STUCK = "STUCK: look at the live site right now. docs/release-train.md says how to roll back by hand.";
const STARTED = Date.now();
const OWN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

type Environment = Readonly<Record<string, string | undefined>>;

function print(text: string): void {
  process.stdout.write(`${text}\n`);
}

function git(root: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

export function parseSteps(text: string | undefined): readonly number[] {
  if (!text?.trim()) return [];
  const steps = text.split(",").map((part) => Number(part.trim()));
  const rising = steps.every((step, index) => Number.isInteger(step) && step > (steps[index - 1] ?? 0) && step < 100);
  if (!rising) throw new Error(`${STEPS_VAR} must be rising whole percentages below 100, like 10,50`);
  return steps;
}

// Workers Builds sets WORKERS_CI=1 and WORKERS_CI_BRANCH (Cloudflare's docs,
// build configuration). The branch has to fit the site: on 2026-12-17 a wrong
// flag made the beta build deploy the production config over the live domain.
export function requireIntent(env: Environment, beta: boolean, byHand: boolean, live = "production"): void {
  if (byHand) return;
  if (env["WORKERS_CI"] !== "1") {
    throw new Error("this puts a version live. Workers Builds does that when a branch moves; to do it from here, add --by-hand");
  }
  const branch = env["WORKERS_CI_BRANCH"] ?? "";
  if ((branch === live) === beta) {
    throw new Error(`a build of the branch "${branch}" must not deploy ${beta ? "beta" : "production"}`);
  }
}

function migrationNames(root: string): readonly string[] {
  return readdirSync(join(root, "migrations")).filter((name) => name.endsWith(".sql")).sort();
}

// The live version only says its short stamp; the gate compares histories, so
// a shallow clone gets the rest first.
function fullHistory(root: string): void {
  if (git(root, "rev-parse", "--is-shallow-repository") === "true") git(root, "fetch", "--quiet", "--unshallow", "origin");
}

export function betaGate(gate: Gate, note: (text: string) => void): Gate {
  return async (input) => {
    const results = await gate(input);
    for (const { name, ok, detail } of results) {
      if (!ok && !BETA_GATE.includes(name)) note(`beta only warns: ${name}: ${detail}`);
    }
    return results.filter((result) => BETA_GATE.includes(result.name));
  };
}

function gateFor(site: Site, root: string): Gate {
  const acknowledge = identityList(acknowledged(git(root, "log", "-1", "--format=%B")));
  const gate = createGate({ waitMs: site.beta ? 0 : GATE_WAIT_MS, acknowledge });
  const resolved: Gate = async (input) => {
    fullHistory(root);
    const find = async (name: string): Promise<string | null> => (name ? await resolveCommit(createGit(root), name) : null);
    const live = await find(input.liveCommit) ?? await find(process.env[LIVE_COMMIT_VAR] ?? "");
    return await gate({ ...input, liveCommit: live ?? input.liveCommit });
  };
  return site.beta ? betaGate(resolved, print) : resolved;
}

function cloudflareOptions(site: Site, root: string): CloudflareOptions {
  const accountId = process.env["CLOUDFLARE_ACCOUNT_ID"];
  if (!process.env["CLOUDFLARE_API_TOKEN"] || !accountId) {
    throw new Error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID have to be set; Workers Builds sets both");
  }
  return {
    root, worker: site.worker, accountId, ...(site.beta ? { env: "beta" } : {}),
    token: () => process.env["CLOUDFLARE_API_TOKEN"], note: print,
  };
}

export function trainOptions(site: Site, root: string): TrainOptions {
  const searchFolder = join(root, "migrations-search");
  if (existsSync(searchFolder)) print("not checked here: whether migrations-search/ is applied (docs/release-checklist.md)");
  return {
    app: site.app, root, commit: git(root, "rev-parse", "HEAD"), stamp: git(root, "rev-parse", "--short", "HEAD"),
    origin: site.origin, migrations: migrationNames(root), steps: parseSteps(process.env[STEPS_VAR]),
    ...TIMES, ...(site.beta ? { watchMs: BETA_WATCH_MS, warnOnly: ["migrations"], mayBeEmpty: true, mayBeLocked: true } : {}), deadline: STARTED + BUDGET_MS, versionCheck: VERSION_CHECK.name,
    allowRemoved: (process.env["RELEASE_ALLOW_REMOVED"] ?? "").split(",").map((name) => name.trim()).filter(Boolean),
  };
}

function interruptSignal(): AbortSignal {
  const controller = new AbortController();
  for (const name of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
    process.on(name, () => {
      print(`${name}: putting the old version back first`);
      controller.abort();
    });
  }
  setTimeout(() => {
    print("out of time: putting the old version back first");
    controller.abort();
  }, Math.max(0, STARTED + BUDGET_MS - Date.now())).unref();
  return controller.signal;
}

function printChecks(results: readonly CheckResult[]): boolean {
  for (const { name, ok, detail } of results) print(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
  return results.length > 0 && results.every(({ ok }) => ok);
}

export function summary(report: TrainReport): string {
  const headline = {
    shipped: report.triggersBehind
      ? "SHIPPED, BUT the crons, routes and log settings are still the old ones. Run this build again."
      : "SHIPPED: every visitor has the new version.",
    stopped: "STOPPED: no visitor ever got the new version.",
    "rolled-back": `ROLLED BACK: up to ${report.peakPercentage}% of visitors had the new version; the old one is back.`,
    stuck: STUCK,
  }[report.outcome];
  const warnings: string[] = report.warnings.map((warning) => `warning: ${warning}`);
  if (report.candidate && report.outcome !== "shipped") {
    warnings.push("warning: the newest upload is the build that failed. Don't change a setting or secret in the Cloudflare dashboard before a good release: it may put that build live.");
  }
  return [headline, `reason: ${report.reason}`, `old version: ${report.stable || "unknown"}`,
    `new version: ${report.candidate ?? "never uploaded"}`, ...warnings].join("\n");
}

async function release(site: Site, root: string, cloudflare: CloudflareOptions): Promise<TrainReport> {
  const options = trainOptions(site, root);
  return await runTrain(options, {
    platform: cloudflarePlatform(cloudflare), smoke, gate: gateFor(site, root),
    // RELEASE_STEPS is only set once the zone rule exists.
    affinity: async () => options.steps.length > 0,
    now: () => Date.now(), sleep: (ms) => new Promise((done) => { setTimeout(done, ms); }),
    log: ({ at, stage, text }: TrainEvent) => print(`${at.slice(11, 19)} ${stage}: ${text}`),
    signal: interruptSignal(),
  });
}

// Is the live site itself broken? Asked twice, so a hiccup doesn't count.
export async function liveIsBroken(look: Smoke, target: SmokeTarget): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const results = await look({ ...target, headers: {}, depth: "light" });
    if (!results.some(({ ok, name }) => !ok && name !== VERSION_CHECK.name)) return false;
  }
  return true;
}

// From outside there is only the maintenance page. The train can look behind it,
// and after a direct release nothing stands in its way: the same build again.
async function testBehindMaintenance(site: Site, root: string, cloudflare: CloudflareOptions): Promise<number> {
  print("the live site stays in maintenance; the train now tests this build behind it");
  const report = await release(site, root, cloudflare);
  print(summary(report));
  if (report.outcome === "shipped") return report.triggersBehind ? EXIT.stopped : EXIT.shipped;
  print("This build is already live behind the maintenance page, and it isn't good. Keep maintenance on until a fixed one is out.");
  return EXIT.stuck;
}

// Everything at once, behind the same gate and with the same test right after:
// for what Cloudflare won't release in steps, and for repairing a site that is
// too broken to test on. Nothing comes back by itself here.
async function releaseDirect(site: Site, root: string, cloudflare: CloudflareOptions, why: string): Promise<number> {
  const { app, commit, stamp, origin, migrations, warnOnly = [], mayBeEmpty = false, mayBeLocked = false } = trainOptions(site, root);
  const target = { app, origin, headers: {}, commit, migrations, mayBeEmpty, mayBeLocked };
  print(`direct release: ${why}`);
  const platform = cloudflarePlatform(cloudflare);
  const live = (await platform.live()).find(({ percentage }) => percentage > 0);
  const liveVars = live ? (await platform.version(live.versionId)).vars : {};
  const liveCommit = liveVars["COMMIT_SHA"] ?? "";
  const maintenance = maintenanceIsOn(liveVars) ? liveVars[MAINTENANCE_VAR] ?? "on" : null;
  // Its pages carry its own stamp, not the one of this build.
  const blocked = await platform.blockedBy();
  if (blocked?.includes(UNKNOWN_MIGRATION)) throw new Error(`${blocked}. Put its [[migrations]] block back in wrangler.toml`);
  if (blocked?.includes(NO_FREE_SLOT)) throw new Error(blocked);
  if (!blocked && !(await liveIsBroken(smoke, { ...target, commit: liveCommit, depth: "light" }))) {
    throw new Error("the live site is fine and this build can go through the train; take Release-Direct out of the commit");
  }
  const gate = await gateFor(site, root)({ app, root, commit, liveCommit });
  printChecks(gate);
  if (!isGreen(gate)) {
    print("STOPPED: no visitor ever got the new version.");
    return EXIT.stopped;
  }
  // Said out loud: --keep-vars takes the newest upload's value, not the live one.
  if (!plainDeploy(root, stamp, site.beta ? "beta" : undefined, maintenance === null ? {} : { [MAINTENANCE_VAR]: maintenance })) {
    print(STUCK);
    return EXIT.stuck;
  }
  if (maintenance !== null) return await testBehindMaintenance(site, root, cloudflare);
  const results = await checkAfterDeploy({
    target, smoke, waitMs: DIRECT_WAIT_MS,
    now: () => Date.now(), sleep: (ms) => new Promise((done) => { setTimeout(done, ms); }),
  });
  printChecks(results);
  const healthy = isGreen(results.filter(({ name }) => !warnOnly.includes(name)));
  print(healthy ? "SHIPPED: every visitor has the new version." : STUCK);
  return healthy ? EXIT.shipped : EXIT.stuck;
}

interface Request {
  readonly env: string | undefined;
  readonly doctor: boolean;
  readonly byHand: boolean;
  readonly accounts: boolean;
  readonly root: string;
}

export function parseRequest(args: readonly string[]): Request {
  const { values } = parseArgs({
    // `pnpm run deploy -- --env beta` hands the `--` on. Read as "no more
    // options", it turned a beta deploy into a production one on 2026-12-17.
    args: args[0] === "--" ? args.slice(1) : [...args],
    options: {
      env: { type: "string" }, doctor: { type: "boolean" }, "by-hand": { type: "boolean" }, app: { type: "string" }, root: { type: "string" },
    },
  });
  const app = values.app ?? "forum";
  if (app !== "forum" && app !== "accounts") throw new Error("--app knows forum and accounts");
  const accounts = app === "accounts";
  if (accounts !== (values.root !== undefined)) throw new Error("--app accounts and --root <its checkout> belong together");
  if (accounts && values.env !== undefined) throw new Error("Accounts has no --env");
  return {
    env: values.env, doctor: values.doctor === true, byHand: values["by-hand"] === true, accounts, root: resolve(values.root ?? OWN_ROOT),
  };
}

// The CAPTCHA is part of the bundle. Built from here and not in package.json:
// `a && b` leaves a shell in between, and a cancelled build would then end
// that shell and not wait until the old version is back.
function buildAnubis(root: string): void {
  execFileSync(process.execPath, [join(root, "scripts", "build-anubis.ts")], { cwd: root, stdio: "inherit" });
}

async function main(args: readonly string[]): Promise<number> {
  const { env, doctor: examine, byHand, accounts, root } = parseRequest(args);
  if (!isOurs(await readIdentity(root, env))) {
    if (!accounts) buildAnubis(root);
    return plainDeploy(root, git(root, "rev-parse", "--short", "HEAD"), env) ? EXIT.shipped : EXIT.stopped;
  }
  if (env !== undefined && env !== "beta") throw new Error("--env knows only beta; leave it out for production");
  const site = SITES[accounts ? "accounts" : env === "beta" ? "beta" : "production"];
  if (examine) return printChecks(await doctor(cloudflareOptions(site, root))) ? 0 : 1;
  requireIntent(process.env, site.beta, byHand, site.branch);
  if (!accounts) buildAnubis(root);
  const why = directReason(git(root, "log", "-1", "--format=%B"));
  if (why) return await releaseDirect(site, root, cloudflareOptions(site, root), why);
  const report = await release(site, root, cloudflareOptions(site, root));
  print(summary(report));
  return report.triggersBehind ? EXIT.stopped : EXIT[report.outcome];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let code: number;
  try {
    code = await main(process.argv.slice(2));
  } catch (error) {
    print(`STOPPED before anything changed: ${error instanceof Error ? error.message : "unknown error"}`);
    code = 1;
  }
  // A test that was cut short may still be waiting for an answer.
  process.exit(code);
}
