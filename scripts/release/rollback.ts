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

// Puts an earlier version of the forum back in front of every visitor.
//
//   node scripts/release/rollback.ts                 what would happen
//   node scripts/release/rollback.ts --yes           do it
//   node scripts/release/rollback.ts --list          versions to choose from
//   node scripts/release/rollback.ts --to <id> --yes go back to that one
//   add --env beta for the beta site, or --app accounts for Wempo Accounts
//
// Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. Works in a checkout
// without node_modules. Code goes back; the database does not.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  cloudflarePlatform, history, type CloudflareOptions, type FetchLike, type History, type PastVersion, type Sleep, type VersionDetails,
} from "./platform-cf.ts";
import { maintenanceIsOn } from "./train.ts";

export interface RollbackDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly print: (line: string) => void;
  // For tests.
  readonly fetch?: FetchLike;
  readonly sleep?: Sleep;
}

interface Site {
  readonly worker: string;
  readonly origin: string;
  // The branch whose next push would deploy over a rollback.
  readonly branch: string;
  readonly flag: string;
}

interface Request {
  readonly site: Site;
  readonly env: string | undefined;
  readonly to: string | undefined;
  readonly list: boolean;
  readonly yes: boolean;
}

interface Target {
  readonly version: PastVersion;
  readonly details: VersionDetails;
}

const PRODUCTION: Site = { worker: "wempos-forum", origin: "https://wempos-forum.com", branch: "production", flag: "" };
const BETA: Site = { worker: "wempos-forum-beta", origin: "https://beta.wempos-forum.com", branch: "development", flag: " --env beta" };
const ACCOUNTS: Site = { worker: "accounts", origin: "https://accounts.wempos-forum.com", branch: "main", flag: " --app accounts" };
const COMMAND = "node scripts/release/rollback.ts";
const USAGE = `usage: ${COMMAND} [--env beta | --app accounts] [--to <version-id>] [--list] [--yes]`;
const VERSION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const LISTED = 10;

// The rollback can't be done; the message says why.
class Impossible extends Error {}

function parse(argv: readonly string[]): Request {
  const { values } = parseArgs({
    args: [...argv],
    options: { app: { type: "string" }, env: { type: "string" }, to: { type: "string" }, list: { type: "boolean" }, yes: { type: "boolean" } },
  });
  if (values.env !== undefined && values.env !== "beta") throw new Error("--env can only be beta; leave it out for the live site");
  if (values.app !== undefined && (values.app !== "accounts" || values.env !== undefined)) throw new Error("--app can only be accounts, without --env");
  if (values.to !== undefined && !VERSION_ID.test(values.to)) throw new Error("--to needs a whole version id, as --list prints it");
  if (values.list && (values.yes || values.to !== undefined)) throw new Error("--list only lists; use it without --to and --yes");
  return {
    site: values.app ? ACCOUNTS : values.env === "beta" ? BETA : PRODUCTION, env: values.env, to: values.to, list: values.list ?? false, yes: values.yes ?? false,
  };
}

function buildOf(version: PastVersion): string {
  return version.details?.info.vars.COMMIT_SHA || "unknown";
}

function when(iso: string): string {
  return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}

function liveNow(past: History): string | null {
  return past.live.find(({ percentage }) => percentage === 100)?.versionId ?? null;
}

function printList(past: History, print: RollbackDeps["print"]): void {
  const live = liveNow(past);
  print("time (UTC)            version id                            build    message");
  for (const version of past.versions.slice(0, LISTED)) {
    const marks = [
      version.versionId === live ? "LIVE NOW" : "",
      version.rolledBack ? "was rolled back" : "",
      version.deployable ? "" : "too old to go back to",
      version.details?.blocked ? "can't go back: Durable Object migration" : "",
    ].filter((mark) => mark !== "");
    const message = version.message.replaceAll(/\s+/g, " ").slice(0, 80);
    print(`${when(version.deployedOn)}  ${version.versionId}  ${buildOf(version).padEnd(7)}  ${[message, ...marks.map((mark) => `[${mark}]`)].join(" ").trim()}`);
  }
}

// The newest version that had everyone before the live one and wasn't taken
// back itself. During a split nothing is fully live, so it's the version the
// split started from.
export function previousVersion(past: History): PastVersion | null {
  const live = liveNow(past);
  const from = past.versions.findIndex(({ versionId }) => versionId === live) + 1;
  return past.versions.slice(from).find(({ rolledBack }) => !rolledBack) ?? null;
}

function choose(past: History, to: string | undefined): PastVersion {
  if (to !== undefined && to === liveNow(past)) throw new Impossible("that version already has every visitor");
  const version = to === undefined ? previousVersion(past) : past.versions.find(({ versionId }) => versionId === to);
  if (version) return version;
  throw new Impossible(to === undefined
    ? "there is no earlier version to go back to in the last 100 deployments"
    : "that version never had every visitor in the last 100 deployments, so nobody knows if it works; pick one from --list");
}

async function findTarget(options: CloudflareOptions, to: string | undefined): Promise<{ past: History; target: Target }> {
  const first = await history(options, { details: LISTED, include: to });
  const version = choose(first, to);
  if (!version.deployable) throw new Impossible("Cloudflare only goes back to the newest 100 versions, and that one is older");
  // Only when it lies further back than the versions read in full.
  const past = version.details ? first : await history(options, { details: LISTED, include: version.versionId });
  const details = past.versions.find(({ versionId }) => versionId === version.versionId)?.details;
  if (!details) throw new Impossible("the deployments changed while looking; run this again");
  if (details.blocked) {
    throw new Impossible(`${version.versionId} (build ${details.info.vars.COMMIT_SHA || "unknown"}): ${details.blocked}. `
      + "Cloudflare refuses that, and every older version too. Fix the code and release that instead");
  }
  return { past, target: { version, details } };
}

function describeSplit(past: History): string {
  return past.live.map(({ versionId, percentage }) => {
    const known = past.versions.find((version) => version.versionId === versionId);
    return `${versionId} at ${percentage}%${known ? ` (build ${buildOf(known)})` : ""}`;
  }).join(", ");
}

function printWarnings({ site }: Request, past: History, { version, details }: Target, print: RollbackDeps["print"]): void {
  print("");
  print("Database migrations are NOT undone: the older code runs on today's database. If the newer release");
  print("  removed or renamed something in it, the older code can break.");
  print("Secrets and vars go back too, to the values that version had.");
  if (maintenanceIsOn(details.info.vars)) print("WARNING: that version has MAINTENANCE MODE ON; visitors will see the maintenance page.");
  const live = past.versions.find(({ versionId }) => versionId === liveNow(past));
  const build = buildOf(version);
  if (!live || build === "unknown" || buildOf(live) !== build) return;
  print(`WARNING: SAME CODE as now (build ${build}); only secrets or vars differ. If the code is what's broken, this won't help.`);
  const other = past.versions.slice(past.versions.indexOf(version) + 1)
    .find((one) => !one.rolledBack && one.details && !one.details.blocked && buildOf(one) !== build);
  if (other) print(`  The last different build is ${buildOf(other)}: ${COMMAND}${site.flag} --to ${other.versionId} --yes`);
}

function printPlan(request: Request, past: History, target: Target, print: RollbackDeps["print"]): void {
  const { version } = target;
  print(`Site:       ${request.site.origin} (${request.site.worker})`);
  print(`Live now:   ${describeSplit(past)}`);
  if (past.live.length > 1) print("            A release may be running right now. Stop it first, or it can undo this.");
  print(`Going back: ${version.versionId} (build ${buildOf(version)}), had everyone from ${when(version.deployedOn)}`);
  printWarnings(request, past, target, print);
  print("");
}

function printAfter({ site }: Request, { version }: Target, print: RollbackDeps["print"]): void {
  print(`DONE: ${version.versionId} has every visitor. Read back from Cloudflare.`);
  print("");
  print("Check it (it can take a few seconds to arrive everywhere):");
  print(`  curl -s ${site.origin}/api/version    must say "commit":"${buildOf(version)}"`);
  print(`  then open ${site.origin} and ${site === ACCOUNTS ? "sign in" : "read a thread"}`);
  print(`Before the next push to ${site.branch}: revert the bad commit there, or that build puts it back live.`);
}

async function carryOut(options: CloudflareOptions, request: Request, target: Target, print: RollbackDeps["print"]): Promise<number> {
  const platform = cloudflarePlatform(options);
  const { versionId } = target.version;
  print("Rolling back...");
  try {
    await platform.deploy([{ versionId, percentage: 100 }], `manual rollback to ${buildOf(target.version)}`);
  } catch (error) {
    print(`NOT CONFIRMED: ${error instanceof Error ? error.message : "unknown error"}`);
    const live = await platform.live().catch(() => null);
    print(live
      ? `Live right now: ${live.map((share) => `${share.versionId} at ${share.percentage}%`).join(", ")}`
      : "Cloudflare doesn't say what is live right now.");
    print(`Look first with ${COMMAND}${request.site.flag} --list, then run the same command again if it's still needed.`);
    return 1;
  }
  printAfter(request, target, print);
  return 0;
}

function cloudflareOptions(request: Request, deps: RollbackDeps): CloudflareOptions {
  const missing = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"].filter((name) => !deps.env[name]);
  if (missing.length > 0) {
    throw new Impossible(`${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} not set in this shell. `
      + "The token needs Workers Scripts: Edit. Nothing was changed");
  }
  return {
    root: resolve(import.meta.dirname, "..", ".."),
    worker: request.site.worker, env: request.env,
    accountId: deps.env.CLOUDFLARE_ACCOUNT_ID ?? "",
    token: () => deps.env.CLOUDFLARE_API_TOKEN,
    processEnv: deps.env,
    note: (text) => { deps.print(`note: ${text}`); },
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
  };
}

// Returns the exit code: 0 fine, 1 not possible or not confirmed, 2 wrong use.
export async function rollback(argv: readonly string[], deps: RollbackDeps): Promise<number> {
  const { print } = deps;
  let request: Request;
  try {
    request = parse(argv);
  } catch (error) {
    print(error instanceof Error ? error.message : "wrong options");
    print(USAGE);
    return 2;
  }
  try {
    const options = cloudflareOptions(request, deps);
    if (request.list) {
      printList(await history(options, { details: LISTED }), print);
      return 0;
    }
    const { past, target } = await findTarget(options, request.to);
    printPlan(request, past, target, print);
    if (request.yes) return await carryOut(options, request, target, print);
    print("Nothing was changed. To do it:");
    print(`  ${COMMAND}${request.site.flag} --to ${target.version.versionId} --yes`);
    return 0;
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    print(error instanceof Impossible ? `Can't roll back: ${reason}.` : `Couldn't read Cloudflare, nothing was changed: ${reason}`);
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await rollback(process.argv.slice(2), {
    env: process.env,
    print: (line) => { process.stdout.write(`${line}\n`); },
  });
}
