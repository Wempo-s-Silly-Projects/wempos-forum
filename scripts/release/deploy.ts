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
// Exit code: 0 shipped, 1 stopped or rolled back, 2 stuck (look right now).
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { checkAfterDeploy } from "./after-deploy.ts";
import { createGate, isGreen } from "./gate.ts";
import { createGit, resolveCommit } from "./gate/git.ts";
import { cloudflarePlatform, doctor, type CloudflareOptions } from "./platform-cf.ts";
import { directReason, isOurs, plainDeploy, readIdentity, SITES, type Site } from "./route.ts";
import { smoke } from "./smoke.ts";
import { VERSION_CHECK } from "./smoke/checks-deployment.ts";
import { runTrain, type TrainOptions } from "./train.ts";
import type { CheckResult, Gate, TrainEvent, TrainReport } from "./types.ts";

// Workers Builds stops a build after 20 minutes, so all of this together has
// to stay well below that.
const SECOND = 1000;
const TIMES = { stepWatchMs: 90 * SECOND, watchMs: 180 * SECOND, pollMs: 15 * SECOND, settleMs: 90 * SECOND };
// Percentage steps need a Transform Rule on the zone that sets
// Cloudflare-Workers-Version-Key, so one visitor keeps one version. Put
// RELEASE_STEPS=10,50 in the build's variables once that rule exists.
const STEPS_VAR = "RELEASE_STEPS";
// On beta only these stop a deploy; the rest of the gate is printed there.
const BETA_GATE = ["commit", "checkout", "release settings"];
// For Accounts the push to `main` starts the tests and this at the same time.
const ACCOUNTS_GATE_WAIT_MS = 240 * SECOND;
// The live commit, for the one release that finds a live version without a
// stamp (Accounts' first). A stamp always wins over it.
const LIVE_COMMIT_VAR = "RELEASE_LIVE_COMMIT";
const DIRECT_WAIT_MS = 180 * SECOND;
const EXIT = { shipped: 0, stopped: 1, "rolled-back": 1, stuck: 2 } as const;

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
  const gate = createGate({ ...(site.beta ? { required: [] } : {}), waitMs: site.app === "accounts" ? ACCOUNTS_GATE_WAIT_MS : 0 });
  const resolved: Gate = async (input) => {
    fullHistory(root);
    const said = input.liveCommit || (process.env[LIVE_COMMIT_VAR] ?? "");
    const live = said ? await resolveCommit(createGit(root), said) : null;
    return await gate({ ...input, liveCommit: live ?? said });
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

function trainOptions(site: Site, root: string): TrainOptions {
  if (site.beta) print("beta: a migration that isn't applied yet doesn't stop the deploy; production stops for it");
  return {
    app: site.app, root, commit: git(root, "rev-parse", "HEAD"), stamp: git(root, "rev-parse", "--short", "HEAD"),
    origin: site.origin, migrations: site.beta ? [] : migrationNames(root), steps: parseSteps(process.env[STEPS_VAR]),
    ...TIMES, versionCheck: VERSION_CHECK.name,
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
  return controller.signal;
}

function printChecks(results: readonly CheckResult[]): boolean {
  for (const { name, ok, detail } of results) print(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
  return results.length > 0 && results.every(({ ok }) => ok);
}

export function summary(report: TrainReport): string {
  const headline = {
    shipped: "SHIPPED: every visitor has the new version.",
    stopped: "STOPPED: no visitor ever got the new version.",
    "rolled-back": `ROLLED BACK: up to ${report.peakPercentage}% of visitors had the new version; the old one is back.`,
    stuck: "STUCK: look at the live site right now. docs/release-train.md says how to roll back by hand.",
  }[report.outcome];
  const warnings = report.warnings.map((warning) => `warning: ${warning}`);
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

// What Cloudflare won't release in steps goes out at once, behind the same
// gate and with the same test right after. Nothing can roll it back past a
// new Durable Object class, so a failed test needs a person.
async function releaseDirect(site: Site, root: string, cloudflare: CloudflareOptions, why: string): Promise<number> {
  const { app, commit, stamp, origin, migrations } = trainOptions(site, root);
  print(`direct release: ${why}`);
  const platform = cloudflarePlatform(cloudflare);
  if (!(await platform.blockedBy())) throw new Error("this build can go through the train; take Release-Direct out of the commit");
  const [live] = await platform.live();
  const liveCommit = live ? (await platform.version(live.versionId)).vars["COMMIT_SHA"] ?? "" : "";
  const gate = await gateFor(site, root)({ app, root, commit, liveCommit });
  printChecks(gate);
  if (!isGreen(gate)) return EXIT.stopped;
  if (!plainDeploy(root, stamp, site.beta ? "beta" : undefined)) return EXIT.stuck;
  const results = await checkAfterDeploy({
    target: { app, origin, headers: {}, commit, migrations }, smoke, waitMs: DIRECT_WAIT_MS,
    now: () => Date.now(), sleep: (ms) => new Promise((done) => { setTimeout(done, ms); }),
  });
  return printChecks(results) ? EXIT.shipped : EXIT.stuck;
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

async function main(args: readonly string[]): Promise<number> {
  const { env, doctor: examine, byHand, accounts, root } = parseRequest(args);
  if (!isOurs(await readIdentity(root, env))) {
    return plainDeploy(root, git(root, "rev-parse", "--short", "HEAD"), env) ? EXIT.shipped : EXIT.stopped;
  }
  if (env !== undefined && env !== "beta") throw new Error("--env knows only beta; leave it out for production");
  const site = SITES[accounts ? "accounts" : env === "beta" ? "beta" : "production"];
  if (examine) return printChecks(await doctor(cloudflareOptions(site, root))) ? 0 : 1;
  requireIntent(process.env, site.beta, byHand, site.branch);
  const why = directReason(git(root, "log", "-1", "--format=%B"));
  if (why) return await releaseDirect(site, root, cloudflareOptions(site, root), why);
  const report = await release(site, root, cloudflareOptions(site, root));
  print(summary(report));
  return EXIT[report.outcome];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    print(`STOPPED before anything changed: ${error instanceof Error ? error.message : "unknown error"}`);
    process.exitCode = 1;
  }
}
