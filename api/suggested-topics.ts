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

// Suggested posts (Discourse-parity A14, Discourse's "suggested topics",
// module "suggested-topics"): under a post, a few other posts to read next.
//   GET /api/posts/:id/suggested
// Same board first, then the most recently active, never the post itself,
// and nothing older than suggested_topics_max_days_old. The list goes
// through the feed's own filters (public roots, banned authors, unlisted,
// blocks both ways), and the post it hangs off must be one the viewer can
// read (404 otherwise), so it can't leak a title the feed wouldn't show
// (GHSA-824f-66wh-xx3g, GHSA-32v2-x274-vfhr). 404 while the module is off.
import { forumDb } from "./core/forum-db.ts";
import { readSession, type SessionUser } from "./core/auth.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json } from "./core/http.ts";
import { nowSeconds } from "./core/crypto.ts";
import { POST_SELECT, postById, publicPost } from "./core/shapers.ts";
import { canViewPost } from "./core/visibility.ts";
import { viewerBlockFilterSql } from "./core/blocks.ts";
import { unlistedFilterSql } from "./core/unlisted.ts";
import { getSetting } from "./core/site-settings.ts";
import { banFilterSql } from "./posts-feed.ts";
import { maskedExcerpt } from "./core/spoilers.ts";

export const SUGGESTED_ROUTE = /^\/api\/posts\/(\d+)\/suggested$/;
const DAY_SECONDS = 86400;
export const SUGGESTED_EXCERPT_CHARS = 140;

// Only what a feed card already shows: no body, no counts.
const slim = (row: Record<string, unknown>) => {
  const post = publicPost(row, 0);
  return {
    id: post.id, board: post.board, lastActivityAt: post.lastActivityAt ?? null,
    author: post.author?.username ?? null,
    excerpt: maskedExcerpt(String(row.body ?? ""), SUGGESTED_EXCERPT_CHARS),
  };
};

export async function listSuggested(
  env: Env, viewer: SessionUser | null, root: { id: number; board: unknown },
  { count, maxDaysOld, now = nowSeconds() }: { count: number; maxDaysOld: number; now?: number },
): Promise<ReturnType<typeof slim>[]> {
  if (!(count > 0)) return [];
  const viewerId = viewer ? viewer.id : null;
  let sql = POST_SELECT + "WHERE p.parent_id IS NULL AND p.visibility = 'public' AND " +
    banFilterSql("p") + unlistedFilterSql("p.id", viewer) + " AND p.id != ? ";
  const values: unknown[] = [viewerId || -1, root.id];
  const blockClause = viewerBlockFilterSql(viewer, "p.author_id");
  if (blockClause) {
    sql += blockClause;
    values.push(viewerId, viewerId);
  }
  if (maxDaysOld > 0) {
    sql += "AND p.last_activity_at >= ? ";
    values.push(now - maxDaysOld * DAY_SECONDS);
  }
  sql += "ORDER BY (p.board = ?) DESC, p.last_activity_at DESC, p.id DESC LIMIT " + Math.min(Math.trunc(count), 25);
  values.push(String(root.board ?? ""));
  const result = await forumDb(env).prepare(sql).bind(...values).all<Record<string, unknown>>();
  return (result.results || []).map(slim);
}

export async function handleSuggestedTopicsRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  const match = path.match(SUGGESTED_ROUTE);
  if (!match) return null;
  if (method !== "GET") throw new HttpError(405, ERROR_CODES.method_not_supported);
  const postId = Number(match[1]);
  if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, ERROR_CODES.thread_not_found);
  const session = await readSession(request, env);
  const viewer = session && session.user ? session.user : null;
  const row = await postById(env, postId, viewer ? viewer.id : null);
  if (!row || !(await canViewPost(env, row, viewer))) throw new HttpError(404, ERROR_CODES.thread_not_found);
  const [count, maxDaysOld] = await Promise.all([
    getSetting(env, "suggested_topics", request),
    getSetting(env, "suggested_topics_max_days_old", request),
  ]);
  const root = { id: postId, board: row.board };
  const posts = await listSuggested(env, viewer, root, { count: Number(count), maxDaysOld: Number(maxDaysOld) });
  return json({ posts });
}
