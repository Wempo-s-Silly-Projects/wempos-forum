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

// `pnpm run deploy --dry-run`: the release train without the train. It asks
// what a release asks, builds what it would upload and prints each step it
// would take. It never uploads, moves visitors or touches a setting, a secret
// or a database.
import { MAINTENANCE_VAR, maintenanceIsOn } from "./train.js";

const STAMP_VAR = "COMMIT_SHA";
const FOLLOWS_LIVE = "fast-forward";
const NO_TOKEN = "what Cloudflare runs right now (CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID aren't set), so secrets, maintenance mode and Durable Objects weren't compared";

// Whatever a practice run hands to Cloudflare's API goes through this, so a
// mistake in here ends in an error and not in a release.
export function readOnly(fetcher) {
  return async (url, init = {}) => {
    const method = (init.method ?? "GET").toUpperCase();
    if (method !== "GET") throw new Error(`a dry run only reads, and this was a ${method}`);
    return await fetcher(url, init);
  };
}

const reasonOf = (error) => (error instanceof Error ? error.message : "unknown error");
const count = (number, word) => `${number} ${word}${number === 1 ? "" : "s"}`;

async function lookAtLive({ platform, askLive }, open) {
  if (platform) {
    try {
      const serving = (await platform.live()).filter(({ percentage }) => percentage > 0);
      if (serving.length !== 1) return { problem: "another release is halfway: the live site is split between versions" };
      const version = await platform.version(serving[0].versionId);
      return { version, commit: version.vars[STAMP_VAR] ?? "", blocked: await platform.blockedBy() };
    } catch (error) {
      open.push(`what Cloudflare runs right now: ${reasonOf(error)}`);
    }
  } else {
    open.push(NO_TOKEN);
  }
  try {
    return { commit: await askLive() };
  } catch (error) {
    open.push(`whether this follows the live commit: ${reasonOf(error)}`);
    return { commit: "", blind: true };
  }
}

const DIRECT_STEPS = [
  "upload it and give it to everybody at once, without a test at 0%",
  "test the real address right after. Nothing rolls back by itself on this path",
];

function trainSteps({ origin, steps, watchMs }, version) {
  const maintenance = version !== undefined && maintenanceIsOn(version.vars);
  const compare = version
    ? `compare ${count(version.secretNames.length, "secret")} and ${count(version.bindings.length, "binding")} with the live version, by name`
    : "compare secrets, bindings and settings with the live version, by name";
  return [
    maintenance
      ? `upload it twice, because the live site is in maintenance (${MAINTENANCE_VAR}) and stays that way: one copy to test, one for visitors`
      : "upload it; no visitor gets it yet",
    compare,
    `test it on ${origin} at 0%, where only the test can see it`,
    ...(steps.length > 0 && !maintenance ? [`give it to ${steps.map((step) => `${step}%`).join(", ")} of visitors, and watch each time`] : []),
    `give it to 100% of visitors, test again and watch for ${Math.round(watchMs / 1000)} s; the old version comes back if that fails`,
  ];
}

function triggerStep({ crons, routes }) {
  return `set the crons (${crons.join(", ") || "none"}), the routes (${routes.join(", ") || "none"}) and the log settings`;
}

// 0: nothing found that would stop this release. 1: something would.
export async function practise({ options, why }, deps) {
  const { print } = deps;
  const { app, root, commit, stamp } = options;
  const open = [];
  const problems = [];
  print(`DRY RUN of ${stamp} for ${options.origin}. Nothing goes online.`);

  const live = await lookAtLive(deps, open);
  if (live.problem) problems.push(live.problem);
  if (live.blocked && !why) problems.push(`this build can't be released in steps: ${live.blocked}`);
  if (live.version) print(`live now: ${live.commit || "a version without a stamp"} (${live.version.versionId})`);

  const answers = await deps.gate({ app, root, commit, liveCommit: live.commit ?? "" });
  // Not knowing the live commit is this computer's problem, not the build's.
  const results = answers.filter(({ name, ok }) => ok || !live.blind || name !== FOLLOWS_LIVE);
  for (const { name, ok, detail } of results) print(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
  problems.push(...results.filter(({ ok }) => !ok).map(({ name }) => name));
  if (results.length === 0) problems.push("the gate gave no answer");

  try {
    print(`ok   build: ${await deps.build({ commit, message: `release ${stamp}`, vars: { [STAMP_VAR]: stamp } })}`);
  } catch (error) {
    print(`FAIL build: ${reasonOf(error)}`);
    problems.push("build");
  }

  print(why ? `\nA real run is a direct release: ${why}. It would:` : "\nA real run would now:");
  const steps = why ? DIRECT_STEPS : trainSteps(options, live.version);
  [...steps, triggerStep(await deps.triggers())].forEach((step, index) => { print(`  ${index + 1}. ${step}`); });

  print("");
  for (const text of open) print(`not checked: ${text}`);
  if (problems.length > 0) print(`WOULD STOP: ${problems.join("; ")}`);
  else print(open.length > 0 ? "This build would go out, as far as this run could look." : "This build would go out, if its tests on the site pass.");
  print("NOTHING WENT ONLINE.");
  return problems.length > 0 ? 1 : 0;
}
