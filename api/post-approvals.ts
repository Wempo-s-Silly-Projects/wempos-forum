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

// Post approval (Discourse-parity F1, module approve-post-count; Discourse's
// approve_post_count rebuilt for this forum, no Discourse code). While the
// module is on, a member with fewer than approve_post_count public posts has
// each new post or reply written as 'hidden' with a 'pending' row in
// post_approvals, in the SAME D1 batch as the post (no window where it is
// public, no orphan when the insert is refused). Held posts skip every
// fan-out (mentions, followers, subscriptions, AI hooks) so nobody is pinged
// about something they can't open. Staff approve (the post goes public and
// the author gets a bell row) or reject (it stays hidden; nothing deleted).
// Staff are never held. Agent accounts (api/mcp.ts) aren't either: they are
// registered by the owner, like Discourse's bots.
//
// Visibility: a held post is just a hidden post, so canViewPost and every
// list predicate already keep it from everyone but staff.
import { wroteRow } from "./core/write-result.ts";
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { isAdminOrOwner } from "./core/roles.ts";
import { getSetting } from "./core/site-settings.ts";
import { maskSpoilers } from "./core/spoilers.ts";
import { liveHoldsForPost } from "./cases.ts";
import { STILL_HELD_MESSAGE, noLiveHoldSql } from "./publish-gate.ts";

export const POST_APPROVAL_MODULE = "approve-post-count";
export const POST_APPROVAL_ROUTE = "/api/admin/post-approvals";
export const POST_APPROVED_LABEL = "approval:post";
export const POST_APPROVAL_LIST_LIMIT = 100;
const PREVIEW_CHARS = 500;
const DECISIONS = Object.freeze({ approve: "approved", reject: "rejected" } as const);
export type PostDecision = keyof typeof DECISIONS;

export interface HoldUser { readonly id: unknown; readonly role: unknown }

// True when this author's next post must wait for staff. One bounded read
// (LIMIT approve_post_count), and only while the module is on.
export async function shouldHoldPost(env: Env, request: Request | null, user: HoldUser): Promise<boolean> {
  if (isAdminOrOwner(user.role)) return false;
  if (!(await isModuleOn(env, POST_APPROVAL_MODULE, request))) return false;
  const needed = Number(await getSetting(env, "approve_post_count", request));
  if (!Number.isFinite(needed) || needed < 1) return false;
  const row = await forumDb(env).prepare(
    "SELECT COUNT(*) AS n FROM (SELECT 1 FROM posts WHERE author_id = ? AND visibility = 'public' LIMIT ?)",
  ).bind(Number(user.id), needed).first<{ n: number }>();
  return Number(row?.n ?? 0) < needed;
}

// Runs right after the post INSERT in the same batch. changes() = 1 and the
// author + hidden checks make sure a refused insert can never queue some
// other row that last_insert_rowid() still points at.
export const QUEUE_HELD_POST_SQL =
  "INSERT INTO post_approvals (post_id, status, created_at) SELECT id, 'pending', ? FROM posts " +
  "WHERE id = last_insert_rowid() AND author_id = ? AND visibility = 'hidden' AND changes() = 1";

export const queueHeldPostStatement = (db: ForumDb, authorId: unknown, now: number): ForumStatement =>
  db.prepare(QUEUE_HELD_POST_SQL).bind(now, Number(authorId));

// The staged (attachment) publish keeps a post with a pending row hidden.
export const PUBLISH_VISIBILITY_SQL =
  "CASE WHEN EXISTS (SELECT 1 FROM post_approvals pa WHERE pa.post_id = posts.id AND pa.status = 'pending') " +
  "THEN 'hidden' ELSE 'public' END";

export const heldPostResponse = (id: number): Response => json({ id, held: true }, 202);

export async function isPendingApproval(db: ForumDb, postId: unknown): Promise<boolean> {
  const row = await db.prepare(
    "SELECT 1 AS held FROM post_approvals WHERE post_id = ? AND status = 'pending' LIMIT 1",
  ).bind(Number(postId)).first();
  return Boolean(row);
}

interface PostApprovalRow {
  post_id: number;
  parent_id: number | null;
  body: string;
  username: string;
  created_at: number;
  decided_at: number | null;
}

export interface PostApprovalEntry {
  id: number;
  isReply: boolean;
  username: string;
  preview: string;
  createdAt: string;
  decidedAt: string | null;
}

const LIST_SQL =
  "SELECT a.post_id, p.parent_id, p.body, u.username, a.created_at, a.decided_at FROM post_approvals a " +
  "JOIN posts p ON p.id = a.post_id JOIN users u ON u.id = p.author_id " +
  "WHERE a.status = ? ORDER BY a.created_at, a.post_id LIMIT ?";

const isoOf = (seconds: number): string => new Date(Number(seconds) * 1000).toISOString();

const shape = (row: PostApprovalRow): PostApprovalEntry => ({
  id: Number(row.post_id),
  isReply: row.parent_id !== null && row.parent_id !== undefined,
  username: row.username,
  // Spoilers stay masked in the queue too (the full post is one click away).
  preview: maskSpoilers(String(row.body ?? "")).slice(0, PREVIEW_CHARS),
  createdAt: isoOf(row.created_at),
  decidedAt: row.decided_at === null || row.decided_at === undefined ? null : isoOf(row.decided_at),
});

export const parsePostDecision = (value: string): PostDecision | null =>
  Object.hasOwn(DECISIONS, value) ? (value as PostDecision) : null;

async function listPostApprovals(request: Request, env: Env): Promise<Response> {
  await requireStaff(request, env, false);
  const [pending, rejected] = await Promise.all(["pending", "rejected"].map((status) =>
    forumDb(env).prepare(LIST_SQL).bind(status, POST_APPROVAL_LIST_LIMIT).all<PostApprovalRow>()));
  return json({
    pending: (pending?.results ?? []).map(shape),
    rejected: (rejected?.results ?? []).map(shape),
  });
}

// The bell row links to the conversation root (a reply's parent, or its
// grandparent for a reply-to-reply) and names the reply, once per post.
const APPROVED_NOTIFICATION_SQL =
  "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) " +
  "SELECT p.author_id, CASE WHEN p.parent_id IS NULL THEN p.id ELSE " +
  "COALESCE((SELECT pp.parent_id FROM posts pp WHERE pp.id = p.parent_id), p.parent_id) END, p.id, ?, ? " +
  "FROM posts p WHERE p.id = ? AND p.visibility = 'public' AND EXISTS " +
  "(SELECT 1 FROM post_approvals a WHERE a.post_id = p.id AND a.status = 'approved') " +
  "AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = p.author_id AND n.reply_id = p.id AND n.label = ?)";

// approve: from pending or rejected (staff can change their mind);
// reject: only from pending. Only posts still hidden by the hold move.
// Approve goes through the publish gate: while any live mod hold sits on the
// post (a case removal, a Take It Down removal, a staff hide) nothing moves,
// not even the queue row; the hold is released elsewhere first.
async function decide(request: Request, env: Env, postId: number, decision: PostDecision): Promise<Response> {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "post-approvals:" + session.user.id);
  const db = forumDb(env);
  const now = nowSeconds();
  const status = DECISIONS[decision];
  const approving = decision === "approve";
  if (approving) {
    const holds = await liveHoldsForPost(db, postId);
    if (holds.length) return json({ error: STILL_HELD_MESSAGE, stillHeld: [{ postId, holds }] }, 409);
  }
  const from = approving ? "status IN ('pending', 'rejected')" : "status = 'pending'";
  const unheld = approving ? " AND " + noLiveHoldSql("posts.id") : "";
  const statements = [
    db.prepare(
      "UPDATE post_approvals SET status = ?, decided_by = ?, decided_at = ? WHERE post_id = ? AND " + from +
      " AND EXISTS (SELECT 1 FROM posts WHERE id = ? AND visibility = 'hidden'" + unheld + ")",
    ).bind(status, session.user.id, now, postId, postId),
  ];
  if (approving) {
    statements.push(
      db.prepare(
        "UPDATE posts SET visibility = 'public' WHERE id = ? AND visibility = 'hidden' AND staged_at IS NULL " +
        "AND EXISTS (SELECT 1 FROM post_approvals WHERE post_id = ? AND status = 'approved' AND decided_at = ?) AND " +
        noLiveHoldSql("posts.id"),
      ).bind(postId, postId, now),
      db.prepare(APPROVED_NOTIFICATION_SQL).bind(now, POST_APPROVED_LABEL, postId, POST_APPROVED_LABEL),
    );
  }
  const [changed] = await db.batch(statements);
  if (!wroteRow(changed)) throw new HttpError(404, ERROR_CODES.not_found);
  return json({ ok: true, id: postId, status });
}

export async function handlePostApprovalRoutes(
  request: Request, env: Env, _url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === POST_APPROVAL_ROUTE) {
    if (method === "GET") return listPostApprovals(request, env);
    throw new HttpError(405, ERROR_CODES.method_not_supported);
  }
  if (!path.startsWith(POST_APPROVAL_ROUTE + "/")) return null;
  const match = path.match(/^\/api\/admin\/post-approvals\/([1-9]\d{0,14})\/([a-z]+)$/);
  const decision = match ? parsePostDecision(match[2] ?? "") : null;
  if (!match || !decision) throw new HttpError(404, ERROR_CODES.not_found);
  if (method !== "POST") throw new HttpError(405, ERROR_CODES.method_not_supported);
  return decide(request, env, Number(match[1]), decision);
}
