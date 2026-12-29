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

// Member directory (Discourse-parity D4; Discourse core's user directory and
// its enable_user_directory setting), rebuilt for this forum (no Discourse
// code). One read:
//   GET /api/user-directory?order=<col>&period=<p>&page=<n>&name=<prefix>
// order: likes_received (default), likes_given, posts, replies, joined.
// period: all (default), year, month, week; counts only what happened in
// the window, and outside "all" members with nothing in it drop out.
// page: 0-based, PAGE_SIZE rows a page; name: a username prefix.
//
// Who's listed: every member who isn't actively banned. For anyone but
// staff, hidden profiles (D8) and block pairs drop out too (a member always
// sees their own row). Counts are the PUBLIC face only, the same rule as the
// user summary and the leaderboard: public posts (whole chain, no banned
// authors), nothing unlisted, no self-likes, no likes from banned members.
// Days visited and read time are left out: we don't track visits.
//
// D1 reads: each count is one grouped pass over posts or reactions, not a
// correlated count per member, and guest reads (the same for every guest, and
// for every member with no blocks and no hidden profile) are edge-cached for EDGE_TEXT_TTL_SECONDS so crawler bursts don't each hit
// D1 (the 12-17 read-limit outage). Off by default (the "user-directory"
// module 404s the API and the /users page).
import { forumDb } from "./core/forum-db.ts";
import { readSession } from "./core/auth.ts";
import { hasBlockPairs, viewerBlockFilterSql } from "./core/blocks.ts";
import { edgeCachedGuestText } from "./core/edge-cache.ts";
import { hiddenProfileSql, profileHiddenFrom } from "./core/hidden-profile.ts";
import { HttpError, json, rateLimit } from "./core/http.ts";
import { nowSeconds } from "./core/crypto.ts";
import { unlistedFilterSql } from "./core/unlisted.ts";
import { ACTIVE_BAN_SQL, publicChainSql } from "./core/visibility.ts";
import { NOT_KID_SQL } from "./core/kid-limits.ts";

export const DIRECTORY_PATH = "/api/user-directory";
export const PAGE_SIZE = 50;
export const DIRECTORY_ORDERS = Object.freeze(["likes_received", "likes_given", "posts", "replies", "joined"] as const);
export const DIRECTORY_PERIODS = Object.freeze(["all", "year", "month", "week"] as const);
const MAX_PAGE = 200;
const NAME_PATTERN = /^[\p{L}\p{N}_.-]{1,32}$/u;
const DAY = 86400;
const PERIOD_DAYS: Readonly<Record<DirectoryPeriod, number>> = Object.freeze({ all: 0, year: 365, month: 30, week: 7 });

export type DirectoryOrder = (typeof DIRECTORY_ORDERS)[number];
export type DirectoryPeriod = (typeof DIRECTORY_PERIODS)[number];
export type DirectoryQuery = { order: DirectoryOrder; period: DirectoryPeriod; page: number; name: string };
export type DirectoryRow = {
  id: number; username: string; posts: number; replies: number;
  likesReceived: number; likesGiven: number; joinedAt: string;
};
export type DirectoryPage = DirectoryQuery & { members: DirectoryRow[]; more: boolean };

type Viewer = { id: number; role: string } | null;
type RawRow = {
  id: number; username: string; created_at: number; posts: number; replies: number; likes_received: number; likes_given: number;
};

const isStaff = (viewer: Viewer): boolean => viewer?.role === "owner" || viewer?.role === "admin";
const isOrder = (value: string): value is DirectoryOrder => (DIRECTORY_ORDERS as readonly string[]).includes(value);
const isPeriod = (value: string): value is DirectoryPeriod => (DIRECTORY_PERIODS as readonly string[]).includes(value);

const ORDER_SQL: Readonly<Record<DirectoryOrder, string>> = Object.freeze({
  likes_received: "likes_received DESC",
  likes_given: "likes_given DESC",
  posts: "posts DESC",
  replies: "replies DESC",
  joined: "u.created_at DESC",
});

// parseDirectoryQuery(url) -> a clean query; anything unknown falls back to
// the default (never an error, like the search page's sort).
export function parseDirectoryQuery(url: URL): DirectoryQuery {
  const params = url.searchParams;
  const order = params.get("order") ?? "";
  const period = params.get("period") ?? "";
  const page = Number(params.get("page") ?? "0");
  const name = (params.get("name") ?? "").trim().toLowerCase();
  return {
    order: isOrder(order) ? order : "likes_received",
    period: isPeriod(period) ? period : "all",
    page: Number.isSafeInteger(page) && page >= 0 && page <= MAX_PAGE ? page : 0,
    name: NAME_PATTERN.test(name) ? name : "",
  };
}

const rootIdSql = (alias: string): string =>
  "COALESCE((SELECT pr.parent_id FROM posts pr WHERE pr.id = " + alias + ".parent_id), " + alias + ".parent_id, " + alias + ".id)";
const publicFaceSql = (alias: string): string => publicChainSql(alias) + unlistedFilterSql(rootIdSql(alias));

function directorySql(query: DirectoryQuery, viewer: Viewer): { sql: string; binds: (string | number)[] } {
  const since = PERIOD_DAYS[query.period] ? nowSeconds() - PERIOD_DAYS[query.period] * DAY : 0;
  const binds: (string | number)[] = [since, since, since];
  let filters = "";
  if (!isStaff(viewer)) {
    filters += viewer ? " AND (u.id = ? OR NOT " + hiddenProfileSql("u.id") + ")" : " AND NOT " + hiddenProfileSql("u.id");
    if (viewer) binds.push(viewer.id);
  }
  if (query.name) {
    filters += " AND substr(u.username_key, 1, ?) = ?";
    binds.push(query.name.length, query.name);
  }
  const blocks = viewerBlockFilterSql(viewer, "u.id");
  if (blocks && viewer) binds.push(viewer.id, viewer.id);
  const activeOnly = query.period === "all" ? "" :
    " AND COALESCE(pp.posts, 0) + COALESCE(pp.replies, 0) + COALESCE(lr.n, 0) + COALESCE(lg.n, 0) > 0";
  binds.push(PAGE_SIZE + 1, query.page * PAGE_SIZE);
  const sql =
    "WITH pp AS (SELECT p.author_id AS uid, SUM(CASE WHEN p.parent_id IS NULL THEN 1 ELSE 0 END) AS posts, " +
    "SUM(CASE WHEN p.parent_id IS NULL THEN 0 ELSE 1 END) AS replies FROM posts p " +
    "WHERE p.created_at >= ? AND " + publicFaceSql("p") + " GROUP BY p.author_id), " +
    "lr AS (SELECT p.author_id AS uid, COUNT(*) AS n FROM reactions r JOIN posts p ON p.id = r.post_id " +
    "WHERE r.value = 'like' AND r.user_id <> p.author_id AND r.created_at >= ? AND NOT " + ACTIVE_BAN_SQL("r.user_id") +
    " AND " + publicFaceSql("p") + " GROUP BY p.author_id), " +
    "lg AS (SELECT r.user_id AS uid, COUNT(*) AS n FROM reactions r JOIN posts p ON p.id = r.post_id " +
    "WHERE r.value = 'like' AND p.author_id <> r.user_id AND r.created_at >= ? AND " + publicFaceSql("p") +
    " GROUP BY r.user_id) " +
    "SELECT u.id, u.username, u.created_at, COALESCE(pp.posts, 0) AS posts, COALESCE(pp.replies, 0) AS replies, " +
    "COALESCE(lr.n, 0) AS likes_received, COALESCE(lg.n, 0) AS likes_given FROM users u " +
    "LEFT JOIN pp ON pp.uid = u.id LEFT JOIN lr ON lr.uid = u.id LEFT JOIN lg ON lg.uid = u.id " +
    "WHERE u.role IN ('member', 'moderator', 'admin') AND NOT " + ACTIVE_BAN_SQL("u.id") + " AND " + NOT_KID_SQL("u") + filters + blocks + activeOnly +
    " ORDER BY " + ORDER_SQL[query.order] + ", u.username_key ASC LIMIT ? OFFSET ?";
  return { sql, binds };
}

// readDirectory(env, query, viewer) -> one page of the directory.
export async function readDirectory(env: Env, query: DirectoryQuery, viewer: Viewer): Promise<DirectoryPage> {
  const { sql, binds } = directorySql(query, viewer);
  const { results = [] } = await forumDb(env).prepare(sql).bind(...binds).all<RawRow>();
  const members = results.slice(0, PAGE_SIZE).map((row) => ({
    id: Number(row.id), username: String(row.username),
    posts: Number(row.posts), replies: Number(row.replies),
    likesReceived: Number(row.likes_received), likesGiven: Number(row.likes_given),
    joinedAt: new Date(Number(row.created_at) * 1000).toISOString(),
  }));
  return { ...query, members, more: results.length > PAGE_SIZE };
}

async function viewerOf(request: Request, env: Env): Promise<Viewer> {
  try {
    const session = await readSession(request, env);
    return session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
  } catch {
    return null;
  }
}

// Would this viewer get exactly the guests' page? Not staff (they see hidden
// profiles), not a member whose own profile is hidden (they still see their
// own row), not a member with a block pair.
async function seesGuestPage(env: Env, viewer: Viewer): Promise<boolean> {
  if (!viewer) return true;
  if (isStaff(viewer)) return false;
  const [blocked, hidden] = await Promise.all([hasBlockPairs(env, viewer), profileHiddenFrom(env, null, viewer.id)]);
  return !blocked && !hidden;
}

const queryKey = (query: DirectoryQuery): string =>
  "/user-directory?order=" + query.order + "&period=" + query.period + "&page=" + query.page + "&name=" + encodeURIComponent(query.name);

export async function handleUserDirectoryRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname !== DIRECTORY_PATH) return null;
  if (request.method !== "GET") throw new HttpError(405, "that doesn't work here.");
  await rateLimit(request, env, "read");
  const query = parseDirectoryQuery(url);
  const viewer = await viewerOf(request, env);
  const build = async (): Promise<string> => JSON.stringify(await readDirectory(env, query, viewer));
  const body = await seesGuestPage(env, viewer)
    ? await edgeCachedGuestText(request, env, queryKey(query), async () => JSON.stringify(await readDirectory(env, query, null)))
    : await build();
  return json(JSON.parse(body));
}
