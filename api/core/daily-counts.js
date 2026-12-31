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

// What the forum's own counters share: page views (api/analytics.js), page
// speed (api/vitals.js), browser errors (api/client-errors.js) and refused
// sign-ups (api/newcomers.js).
//
// They only ever keep totals per UTC day. No address, member, browser or link
// is stored, and nothing about a single visit.
import { db } from "./db.js";

const DAY_MS = 86_400_000;
export const RETENTION_DAYS = 90;
const TABLES = Object.freeze(["page_view_counts", "referrer_counts", "web_vitals_daily", "client_errors_daily", "signup_refusals"]);

/** The UTC day as YYYY-MM-DD, `daysAgo` days back. */
export const utcDay = (daysAgo = 0) => new Date(Date.now() - daysAgo * DAY_MS).toISOString().slice(0, 10);

/** The daily job: drops every total older than the retention time. Each table on its own, so one that fails can't keep the rest. */
export async function pruneDailyCounts(env) {
  const oldest = utcDay(RETENTION_DAYS - 1);
  const done = await Promise.allSettled(TABLES.map((table) => db(env).prepare(`DELETE FROM ${table} WHERE day < ?`).bind(oldest).run()));
  const failed = done.find(({ status }) => status === "rejected");
  if (failed) throw failed.reason;
}
