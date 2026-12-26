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

// The about page's numbers and names (module "about"): GET /api/about.
//
// The counts are what a guest could read, for everyone who asks, staff too:
// nothing hidden, unlisted or by a banned member. A staff row is only an id, a
// name and a role, and banned staff aren't on the list.
import { db, nowSeconds, rows } from "./core/db.js";
import { EDGE_TEXT_TTL_SECONDS, edgeCachedJson } from "./core/edge-cache.js";
import { json } from "./core/http.js";
import { unlistedFilterSql } from "./core/post-flags.js";
import { publicRole } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { getSetting } from "./core/settings.js";
import { ACTIVE_BAN_SQL, publicChainSql } from "./core/visibility.js";
import { siteName } from "./branding.js";

const STAFF_LIMIT = 50;
const WEEK = 7 * 24 * 60 * 60;

const STAFF_SQL = `SELECT u.id, u.username, u.role FROM users u WHERE u.role IN ('admin', 'moderator') AND NOT ${ACTIVE_BAN_SQL("u.id")} ` +
  `ORDER BY u.role = 'admin' DESC, u.username_key LIMIT ${STAFF_LIMIT}`;

// The post a reply is under: its parent, or the parent's parent.
const ROOT_OF_REPLY = "COALESCE((SELECT above.parent_id FROM posts above WHERE above.id = p.parent_id), p.parent_id)";
const countPosts = (which, rootId) =>
  `(SELECT COUNT(*) FROM posts p WHERE ${which} AND ${publicChainSql("p")}${unlistedFilterSql(rootId)})`;
const TOPIC = "p.parent_id IS NULL";
const REPLY = "p.parent_id IS NOT NULL";
const THIS_WEEK = "p.created_at >= ?1";

const COUNTS_SQL = `SELECT ${countPosts(TOPIC, "p.id")} AS topics, ${countPosts(`${TOPIC} AND ${THIS_WEEK}`, "p.id")} AS topicsWeek, ` +
  `${countPosts(REPLY, ROOT_OF_REPLY)} AS replies, ${countPosts(`${REPLY} AND ${THIS_WEEK}`, ROOT_OF_REPLY)} AS repliesWeek, ` +
  `(SELECT COUNT(*) FROM users u WHERE u.role IN ('member', 'moderator', 'admin') AND NOT ${ACTIVE_BAN_SQL("u.id")}) AS members`;

const readCounts = async (env) => {
  const counts = await db(env).prepare(COUNTS_SQL).bind(nowSeconds() - WEEK).first();
  return Object.fromEntries(["topics", "topicsWeek", "replies", "repliesWeek", "members"].map((key) => [key, Number(counts[key])]));
};

async function readAbout(request, env) {
  const [name, description, staff, stats] = await Promise.all([
    siteName(env),
    getSetting(env, "site_description", request),
    rows(db(env).prepare(STAFF_SQL)),
    // The same numbers for everyone, so everyone shares one copy.
    edgeCachedJson(request, env, "/about/stats", () => readCounts(env), EDGE_TEXT_TTL_SECONDS),
  ]);
  return json({
    name,
    description,
    staff: staff.map((row) => ({ id: Number(row.id), username: row.username, role: publicRole(row.role) })),
    stats,
  });
}

export const handleAboutRoutes = routesFrom([{ path: /^\/api\/about$/, GET: readAbout }]);
