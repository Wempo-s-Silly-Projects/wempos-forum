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

// Post voting (Discourse-parity C3; Discourse's discourse-post-voting
// plugin), rebuilt for this forum (no Discourse code). On the help board,
// members vote a question and its direct replies up or down, and readers
// can sort the answers by score. Off by default (the "discourse-post-voting"
// module, migration 0111).
//
//   GET    /api/post-votes?posts=1,2        -> { scores, mine, votable, own, canVote }
//          (own: the viewer's own posts among them, which they can't vote on)
//   PUT    /api/post-votes?post=1 {direction: "up"|"down"} -> { ok, score, mine }
//   DELETE /api/post-votes?post=1           -> { ok, score, mine: 0 }
//
// post_voting_undo_vote_action_window (minutes, default 10) is how long a
// vote can be taken back or flipped; 0 makes votes final at once.
// Discourse lessons (GHSA-f5m5-9hpw-7c2g, CVE-2026-31805: vote and voter
// lists that leaked hidden posts and who voted): reads go through the same
// visibility check as posts, votes on posts the voter can't see are 404,
// banned voters don't count, and no answer ever names a voter.
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { postById } from "./core/shapers.ts";
import { getSetting } from "./core/site-settings.ts";
import { ACTIVE_BAN_SQL, canViewPost, VIEWABLE_POST_BINDS, viewablePostSql } from "./core/visibility.ts";

export const POST_VOTING_MODULE = "discourse-post-voting";
export const POST_VOTING_BOARD = "help";
export const MAX_VOTE_LIST = 50;
const ROUTE = "/api/post-votes";
const NO_STORE = { "Cache-Control": "no-store" };
const DIRECTIONS: Readonly<Record<string, 1 | -1>> = Object.freeze({ up: 1, down: -1 });

type Viewer = { id: number; role: string } | null;
type VoteRow = { direction: number; created_at: number };

const isStaff = (viewer: Viewer): boolean => viewer?.role === "owner" || viewer?.role === "admin";

// Votable: a root post on the help board, or a direct reply to one.
export const VOTABLE_SQL = (alias: string): string =>
  "((" + alias + ".parent_id IS NULL AND " + alias + ".board = '" + POST_VOTING_BOARD + "') OR EXISTS (SELECT 1 FROM posts vq " +
  "WHERE vq.id = " + alias + ".parent_id AND vq.parent_id IS NULL AND vq.board = '" + POST_VOTING_BOARD + "'))";
const SCORE_SQL =
  "SELECT COALESCE(SUM(v.direction), 0) AS score FROM post_votes v WHERE v.post_id = ? AND NOT " + ACTIVE_BAN_SQL("v.user_id");

function positiveId(value: unknown, message: string): number {
  const text = String(value ?? "");
  if (!/^[1-9][0-9]{0,14}$/.test(text)) throw new HttpError(400, message);
  return Number(text);
}

export function parseDirection(raw: unknown): 1 | -1 {
  const direction = typeof raw === "string" && Object.hasOwn(DIRECTIONS, raw) ? DIRECTIONS[raw] : undefined;
  if (direction === undefined) throw new HttpError(400, "vote up or down.");
  return direction;
}

// Whether a vote cast at castAt can still be changed at now.
export function withinUndoWindow(castAt: number, now: number, windowMinutes: number): boolean {
  return windowMinutes > 0 && now - castAt <= windowMinutes * 60;
}

async function viewerOf(request: Request, env: Env): Promise<Viewer> {
  // A broken session read is a guest view, never an error.
  const session = await readSession(request, env).then((value) => value, () => null);
  return session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
}

async function readMany(request: Request, env: Env, raw: string): Promise<Response> {
  const viewer = await viewerOf(request, env);
  const ids = [...new Set(raw.split(",").filter(Boolean))];
  const empty = { scores: {}, mine: {}, votable: [], own: [], canVote: Boolean(viewer) };
  if (!ids.length) return json(empty, 200, NO_STORE);
  if (ids.length > MAX_VOTE_LIST) throw new HttpError(400, "that's too many posts at once.");
  const postIds = ids.map((id) => positiveId(id, "send post ids as numbers."));
  const staff = isStaff(viewer);
  const viewerId = viewer ? viewer.id : 0;
  const visible = staff ? "" : " AND " + viewablePostSql("p.id");
  const sql =
    "SELECT p.id, (SELECT COALESCE(SUM(v.direction), 0) FROM post_votes v WHERE v.post_id = p.id AND NOT " +
    ACTIVE_BAN_SQL("v.user_id") + ") AS score, (SELECT m.direction FROM post_votes m WHERE m.post_id = p.id AND m.user_id = ?) AS mine, (p.author_id = ?) AS own " +
    "FROM posts p WHERE p.id IN (" + postIds.map(() => "?").join(", ") + ") AND " + VOTABLE_SQL("p") + visible;
  const binds = [viewerId, viewerId, ...postIds, ...(staff ? [] : Array<number>(VIEWABLE_POST_BINDS).fill(viewerId))];
  const { results = [] } = await forumDb(env).prepare(sql).bind(...binds).all<{ id: number; score: number; mine: number | null; own: number }>();
  const scores: Record<string, number> = {};
  const mine: Record<string, number> = {};
  const votable: number[] = [];
  const own: number[] = [];
  for (const row of results) {
    votable.push(Number(row.id));
    if (viewer && Number(row.own) === 1) own.push(Number(row.id));
    scores[String(row.id)] = Number(row.score);
    if (row.mine === 1 || row.mine === -1) mine[String(row.id)] = Number(row.mine);
  }
  return json({ scores, mine, votable, own, canVote: Boolean(viewer) }, 200, NO_STORE);
}

// The post the signed-in viewer is voting on, checked: visible, votable,
// not their own. Returns the viewer's existing vote, if any.
async function votingTarget(request: Request, env: Env, url: URL): Promise<{ viewer: { id: number; role: string }; postId: number; existing: VoteRow | null }> {
  const session = await requireUser(request, env);
  const viewer = { id: Number(session.user.id), role: String(session.user.role) };
  await assertNotBanned(env, viewer.id);
  const postId = positiveId(url.searchParams.get("post"), "send the post's id.");
  await rateLimit(request, env, "write", "pvote:" + viewer.id);
  const post = await postById(env, postId, viewer.id);
  if (!(await canViewPost(env, post, viewer))) throw new HttpError(404, ERROR_CODES.post_not_found);
  const votable = await forumDb(env).prepare("SELECT p.author_id FROM posts p WHERE p.id = ? AND " + VOTABLE_SQL("p") + " LIMIT 1")
    .bind(postId).first<{ author_id: number }>();
  if (!votable) throw new HttpError(404, "voting isn't on for that post.");
  if (Number(votable.author_id) === viewer.id) throw new HttpError(403, "you can't vote on your own post.");
  const existing = await forumDb(env).prepare("SELECT direction, created_at FROM post_votes WHERE post_id = ? AND user_id = ? LIMIT 1")
    .bind(postId, viewer.id).first<VoteRow>();
  return { viewer, postId, existing: existing ?? null };
}

async function assertChangeable(env: Env, existing: VoteRow, now: number): Promise<void> {
  const windowMinutes = Number(await getSetting(env, "post_voting_undo_vote_action_window"));
  if (!withinUndoWindow(Number(existing.created_at), now, windowMinutes)) {
    throw new HttpError(409, "it's too late to change that vote.");
  }
}

async function scoreOf(env: Env, postId: number): Promise<number> {
  const row = await forumDb(env).prepare(SCORE_SQL).bind(postId).first<{ score: number }>();
  return Number(row?.score ?? 0);
}

async function castVote(request: Request, env: Env, url: URL): Promise<Response> {
  const { viewer, postId, existing } = await votingTarget(request, env, url);
  const direction = parseDirection((await readJson(request)).direction);
  const now = nowSeconds();
  if (existing && Number(existing.direction) === direction) {
    return json({ ok: true, score: await scoreOf(env, postId), mine: direction }, 200, NO_STORE);
  }
  if (existing) {
    await assertChangeable(env, existing, now);
    // A flip keeps the first vote's time, so the window can't be stretched.
    await forumDb(env).prepare("UPDATE post_votes SET direction = ? WHERE post_id = ? AND user_id = ?")
      .bind(direction, postId, viewer.id).run();
  } else {
    await forumDb(env).prepare(
      "INSERT INTO post_votes (post_id, user_id, direction, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(post_id, user_id) DO NOTHING",
    ).bind(postId, viewer.id, direction, now).run();
  }
  return json({ ok: true, score: await scoreOf(env, postId), mine: direction }, 200, NO_STORE);
}

async function undoVote(request: Request, env: Env, url: URL): Promise<Response> {
  const { viewer, postId, existing } = await votingTarget(request, env, url);
  if (existing) {
    await assertChangeable(env, existing, nowSeconds());
    await forumDb(env).prepare("DELETE FROM post_votes WHERE post_id = ? AND user_id = ?").bind(postId, viewer.id).run();
  }
  return json({ ok: true, score: await scoreOf(env, postId), mine: 0 }, 200, NO_STORE);
}

// The module gate (paths in api/core/modules.ts) 404s every route here while
// the module is off, before this handler runs.
export async function handlePostVoteRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== ROUTE) return null;
  if (method === "GET") {
    await rateLimit(request, env, "read");
    return readMany(request, env, url.searchParams.get("posts") ?? "");
  }
  if (method === "PUT") return castVote(request, env, url);
  if (method === "DELETE") return undoVote(request, env, url);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
