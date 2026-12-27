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

// v4.0 plan 2, Task 6: the search route — member search, post-text search
// (through the feed module's listRootPosts), and deep reply-text search.
// Moved verbatim from api/posts.ts.
import { forumDb } from "./core/forum-db.ts";
import { SEARCH_USERS_SQL } from "../constants.ts";
import { hiddenProfileSql, profileHiddenFrom } from "./core/hidden-profile.ts";
import { banFilterSql, listRootPosts } from "./posts-feed.ts";
import { readSession } from "./core/auth.ts";
import { isFirstScreenRead } from "./core/first-screen-read.ts";
import { HttpError, json } from "./core/http.ts";
import { publicPost, publicUser, userByUsernameKey } from "./core/shapers.ts";
import { viewerBlockFilterSql } from "./core/blocks.ts";
import { ACTIVE_BAN_SQL, canViewPosts } from "./core/visibility.ts";
import { unlistedFilterSql } from "./core/unlisted.ts";
import { NOT_KID_SQL } from "./core/kid-limits.ts";

// Member search with hidden profiles (api/core/hidden-profile.ts) taken
// into account: a hidden profile is never matched on its bio, and the row
// says whether it is hidden so the route can blank the bio.
const HIDDEN_PROFILE_ROW = hiddenProfileSql("users.id");
const MEMBER_SEARCH_SQL = SEARCH_USERS_SQL
  .replace(" FROM users ", ", " + HIDDEN_PROFILE_ROW + " AS profile_hidden FROM users ")
  .replace("instr(lower(bio), ?) > 0", "(instr(lower(bio), ?) > 0 AND NOT " + HIDDEN_PROFILE_ROW + ")")
  // Kid accounts (0132) never come up in member search.
  .replace(" ORDER BY username_key", " AND " + NOT_KID_SQL("users") + " ORDER BY username_key");

// Wave 5.36: the date-range windows (seconds) and the two sort orders.
// "any" and "relevant" are the defaults (the classic answer, unchanged).
const DAY_SECONDS = 86400;
const SEARCH_SINCE_WINDOWS = Object.freeze({
  any: null, week: 7 * DAY_SECONDS, month: 30 * DAY_SECONDS, year: 365 * DAY_SECONDS,
});
const SEARCH_SORTS = Object.freeze(["relevant", "new"]);
// v5.48: the q length cap and the `in` scopes.
export const SEARCH_QUERY_MAX_CHARS = 100;
export const SEARCH_IN_SCOPES = Object.freeze(["replies"]);

// Reads ?since= and ?sort=: absent means the default; any present value
// outside the known set is a 400. Returns { sinceSeconds, sortNew } where
// sinceSeconds is the bound created_at cutoff (null = no window).
export interface SearchFilters {
  readonly sinceSeconds?: number | null;
  readonly sortNew?: boolean;
}

export function readSearchFilters(
  params: URLSearchParams, nowSeconds = Math.floor(Date.now() / 1000),
): { sinceSeconds: number | null; sortNew: boolean } {
  const since = params.get("since");
  const sort = params.get("sort");
  if (since !== null && !Object.hasOwn(SEARCH_SINCE_WINDOWS, since)) {
    throw new HttpError(400, "the since param must be any, week, month or year.");
  }
  if (sort !== null && !SEARCH_SORTS.includes(sort)) {
    throw new HttpError(400, "the sort param must be relevant or new.");
  }
  const window = since === null ? null : SEARCH_SINCE_WINDOWS[since as keyof typeof SEARCH_SINCE_WINDOWS];
  return { sinceSeconds: window === null ? null : nowSeconds - window, sortNew: sort === "new" };
}

export async function handleSearchRoute(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  const db = forumDb(env);
  if (path === "/api/search" && method === "GET") {
    const query = (url.searchParams.get("q") || "").trim().toLowerCase();
    const filters = readSearchFilters(url.searchParams);
    if (!query || query.length > SEARCH_QUERY_MAX_CHARS) {
      if (!query) return json({ users: [], posts: [] });
      throw new HttpError(400, "search must be 1–100 characters long.");
    }
    // Search upgrades (v2.5): `by=<username>` filters to a member's roots;
    // `in=replies` deep-searches reply text. The classic shape (users+posts)
    // stays byte-identical when both are absent.
    const byRaw = url.searchParams.get("by");
    const inRaw = (url.searchParams.get("in") || "").trim().toLowerCase();
    if (inRaw && !SEARCH_IN_SCOPES.includes(inRaw)) {
      throw new HttpError(400, "the in param must be 'replies'.");
    }
    const session = await readSession(request, env);
    const viewer = session && session.user ? session.user : null;
    let authorId: number | null = null;
    if (byRaw !== null) {
      const author = await userByUsernameKey(env, byRaw.trim().toLowerCase());
      // An unknown name answers an EMPTY result — search treats it as no
      // matches, never an error (it also feeds the People panel).
      authorId = author ? Number(author.id) : -1;
      // A hidden profile's posts don't list by name either (its profile's
      // recent posts are empty too): same answer as an unknown name.
      if (author && await profileHiddenFrom(env, viewer, author.id)) authorId = -1;
    }
    // Blocks (v4.4): block-paired members don't surface in each other's
    // member results — the profile read would be refused anyway. The clause
    // rides BEFORE SEARCH_USERS_SQL's ORDER BY/LIMIT suffix.
    const userBlockFilter = viewerBlockFilterSql(viewer, "id");
    const usersSql = userBlockFilter
      ? MEMBER_SEARCH_SQL.replace(" ORDER BY username_key", " " + userBlockFilter.trim() + " ORDER BY username_key")
      : MEMBER_SEARCH_SQL;
    const users = await db.prepare(usersSql)
      .bind(...(userBlockFilter && viewer ? [query, query, viewer.id, viewer.id] : [query, query])).all();
    const posts = await listRootPosts(env, viewer, {
      searchTerm: query, ...(authorId !== null ? { authorId } : {}),
      sinceSeconds: filters.sinceSeconds, sortNew: filters.sortNew,
      ...(isFirstScreenRead(request) ? { previews: false } : {}),
    });
    const payload: { users: unknown[]; posts: unknown; replies?: unknown[] } = {
      // A member who hid their profile keeps their bio from everyone but
      // staff and themselves, as on the profile page (profileHiddenFrom).
      users: (users.results || []).map((row) => {
        const shaped = publicUser(row);
        const seesHidden = viewer && (viewer.role === "owner" || viewer.role === "admin" || Number(viewer.id) === Number(row.id));
        return Number(row.profile_hidden) === 1 && !seesHidden ? { ...shaped, bio: "" } : shaped;
      }),
      posts: posts.posts,
    };
    if (inRaw === "replies") {
      payload.replies = await searchReplies(env, viewer, query, authorId, filters);
    }
    return json(payload);
  }
  return null;
}

// Deep reply search (v2.5): flat matching-reply rows, gated in JS after the
// fetch with canViewPosts (the batch twin of canViewPost: the EXACT
// hide/ban/block/ancestor semantics every other read uses, in at most four
// queries for the whole page; nothing can leak through search's chain
// checks). Each row links to its thread root (grandparent_id for a level-2
// reply), read in the same SELECT.
export async function searchReplies(
  env: Env, viewer: { readonly id?: unknown; readonly role?: unknown } | null | undefined,
  query: string, authorId: number | null, filters: SearchFilters = {},
): Promise<unknown[]> {
  const sinceSeconds = filters.sinceSeconds ?? null;
  const viewerId = viewer ? viewer.id : null;
  const sql =
    "SELECT r.id, r.author_id, r.parent_id, r.body, r.visibility, r.created_at, r.board, r.view_count, r.pinned_at, r.edited_at, " +
    "(SELECT COUNT(*) FROM reactions rx WHERE rx.post_id = r.id AND rx.value = 'like' AND NOT " +
    ACTIVE_BAN_SQL("rx.user_id") + ") AS like_count, " +
    "(SELECT COUNT(*) FROM reactions rx WHERE rx.post_id = r.id AND rx.value = 'dislike' AND NOT " +
    ACTIVE_BAN_SQL("rx.user_id") + ") AS dislike_count, " +
    "(SELECT rx.value FROM reactions rx WHERE rx.post_id = r.id AND rx.user_id = ?) AS viewer_reaction, " +
    "(SELECT parent.body FROM posts parent WHERE parent.id = r.parent_id) AS parent_body, " +
    // The thread root to link to: the parent's parent for a level-2 reply.
    "(SELECT gp.parent_id FROM posts gp WHERE gp.id = r.parent_id) AS grandparent_id, " +
    "r.last_activity_at, " +
    "u.username AS author_username, u.avatar_mime AS author_avatar_mime, " +
    "u.avatar_version AS author_avatar_version " +
    "FROM posts r JOIN users u ON u.id = r.author_id " +
    "WHERE r.parent_id IS NOT NULL AND instr(lower(r.body), ?) > 0 " +
    (authorId !== null ? "AND r.author_id = ? " : "") +
    (sinceSeconds !== null ? "AND r.created_at >= ? " : "") +
    "AND ((r.visibility = 'public' AND " + banFilterSql("r") + ") OR r.author_id = ?) " +
    // Unlisted (A2): a reply under an unlisted root stays out of search too.
    unlistedFilterSql("COALESCE((SELECT rp.parent_id FROM posts rp WHERE rp.id = r.parent_id), r.parent_id)", viewer).trim() + " " +
    "ORDER BY " + (filters.sortNew ? "r.created_at DESC, " : "") + "r.id DESC LIMIT 21";
  const values: unknown[] = [];
  values.push(viewerId || -1); // viewer_reaction's subselect first
  values.push(query);
  if (authorId !== null) values.push(authorId);
  if (sinceSeconds !== null) values.push(sinceSeconds);
  // Nuke rule: the bypass never matches (public + unbanned only).
  values.push(-1);
  const result = await forumDb(env).prepare(sql).bind(...values).all();
  const found = result.results || [];
  const visible = await canViewPosts(env, found, viewer);
  return found.flatMap((row, index) => (visible[index]
    ? [{ ...publicPost(row, 1), threadId: row.grandparent_id === null || row.grandparent_id === undefined ? Number(row.parent_id) : Number(row.grandparent_id) }]
    : []));
}
