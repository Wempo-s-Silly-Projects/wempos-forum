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

// Search: GET /api/search?q=&by=&in=replies&since=&sort=
//   users    members whose name or bio has the words in it
//   posts    posts that have them, newest first
//   replies  only with in=replies
//   by       only this member's posts and replies
//   since    any, week, month or year
//   sort     relevant (by id) or new (by date)
//
// The "search" module's word search (full-search.js) is a separate route.
import { readSession } from "./core/auth.js";
import { viewerBlockFilterSql } from "./core/blocks.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { HttpError, json } from "./core/http.js";
import { NOT_KID_SQL } from "./core/kid-limits.js";
import { blockBinds } from "./core/post-cards.js";
import { hiddenProfileSql, profileHiddenFrom, unlistedFilterSql } from "./core/post-flags.js";
import { isStaffViewer } from "./core/roles.js";
import { publicPost, publicUser, userByUsernameKey } from "./core/shapers.js";
import { ACTIVE_BAN_SQL, banFilterSql, viewableBySql } from "./core/visibility.js";
import { listPosts } from "./posts-feed.js";

const MAX_QUERY_CHARS = 100;
const DAY = 86400;
const SINCE_SECONDS = Object.freeze({ any: null, week: 7 * DAY, month: 30 * DAY, year: 365 * DAY });
const SORTS = Object.freeze(["relevant", "new"]);
const MAX_REPLIES = 21;
const NOBODY = -1;

function readSearch(params) {
  const term = (params.get("q") || "").trim().toLowerCase();
  const since = params.get("since") ?? "any";
  const sort = params.get("sort") ?? "relevant";
  if (!Object.hasOwn(SINCE_SECONDS, since)) throw new HttpError(400, "the since param must be any, week, month or year.");
  if (!SORTS.includes(sort)) throw new HttpError(400, "the sort param must be relevant or new.");
  if (!term) return null;
  if (term.length > MAX_QUERY_CHARS) throw new HttpError(400, `search must be 1–${MAX_QUERY_CHARS} characters long.`);
  const scope = (params.get("in") || "").trim().toLowerCase();
  if (scope && scope !== "replies") throw new HttpError(400, "the in param must be 'replies'.");
  const window = SINCE_SECONDS[since];
  return {
    term,
    by: params.get("by"),
    withReplies: scope === "replies",
    since: window === null ? null : nowSeconds() - window,
    byDate: sort === "new",
  };
}

// Whose posts to look in: null is everyone's. An unknown name and a hidden
// profile both find nothing, so the answer doesn't tell them apart.
async function authorFor(env, viewer, name) {
  if (name === null) return null;
  const author = await userByUsernameKey(env, name.trim().toLowerCase());
  return !author || await profileHiddenFrom(env, viewer, author.id) ? NOBODY : Number(author.id);
}

// A hidden profile can be found by name, never by what its bio says, and its
// bio stays blank for everyone but staff and that member.
async function findMembers(env, viewer, term) {
  const hidden = hiddenProfileSql("u.id");
  const banned = ACTIVE_BAN_SQL("u.id");
  const found = await rows(db(env).prepare(
    `SELECT u.id, u.username, u.role, u.bio, u.avatar_mime, u.avatar_updated_at, u.avatar_version, ${hidden} AS profile_hidden, ${banned} AS actively_banned FROM users u ` +
      `WHERE (instr(u.username_key, ?) > 0 OR (instr(lower(u.bio), ?) > 0 AND NOT ${hidden} AND NOT ${banned})) ` +
      `AND ${NOT_KID_SQL("u")}${viewerBlockFilterSql(viewer, "u.id")} ORDER BY u.username_key LIMIT 20`,
  ).bind(term, term, ...blockBinds(viewer)));
  // A banned member lists by name but never by their bio, and their bio blanks
  // for everyone but staff and the member (owner decision 2026-12-31).
  const sees = (row) => isStaffViewer(viewer) || Number(viewer?.id) === Number(row.id);
  const hideBio = (row) => (Number(row.profile_hidden) === 1 || Number(row.actively_banned) === 1) && !sees(row);
  return found.map((row) => ({ ...publicUser(row), ...(hideBio(row) ? { bio: "" } : {}) }));
}

const countOf = (value) =>
  `(SELECT COUNT(*) FROM reactions x WHERE x.post_id = r.id AND x.value = '${value}' AND NOT ${ACTIVE_BAN_SQL("x.user_id")}) AS ${value}_count`;

// The post a reply sits under: its parent, or its parent's parent.
const ROOT_SQL = "COALESCE((SELECT up.parent_id FROM posts up WHERE up.id = r.parent_id), r.parent_id)";

async function findReplies(env, viewer, { term, authorId, since, byDate }) {
  const filters = [
    ["instr(lower(r.body), ?) > 0", term],
    ...(authorId === null ? [] : [["r.author_id = ?", authorId]]),
    ...(since === null ? [] : [["r.created_at >= ?", since]]),
  ];
  const readable = viewableBySql("r", viewer);
  const found = await rows(db(env).prepare(
    "SELECT r.id, r.author_id, r.parent_id, r.body, r.visibility, r.board, r.view_count, r.pinned_at, r.created_at, r.edited_at, r.last_activity_at, " +
      `${countOf("like")}, ${countOf("dislike")}, ` +
      "(SELECT x.value FROM reactions x WHERE x.post_id = r.id AND x.user_id = ?) AS viewer_reaction, " +
      `(SELECT up.body FROM posts up WHERE up.id = r.parent_id) AS parent_body, ${ROOT_SQL} AS root_id, ` +
      "u.username AS author_username, u.avatar_mime AS author_avatar_mime, u.avatar_version AS author_avatar_version " +
      `FROM posts r JOIN users u ON u.id = r.author_id WHERE r.parent_id IS NOT NULL AND r.visibility = 'public' AND ${banFilterSql("r")} ` +
      // The whole chain, before the LIMIT: a match this viewer can't read must
      // not take one of the places.
      `AND ${readable.sql} ` +
      `AND ${filters.map(([sql]) => sql).join(" AND ")}${unlistedFilterSql(ROOT_SQL, viewer)} ` +
      `ORDER BY ${byDate ? "r.created_at DESC, " : ""}r.id DESC LIMIT ${MAX_REPLIES}`,
  ).bind(viewer?.id ?? NOBODY, ...readable.binds, ...filters.map(([, value]) => value)));
  return found.map((row) => ({ ...publicPost(row, 1), threadId: Number(row.root_id) }));
}

async function search(request, env, url) {
  const wanted = readSearch(url.searchParams);
  if (!wanted) return json({ users: [], posts: [] });
  const viewer = (await readSession(request, env))?.user ?? null;
  const query = { ...wanted, authorId: await authorFor(env, viewer, wanted.by) };
  const [users, { posts }, replies] = await Promise.all([
    findMembers(env, viewer, query.term),
    listPosts(env, viewer, { order: "newest", term: query.term, authorId: query.authorId, since: query.since, byDate: query.byDate }),
    query.withReplies ? findReplies(env, viewer, query) : undefined,
  ]);
  return json({ users, posts, replies });
}

export function handleSearchRoutes(request, env, url, path, method) {
  return path === "/api/search" && method === "GET" ? search(request, env, url) : null;
}
