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

// The release smoke test: is this deployment of the forum good enough for
// visitors? Everything goes over HTTP from outside and nothing is imported
// from the app, so a build can't vouch for itself. It fails closed: a check
// that can't run is a failed check. It posts nothing and signs nobody up; the
// traces it leaves are the ones any visitor leaves (one guest session in a
// "full" run, a view on the thread it opens).
//
// The free plan has 100,000 Worker requests a day, so a run is small: see
// tests/release/smoke.test.js for the pinned number of requests.
import { randomInt } from "node:crypto";
import { passAnubis } from "./anubis-pass.js";
import { smokeAccounts } from "./smoke-accounts.js";
import { ASSET_CHECKS } from "./smoke/checks-assets.js";
import { DEPLOYMENT_CHECKS, VERSION_CHECK } from "./smoke/checks-deployment.js";
import { isLockedApi, lockedChecks } from "./smoke/checks-locked.js";
import { READ_CHECKS } from "./smoke/checks-reads.js";
import { createClient, describe, failure, NotChecked, SmokeFailure } from "./smoke/http.js";

const TOTAL_MS = 150_000;
const MAX_SALT = 1_000_000_000;

async function timed(name, work) {
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  try {
    return { name, ok: true, detail: await work(), ms: ms() };
  } catch (error) {
    if (error instanceof NotChecked) return { name, ok: true, skipped: true, detail: error.message, ms: ms() };
    return { name, ok: false, ...failure(error), ms: ms() };
  }
}

// The way in. With the CAPTCHA off, or for a client Anubis has no doubts
// about, there is nothing to solve; a full run then still asks Anubis for its
// own page, because the forum opens to everyone when Anubis is broken.
async function wayIn(client, first, depth) {
  first ??= await client.ask("/api/version");
  const pass = await passAnubis(client, first);
  if (pass.challenged || depth === "light") return pass.detail;
  const page = await client.ask("/.within.website/?redir=%2F", { headers: { Accept: "text/html" }, label: "GET Anubis page" });
  if (page.status >= 500) throw new SmokeFailure(describe(page));
  return pass.detail;
}

// Any maintenance answer anywhere in the run counts, and both a page and an
// API call must have been looked at.
function maintenance({ client, homeHtml, threads, empty }) {
  const seen = client.maintenance();
  if (seen.length) throw new SmokeFailure(`maintenance is on: ${[...new Set(seen)].slice(0, 3).join(", ")}`);
  if (homeHtml === undefined || (!threads.length && !empty)) throw new SmokeFailure("can't tell: the home page or the feed didn't load");
  return "no maintenance page or answer in this run";
}

const ALL_CHECKS = [VERSION_CHECK, ...READ_CHECKS, ...DEPLOYMENT_CHECKS, ...ASSET_CHECKS];

// One after the other: later checks use what earlier ones found.
async function runAll(checks, context) {
  const results = [];
  for (const check of checks) {
    if (context.target.depth === "full" || check.light) results.push(await timed(check.name, () => check.run(context)));
  }
  return results;
}

export const smoke = async (target) => {
  if (target.app === "accounts") return await smokeAccounts(target);
  let client;
  try {
    client = createClient({ origin: target.origin, headers: target.headers, totalMs: TOTAL_MS });
  } catch {
    return [{ name: "smoke", ok: false, ms: 0, detail: "the address or the headers to check with are not valid" }];
  }
  const context = { client, target, salt: randomInt(1, MAX_SALT), threads: [] };
  // Beta's site lock comes before everything, Anubis too. No answer at all is
  // for wayIn to report, which asks again.
  const first = target.mayBeLocked ? await client.ask("/api/version").catch(() => null) : null;
  if (first && isLockedApi(first)) return await runAll(lockedChecks(ALL_CHECKS, context), context);
  const results = [await timed("way in (Anubis)", () => wayIn(client, first, target.depth))];
  // Without a pass every answer is a challenge; one clear reason is enough.
  if (!results[0]?.ok) return [...results, await timed("maintenance", async () => maintenance(context))];
  results.push(...await runAll(ALL_CHECKS, context));
  results.push(await timed("maintenance", async () => maintenance(context)));
  return results;
};
