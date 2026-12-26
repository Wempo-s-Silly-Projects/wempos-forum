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

// After `production` moves: does the live site really run that commit, and is
// it healthy? .github/workflows/after-deploy.yml runs this from GitHub, so it
// also notices what the train can't: a build that never ran, a deploy that
// went around the train, a switch flipped in the Cloudflare dashboard.
//
//   node scripts/release/after-deploy.ts <full sha> [--origin <url>] [--wait <minutes>]
//
// It only looks. Rolling back is the train's job, or a person's with
// scripts/release/rollback.ts.
import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { smoke } from "./smoke.ts";
import { VERSION_CHECK } from "./smoke/checks-deployment.ts";
import type { CheckResult, Smoke, SmokeTarget } from "./types.ts";

const LIVE = "https://wempos-forum.com";
const MINUTE_MS = 60_000;
// Every look costs a few of the free plan's 100,000 requests a day.
const POLL_MS = 45_000;
const DEFAULT_WAIT_MINUTES = 25;
// Longer than the train watches a new version (deploy.ts, TIMES).
const CONFIRM_MS = 7 * MINUTE_MS;

export interface AfterDeploy {
  readonly target: Omit<SmokeTarget, "depth">;
  readonly smoke: Smoke;
  readonly waitMs: number;
  // Look once more after this long: the train may still take it back.
  readonly confirmMs?: number;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
}

// Waits for the commit to arrive, then runs the full test. When it never
// arrives, the last quick look says what answered instead.
export async function checkAfterDeploy({ target, smoke: run, waitMs, confirmMs = 0, now, sleep }: AfterDeploy): Promise<readonly CheckResult[]> {
  const deadline = now() + waitMs;
  for (;;) {
    const quick = await run({ ...target, depth: "light" });
    if (quick.some(({ name, ok }) => name === VERSION_CHECK.name && ok)) {
      const full = await run({ ...target, depth: "full" });
      if (confirmMs === 0 || full.some(({ ok }) => !ok)) return full;
      await sleep(confirmMs);
      const later = await run({ ...target, depth: "light" });
      return [...full, ...later.map((result) => ({ ...result, name: `${result.name}, later` }))];
    }
    if (now() >= deadline) {
      const arrived = { name: "the commit is live", ok: false, ms: waitMs, detail: `not after ${Math.round(waitMs / MINUTE_MS)} minutes` };
      return [arrived, ...quick];
    }
    await sleep(POLL_MS);
  }
}

async function main(args: readonly string[]): Promise<boolean> {
  const { values, positionals } = parseArgs({
    args: [...args], allowPositionals: true, options: { origin: { type: "string" }, wait: { type: "string" } },
  });
  const [commit, ...extra] = positionals;
  const minutes = Number(values.wait ?? DEFAULT_WAIT_MINUTES);
  if (!commit || !/^[0-9a-f]{40}$/.test(commit) || extra.length || !(minutes >= 0 && Number.isFinite(minutes))) {
    throw new Error("usage: node scripts/release/after-deploy.ts <full sha> [--origin <url>] [--wait <minutes>]");
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const migrations = readdirSync(join(root, "migrations")).filter((name) => name.endsWith(".sql")).sort();
  const results = await checkAfterDeploy({
    target: { app: "forum", origin: values.origin ?? LIVE, headers: {}, commit, migrations },
    smoke, waitMs: minutes * MINUTE_MS, confirmMs: CONFIRM_MS, now: () => Date.now(), sleep: (ms) => new Promise((done) => { setTimeout(done, ms); }),
  });
  for (const { name, ok, detail } of results) process.stdout.write(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}\n`);
  return results.length > 0 && results.every(({ ok }) => ok);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main(process.argv.slice(2)) ? 0 : 1;
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "unknown error"}\n`);
    process.exitCode = 2;
  }
}
