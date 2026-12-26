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

// Browser errors: a page that breaks reports it, and staff see how often and
// where. The message and stack are only read to make a fingerprint, so the
// same error counts as one; the text itself is never stored.
//
//   POST /api/client-errors         a page's report (always 204)
//   GET  /api/admin/client-errors   the last 7 days, for staff
import { requireStaff } from "./core/auth.js";
import { beaconRoute, hasExactly, isPageName } from "./core/beacons.js";
import { sha256Hex } from "./core/crypto.js";
import { RETENTION_DAYS, utcDay } from "./core/daily-counts.js";
import { db, rows } from "./core/db.js";
import { json, rateLimit } from "./core/http.js";
import { routesFrom } from "./core/routes.js";

const BODY_MAX_BYTES = 4096;
const ROW_LIMIT = 500;
const KINDS = Object.freeze(["route-render", "window-error", "unhandled-rejection"]);
const KEYS = Object.freeze(["build", "kind", "message", "route", "stack"]);

const isText = (value, most) => typeof value === "string" && value.length <= most;
const oneLine = (text) => text.replace(/\p{Cc}/gu, " ");

const isReport = (body) =>
  hasExactly(body, KEYS) && isPageName(body.route) && KINDS.includes(body.kind) &&
  isText(body.message, 500) && body.message.trim() !== "" && isText(body.stack, 2000) && isText(body.build, 100);

async function keep(env, body) {
  if (!isReport(body)) return;
  const { route, kind } = body;
  const fingerprint = await sha256Hex(oneLine(body.message).trim().slice(0, 300) + "\n" + oneLine(body.stack).slice(0, 1200));
  await db(env).prepare(
    "INSERT INTO client_errors_daily (day, route, kind, fingerprint, count) VALUES (?, ?, ?, ?, 1) " +
      "ON CONFLICT(day, route, kind, fingerprint) DO UPDATE SET count = count + 1",
  ).bind(utcDay(), route, kind, fingerprint).run();
  console.warn("browser error reported:", kind, route, fingerprint.slice(0, 12));
}

async function readErrors(request, env) {
  await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
  const found = await rows(db(env).prepare(
    "SELECT day, route, kind, SUM(count) AS total, COUNT(*) AS fingerprints FROM client_errors_daily WHERE day >= ? " +
      `GROUP BY day, route, kind ORDER BY day DESC, total DESC LIMIT ${ROW_LIMIT}`,
  ).bind(utcDay(6)));
  return json({
    retentionDays: RETENTION_DAYS,
    rows: found.map(({ day, route, kind, total, fingerprints }) => ({ day, route, kind, count: Number(total), fingerprints: Number(fingerprints) })),
  });
}

export const handleClientErrorRoutes = routesFrom([
  { path: /^\/api\/client-errors$/, POST: beaconRoute(BODY_MAX_BYTES, keep) },
  { path: /^\/api\/admin\/client-errors$/, GET: readErrors },
]);
