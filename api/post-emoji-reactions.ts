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

// Emoji reactions on posts and replies (Discourse-parity C5; Discourse's
// discourse-reactions plugin), rebuilt for this forum (no Discourse code).
// Members pick ONE emoji per post from the admin's reaction set (setting
// discourse_reactions_enabled_reactions, Unicode only, public/js/reaction-set.js);
// like/dislike (api/posts-write.ts) are untouched and the like stays the
// one-click main reaction. An emoji later dropped from the set keeps its
// rows: they still show and count, but nobody can add it (frozen, like
// Discourse). Rows live in post_emoji_reactions (migration 0109).
//   GET    /api/post-reactions?posts=1,2,3  counts per post + the viewer's pick
//   PUT    /api/post-reactions?post=ID { emoji }  set or switch
//   DELETE /api/post-reactions?post=ID           remove (idempotent)
// Reads: one grouped query for a whole page (no per-post loops, nothing on
// list pages); non-staff only get posts canViewPost would show them (its SQL
// twin), and a reaction by an actively banned member never counts. Writes
// gate like the like button: signed in + CSRF, not banned, the reaction
// limiter, then canViewPost (404 when hidden, never an existence oracle).
// Off by default (the "discourse-reactions" module; its path gate 404s here).
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { getSetting } from "./core/site-settings.ts";
import { ACTIVE_BAN_SQL, canViewPost, VIEWABLE_POST_BINDS, viewablePostSql } from "./core/visibility.ts";

export const MAX_POSTS_PER_READ = 50;
const ROUTE = "/api/post-reactions";
const NOT_FOUND = "couldn't find that post.";
const NO_STORE = { "Cache-Control": "no-store" };

type Viewer = { id: number; role: string } | null;
type PostRow = { id: number; author_id: number; parent_id: number | null; visibility: string };
type CountRow = { post_id: number; emoji: string; count: number; mine: number };
export type ReactionCount = { emoji: string; count: number; mine: boolean };

const isStaff = (viewer: Viewer): boolean => viewer?.role === "owner" || viewer?.role === "admin";

function postId(value: unknown): number {
  const text = String(value ?? "");
  if (!/^[1-9][0-9]{0,14}$/.test(text)) throw new HttpError(404, NOT_FOUND);
  return Number(text);
}

// postIds("1,2,3") -> unique ids, at most MAX_POSTS_PER_READ, or 400.
export function postIds(raw: unknown): number[] {
  const parts = String(raw ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  if (!parts.length || parts.length > MAX_POSTS_PER_READ || parts.some((part) => !/^[1-9][0-9]{0,14}$/.test(part))) {
    throw new HttpError(400, `send up to ${MAX_POSTS_PER_READ} post ids, separated by commas.`);
  }
  return [...new Set(parts.map(Number))];
}

// reactionCounts(env, ids, viewer) -> { [postId]: [{ emoji, count, mine }] },
// most used first. One query; posts the viewer can't see are left out.
export async function reactionCounts(env: Env, ids: number[], viewer: Viewer): Promise<Record<string, ReactionCount[]>> {
  const marks = ids.map(() => "?").join(", ");
  const staff = isStaff(viewer);
  const viewerId = viewer ? Number(viewer.id) : 0;
  const visible = staff ? "" : " AND " + viewablePostSql("p.id");
  const sql =
    "SELECT r.post_id, r.emoji, COUNT(*) AS count, MAX(r.user_id = ?) AS mine FROM post_emoji_reactions r " +
    `WHERE r.post_id IN (SELECT p.id FROM posts p WHERE p.id IN (${marks})${visible}) ` +
    "AND NOT " + ACTIVE_BAN_SQL("r.user_id") + " GROUP BY r.post_id, r.emoji ORDER BY r.post_id, count DESC, MIN(r.created_at)";
  const binds: number[] = [viewerId, ...ids, ...(staff ? [] : Array(VIEWABLE_POST_BINDS).fill(viewerId))];
  const { results = [] } = await forumDb(env).prepare(sql).bind(...binds).all<CountRow>();
  const out: Record<string, ReactionCount[]> = {};
  for (const row of results) {
    const key = String(row.post_id);
    (out[key] ??= []).push({ emoji: String(row.emoji), count: Number(row.count), mine: Number(row.mine) === 1 });
  }
  return out;
}

async function viewerOf(request: Request, env: Env): Promise<Viewer> {
  // A broken session read is a guest view, never an error.
  const session = await readSession(request, env).then((value) => value, () => null);
  return session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
}

async function readReactions(request: Request, env: Env, url: URL): Promise<Response> {
  await rateLimit(request, env, "read");
  const ids = postIds(url.searchParams.get("posts"));
  const viewer = await viewerOf(request, env);
  return json({ reactions: await reactionCounts(env, ids, viewer) }, 200, NO_STORE);
}

// The member, after the same gates as the like button, and the post they
// can see (404 otherwise).
async function writer(request: Request, env: Env, url: URL): Promise<{ userId: number; postId: number }> {
  const session = await requireUser(request, env);
  if (!session.user) throw new HttpError(401, ERROR_CODES.sign_in_required);
  const user = { id: Number(session.user.id), role: String(session.user.role) };
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "reaction", String(user.id));
  const id = postId(url.searchParams.get("post"));
  const row = await forumDb(env).prepare("SELECT id, author_id, parent_id, visibility FROM posts WHERE id = ? LIMIT 1")
    .bind(id).first<PostRow>();
  if (!(await canViewPost(env, row, user))) throw new HttpError(404, NOT_FOUND);
  return { userId: user.id, postId: id };
}

async function setReaction(request: Request, env: Env, url: URL): Promise<Response> {
  const { userId, postId: id } = await writer(request, env, url);
  const body = (await readJson(request)) as { emoji?: unknown } | null;
  const emoji = typeof body?.emoji === "string" ? body.emoji.trim() : "";
  // getSetting hands back the cleaned set (public/js/reaction-set.js runs on
  // every write and stored read), or the default if the stored one is bad.
  const set = String(await getSetting(env, "discourse_reactions_enabled_reactions", request) ?? "").split(" ").filter(Boolean);
  if (!set.includes(emoji)) throw new HttpError(400, "that reaction isn't available right now.");
  await forumDb(env).prepare(
    "INSERT INTO post_emoji_reactions (post_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?) " +
    "ON CONFLICT(post_id, user_id) DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at",
  ).bind(id, userId, emoji, nowSeconds()).run();
  return json({ ok: true, emoji });
}

async function clearReaction(request: Request, env: Env, url: URL): Promise<Response> {
  const { userId, postId: id } = await writer(request, env, url);
  await forumDb(env).prepare("DELETE FROM post_emoji_reactions WHERE post_id = ? AND user_id = ?").bind(id, userId).run();
  return json({ ok: true });
}

export async function handlePostReactionRoutes(request: Request, env: Env, url: URL, path: string, method: string): Promise<Response | null> {
  if (path !== ROUTE) return null;
  if (method === "GET") return readReactions(request, env, url);
  if (method === "PUT") return setReaction(request, env, url);
  if (method === "DELETE") return clearReaction(request, env, url);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
