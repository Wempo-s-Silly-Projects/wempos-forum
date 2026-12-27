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

// The release smoke test for Wempo Accounts: is this deployment good enough
// for visitors? Over HTTP from outside, nothing imported from the app, and it
// fails closed: a check that can't run is a failed check. It writes nothing,
// makes no account and signs nobody in.
//
// Accounts has no CAPTCHA and no maintenance page, so there is no way in to
// find first. Any 503 counts as broken.
//
// The relay is only in the "full" test: it asks the forum, and a hiccup there
// while the train is watching shouldn't undo a healthy Accounts release.
import { VERSION_CHECK } from "./smoke/checks-deployment.ts";
import type { Check, Context } from "./smoke/context.ts";
import { createClient, failure, type Client } from "./smoke/http.ts";
import { API_CHECKS, SESSION_CHECK } from "./smoke-accounts/checks-api.ts";
import { PAGE_CHECK, PAGE_CHECKS } from "./smoke-accounts/checks-page.ts";
import type { CheckResult, Smoke } from "./types.ts";

const TOTAL_MS = 60_000;

const ALL_CHECKS: readonly Check[] = [VERSION_CHECK, PAGE_CHECK, SESSION_CHECK, ...API_CHECKS, ...PAGE_CHECKS];

async function timed(check: Check, context: Context): Promise<CheckResult> {
  const started = performance.now();
  const ms = () => Math.round(performance.now() - started);
  try {
    return { name: check.name, ok: true, detail: await check.run(context), ms: ms() };
  } catch (error) {
    return { name: check.name, ok: false, ...failure(error), ms: ms() };
  }
}

export const smokeAccounts: Smoke = async (target) => {
  const nothingChecked = (detail: string): readonly CheckResult[] => [{ name: "smoke", ok: false, ms: 0, detail }];
  if (target.app !== "accounts") return nothingChecked("this smoke test is for Accounts, so nothing was checked");
  let client: Client;
  try {
    client = createClient({ origin: target.origin, headers: target.headers, totalMs: TOTAL_MS });
  } catch {
    return nothingChecked("the address or the headers to check with are not valid");
  }
  const context: Context = { client, target, salt: 0, threads: [] };
  const results: CheckResult[] = [];
  for (const check of ALL_CHECKS) {
    if (target.depth === "full" || check.light) results.push(await timed(check, context));
  }
  return results;
};
