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

// Page speed (Core Web Vitals): each page reports how fast it was, and staff
// see the 75th percentile per kind of page.
//
//   POST /api/vitals               { route, metrics: { LCP: 1234, ... } } (always 204)
//                                  or metrics: { WAIT_SENT: 2 }: how much writing that waited for
//                                  a signal (public/js/core/line.js) went out, or was thrown away
//   GET  /api/admin/site-health    the last 7 and 28 days, for staff
//
// A measurement only adds one to a bucket of today's histogram, so nothing
// about a single visit is kept. The "web-vitals" module 404s both paths.
import { requireStaff } from "./core/auth.js";
import { beaconRoute, hasExactly, isPageName } from "./core/beacons.js";
import { RETENTION_DAYS, utcDay } from "./core/daily-counts.js";
import { db, rows } from "./core/db.js";
import { json } from "./core/http.js";
import { routesFrom } from "./core/routes.js";
import { addCount } from "./core/write-behind.js";

const BODY_MAX_BYTES = 512;
const ROW_LIMIT = 1000;
const WINDOWS = Object.freeze({ week: 7, month: 28 });
const PERCENTILE = 0.75;

// The upper edge of each bucket; the last bucket is everything above.
const MS_EDGES = Object.freeze([
  100, 200, 300, 400, 500, 600, 800, 1000, 1200, 1500, 1800, 2000, 2500, 3000, 3500, 4000, 5000, 6000, 8000, 10_000,
]);
const CLS_EDGES = Object.freeze([
  0.01, 0.02, 0.03, 0.05, 0.075, 0.1, 0.125, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.6, 0.75, 1, 1.5, 2, 3,
]);
const time = (good, poor) => Object.freeze({ good, poor, most: 60_000, edges: MS_EDGES });
// good and poor are Google's limits (https://web.dev/articles/vitals).
const METRICS = Object.freeze({
  LCP: time(2500, 4000),
  INP: time(200, 500),
  CLS: Object.freeze({ good: 0.1, poor: 0.25, most: 50, edges: CLS_EDGES }),
  FCP: time(1800, 3000),
  TTFB: time(800, 1800),
});
// Plain sums, in the same table without a histogram.
const SUMS = Object.freeze(["WAIT_SENT", "WAIT_DROPPED"]);
const MOST_AT_ONCE = 1000;
const COLUMNS = Object.freeze(Array.from({ length: MS_EDGES.length + 1 }, (_, index) => "b" + index));

const isMeasured = ([name, value]) => (SUMS.includes(name) ? Number.isSafeInteger(value) && value > 0 && value <= MOST_AT_ONCE : hasLimits(name, value));
const hasLimits = (name, value) =>
  Object.hasOwn(METRICS, name) && typeof value === "number" && value >= 0 && value <= METRICS[name].most;

function columnFor(name, value) {
  const index = METRICS[name].edges.findIndex((edge) => value <= edge);
  return COLUMNS.at(index);
}

// All of a report or nothing.
function keep(env, body) {
  if (!hasExactly(body, ["metrics", "route"]) || !isPageName(body.route) || !body.metrics || typeof body.metrics !== "object") return;
  const measured = Object.entries(body.metrics);
  if (!measured.length || !measured.every(isMeasured)) return;
  const day = utcDay();
  for (const [name, value] of measured) {
    if (SUMS.includes(name)) {
      addCount(`vital:${day} ${body.route} ${name}`, (database, times) => database.prepare(
        "INSERT INTO web_vitals_daily (day, route, metric, count) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(day, route, metric) DO UPDATE SET count = count + ?4",
      ).bind(day, body.route, name, times), value);
      continue;
    }
    const column = columnFor(name, value);
    addCount(`vital:${day} ${body.route} ${name} ${column}`, (database, times) => database.prepare(
      `INSERT INTO web_vitals_daily (day, route, metric, count, ${column}) VALUES (?1, ?2, ?3, ?4, ?4) ` +
        `ON CONFLICT(day, route, metric) DO UPDATE SET count = count + ?4, ${column} = ${column} + ?4`,
    ).bind(day, body.route, name, times));
  }
}

/** The upper edge of the bucket three in four visits fit under. */
export function percentileOf(name, counts) {
  const target = Math.ceil(counts.reduce((sum, count) => sum + count, 0) * PERCENTILE);
  if (target === 0) return null;
  let seen = 0;
  const index = counts.findIndex((count) => (seen += count) >= target);
  return METRICS[name].edges[index] ?? METRICS[name].most;
}

function bandOf(name, value) {
  if (value === null) return null;
  if (value <= METRICS[name].good) return "good";
  return value <= METRICS[name].poor ? "needs-improvement" : "poor";
}

function summary(name, row) {
  const p75 = row ? percentileOf(name, COLUMNS.map((column) => Number(row[column]))) : null;
  return { p75, band: bandOf(name, p75), count: Number(row?.total ?? 0) };
}

const readWindow = (env, days) => rows(db(env).prepare(
  `SELECT route, metric, SUM(count) AS total, ${COLUMNS.map((column) => `SUM(${column}) AS ${column}`).join(", ")} ` +
    `FROM web_vitals_daily WHERE day >= ? GROUP BY route, metric ORDER BY route, metric LIMIT ${ROW_LIMIT}`,
).bind(utcDay(days - 1)));

async function siteHealth(request, env) {
  await requireStaff(request, env, false);
  const [week, month] = await Promise.all([readWindow(env, WINDOWS.week), readWindow(env, WINDOWS.month)]);
  const keyOf = ({ route, metric }) => `${route} ${metric}`;
  const weekByKey = new Map(week.map((row) => [keyOf(row), row]));
  const sumOf = (name) => month.filter(({ metric }) => metric === name).reduce((sum, { total }) => sum + Number(total), 0);
  return json({
    waited: { sent: sumOf("WAIT_SENT"), dropped: sumOf("WAIT_DROPPED") },
    retentionDays: RETENTION_DAYS,
    windows: WINDOWS,
    rows: month.filter(({ metric }) => Object.hasOwn(METRICS, metric)).map((row) => ({
      route: row.route,
      metric: row.metric,
      week: summary(row.metric, weekByKey.get(keyOf(row))),
      month: summary(row.metric, row),
    })),
  });
}

export const handleVitalsRoutes = routesFrom([
  { path: /^\/api\/vitals$/, POST: beaconRoute(BODY_MAX_BYTES, keep) },
  { path: /^\/api\/admin\/site-health$/, GET: siteHealth },
]);
