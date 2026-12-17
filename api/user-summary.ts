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

// User summary (Discourse-parity D6; Discourse core's user summary page),
// rebuilt for this forum (no Discourse code). One read for the profile's
// summary section:
//   GET /api/user-summary/<username>
// Same gates as the profile and the user card, in the same order: a block
// pair (non-staff, either way), a hidden profile (D8) or an active ban (seen
// by anyone but staff or the member) answers { available: false } and
// nothing else is read. Otherwise everything is the profile's PUBLIC face,
// the same for every viewer (like the recent-threads list): public posts
// only (the whole chain), no banned authors, nothing unlisted. That keeps a
// number from ever hinting at a hidden post. Who liked whom is never sent
// (the forum never shows likers), only counts. Discourse's read time, days
// visited and "most liked by" are left out: we don't track visits, and
// likers stay private. Off by default (the "user-summary" module 404s it).
import { forumDb } from "./core/forum-db.ts";
import { readSession } from "./core/auth.ts";
import { blockPairExists } from "./core/blocks.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit } from "./core/http.ts";
import { profileHiddenFrom } from "./core/hidden-profile.ts";
import { unlistedFilterSql } from "./core/unlisted.ts";
import { publicChainSql } from "./core/visibility.ts";

const PREFIX = "/api/user-summary/";
const NOT_FOUND = "couldn't find that member.";
const NO_STORE = { "Cache-Control": "no-store" };
export const SUMMARY_TOP_LIMIT = 5;

type Viewer = { id: number; role: string } | null;
type TopRow = { id: number; root_id: number; body: string; board: string | null; created_at: number; likes: number };
export type SummaryItem = { id: number; rootId: number; body: string; board: string; createdAt: string; likes: number };
export type UserSummary =
  | { available: false; id: number; username: string }
  | {
      available: true; id: number; username: string;
      stats: { posts: number; replies: number; likesReceived: number; likesGiven: number };
      topPosts: SummaryItem[]; topReplies: SummaryItem[]; topBoards: { board: string; count: number }[];
    };

const isStaff = (viewer: Viewer): boolean => viewer?.role === "owner" || viewer?.role === "admin";

// The root of any post (levels 0-2), as SQL over a posts alias.
export const rootIdSql = (alias: string): string =>
  "COALESCE((SELECT pr.parent_id FROM posts pr WHERE pr.id = " + alias + ".parent_id), " + alias + ".parent_id, " + alias + ".id)";
// The public-face clause for a posts alias: public chain (which also drops
// banned authors at every level) and not unlisted.
export const publicFaceSql = (alias: string): string => publicChainSql(alias) + unlistedFilterSql(rootIdSql(alias));
export const likesOfSql = (alias: string): string =>
  "(SELECT COUNT(*) FROM reactions lr WHERE lr.post_id = " + alias + ".id AND lr.value = 'like' AND lr.user_id <> " + alias + ".author_id)";

function usernameFrom(path: string): string {
  try {
    const name = decodeURIComponent(path.slice(PREFIX.length));
    if (!name || name.length > 64 || name.includes("/")) throw new Error("bad");
    return name;
  } catch {
    throw new HttpError(404, NOT_FOUND);
  }
}

async function viewerOf(request: Request, env: Env): Promise<Viewer> {
  try {
    const session = await readSession(request, env);
    return session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
  } catch {
    return null;
  }
}

const toItem = (row: TopRow): SummaryItem => ({
  id: Number(row.id), rootId: Number(row.root_id), body: String(row.body ?? ""), board: row.board || "general",
  createdAt: new Date(Number(row.created_at) * 1000).toISOString(), likes: Number(row.likes),
});

async function topItems(env: Env, userId: number, replies: boolean): Promise<SummaryItem[]> {
  const { results = [] } = await forumDb(env).prepare(
    "SELECT * FROM (SELECT p.id, " + rootIdSql("p") + " AS root_id, p.body, p.board, p.created_at, " + likesOfSql("p") + " AS likes " +
    "FROM posts p WHERE p.author_id = ? AND p.parent_id IS " + (replies ? "NOT NULL" : "NULL") + " AND " + publicFaceSql("p") +
    ") WHERE likes > 0 ORDER BY likes DESC, id DESC LIMIT " + SUMMARY_TOP_LIMIT,
  ).bind(userId).all<TopRow>();
  return results.map(toItem);
}

// readUserSummary(env, username, viewer) -> the summary, or throws 404.
export async function readUserSummary(env: Env, username: string, viewer: Viewer): Promise<UserSummary> {
  const row = await forumDb(env).prepare(
    "SELECT id, username, EXISTS (SELECT 1 FROM bans b WHERE b.user_id = users.id AND b.revoked_at IS NULL " +
    "AND (b.expires_at IS NULL OR b.expires_at > ?)) AS banned FROM users WHERE username_key = ? LIMIT 1",
  ).bind(nowSeconds(), username.toLowerCase()).first<{ id: number; username: string; banned: number }>();
  if (!row) throw new HttpError(404, NOT_FOUND);
  const id = Number(row.id);
  const self = Boolean(viewer && viewer.id === id);
  const staff = isStaff(viewer);
  const closed: UserSummary = { available: false, id, username: row.username };
  if (viewer && !staff && !self && await blockPairExists(env, viewer.id, id)) return closed;
  if (await profileHiddenFrom(env, viewer, id)) return closed;
  if (Number(row.banned) === 1 && !staff && !self) return closed;
  const counts = await forumDb(env).prepare(
    "SELECT " +
    "(SELECT COUNT(*) FROM posts p WHERE p.author_id = ? AND p.parent_id IS NULL AND " + publicFaceSql("p") + ") AS posts, " +
    "(SELECT COUNT(*) FROM posts p WHERE p.author_id = ? AND p.parent_id IS NOT NULL AND " + publicFaceSql("p") + ") AS replies, " +
    "(SELECT COUNT(*) FROM reactions r JOIN posts p ON p.id = r.post_id WHERE p.author_id = ? AND r.value = 'like' " +
    "AND r.user_id <> p.author_id AND " + publicFaceSql("p") + ") AS likes_received, " +
    "(SELECT COUNT(*) FROM reactions r JOIN posts p ON p.id = r.post_id WHERE r.user_id = ? AND r.value = 'like' " +
    "AND p.author_id <> r.user_id AND " + publicFaceSql("p") + ") AS likes_given",
  ).bind(id, id, id, id).first<{ posts: number; replies: number; likes_received: number; likes_given: number }>();
  const { results: boards = [] } = await forumDb(env).prepare(
    "SELECT COALESCE(p.board, 'general') AS board, COUNT(*) AS n FROM posts p WHERE p.author_id = ? AND " + publicFaceSql("p") +
    " GROUP BY COALESCE(p.board, 'general') ORDER BY n DESC, board ASC LIMIT " + SUMMARY_TOP_LIMIT,
  ).bind(id).all<{ board: string; n: number }>();
  return {
    available: true, id, username: row.username,
    stats: {
      posts: Number(counts?.posts ?? 0), replies: Number(counts?.replies ?? 0),
      likesReceived: Number(counts?.likes_received ?? 0), likesGiven: Number(counts?.likes_given ?? 0),
    },
    topPosts: await topItems(env, id, false),
    topReplies: await topItems(env, id, true),
    topBoards: boards.map((item) => ({ board: String(item.board), count: Number(item.n) })),
  };
}

export async function handleUserSummaryRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (!url.pathname.startsWith(PREFIX)) return null;
  if (request.method !== "GET") throw new HttpError(405, "that doesn't work here.");
  await rateLimit(request, env, "read");
  const summary = await readUserSummary(env, usernameFrom(url.pathname), await viewerOf(request, env));
  return json(summary, 200, NO_STORE);
}
