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

// The order of a release. Every failure ends in one of three places: the new
// version never got a visitor ("stopped"), the old version is confirmed back
// ("rolled-back"), or nobody can say ("stuck", a person must look).
//
//   gate -> upload -> compare with live -> 0% + full smoke -> steps -> 100%
//        -> full smoke as a visitor -> watch -> crons and routes
//
// Percentage steps run only while `affinity` says that one visitor keeps
// getting one version. The forum's /js files aren't named by their content, so
// without affinity a split could hand someone the old page with the new
// scripts, and the split itself would be the outage.
import type {
  AppName, CheckResult, ErrorRate, Gate, Outcome, Platform, Share, Smoke, SmokeTarget, TrainEvent, TrainReport,
  VersionInfo,
} from "./types.ts";

export interface TrainOptions {
  readonly app: AppName;
  readonly root: string;
  // Full SHA, and the short form that goes into COMMIT_SHA.
  readonly commit: string;
  readonly stamp: string;
  readonly origin: string;
  readonly migrations: readonly string[];
  // Percentages before 100, e.g. [10, 50]. Skipped without affinity.
  readonly steps: readonly number[];
  readonly stepWatchMs: number;
  readonly watchMs: number;
  readonly pollMs: number;
  // How long a fresh deployment may take to reach us before we give up.
  readonly settleMs: number;
  // The smoke check that says "this is the new build answering".
  readonly versionCheck: string;
  // Secrets, bindings and vars this release removes on purpose, by name.
  readonly allowRemoved: readonly string[];
  // Checks that are reported here but don't stop anything (beta's migrations).
  readonly warnOnly?: readonly string[];
  // Beta may have no threads or owner yet.
  readonly mayBeEmpty?: boolean;
  // Beta may be behind its site code (api/site-lock.js).
  readonly mayBeLocked?: boolean;
  // When whoever runs this gets cut off. Nobody gets the new version unless
  // there's time left to watch it and to take it back.
  readonly deadline?: number;
}

export interface TrainDeps {
  readonly platform: Platform;
  readonly smoke: Smoke;
  readonly gate: Gate;
  // Does one visitor keep getting one version during a split?
  readonly affinity: () => Promise<boolean>;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly log: (event: TrainEvent) => void;
  // Aborted when the machine is about to stop us: undo first.
  readonly signal?: AbortSignal;
}

export const MAINTENANCE_VAR = "MAINTENANCE_MODE";
const STAMP_VAR = "COMMIT_SHA";
const RESTORE_ATTEMPTS = 6;
const RESTORE_WAIT_MS = 5_000;
// What the full test and a rollback need on top of the waiting times.
const SPARE_MS = 60_000;
// Unreadable looks at the live split in a row before that counts as broken.
const MAX_BLIND_LOOKS = 2;
// Hiccups one release may have.
const MAX_FORGIVEN = 2;
// An error rate counts as bad from this many errors, above this share, and
// above this many times what the old version had just before.
const MIN_ERRORS = 5;
const MAX_ERROR_SHARE = 0.02;
const BASELINE_FACTOR = 3;
const BASELINE_WINDOW_MS = 30 * 60_000;

const INTERRUPTED = "the release was interrupted";

// Ends the release; the message is the reason in the report.
class Halt extends Error {}

interface Versions {
  readonly stable: VersionInfo;
  // Gets the visitors.
  readonly candidate: string;
  // Gets the smoke test. The same version, except while the site is in
  // maintenance on purpose: then it's the same build with maintenance off.
  readonly probe: string;
}

interface Run {
  readonly options: TrainOptions;
  readonly deps: TrainDeps;
  readonly events: TrainEvent[];
  readonly warnings: string[];
  // Versions this release may find in the deployment. Any other id means
  // somebody else deployed meanwhile.
  readonly known: Set<string>;
  stable: string;
  candidate: string | null;
  peak: number;
  touched: boolean;
  // Looks that failed once and were fine right after.
  forgiven: number;
  // The split this release last asked for.
  expected: readonly Share[];
}

function say(run: Run, stage: string, text: string): void {
  const event = { at: new Date(run.deps.now()).toISOString(), stage, text };
  run.events.push(event);
  run.deps.log(event);
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : "unknown error";
}

export function maintenanceIsOn(vars: Readonly<Record<string, string>>): boolean {
  const value = (vars[MAINTENANCE_VAR] ?? "").trim().toLowerCase();
  return value !== "" && !["off", "false", "0", "no"].includes(value);
}

function blocking(run: Run, results: readonly CheckResult[]): readonly CheckResult[] {
  return results.filter(({ ok, name }) => !ok && !run.options.warnOnly?.includes(name));
}

function requireAll(run: Run, stage: string, results: readonly CheckResult[]): void {
  if (results.length === 0) throw new Halt(`${stage}: no check ran`);
  for (const { ok, name, detail } of results) {
    if (!ok && run.options.warnOnly?.includes(name)) warnOnce(run, stage, `${name}: ${detail}`);
  }
  const failed = blocking(run, results);
  if (failed.length === 0) return;
  throw new Halt(`${stage}: ${failed.map((result) => `${result.name} (${result.detail})`).join("; ")}`);
}

function stopIfAborted(run: Run): void {
  if (run.deps.signal?.aborted) throw new Halt(INTERRUPTED);
}

// Waiting and testing end the moment we're told to stop, because nobody says
// how long we have left then. Changes to the live site are never cut short.
async function orInterrupted<T>(run: Run, work: Promise<T>): Promise<T> {
  const { signal } = run.deps;
  if (!signal) return await work;
  stopIfAborted(run);
  let stop: () => void = () => undefined;
  const interrupted = new Promise<never>((_, reject) => { stop = () => { reject(new Halt(INTERRUPTED)); }; });
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await Promise.race([work, interrupted]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

const pause = (run: Run, ms: number): Promise<void> => orInterrupted(run, run.deps.sleep(ms));

const test = (run: Run, versionId: string | null, depth: SmokeTarget["depth"]): Promise<readonly CheckResult[]> =>
  orInterrupted(run, run.deps.smoke(targetFor(run, versionId, depth)));

function requireTime(run: Run, watchMs: number): void {
  const { deadline, settleMs } = run.options;
  if (deadline !== undefined && deadline - run.deps.now() < settleMs + watchMs + SPARE_MS) {
    throw new Halt("not enough time left in this build to watch the new version; run it again");
  }
}

// What the new version lost compared with the live one, by name.
export function lostSettings(stable: VersionInfo, candidate: VersionInfo, allowed: readonly string[]): string[] {
  const gone = (kind: string, before: readonly string[], after: readonly string[]): string[] =>
    before.filter((name) => !after.includes(name) && !allowed.includes(name)).map((name) => `${kind} ${name}`);
  return [
    ...gone("secret", stable.secretNames, candidate.secretNames),
    ...gone("binding", stable.bindings, candidate.bindings),
    ...gone("var", Object.keys(stable.vars), Object.keys(candidate.vars)),
  ];
}

export function errorRateIsBad(rate: ErrorRate, baseline: ErrorRate | null): boolean {
  if (rate.errors < MIN_ERRORS) return false;
  const share = rate.errors / Math.max(rate.requests, rate.errors);
  const before = baseline && baseline.requests > 0 ? baseline.errors / baseline.requests : 0;
  return share > Math.max(MAX_ERROR_SHARE, before * BASELINE_FACTOR);
}

async function findStable(run: Run): Promise<VersionInfo> {
  const shares = await run.deps.platform.live();
  const serving = shares.filter((share) => share.percentage > 0);
  const [only] = serving;
  if (!only || serving.length > 1) {
    throw new Halt("another release is halfway: the live site is split between versions. If nothing is running, put one back with release:rollback");
  }
  run.stable = only.versionId;
  run.expected = shares;
  run.known.add(only.versionId);
  return await run.deps.platform.version(only.versionId);
}

async function uploadOne(run: Run, stable: VersionInfo, vars: Readonly<Record<string, string>>): Promise<VersionInfo> {
  const { platform } = run.deps;
  const { commit, stamp, allowRemoved } = run.options;
  const versionId = await platform.upload({ commit, message: `release ${stamp}`, vars: { [STAMP_VAR]: stamp, ...vars } });
  run.known.add(versionId);
  const info = await platform.version(versionId);
  if (info.vars[STAMP_VAR] !== stamp) throw new Halt("the uploaded version doesn't carry its build stamp");
  const lost = lostSettings(stable, info, allowRemoved);
  if (lost.length > 0) throw new Halt(`the new version is missing ${lost.join(", ")}`);
  return info;
}

async function uploadVersions(run: Run, stable: VersionInfo): Promise<Versions> {
  if (!maintenanceIsOn(stable.vars)) {
    const info = await uploadOne(run, stable, {});
    run.candidate = info.versionId;
    if (maintenanceIsOn(info.vars)) throw new Halt("the new version would switch maintenance on");
    return { stable, candidate: info.versionId, probe: info.versionId };
  }
  // Uploads can inherit vars from the newest upload, so the probe goes first
  // and the version visitors get says its maintenance value out loud.
  const warning = `the live site is in maintenance (${MAINTENANCE_VAR}); this release keeps it that way`;
  run.warnings.push(warning);
  say(run, "upload", warning);
  const probe = await uploadOne(run, stable, { [MAINTENANCE_VAR]: "off" });
  if (maintenanceIsOn(probe.vars)) throw new Halt("the test copy still has maintenance on");
  const info = await uploadOne(run, stable, { [MAINTENANCE_VAR]: stable.vars[MAINTENANCE_VAR] ?? "on" });
  run.candidate = info.versionId;
  return { stable, candidate: info.versionId, probe: probe.versionId };
}

// Somebody else's deploy in the middle of ours must not be rolled over, nor
// reported as our healthy release.
async function requireOurSplit(run: Run): Promise<void> {
  const serving = (shares: readonly Share[]): string =>
    shares.filter((share) => share.percentage > 0).map((share) => `${share.versionId}@${share.percentage}`).sort().join();
  if (serving(await run.deps.platform.live()) !== serving(run.expected)) {
    throw new Halt("the live split changed while this release was running");
  }
}

async function shift(run: Run, shares: readonly Share[], message: string): Promise<void> {
  stopIfAborted(run);
  await requireOurSplit(run);
  const candidate = shares.find((share) => share.versionId === run.candidate);
  // Counted before the call: a call that fails may still have worked.
  run.touched = true;
  run.peak = Math.max(run.peak, candidate?.percentage ?? 0);
  run.expected = shares;
  await run.deps.platform.deploy(shares, message);
}

function targetFor(run: Run, versionId: string | null, depth: SmokeTarget["depth"]): SmokeTarget {
  const { app, origin, commit, migrations, mayBeEmpty = false, mayBeLocked = false } = run.options;
  const headers = versionId ? run.deps.platform.overrideHeaders(versionId) : {};
  return { app, origin, headers, commit, migrations, depth, mayBeEmpty, mayBeLocked };
}

// A deployment takes a moment to reach every Cloudflare location, and until then
// one round can get answers from both builds. While the old version still
// answers anything, failures don't count until the time is up. Once only the new
// build answers and it still fails twice in a row, waiting won't help.
async function settle(run: Run, versionId: string | null, stage: string): Promise<void> {
  const deadline = run.deps.now() + run.options.settleMs;
  for (let brokenInARow = 0; ;) {
    stopIfAborted(run);
    const results = await test(run, versionId, "light");
    if (results.length > 0 && blocking(run, results).length === 0) return;
    const arrived = results.some((result) => result.name === run.options.versionCheck && result.ok)
      && !results.some(({ otherBuild }) => otherBuild);
    brokenInARow = arrived ? brokenInARow + 1 : 0;
    if (brokenInARow >= 2 || run.deps.now() >= deadline) requireAll(run, stage, results);
    await pause(run, run.options.pollMs);
  }
}

// One lost request must not undo a good release, so a failure gets a second
// look. Anything still wrong then, the same thing or another, counts.
async function smokeTwice(run: Run, versionId: string | null, depth: SmokeTarget["depth"], stage: string): Promise<readonly CheckResult[]> {
  let first = await test(run, versionId, depth);
  // The old build answering somewhere isn't a fault: wait for it, then look.
  if (first.some(({ otherBuild }) => otherBuild)) {
    await settle(run, versionId, stage);
    first = await test(run, versionId, depth);
  }
  const failed = blocking(run, first);
  if (first.length > 0 && failed.length === 0) {
    requireAll(run, stage, first);
    return first;
  }
  // A site that keeps failing every other look isn't having a hiccup.
  if (run.forgiven >= MAX_FORGIVEN) requireAll(run, stage, first);
  run.forgiven += 1;
  const second = await test(run, versionId, depth);
  requireAll(run, stage, second);
  warnOnce(run, stage, `failed once, fine right after: ${failed.map(({ name, detail }) => `${name} (${detail})`).join(", ")}`);
  return second;
}

async function fullSmoke(run: Run, versionId: string | null, stage: string): Promise<void> {
  await settle(run, versionId, stage);
  const results = await smokeTwice(run, versionId, "full", stage);
  const skipped = results.filter((result) => result.skipped).length;
  say(run, stage, `${results.length - skipped} checks passed${skipped ? `, ${skipped} not checked: the forum is empty or locked` : ""}`);
}

async function readErrors(run: Run, versionId: string, since: number): Promise<ErrorRate | null> {
  try {
    return await run.deps.platform.errorRate(versionId, new Date(since));
  } catch {
    return null;
  }
}

function warnOnce(run: Run, stage: string, text: string): void {
  if (run.warnings.includes(text)) return;
  run.warnings.push(text);
  say(run, stage, text);
}

interface Watch {
  readonly stage: string;
  readonly versions: Versions;
  // null sends the checks as an ordinary visitor.
  readonly smokeVersion: string | null;
  readonly baseline: ErrorRate | null;
  readonly forMs: number;
}

async function watch(run: Run, { stage, versions, smokeVersion, baseline, forMs }: Watch): Promise<void> {
  const started = run.deps.now();
  let blind = 0;
  while (run.deps.now() - started < forMs) {
    await pause(run, run.options.pollMs);
    try {
      await requireOurSplit(run);
      blind = 0;
    } catch (error) {
      blind += 1;
      if (error instanceof Halt || blind > MAX_BLIND_LOOKS) throw error;
      say(run, stage, `couldn't read the live split: ${reasonOf(error)}`);
    }
    await smokeTwice(run, smokeVersion, "light", stage);
    const rate = await readErrors(run, versions.candidate, started);
    if (!rate) {
      warnOnce(run, stage, "the error rate can't be read here; only the smoke test is watching");
    } else if (errorRateIsBad(rate, baseline)) {
      throw new Halt(`${stage}: ${rate.errors} errors in ${rate.requests} requests`);
    }
  }
  say(run, stage, `healthy for ${Math.round(forMs / 1000)} s`);
}

async function climb(run: Run, versions: Versions, baseline: ErrorRate | null): Promise<void> {
  const { steps, stepWatchMs, stamp } = run.options;
  const inMaintenance = versions.probe !== versions.candidate;
  const wanted = steps.filter((step) => step > 0 && step < 100);
  if (wanted.length === 0 || inMaintenance) return;
  if (!(await run.deps.affinity())) {
    warnOnce(run, "steps", "no percentage steps: visitors wouldn't keep one version during a split");
    return;
  }
  for (const percentage of wanted) {
    requireTime(run, stepWatchMs);
    await shift(run, [
      { versionId: versions.stable.versionId, percentage: 100 - percentage },
      { versionId: versions.candidate, percentage },
    ], `release ${stamp}: ${percentage}%`);
    say(run, "steps", `${percentage}% of visitors`);
    const stage = `${percentage}%`;
    await watch(run, { stage, versions, smokeVersion: versions.probe, baseline, forMs: stepWatchMs });
  }
}

async function goLive(run: Run, versions: Versions, baseline: ErrorRate | null): Promise<void> {
  const { stamp, watchMs } = run.options;
  const inMaintenance = versions.probe !== versions.candidate;
  const all: Share[] = [{ versionId: versions.candidate, percentage: 100 }];
  if (inMaintenance) all.push({ versionId: versions.probe, percentage: 0 });
  requireTime(run, watchMs);
  await shift(run, all, `release ${stamp}: 100%`);
  say(run, "live", "100% of visitors");
  const smokeVersion = inMaintenance ? versions.probe : null;
  await fullSmoke(run, smokeVersion, "live");
  await watch(run, { stage: "watch", versions, smokeVersion, baseline, forMs: watchMs });
}

// A site that is already broken can fail the very release that repairs it.
// Pages carry the stamp of their own build, so the live ones are held to theirs.
async function blameTheLiveSite(run: Run, stable: VersionInfo): Promise<void> {
  const target = { ...targetFor(run, null, "light"), commit: stable.vars[STAMP_VAR] ?? "" };
  const results = await orInterrupted(run, run.deps.smoke(target));
  const failed = results.filter(({ name, ok }) => !ok && name !== run.options.versionCheck);
  if (failed.length === 0) return;
  warnOnce(run, "live", `the version that is live now fails too: ${failed.map(({ name }) => name).join(", ")}. If this release is the repair, docs/release-train.md has Release-Direct`);
}

async function ride(run: Run): Promise<void> {
  const { platform, gate } = run.deps;
  const { app, root, commit, stamp } = run.options;
  const stable = await findStable(run);
  requireAll(run, "gate", await gate({ app, root, commit, liveCommit: stable.vars[STAMP_VAR] ?? "" }));
  say(run, "gate", "green");
  const blocked = await platform.blockedBy();
  if (blocked) throw new Halt(`this build can't be released in steps: ${blocked}`);
  stopIfAborted(run);
  const versions = await uploadVersions(run, stable);
  say(run, "upload", "uploaded; no visitor gets it yet");
  await shift(run, [
    { versionId: stable.versionId, percentage: 100 }, { versionId: versions.probe, percentage: 0 },
  ], `release ${stamp}: smoke test at 0%`);
  try {
    await fullSmoke(run, versions.probe, "smoke at 0%");
  } catch (error) {
    if (!run.deps.signal?.aborted) await blameTheLiveSite(run, stable);
    throw error;
  }
  const baseline = await readErrors(run, stable.versionId, run.deps.now() - BASELINE_WINDOW_MS);
  await climb(run, versions, baseline);
  await goLive(run, versions, baseline);
}

type Restored = "back" | "foreign" | "unknown";

function onlyStable(run: Run, shares: readonly Share[]): boolean {
  const serving = shares.filter((share) => share.percentage > 0);
  return serving.length === 1 && serving[0]?.versionId === run.stable;
}

// Puts the old version back and believes it only after reading it back.
async function restore(run: Run): Promise<Restored> {
  const { platform, sleep } = run.deps;
  for (let attempt = 1; attempt <= RESTORE_ATTEMPTS; attempt += 1) {
    try {
      // When only reading fails, a rollback may still get through.
      const before = await platform.live().catch((error: unknown) => {
        if (attempt === 1) throw error;
        return [];
      });
      // Somebody else's version is live: undoing that isn't ours to do.
      if (before.some((share) => share.percentage > 0 && !run.known.has(share.versionId))) return "foreign";
      await platform.deploy([{ versionId: run.stable, percentage: 100 }], `roll back ${run.options.stamp}`);
    } catch (error) {
      say(run, "rollback", `attempt ${attempt} failed: ${reasonOf(error)}`);
    }
    try {
      if (onlyStable(run, await platform.live())) return "back";
    } catch (error) {
      say(run, "rollback", `couldn't read the live version: ${reasonOf(error)}`);
    }
    await sleep(RESTORE_WAIT_MS);
  }
  return "unknown";
}

async function undo(run: Run, reason: string): Promise<{ outcome: Outcome; reason: string }> {
  say(run, "stop", reason);
  if (!run.touched) return { outcome: "stopped", reason };
  const restored = await restore(run);
  if (restored === "foreign") return { outcome: "stuck", reason: `${reason}; someone else deployed meanwhile, so nothing was rolled back` };
  if (restored === "unknown") return { outcome: "stuck", reason: `${reason}; the old version could not be confirmed back` };
  say(run, "rollback", "the old version has every visitor");
  return { outcome: run.peak > 0 ? "rolled-back" : "stopped", reason };
}

async function finish(run: Run): Promise<boolean> {
  try {
    await run.deps.platform.applyTriggers();
    return true;
  } catch (error) {
    // The version itself is healthy; only the schedule or routes are behind.
    warnOnce(run, "triggers", `crons and routes were not updated: ${reasonOf(error)}`);
    return false;
  }
}

export async function runTrain(options: TrainOptions, deps: TrainDeps): Promise<TrainReport> {
  const run: Run = {
    options, deps, events: [], warnings: [], known: new Set(), stable: "", candidate: null, peak: 0, touched: false, forgiven: 0,
    expected: [],
  };
  let end: { outcome: Outcome; reason: string; triggersBehind?: boolean };
  try {
    await ride(run);
    const complete = await finish(run);
    end = { outcome: "shipped", reason: complete ? "every check passed" : "every check passed, but the crons and routes are still the old ones", triggersBehind: !complete };
  } catch (error) {
    end = await undo(run, reasonOf(error));
  }
  return {
    app: options.app, commit: options.commit, ...end, stable: run.stable, candidate: run.candidate,
    peakPercentage: run.peak, warnings: run.warnings, events: run.events,
  };
}
