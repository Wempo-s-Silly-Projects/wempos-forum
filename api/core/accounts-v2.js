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

// Accounts v2: the version marker, the migration deadline and the gate for
// v2-only features. Nothing here deletes or edits an account: a v1 account
// keeps its sign-in, posts and profile forever. After the deadline, routes
// that call requireAccountsV2 refuse v1 accounts with a friendly 403 that
// points at the upgrade.
import { db, nowSeconds } from "./db.js";
import { fail } from "./errors.js";

export const ACCOUNT_VERSION_LEGACY = 1;
export const ACCOUNT_VERSION_V2 = 2;

// Midnight at the start of Feb 1, 2027, US Eastern (EST, UTC-5) = 05:00 UTC.
export const ACCOUNTS_V2_DEADLINE = Date.UTC(2027, 1, 1, 5, 0, 0) / 1000;

/** 1 or 2. Rows without the column (or from before migration 0102) are legacy. */
export function accountVersion(value) {
  return Number(value) === ACCOUNT_VERSION_V2 ? ACCOUNT_VERSION_V2 : ACCOUNT_VERSION_LEGACY;
}

/**
 * The early v2 badge as a bind-free SQL boolean: an account that moved from
 * v1 to v2 before the deadline. Accounts born on v2 stamp accounts_v2_at =
 * created_at, so "later than created_at" leaves them out. Only the boolean
 * ever leaves the server, never the stamp.
 */
export function earlyV2Sql(alias) {
  return `(${alias}.account_version = 2 AND ${alias}.accounts_v2_at > ${alias}.created_at AND ` +
    `${alias}.accounts_v2_at < ${ACCOUNTS_V2_DEADLINE})`;
}

/** The small shape the client paints the countdown banner and settings panel from. */
export function accountsV2Status(version, now = nowSeconds()) {
  const upgraded = accountVersion(version) === ACCOUNT_VERSION_V2;
  const passed = now >= ACCOUNTS_V2_DEADLINE;
  return {
    version: upgraded ? ACCOUNT_VERSION_V2 : ACCOUNT_VERSION_LEGACY,
    deadline: ACCOUNTS_V2_DEADLINE,
    deadlinePassed: passed,
    // v2-only features are off for a legacy account after the deadline.
    limited: !upgraded && passed,
  };
}

export async function readAccountVersion(env, userId) {
  const row = await db(env).prepare("SELECT account_version FROM users WHERE id = ? LIMIT 1").bind(Number(userId)).first();
  return accountVersion(row?.account_version);
}

/**
 * Call it in any route that ships a v2-only feature. Before the deadline
 * every account passes; after it a legacy account gets 403
 * accounts_v2_required. Fails closed: no signed-in user is a 401 at any time.
 */
export async function requireAccountsV2(env, session, now = nowSeconds()) {
  if (!session?.user) throw fail(401, "sign_in_required");
  if (now < ACCOUNTS_V2_DEADLINE) return;
  if ((await readAccountVersion(env, session.user.id)) === ACCOUNT_VERSION_V2) return;
  throw fail(403, "accounts_v2_required");
}
