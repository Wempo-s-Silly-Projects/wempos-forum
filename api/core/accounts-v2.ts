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

// Accounts v2 (2026-12-15): the version marker, the migration deadline and
// the gate for v2-only features. Nothing here deletes or edits an account:
// a legacy (v1) account keeps its sign-in, posts and profile forever. The
// only thing the deadline changes is that routes which call
// requireAccountsV2 start refusing v1 accounts with a friendly 403 that
// points at the upgrade.
import { forumDb } from "./forum-db.ts";
import { HttpError } from "./http.ts";
import { nowSeconds } from "./crypto.ts";

export const ACCOUNT_VERSION_LEGACY = 1;
export const ACCOUNT_VERSION_V2 = 2;

// Midnight at the start of Feb 1, 2027, US Eastern (EST, UTC-5) = 05:00 UTC.
export const ACCOUNTS_V2_DEADLINE = Date.UTC(2027, 1, 1, 5, 0, 0) / 1000;

export const ACCOUNTS_V2_REQUIRED_MESSAGE =
  "this needs Accounts v2. upgrade your account in settings to use it!";
export const ACCOUNTS_V2_SAME_PASSWORD_MESSAGE =
  "pick a new password that's different from your current one.";

// accountVersion(row) -> 1 or 2. Rows read before migration 0102 (or a
// projection that leaves the column out) count as legacy.
export function accountVersion(value: unknown): number {
  return Number(value) === ACCOUNT_VERSION_V2 ? ACCOUNT_VERSION_V2 : ACCOUNT_VERSION_LEGACY;
}

// accountsV2Status(version, now) -> the small shape the client paints the
// countdown banner and the settings panel from.
// Early v2 badge (2026-12-16 upgrade incentive): a bind-free SQL boolean for
// an account that moved from v1 to v2 before the deadline. Accounts born on
// v2 stamp accounts_v2_at = created_at at sign-up, so "later than created_at"
// leaves them out; upgrades on or after the deadline don't count either.
// Only the boolean ever leaves the server, never the upgrade stamp.
export function earlyV2Sql(alias: string): string {
  return "(" + alias + ".account_version = 2 AND " + alias + ".accounts_v2_at > " + alias + ".created_at AND " +
    alias + ".accounts_v2_at < " + ACCOUNTS_V2_DEADLINE + ")";
}

export function accountsV2Status(version: unknown, now: number = nowSeconds()) {
  const upgraded = accountVersion(version) === ACCOUNT_VERSION_V2;
  return {
    version: upgraded ? ACCOUNT_VERSION_V2 : ACCOUNT_VERSION_LEGACY,
    deadline: ACCOUNTS_V2_DEADLINE,
    deadlinePassed: now >= ACCOUNTS_V2_DEADLINE,
    // True only for a legacy account after the deadline: v2-only features
    // are off for it until it upgrades.
    limited: !upgraded && now >= ACCOUNTS_V2_DEADLINE,
  };
}

export async function readAccountVersion(env: Pick<Env, "FORUM_DB">, userId: number | string): Promise<number> {
  const row = await forumDb(env).prepare("SELECT account_version FROM users WHERE id = ? LIMIT 1")
    .bind(Number(userId)).first();
  return accountVersion(row?.account_version);
}

// requireAccountsV2(env, session) — call it in any route that ships a
// v2-only feature, after requireUser / requireSignedInRead. Before the
// deadline every account passes (that's the migration window); after it, a
// legacy account gets a 403 with code accounts_v2_required. It fails closed:
// with no signed-in user it answers the usual 401 at any time, so a route
// that forgets requireUser can't hand a v2-only feature to a guest.
export async function requireAccountsV2(
  env: Pick<Env, "FORUM_DB">,
  session: { readonly user?: { readonly id: number | string } | null } | null | undefined,
  now: number = nowSeconds(),
): Promise<void> {
  if (!session?.user) throw new HttpError(401, "sign in to do that!");
  if (now < ACCOUNTS_V2_DEADLINE) return;
  if ((await readAccountVersion(env, session.user.id)) === ACCOUNT_VERSION_V2) return;
  // A plain coded error: the worker's codedErrorReply adds
  // code: "accounts_v2_required", which the client turns into the upgrade nudge.
  throw new HttpError(403, ACCOUNTS_V2_REQUIRED_MESSAGE);
}
