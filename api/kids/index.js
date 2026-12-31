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

// Accounts for kids aged 9 to 12 in the U.S., with a parent's signed ok (COPPA,
// 16 CFR 312; migration 0132; docs/kid-accounts.md). Off by default: see
// core/kid-switch.js. What a kid account can't do is in core/kid-limits.js.
//
// We never store, log or send a birthday or an age: the account has the group
// "9-12" and a kid_accounts row.
import { db, nowSeconds } from "../core/db.js";
import { routesFrom } from "../core/routes.js";
import { askForAccount, REQUEST_SECONDS, setUpAccount, showConsent, tickConsent } from "./joining.js";
import { askForLink, makeChange, showPage } from "./parent-page.js";
import { approve, listRequests, refuse, SETUP_SECONDS } from "./reviews.js";

const CONSENT_KEPT_SECONDS = 3 * 365 * 24 * 60 * 60; // after the account closed

/** Daily: requests nobody finished, links that ran out and consent records past their three years. */
export async function pruneKidRequests(env) {
  const now = nowSeconds();
  const run = (sql, ...binds) => db(env).prepare(sql).bind(...binds);
  const setupRanOut = "status = 'approved' AND approved_at < ?";
  await db(env).batch([
    run(`UPDATE parental_consents SET closed_at = ? WHERE user_id IS NULL AND closed_at IS NULL AND request_code IN (SELECT code FROM kid_requests WHERE ${setupRanOut})`,
      now, now - SETUP_SECONDS),
    run(`DELETE FROM kid_requests WHERE ${setupRanOut}`, now - SETUP_SECONDS),
    run("DELETE FROM kid_requests WHERE status <> 'approved' AND created_at < ?", now - REQUEST_SECONDS),
    run("DELETE FROM kid_tokens WHERE expires_at <= ?", now),
    run("DELETE FROM parental_consents WHERE closed_at < ?", now - CONSENT_KEPT_SECONDS),
  ]);
}

export const handleKidRoutes = routesFrom([
  { path: /^\/api\/auth\/kid-request$/, POST: askForAccount },
  { path: /^\/api\/auth\/kid-setup$/, POST: setUpAccount },
  { path: /^\/api\/kids\/consent$/, GET: showConsent, POST: tickConsent },
  { path: /^\/api\/kids\/parent\/link$/, POST: askForLink },
  { path: /^\/api\/kids\/parent$/, GET: showPage, POST: makeChange },
  { path: /^\/api\/admin\/kid-requests$/, GET: listRequests },
  { path: /^\/api\/admin\/kid-requests\/(\d+)\/approve$/, POST: approve },
  { path: /^\/api\/admin\/kid-requests\/(\d+)\/refuse$/, POST: refuse },
]);
