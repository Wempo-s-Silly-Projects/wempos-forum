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

// Solved (Discourse-parity C1; Discourse's discourse-solved plugin), rebuilt
// for this forum (no Discourse code). On a post in the help board (or any
// board, with allow_solved_on_all_topics), the post's author or an admin
// picks one direct reply as the answer; picking another replaces it.
// State is one site_settings row per post, "solved.<post id>", holding JSON
// { answer, author, by, at }: the answer reply's id and author (so a reused
// id can never inherit the mark), who marked it and when. No table.
// An answer that is gone, hidden or moved stops counting at once and its
// row is cleared on the next read; the restore paths call
// clearSolvedForReply, so a hidden answer that comes back stays unmarked.
// Solved never locks anything. Off by default (the "discourse-solved" module).
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireUser } from "./core/auth.ts";
import { blockPairExists } from "./core/blocks.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { getSetting } from "./core/site-settings.ts";
import { canViewPost, publicChainSql } from "./core/visibility.ts";
import { fanOutStatements } from "./notifications.ts";

export const SOLVED_MODULE = "discourse-solved";
export const SOLVED_PREFIX = "solved.";
export const SOLVED_BOARD = "help";
export const SOLVED_NOTIFICATION_LABEL = "solved:answer";
export const MAX_SOLVED_LIST = 50;
const ROUTE = "/api/solved";
const NO_STORE = { "Cache-Control": "no-store" };

type StoredAnswer = { answer: number; author: number; by: number; at: number };
type PostRow = { id: number; author_id: number; parent_id: number | null; visibility: string; board: string | null };
type Viewer = { id: number; role: string } | null;

const POST_SQL = "SELECT id, author_id, parent_id, visibility, board FROM posts WHERE id = ? LIMIT 1";
// An answer still counts while its row is a public, direct reply to the post
// by the same author it had when marked.
const ANSWER_ALIVE_SQL = (rowAlias: string, rootExpr: string): string =>
  "EXISTS (SELECT 1 FROM posts ar WHERE ar.id = CAST(json_extract(" + rowAlias + ".value, '$.answer') AS INTEGER) " +
  "AND ar.author_id = CAST(json_extract(" + rowAlias + ".value, '$.author') AS INTEGER) " +
  "AND ar.parent_id = " + rootExpr + " AND ar.visibility = 'public')";

export const solvedKey = (postId: number): string => SOLVED_PREFIX + postId;

function positiveId(value: unknown, message: string): number {
  const text = String(value ?? "");
  if (!/^[1-9][0-9]{0,14}$/.test(text)) throw new HttpError(400, message);
  return Number(text);
}

export function decodeAnswer(value: unknown): StoredAnswer | null {
  try {
    const data = JSON.parse(String(value));
    const [answer, author, by, at] = [data?.answer, data?.author, data?.by, data?.at].map(Number);
    const ok = (field: number | undefined): field is number => Number.isSafeInteger(field) && Number(field) > 0;
    return ok(answer) && ok(author) && ok(by) && ok(at) ? { answer, author, by, at } : null;
  } catch {
    return null;
  }
}

const isStaff = (viewer: Viewer): boolean => viewer?.role === "owner" || viewer?.role === "admin";

// Whether answers can be marked on this post at all: a root post on the help
// board, or on any board with allow_solved_on_all_topics.
export async function solvedAllowedOn(env: Env, row: PostRow | null): Promise<boolean> {
  if (!row || row.parent_id !== null) return false;
  if ((row.board || "general") === SOLVED_BOARD) return true;
  return (await getSetting(env, "allow_solved_on_all_topics")) === true;
}

const canMark = (row: PostRow, viewer: Viewer): boolean =>
  Boolean(viewer) && (isStaff(viewer) || Number(row.author_id) === Number(viewer?.id));

async function readViewer(request: Request, env: Env): Promise<Viewer> {
  const session = await readSession(request, env).catch(() => null);
  return session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
}

// The live answer for a post, clearing a row whose answer no longer counts.
async function liveAnswer(env: Env, postId: number): Promise<StoredAnswer | null> {
  const row = await forumDb(env).prepare(
    "SELECT s.value, " + ANSWER_ALIVE_SQL("s", "?") + " AS alive FROM site_settings s WHERE s.key = ? LIMIT 1",
  ).bind(postId, solvedKey(postId)).first<{ value: string; alive: number }>();
  if (!row) return null;
  const answer = decodeAnswer(row.value);
  if (answer && Number(row.alive) === 1) return answer;
  await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ? AND value = ?").bind(solvedKey(postId), row.value).run();
  return null;
}

async function readOne(request: Request, env: Env, url: URL): Promise<Response> {
  const postId = positiveId(url.searchParams.get("post"), "send the post's id.");
  const viewer = await readViewer(request, env);
  const row = await forumDb(env).prepare(POST_SQL).bind(postId).first<PostRow>();
  if (!row || !(await canViewPost(env, row, viewer)) || !(await solvedAllowedOn(env, row))) {
    return json({ eligible: false, canMark: false, answerId: null }, 200, NO_STORE);
  }
  const answer = await liveAnswer(env, postId);
  let answerId: number | null = null;
  if (answer) {
    const reply = await forumDb(env).prepare(POST_SQL).bind(answer.answer).first<PostRow>();
    if (await canViewPost(env, reply, viewer)) answerId = answer.answer;
  }
  // A solved post whose answer this viewer can't see still reads as solved.
  return json({ eligible: true, canMark: canMark(row, viewer), solved: answer !== null, answerId }, 200, NO_STORE);
}

// The list badge read: which of these posts (public ones only) have a live answer.
async function readMany(env: Env, raw: string): Promise<Response> {
  const ids = [...new Set(raw.split(",").map((part) => positiveId(part.trim(), "send post ids, separated by commas.")))];
  if (ids.length > MAX_SOLVED_LIST) throw new HttpError(400, "that's too many posts at once.");
  if (!ids.length) return json({ solved: [] }, 200, NO_STORE);
  const { results = [] } = await forumDb(env).prepare(
    "SELECT s.key FROM site_settings s WHERE s.key IN (" + ids.map(() => "?").join(", ") + ") AND " +
    ANSWER_ALIVE_SQL("s", "CAST(substr(s.key, " + (SOLVED_PREFIX.length + 1) + ") AS INTEGER)") +
    " AND EXISTS (SELECT 1 FROM posts rp WHERE rp.id = CAST(substr(s.key, " + (SOLVED_PREFIX.length + 1) + ") AS INTEGER) AND " +
    publicChainSql("rp") + ")",
  ).bind(...ids.map(solvedKey)).all<{ key: string }>();
  const solved = results.map((item) => Number(item.key.slice(SOLVED_PREFIX.length))).sort((a, b) => a - b);
  return json({ solved }, 200, NO_STORE);
}

async function markerFor(request: Request, env: Env, postId: number): Promise<{ viewer: { id: number; role: string }; row: PostRow }> {
  const session = await requireUser(request, env);
  const viewer = { id: Number(session.user.id), role: String(session.user.role) };
  await assertNotBanned(env, viewer.id);
  await rateLimit(request, env, "write", "solved:" + viewer.id);
  const row = await forumDb(env).prepare(POST_SQL).bind(postId).first<PostRow>();
  if (!row || !(await canViewPost(env, row, viewer))) throw new HttpError(404, "that post doesn't seem to exist anymore.");
  if (!(await solvedAllowedOn(env, row))) throw new HttpError(400, "answers can't be marked on this post.");
  if (!canMark(row, viewer)) throw new HttpError(403, "only the post's author or an admin can pick the answer.");
  return { viewer, row };
}

async function markAnswer(request: Request, env: Env, url: URL): Promise<Response> {
  const postId = positiveId(url.searchParams.get("post"), "send the post's id.");
  const { viewer, row } = await markerFor(request, env, postId);
  // A hidden root (held, flagged away, taken down) can't gain an answer: its
  // author and staff can still see it, but nobody else should get a "solved"
  // badge or a notification about it. Unmarking stays allowed.
  if (row.visibility !== "public") throw new HttpError(400, "answers can't be marked while this post is hidden.");
  const body = (await readJson(request)) as { replyId?: unknown } | null;
  const replyId = positiveId(body?.replyId, "pick a reply to mark as the answer.");
  const reply = await forumDb(env).prepare(POST_SQL).bind(replyId).first<PostRow>();
  if (!reply || reply.parent_id !== postId || reply.visibility !== "public" || !(await canViewPost(env, reply, viewer))) {
    throw new HttpError(400, "only a visible reply to this post can be the answer.");
  }
  const now = nowSeconds();
  const value = JSON.stringify({ answer: replyId, author: Number(reply.author_id), by: viewer.id, at: now });
  const statements = [forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(solvedKey(postId), value, now)];
  const authorId = Number(reply.author_id);
  if (authorId !== viewer.id && !(await blockPairExists(env, authorId, viewer.id))) {
    statements.push(...fanOutStatements(forumDb(env), [authorId], {
      targetPostId: postId, replyId, now, label: SOLVED_NOTIFICATION_LABEL, kind: "reply",
    }));
  }
  await forumDb(env).batch(statements);
  return json({ ok: true, answerId: replyId });
}

async function unmarkAnswer(request: Request, env: Env, url: URL): Promise<Response> {
  const postId = positiveId(url.searchParams.get("post"), "send the post's id.");
  await markerFor(request, env, postId);
  await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(solvedKey(postId)).run();
  return json({ ok: true, answerId: null });
}

// Restore paths batch this just BEFORE making a post public again, so an
// answer that was hidden comes back unmarked. It only fires while the reply
// is still hidden: releasing a hold on a public answer keeps the mark.
export function clearSolvedForReply(db: ForumDb, replyId: number): ForumStatement {
  return db.prepare(
    "DELETE FROM site_settings WHERE substr(key, 1, ?) = ? AND " +
    "CASE WHEN json_valid(value) THEN CAST(json_extract(value, '$.answer') AS INTEGER) END = ? " +
    "AND EXISTS (SELECT 1 FROM posts WHERE id = ? AND visibility = 'hidden')",
  ).bind(SOLVED_PREFIX.length, SOLVED_PREFIX, replyId, replyId);
}

export async function handleSolvedRoutes(request: Request, env: Env, url: URL, path: string, method: string): Promise<Response | null> {
  if (path !== ROUTE) return null;
  if (method === "GET") {
    await rateLimit(request, env, "read");
    const many = url.searchParams.get("posts");
    return many !== null ? readMany(env, many) : readOne(request, env, url);
  }
  if (method === "PUT") return markAnswer(request, env, url);
  if (method === "DELETE") return unmarkAnswer(request, env, url);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
