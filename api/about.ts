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

// About page (Discourse-parity D12, Discourse's /about): the forum's blurb,
// who runs it and a few public numbers. A module, off by default; GET only.
// Rebuilt for this forum (no Discourse code), with its advisories in mind:
//   - GHSA-c4ch-cx6c-7rf7 (inactive/suspended profiles disclosed): banned
//     staff never appear, and a staff row carries only id, name and role.
//   - GHSA-v3h7-c287-pfg9 / GHSA-rrpc-6h6v-cq9h (login_required leaks):
//     /api/about is not on the guest allow-list, so login_required refuses
//     guests here like any other content API.
// The numbers count only what a guest could read: the public chain
// (publicChainSql), no banned authors, nothing unlisted. Staff get the same
// numbers as everyone else.
import { forumDb } from "./core/forum-db.ts";
import { siteName } from "./branding.ts";
import { edgeCachedJson, EDGE_TEXT_TTL_SECONDS } from "./core/edge-cache.ts";
import { json } from "./core/http.ts";
import { publicRole } from "./core/roles.ts";
import { getSetting } from "./core/site-settings.ts";
import { unlistedFilterSql } from "./core/unlisted.ts";
import { ACTIVE_BAN_SQL, publicChainSql } from "./core/visibility.ts";

export const ABOUT_MODULE = "about";
const STAFF_LIMIT = 50;
const WEEK_SECONDS = 7 * 24 * 60 * 60;

// A reply's root: its parent, or the parent's parent for a nested reply.
const REPLY_ROOT_SQL = "COALESCE((SELECT rp.parent_id FROM posts rp WHERE rp.id = r.parent_id), r.parent_id)";

const STAFF_SQL =
  "SELECT u.id, u.username, u.role FROM users u WHERE u.role IN ('admin', 'moderator') " +
  "AND NOT " + ACTIVE_BAN_SQL("u.id") +
  " ORDER BY CASE u.role WHEN 'admin' THEN 0 ELSE 1 END, u.username_key ASC LIMIT " + STAFF_LIMIT;

const STATS_SQL =
  "SELECT " +
  "(SELECT COUNT(*) FROM posts p WHERE p.parent_id IS NULL AND " + publicChainSql("p") + unlistedFilterSql("p.id") + ") AS topics, " +
  "(SELECT COUNT(*) FROM posts p WHERE p.parent_id IS NULL AND p.created_at >= ?1 AND " + publicChainSql("p") +
  unlistedFilterSql("p.id") + ") AS topics_week, " +
  "(SELECT COUNT(*) FROM posts r WHERE r.parent_id IS NOT NULL AND " + publicChainSql("r") +
  unlistedFilterSql(REPLY_ROOT_SQL) + ") AS replies, " +
  "(SELECT COUNT(*) FROM posts r WHERE r.parent_id IS NOT NULL AND r.created_at >= ?1 AND " + publicChainSql("r") +
  unlistedFilterSql(REPLY_ROOT_SQL) + ") AS replies_week, " +
  "(SELECT COUNT(*) FROM users u WHERE u.role IN ('member', 'moderator', 'admin') AND NOT " +
  ACTIVE_BAN_SQL("u.id") + ") AS members";

export async function handleAboutRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== "/api/about" || method !== "GET") return null;
  const weekAgo = Math.floor(Date.now() / 1000) - WEEK_SECONDS;
  const [name, description, staff, stats] = await Promise.all([
    siteName(env),
    getSetting(env, "site_description", request),
    forumDb(env).prepare(STAFF_SQL).all<Record<string, unknown>>(),
    // The counts read every post, and they're the same for every viewer, so
    // everyone shares one copy (a ban, hide or unlist drops it at once).
    edgeCachedJson(request, env, "/about/stats",
      () => forumDb(env).prepare(STATS_SQL).bind(weekAgo).first(), EDGE_TEXT_TTL_SECONDS),
  ]);
  return json({
    name,
    description,
    staff: (staff.results || []).map((row: Record<string, unknown>) => ({
      id: Number(row.id),
      username: row.username,
      role: publicRole(String(row.role ?? "")),
    })),
    stats: {
      topics: Number(stats?.topics ?? 0),
      topicsWeek: Number(stats?.topics_week ?? 0),
      replies: Number(stats?.replies ?? 0),
      repliesWeek: Number(stats?.replies_week ?? 0),
      members: Number(stats?.members ?? 0),
    },
  });
}
