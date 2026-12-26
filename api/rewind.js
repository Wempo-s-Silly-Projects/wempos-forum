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

// The year in review: GET /api/me/rewind?year=2026. A member's own year (UTC)
// in numbers, never anyone else's. The "discourse-rewind" module (off by
// default) 404s the path.
//
// It counts the same public face as the profile summary (api/user-summary.js),
// so a number never hints at a hidden post. Likes are counts; who liked what
// is never sent.
import { assertNotBanned, requireSignedInRead } from "./core/auth.js";
import { db, nowSeconds } from "./core/db.js";
import { HttpError, json, rateLimit } from "./core/http.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { likesOfSql, publicFaceSql, rootIdSql } from "./user-summary.js";

const FIRST_YEAR = 2020;

// Every query takes the same three values: ?1 the member, ?2 the year's first
// second, ?3 the next year's.
const FACE = publicFaceSql("p");
const OWN = `p.author_id = ?1 AND p.created_at >= ?2 AND p.created_at < ?3 AND ${FACE}`;
const likesSql = (whose) =>
  `(SELECT COUNT(*) FROM reactions r JOIN posts p ON p.id = r.post_id WHERE ${whose} = ?1 AND r.value = 'like' ` +
    `AND r.user_id <> p.author_id AND NOT ${ACTIVE_BAN_SQL("r.user_id")} AND r.created_at >= ?2 AND r.created_at < ?3 AND ${FACE})`;

const COUNTS_SQL =
  `SELECT (SELECT COUNT(*) FROM posts p WHERE p.parent_id IS NULL AND ${OWN}) AS posts, ` +
    `(SELECT COUNT(*) FROM posts p WHERE p.parent_id IS NOT NULL AND ${OWN}) AS replies, ` +
    `(SELECT COUNT(DISTINCT date(p.created_at, 'unixepoch')) FROM posts p WHERE ${OWN}) AS activeDays, ` +
    `${likesSql("p.author_id")} AS likesReceived, ${likesSql("r.user_id")} AS likesGiven`;
const MONTH_SQL =
  `SELECT strftime('%m', p.created_at, 'unixepoch') AS month, COUNT(*) AS n FROM posts p WHERE ${OWN} ` +
    "GROUP BY month ORDER BY n DESC, month ASC LIMIT 1";
const BOARD_SQL =
  `SELECT COALESCE(p.board, 'general') AS name, COUNT(*) AS n FROM posts p WHERE ${OWN} ` +
    "GROUP BY name ORDER BY n DESC, name ASC LIMIT 1";
const TOP_SQL =
  `SELECT * FROM (SELECT p.id, ${rootIdSql("p")} AS root_id, p.body, ${likesOfSql("p")} AS likes FROM posts p WHERE ${OWN}) ` +
    "WHERE likes > 0 ORDER BY likes DESC, id DESC LIMIT 1";

const utcYear = (seconds) => new Date(seconds * 1000).getUTCFullYear();
const yearStart = (year) => Date.UTC(year, 0, 1) / 1000;

/** The years a member can look back on, newest first. */
export function rewindYears(joinedAt, now) {
  const last = utcYear(now);
  const first = Math.min(last, Math.max(FIRST_YEAR, utcYear(joinedAt)));
  return Array.from({ length: last - first + 1 }, (_, index) => last - index);
}

function chosenYear(raw, years) {
  if (!raw) return years[0];
  if (!/^\d{4}$/.test(raw) || !years.includes(Number(raw))) throw new HttpError(400, "pick a year you were around for.");
  return Number(raw);
}

async function readRewind(env, userId, year, years) {
  const [[counts], [month], [board], [top]] = (await db(env).batch(
    [COUNTS_SQL, MONTH_SQL, BOARD_SQL, TOP_SQL].map((sql) => db(env).prepare(sql).bind(userId, yearStart(year), yearStart(year + 1))),
  )).map((result) => result.results ?? []);
  const count = (name) => Number(counts?.[name] ?? 0);
  return {
    year,
    years,
    stats: {
      posts: count("posts"), replies: count("replies"), likesReceived: count("likesReceived"),
      likesGiven: count("likesGiven"), activeDays: count("activeDays"),
    },
    busiestMonth: month ? Number(month.month) : null,
    topBoard: board ? String(board.name) : null,
    topPost: top ? { id: Number(top.id), rootId: Number(top.root_id), body: String(top.body ?? ""), likes: Number(top.likes) } : null,
  };
}

export async function handleRewindRoutes(request, env, url, path, method) {
  if (path !== "/api/me/rewind") return null;
  if (method !== "GET") throw new HttpError(405, "that doesn't work here.");
  const { user } = await requireSignedInRead(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "read", "rewind:" + user.id);
  const now = nowSeconds();
  const member = await db(env).prepare("SELECT created_at FROM users WHERE id = ?").bind(user.id).first();
  const years = rewindYears(Number(member?.created_at ?? now), now);
  return json(await readRewind(env, Number(user.id), chosenYear(url.searchParams.get("year"), years), years));
}
