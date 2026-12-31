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

// Do newcomers get in? Why sign-ups were refused, as totals per day, and per
// week how many joined, posted and came back. Totals only: no name, address,
// age or country goes in, and staff never see a number small enough to be
// about somebody in particular.
//
// Whoever is stopped before the forum (Cloudflare's own rules) isn't in here.
//
//   GET /api/admin/newcomers   what staff see
import { requireStaff } from "./core/auth.js";
import { RETENTION_DAYS, utcDay } from "./core/daily-counts.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { HttpError, json } from "./core/http.js";
import { routesFrom } from "./core/routes.js";
import { addCount } from "./core/write-behind.js";

const WEEKS = 8;
const DAY = 86_400;
const WEEK = 7 * DAY;
/** Anything from 1 up to this is shown as "fewer than". */
export const HIDDEN_BELOW = 5;

// Every refusal is one of these. "not_allowed" is on purpose one pile: too
// young, a banned network and the like can't be told apart, not even as a total.
const REASONS = Object.freeze({
  username_shape: "name", username_length: "name", username_not_allowed: "name", username_taken: "name_taken",
  password_length: "password", password_short: "password", password_variety: "password",
  age_required: "unanswered", country_required: "unanswered", state_required: "unanswered", facts_required: "unanswered", consent_required: "unanswered",
  age_blocked: "not_allowed", kid_consent_needed: "not_allowed", network_banned: "not_allowed", account_banned: "not_allowed",
  session_expired: "stale_page", csrf_stale: "stale_page", signed_in_elsewhere: "stale_page", origin_unverified: "stale_page",
  rate_limited: "too_many", signups_full: "too_many", invite_needed: "invite",
});
export const refusalReason = (error) => {
  if (!(error instanceof HttpError) || error.status >= 500) return "broke";
  return REASONS[error.payload?.code ?? error.code] ?? "other";
};

/** Runs a sign-up; when it's refused, the reason is counted and the refusal goes on as it was. */
export const countingRefusals = (signUp) => async (...given) => {
  try {
    return await signUp(...given);
  } catch (error) {
    const [day, reason] = [utcDay(), refusalReason(error)];
    // The page asks for a new session and tries again by itself, and only that second try says anything.
    const isFirstTry = !new URL(given[0].url).searchParams.has("again");
    if (reason !== "stale_page" || !isFirstTry) addCount(`signup:${day} ${reason}`, (database, times) => database.prepare(
      "INSERT INTO signup_refusals (day, reason, times) VALUES (?, ?, ?) ON CONFLICT(day, reason) DO UPDATE SET times = times + excluded.times",
    ).bind(day, reason, times));
    throw error;
  }
};

// Posted: a post or reply in their first week. Came back: here again a day or more after joining.
const WEEKS_SQL =
  "SELECT CAST((?1 - u.created_at) / ?2 AS INTEGER) AS ago, COUNT(*) AS joined, " +
  "SUM(EXISTS (SELECT 1 FROM posts p WHERE p.author_id = u.id AND p.created_at < u.created_at + ?2)) AS posted, " +
  "SUM(EXISTS (SELECT 1 FROM presence s WHERE s.user_id = u.id AND s.last_seen >= u.created_at + ?3) " +
  "OR EXISTS (SELECT 1 FROM posts p WHERE p.author_id = u.id AND p.created_at >= u.created_at + ?3)) AS came_back " +
  "FROM users u WHERE u.role <> 'admin' AND u.created_at > ?1 - ?2 * ?4 AND u.created_at <= ?1 GROUP BY ago";

/** The number, or null when it's small enough to be about one person. */
const safe = (number) => (number > 0 && number < HIDDEN_BELOW ? null : number);

function weekOf(ago, found, now) {
  const [joined, posted, cameBack] = [Number(found?.joined ?? 0), Number(found?.posted ?? 0), Number(found?.came_back ?? 0)];
  const from = new Date((now - (ago + 1) * WEEK) * 1000).toISOString().slice(0, 10);
  // What a handful of people did would be about them, whatever the number is.
  const isFew = joined > 0 && joined < HIDDEN_BELOW;
  return { from, joined: safe(joined), posted: isFew ? null : safe(posted), cameBack: isFew ? null : safe(cameBack) };
}

async function readNewcomers(request, env) {
  await requireStaff(request, env, false);
  const now = nowSeconds();
  const [weeks, refusals] = await Promise.all([
    rows(db(env).prepare(WEEKS_SQL).bind(now, WEEK, DAY, WEEKS)),
    rows(db(env).prepare("SELECT reason, SUM(times) AS times FROM signup_refusals WHERE day >= ? GROUP BY reason ORDER BY times DESC, reason").bind(utcDay(29))),
  ]);
  return json({
    hiddenBelow: HIDDEN_BELOW,
    retentionDays: RETENTION_DAYS,
    weeks: Array.from({ length: WEEKS }, (_, ago) => weekOf(ago, weeks.find((week) => Number(week.ago) === ago), now)),
    refusals: refusals.map(({ reason, times }) => ({ reason: String(reason), times: safe(Number(times)) })),
  });
}

export const handleNewcomerRoutes = routesFrom([{ path: /^\/api\/admin\/newcomers$/, GET: readNewcomers }]);
