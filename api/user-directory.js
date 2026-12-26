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

// The member directory: GET /api/user-directory?order=&period=&page=&name=.
// Lists everyone who isn't banned or a kid account. Unless you're staff,
// hidden profiles and members on either side of a block with you drop out
// (you always see yourself). Counts are the public face only, like the
// summary. The "user-directory" module (off by default) 404s it.
//
// Each count is one grouped pass, not a count per member, and everyone who
// would get the same page as a guest shares one edge-cached answer: D1's daily read allowance is the limit that bites.
import { hasBlockPairs, viewerBlockFilterSql } from "./core/blocks.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { edgeCachedGuestText } from "./core/edge-cache.js";
import { HttpError, json, rateLimit } from "./core/http.js";
import { NOT_KID_SQL } from "./core/kid-limits.js";
import { hiddenProfileSql } from "./core/post-flags.js";
import { viewerOrGuest } from "./core/profile-gate.js";
import { isStaffViewer } from "./core/roles.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { publicFaceSql } from "./user-summary.js";

const DIRECTORY_PATH = "/api/user-directory";
export const PAGE_SIZE = 50;
const MAX_PAGE = 200;
const DAY = 86400;
const NAME_PATTERN = /^[\p{L}\p{N}_.-]{1,32}$/u;

const ORDERS = new Map([
  ["likes_received", "likes_received DESC"],
  ["likes_given", "likes_given DESC"],
  ["posts", "posts DESC"],
  ["replies", "replies DESC"],
  ["joined", "u.created_at DESC"],
]);
const PERIOD_DAYS = new Map([["all", 0], ["year", 365], ["month", 30], ["week", 7]]);

/** A clean query: anything unknown falls back to its default, never an error. */
export function parseDirectoryQuery(url) {
  const get = (name) => url.searchParams.get(name) ?? "";
  const page = Number(get("page"));
  const name = get("name").trim().toLowerCase();
  return {
    order: ORDERS.has(get("order")) ? get("order") : "likes_received",
    period: PERIOD_DAYS.has(get("period")) ? get("period") : "all",
    page: Number.isSafeInteger(page) && page >= 0 && page <= MAX_PAGE ? page : 0,
    name: NAME_PATTERN.test(name) ? name : "",
  };
}

const FACE = publicFaceSql("p");
const LIKES_SQL = "FROM reactions r JOIN posts p ON p.id = r.post_id WHERE r.value = 'like' AND r.user_id <> p.author_id AND r.created_at >= ?";
// Binds the window's start three times.
const COUNTS_SQL =
  "WITH pp AS (SELECT p.author_id AS uid, SUM(p.parent_id IS NULL) AS posts, SUM(p.parent_id IS NOT NULL) AS replies " +
    `FROM posts p WHERE p.created_at >= ? AND ${FACE} GROUP BY p.author_id), ` +
    `lr AS (SELECT p.author_id AS uid, COUNT(*) AS n ${LIKES_SQL} AND NOT ${ACTIVE_BAN_SQL("r.user_id")} AND ${FACE} GROUP BY p.author_id), ` +
    `lg AS (SELECT r.user_id AS uid, COUNT(*) AS n ${LIKES_SQL} AND ${FACE} GROUP BY r.user_id) `;

// Each filter is its SQL with the values it binds, so the two can't drift.
function memberFilters({ period, name }, viewer) {
  const hidden = hiddenProfileSql("u.id");
  const blocks = viewerBlockFilterSql(viewer, "u.id");
  return [
    !viewer && { sql: ` AND NOT ${hidden}`, binds: [] },
    viewer && !isStaffViewer(viewer) && { sql: ` AND (u.id = ? OR NOT ${hidden})`, binds: [viewer.id] },
    name && { sql: " AND substr(u.username_key, 1, ?) = ?", binds: [name.length, name] },
    blocks && { sql: blocks, binds: [viewer.id, viewer.id] },
    period !== "all" && {
      sql: " AND COALESCE(pp.posts, 0) + COALESCE(pp.replies, 0) + COALESCE(lr.n, 0) + COALESCE(lg.n, 0) > 0", binds: [],
    },
  ].filter(Boolean);
}

const toMember = (row) => ({
  id: Number(row.id), username: String(row.username),
  posts: Number(row.posts), replies: Number(row.replies),
  likesReceived: Number(row.likes_received), likesGiven: Number(row.likes_given),
  joinedAt: new Date(Number(row.created_at) * 1000).toISOString(),
});

async function readDirectory(env, query, viewer) {
  const days = PERIOD_DAYS.get(query.period);
  const since = days ? nowSeconds() - days * DAY : 0;
  const filters = memberFilters(query, viewer);
  // One row past the page says whether there's another.
  const found = await rows(db(env).prepare(
    COUNTS_SQL + "SELECT u.id, u.username, u.created_at, COALESCE(pp.posts, 0) AS posts, COALESCE(pp.replies, 0) AS replies, " +
      "COALESCE(lr.n, 0) AS likes_received, COALESCE(lg.n, 0) AS likes_given FROM users u " +
      "LEFT JOIN pp ON pp.uid = u.id LEFT JOIN lr ON lr.uid = u.id LEFT JOIN lg ON lg.uid = u.id " +
      `WHERE u.role IN ('member', 'moderator', 'admin') AND NOT ${ACTIVE_BAN_SQL("u.id")} AND ${NOT_KID_SQL("u")}` +
      filters.map(({ sql }) => sql).join("") + ` ORDER BY ${ORDERS.get(query.order)}, u.username_key ASC LIMIT ? OFFSET ?`,
  ).bind(since, since, since, ...filters.flatMap(({ binds }) => binds), PAGE_SIZE + 1, query.page * PAGE_SIZE));
  return { ...query, members: found.slice(0, PAGE_SIZE).map(toMember), more: found.length > PAGE_SIZE };
}

/** Would this viewer's page differ from a guest's? Staff see hidden profiles, you see your own, and blocks filter. */
async function needsOwnPage(env, viewer) {
  if (!viewer) return false;
  if (isStaffViewer(viewer)) return true;
  const hidden = await db(env).prepare(`SELECT ${hiddenProfileSql("u.id")} AS hidden FROM users u WHERE u.id = ?`).bind(viewer.id).first();
  return Boolean(hidden?.hidden) || hasBlockPairs(env, viewer);
}

export async function handleUserDirectoryRoutes(request, env, url, path, method) {
  if (path !== DIRECTORY_PATH) return null;
  if (method !== "GET") throw new HttpError(405, "that doesn't work here.");
  await rateLimit(request, env, "read");
  const query = parseDirectoryQuery(url);
  const viewer = await viewerOrGuest(request, env);
  if (await needsOwnPage(env, viewer)) return json(await readDirectory(env, query, viewer));
  const key = "/user-directory?" + new URLSearchParams(query);
  return json(JSON.parse(await edgeCachedGuestText(request, env, key, async () => JSON.stringify(await readDirectory(env, query, null)))));
}
