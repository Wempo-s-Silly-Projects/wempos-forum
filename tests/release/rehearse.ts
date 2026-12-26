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

// Releases one real build over another on the practice cloud, with the real
// train and the real smoke test, while made-up visitors keep reading. Nothing
// outside this computer is touched.
//
//   node tests/release/rehearse.ts --old <checkout> --new <checkout>
//     --way train|direct        direct is how it went before the train
//     --remove-secret <NAME>    gone from the settings before the release
//     --var NAME=value          changed in the "dashboard" before the release
//     --stamp <text>            the build stamp; "" for an empty one
//     --migrate all|none        none forgets the new migrations
//     --captcha                 with the real Anubis
//     --spread <ms>             how long a deployment takes to arrive (3000)
//     --app accounts --forum <checkout>
//                               releases Wempo Accounts instead; the forum
//                               runs beside it and answers its FORUM_WORKER
//
// The gate needs GitHub and the live site, so here it always says yes. That
// makes the rehearsal harder than a real release, not easier. The last line
// is a JSON report; the exit code only says if the rehearsal itself worked.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { smoke } from "../../scripts/release/smoke.ts";
import { VERSION_CHECK } from "../../scripts/release/smoke/checks-deployment.ts";
import { runTrain } from "../../scripts/release/train.ts";
import type { AppName, TrainReport } from "../../scripts/release/types.ts";
import { startLocalCloud, type LocalCloud, type VisitorReport } from "./local-cloud.ts";

const SECOND = 1000;
const TIMES = { stepWatchMs: 10 * SECOND, watchMs: 15 * SECOND, pollMs: 3 * SECOND, settleMs: 40 * SECOND };
const DIRECT_WATCH_MS = 15 * SECOND;
const VISIT_EVERY_MS = 250;
// Sign-in says "wrong password" when the forum can't be asked, so the last one
// stands in for people who sign in.
const ACCOUNTS_PATHS = ["/", "/api/me", "/js/accounts.js", "/?return=https%3A%2F%2Fwempos-forum.com", "/api/version/relay"];

const { values } = parseArgs({
  options: {
    old: { type: "string" }, new: { type: "string" }, way: { type: "string", default: "train" },
    "remove-secret": { type: "string", multiple: true, default: [] }, var: { type: "string", multiple: true, default: [] },
    stamp: { type: "string" }, migrate: { type: "string", default: "all" },
    captcha: { type: "boolean", default: false }, spread: { type: "string", default: "3000" },
    app: { type: "string", default: "forum" }, forum: { type: "string" },
  },
});

function note(text: string): void {
  process.stderr.write(`${text}\n`);
}

function appToRelease(): AppName {
  const { app, forum } = values;
  if (app !== "forum" && app !== "accounts") throw new Error("--app knows forum and accounts");
  if ((app === "accounts") !== (forum !== undefined)) throw new Error("--app accounts and --forum <checkout> belong together");
  return app;
}

function checkout(path: string | undefined, name: string): string {
  if (!path) throw new Error(`--${name} <checkout> is missing`);
  return resolve(path);
}

const migrationNames = (root: string): readonly string[] =>
  readdirSync(join(root, "migrations")).filter((name) => name.endsWith(".sql")).sort();

function splitVar(text: string): readonly [string, string] {
  const at = text.indexOf("=");
  if (at < 1) throw new Error("--var wants NAME=value");
  return [text.slice(0, at), text.slice(at + 1)];
}

interface Release {
  readonly cloud: LocalCloud;
  readonly root: string;
  readonly commit: string;
  readonly stamp: string;
}

async function byTrain({ cloud, root, commit, stamp }: Release): Promise<TrainReport> {
  return await runTrain({
    app, root, commit, stamp, origin: cloud.origin, migrations: migrationNames(root), steps: [],
    ...TIMES, versionCheck: VERSION_CHECK.name, allowRemoved: [],
  }, {
    platform: cloud, smoke, affinity: async () => false,
    gate: async () => [{ name: "gate", ok: true, ms: 0, detail: "not rehearsed" }],
    now: () => Date.now(), sleep: (ms) => new Promise((done) => { setTimeout(done, ms); }),
    log: ({ at, stage, text }) => note(`${at.slice(11, 19)} ${stage}: ${text}`),
  });
}

async function straightOut({ cloud, commit, stamp }: Release): Promise<string> {
  const id = await cloud.deployDirectly({ commit, message: `release ${stamp}`, vars: { COMMIT_SHA: stamp } });
  await new Promise((done) => { setTimeout(done, DIRECT_WATCH_MS); });
  return id;
}

function summary(seen: VisitorReport, candidate: string | null, liveAtEnd: readonly string[]): object {
  const isNew = (versionId: string | null): boolean => versionId !== null && versionId === candidate;
  const visits = seen.sightings.filter(({ versionId }) => isNew(versionId));
  const span = visits.length ? (visits.at(-1)?.at ?? 0) - (visits[0]?.at ?? 0) : 0;
  return {
    visits: seen.sightings.length, visitsToNewVersion: visits.length, secondsWithNewVersion: Math.round(span / SECOND),
    brokenVisits: seen.broken.length, brokenVisitsOnNewVersion: seen.broken.filter(({ versionId }) => isNew(versionId)).length,
    newVersionLiveAtEnd: candidate !== null && liveAtEnd.includes(candidate),
  };
}

async function pagesToRead(cloud: LocalCloud): Promise<readonly string[]> {
  if (app === "accounts") return ACCOUNTS_PATHS;
  const { threads } = await cloud.seed();
  return ["/", `/api/posts/${threads[0]}`, "/api/posts", `/posts/${threads[0]}`];
}

async function rehearse(cloud: LocalCloud, root: string): Promise<object> {
  const commit = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const paths = await pagesToRead(cloud);
  if (values.migrate === "all") await cloud.applyMigrations(root);
  const secrets = Object.fromEntries(values["remove-secret"].map((name) => [name, null]));
  const vars = Object.fromEntries(values.var.map(splitVar));
  if (Object.keys({ ...secrets, ...vars }).length) await cloud.changeSettings({ secrets, vars });
  cloud.setSource(root);
  const release: Release = { cloud, root, commit, stamp: values.stamp ?? commit.slice(0, 8) };
  const crowd = cloud.crowd({ paths, everyMs: VISIT_EVERY_MS });
  const started = Date.now();
  const report = values.way === "direct" ? null : await byTrain(release);
  const candidate = report ? report.candidate : await straightOut(release);
  const seconds = Math.round((Date.now() - started) / SECOND);
  const seen = await crowd.stop();
  const live = (await cloud.live()).filter(({ percentage }) => percentage > 0).map(({ versionId }) => versionId);
  return {
    way: values.way, outcome: report?.outcome ?? "deployed", reason: report?.reason ?? "", warnings: report?.warnings ?? [],
    peakPercentage: report?.peakPercentage ?? 100, seconds, ...summary(seen, candidate, live),
  };
}

const app = appToRelease();
const oldRoot = checkout(values.old, "old");
const newRoot = checkout(values.new, "new");
const cloud = await startLocalCloud({
  source: oldRoot, ...(app === "accounts" ? { beside: checkout(values.forum, "forum") } : {}), captcha: values.captcha, propagationMs: Number(values.spread),
  // What production can see of its own errors: only the uncaught ones.
  errorsAre: "exceptions",
});
try {
  process.stdout.write(`${JSON.stringify(await rehearse(cloud, newRoot))}\n`);
} finally {
  await cloud.stop();
}
