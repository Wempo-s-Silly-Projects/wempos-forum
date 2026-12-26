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

// The release gate: what has to be true before anything is uploaded. It only
// reads. A check that can't be answered is a failed check.
//
//   node scripts/release/gate.ts <full sha> [--live <sha>] [--wait <minutes>]
//        [--ack name,routes,d1] [--app forum|accounts] [--root <checkout>]
//
// --live is the commit production runs; without it /api/version is asked.
// --wait gives pending GitHub checks that long to finish.
// --ack allows a changed worker name, route or database in wrangler.toml.
// GITHUB_TOKEN is used when it's set; the repo is public, so it's optional.
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { APPS, REQUIRED_CHECKS, type RequiredCheck } from "./gate/apps.ts";
import { checkCommit, checkFastForward, checkTree, configRivals } from "./gate/commit.ts";
import { createGit, readAt, resolveCommit, type Git } from "./gate/git.ts";
import { requiredChecks, type Clock } from "./gate/github.ts";
import { checkNew, checkShipped } from "./gate/migrations.ts";
import { readToml, type ReadToml } from "./gate/toml.ts";
import { environmentProblems, IDENTITY, identityProblems, migrationFolders, settingsProblems, type Identity } from "./gate/worker-config.ts";
import type { AppName, CheckResult, Gate, GateInput } from "./types.ts";

export interface GateDeps {
  readonly fetch: typeof fetch;
  readonly git: (root: string) => Git;
  readonly clock: Clock;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly readToml: ReadToml;
}

export interface GateOptions {
  // Defaults to REQUIRED_CHECKS for the app.
  readonly required?: readonly RequiredCheck[];
  readonly waitMs?: number;
  readonly acknowledge?: readonly Identity[];
}

const CONFIG = "wrangler.toml";
const MINUTE_MS = 60_000;
const VERSION_TIMEOUT_MS = 15_000;

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((done) => { setTimeout(done, Math.max(0, ms)); }),
};

function defaults(): GateDeps {
  // Looked up per call: a proxy set up later still counts.
  return { fetch: (...args) => fetch(...args), git: createGit, clock: systemClock, env: process.env, readToml };
}

function reason(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ");
}

function throwProblems(problems: readonly string[]): void {
  if (problems.length) throw new Error(problems.join("; "));
}

async function checkSettings(deps: GateDeps, git: Git, { root, commit }: GateInput): Promise<string> {
  const config = await deps.readToml(await readAt(git, commit, CONFIG));
  const rivals = configRivals(root).map((path) => `${path} would be used instead of ${CONFIG}`);
  throwProblems([...settingsProblems(config), ...rivals, ...environmentProblems(root, deps.env)]);
  return `version ${String((config.vars as { VERSION: string }).VERSION)}, maintenance mode off, top level ships`;
}

async function checkIdentity(deps: GateDeps, git: Git, commit: string, live: string, acknowledge: readonly Identity[]): Promise<string> {
  const [candidate, current] = await Promise.all([commit, live].map(async (at) => deps.readToml(await readAt(git, at, CONFIG))));
  if (!candidate || !current) throw new Error(`${CONFIG} can't be read`);
  throwProblems(identityProblems(candidate, current, acknowledge));
  return `${String(candidate.name)}: name, routes and databases as live${acknowledge.length ? ` (acknowledged: ${acknowledge.join(", ")})` : ""}`;
}

// Folders of both commits, so a folder can't leave the config unnoticed.
async function folders(deps: GateDeps, git: Git, commits: readonly string[]): Promise<readonly string[]> {
  const configs = await Promise.all(commits.map(async (at) => deps.readToml(await readAt(git, at, CONFIG))));
  return [...new Set(configs.flatMap(migrationFolders))];
}

type Timed = (name: string, check: () => Promise<string>) => Promise<CheckResult>;

function timed(clock: Clock): Timed {
  return async (name, check) => {
    const start = clock.now();
    try {
      const detail = await check();
      return { name, ok: true, ms: clock.now() - start, detail };
    } catch (error) {
      return { name, ok: false, ms: clock.now() - start, detail: reason(error) };
    }
  };
}

async function githubResults(deps: GateDeps, options: GateOptions, { app, commit }: GateInput): Promise<readonly CheckResult[]> {
  const start = deps.clock.now();
  const required = options.required ?? REQUIRED_CHECKS[app];
  const github = {
    fetch: deps.fetch, clock: deps.clock, repo: APPS[app].repo, token: deps.env.GITHUB_TOKEN || undefined, waitMs: options.waitMs ?? 0,
  };
  const ms = (): number => deps.clock.now() - start;
  try {
    const verdicts = await requiredChecks(github, commit, required);
    return verdicts.map(({ name, state, detail }) => ({ name: `GitHub: ${name}`, ok: state === "green", ms: ms(), detail }));
  } catch (error) {
    return [{ name: `GitHub: ${required.map(({ name }) => name).join(", ") || "checks"}`, ok: false, ms: ms(), detail: reason(error) }];
  }
}

export function createGate(options: GateOptions = {}, overrides: Partial<GateDeps> = {}): Gate {
  return async (input) => {
    const deps = { ...defaults(), ...overrides };
    const { root, commit, app } = input;
    const git = deps.git(root);
    const run = timed(deps.clock);
    const known = await run("commit", () => checkCommit(git, commit));
    // Everything else is about this commit; without one there's no answer.
    if (!known.ok) return [known];
    const forward = await run("fast-forward", () => checkFastForward(git, commit, input.liveCommit));
    const live = forward.detail;
    const tree = await run("checkout", () => checkTree(git, commit, APPS[app].unshippedAssets));
    const settings = await run("release settings", () => checkSettings(deps, git, input));
    const results = [known, forward.ok ? { ...forward, detail: `contains live ${live.slice(0, 8)}` } : forward, tree, settings];
    // These compare with the live commit, so they need to know it.
    const compared = !forward.ok ? [] : [
      await run("same worker", () => checkIdentity(deps, git, commit, live, options.acknowledge ?? [])),
      await run("shipped migrations", async () => checkShipped(git, commit, live, await folders(deps, git, [commit, live]))),
      await run("new migrations", async () => checkNew(git, commit, live, await folders(deps, git, [commit, live]))),
    ];
    return [...results, ...compared, ...await githubResults(deps, options, input)];
  };
}

export const gate: Gate = createGate();

export function isGreen(results: readonly CheckResult[]): boolean {
  return results.length > 0 && results.every(({ ok }) => ok);
}

export function formatGate(results: readonly CheckResult[]): string {
  const lines = results.map(({ name, ok, detail }) => `${ok ? "ok  " : "STOP"}  ${name}: ${detail}`);
  return `${lines.join("\n")}\nGATE ${isGreen(results) ? "GREEN" : "RED"}\n`;
}

// What /api/version says production runs, as a full SHA.
export async function askLiveCommit(app: AppName, git: Git, fetcher: typeof fetch = fetch): Promise<string> {
  const hint = "pass --live <sha of the commit production runs>";
  const response = await fetcher(`${APPS[app].origin}/api/version`, { signal: AbortSignal.timeout(VERSION_TIMEOUT_MS) })
    .catch((error: unknown) => { throw new Error(`/api/version didn't answer (${reason(error)}); ${hint}`); });
  if (response.status !== 200) throw new Error(`/api/version answered ${response.status}; ${hint}`);
  const body: unknown = await response.json().catch(() => null);
  const stamp = typeof body === "object" && body !== null && "commit" in body ? body.commit : null;
  const full = typeof stamp === "string" ? await resolveCommit(git, stamp) : null;
  if (!full) throw new Error(`/api/version names no commit this checkout has; git fetch, or ${hint}`);
  return full;
}

export function identityList(text: string | undefined): readonly Identity[] {
  const names = (text ?? "").split(",").map((name) => name.trim()).filter(Boolean);
  return names.map((name) => {
    const known = IDENTITY.find((key) => key === name);
    if (!known) throw new Error(`--ack knows ${IDENTITY.join(", ")}, not "${name}"`);
    return known;
  });
}

async function runCli(args: readonly string[]): Promise<boolean> {
  const { values, positionals } = parseArgs({
    args: [...args], allowPositionals: true,
    options: { live: { type: "string" }, wait: { type: "string" }, ack: { type: "string" }, app: { type: "string" }, root: { type: "string" } },
  });
  const [commit, ...extra] = positionals;
  const app = (["forum", "accounts"] as const).find((name) => name === (values.app ?? "forum"));
  const minutes = Number(values.wait ?? 0);
  if (!commit || extra.length || !app || !(minutes >= 0 && Number.isFinite(minutes))) {
    throw new Error("usage: node scripts/release/gate.ts <full sha> [--live <sha>] [--wait <minutes>] [--ack name,routes,d1] [--app forum|accounts] [--root <checkout>]");
  }
  const root = resolve(values.root ?? resolve(dirname(fileURLToPath(import.meta.url)), "..", ".."));
  const liveCommit = values.live ?? await askLiveCommit(app, createGit(root));
  const check = createGate({ waitMs: minutes * MINUTE_MS, acknowledge: identityList(values.ack) });
  const results = await check({ app, root, commit, liveCommit });
  process.stdout.write(formatGate(results));
  return isGreen(results);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await runCli(process.argv.slice(2)) ? 0 : 1;
  } catch (error) {
    process.stdout.write(`STOP  ${reason(error)}\nGATE RED\n`);
    process.exitCode = 1;
  }
}
