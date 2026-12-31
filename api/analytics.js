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

// The visit counter: how often each kind of page was opened, and which sites
// people came from. Totals per day only (api/core/daily-counts.js).
//
// The Worker calls countPageView() once a page is ready. It's off unless
// ANALYTICS_ENABLED is "true" and the "analytics" module is on, and it leaves
// out robots, prefetches and everyone who asks not to be tracked (DNT, GPC).
// Counting runs after the reply and can't break or slow down a page.
//
//   GET /api/admin/analytics?days=7|30   what staff see
import { pageAt } from "../public/js/shared/routes.js";
import { requireStaff } from "./core/auth.js";
import { RETENTION_DAYS, utcDay } from "./core/daily-counts.js";
import { boundDb, db, rows } from "./core/db.js";
import { HttpError, json } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { routesFrom } from "./core/routes.js";
import { configuredOrigin } from "./core/site.js";
import { addCount } from "./core/write-behind.js";

const REFERRERS_PER_DAY = 200;
const TOP_LIMIT = 20;
const HOST = /^[a-z0-9.-]{1,253}$/;
const ROBOT = /bot|crawl|spider|preview|slurp|headless|facebookexternalhit/i;

const isEnabled = (env) => env?.ANALYTICS_ENABLED === "true";

function wantsCounting({ headers }) {
  const agent = headers.get("User-Agent") ?? "";
  const purpose = `${headers.get("Sec-Purpose") ?? ""} ${headers.get("Purpose") ?? ""}`;
  return headers.get("DNT") !== "1" && headers.get("Sec-GPC") !== "1" &&
    agent.trim() !== "" && !ROBOT.test(agent) && !/prefetch|prerender/i.test(purpose);
}

/** The other site someone came from: its host and nothing more, or "". */
function referrerHost(request, url, env) {
  const from = URL.parse(request.headers.get("Referer") ?? "");
  if (!from || !["https:", "http:"].includes(from.protocol) || !HOST.test(from.hostname)) return "";
  const ours = [url.hostname, URL.parse(configuredOrigin(env.SITE_ORIGIN))?.hostname];
  return ours.includes(from.hostname) ? "" : from.hostname;
}

function addView(page, referrer) {
  const day = utcDay();
  addCount(`page:${day} ${page}`, (database, views) => database.prepare(
    "INSERT INTO page_view_counts (day, route, views) VALUES (?, ?, ?) ON CONFLICT(day, route) DO UPDATE SET views = views + excluded.views",
  ).bind(day, page, views));
  if (!referrer) return;
  // A new site is only added while the day has room, so a flood of made-up
  // referrers can't fill the table.
  addCount(`referrer:${day} ${referrer}`, (database, views) => database.prepare(
    "INSERT INTO referrer_counts (day, referrer_host, views) SELECT ?1, ?2, ?3 " +
      "WHERE EXISTS (SELECT 1 FROM referrer_counts WHERE day = ?1 AND referrer_host = ?2) " +
      `OR (SELECT COUNT(*) FROM referrer_counts WHERE day = ?1) < ${REFERRERS_PER_DAY} ` +
      "ON CONFLICT(day, referrer_host) DO UPDATE SET views = views + excluded.views",
  ).bind(day, referrer, views));
}

/** Counts one opened page, after the reply. `response` is the page as it goes out. */
export function countPageView(request, env, url, response, ctx) {
  if (!ctx?.waitUntil || !isEnabled(env) || !boundDb(env) || request.method !== "GET" || !wantsCounting(request)) return;
  if (response.status !== 200 || !(response.headers.get("Content-Type") ?? "").includes("text/html")) return;
  const { name } = pageAt(url.pathname, url.search);
  if (name === "not-found") return;
  const count = async () => {
    try {
      if (await isModuleOn(env, "analytics", request)) addView(name, referrerHost(request, url, env));
    } catch (error) {
      console.error("page view not counted:", error instanceof Error ? error.name : "unknown");
    }
  };
  ctx.waitUntil(count());
}

/**
 * Counts one thing done with a plain form (api/plain/): "plain-reply",
 * "plain-reply-late" (the scripts never arrived), "plain-post" or
 * "plain-signin". A total per day like a page's views, and nothing about who.
 */
export function countPlainForm(request, env, ctx, name) {
  if (!ctx?.waitUntil || !isEnabled(env) || !boundDb(env) || !wantsCounting(request)) return;
  ctx.waitUntil(isModuleOn(env, "analytics", request).then((isOn) => { if (isOn) addView(name, ""); })
    .catch((error) => console.error("plain form not counted:", error instanceof Error ? error.name : "unknown")));
}

async function readCounts(request, env) {
  await requireStaff(request, env, false);
  const asked = new URL(request.url).searchParams.get("days") ?? "7";
  if (asked !== "7" && asked !== "30") throw new HttpError(400, "pick 7 or 30 days.");
  const days = Number(asked);
  const [totals, routes, referrers] = await Promise.all([
    "SELECT day AS name, SUM(views) AS views FROM page_view_counts WHERE day >= ? AND route NOT LIKE 'plain-%' GROUP BY day ORDER BY day",
    `SELECT route AS name, SUM(views) AS views FROM page_view_counts WHERE day >= ? GROUP BY route ORDER BY views DESC, route LIMIT ${TOP_LIMIT}`,
    "SELECT referrer_host AS name, SUM(views) AS views FROM referrer_counts WHERE day >= ? " +
      `GROUP BY referrer_host ORDER BY views DESC, referrer_host LIMIT ${TOP_LIMIT}`,
  ].map((sql) => rows(db(env).prepare(sql).bind(utcDay(days - 1)))));
  const listed = (found, key) => found.map(({ name, views }) => ({ [key]: String(name), views: Number(views) }));
  return json({
    days,
    enabled: isEnabled(env),
    retentionDays: RETENTION_DAYS,
    totals: listed(totals, "day"),
    routes: listed(routes, "route"),
    referrers: listed(referrers, "host"),
  });
}

export const handleAnalyticsRoutes = routesFrom([{ path: /^\/api\/admin\/analytics$/, GET: readCounts }]);
