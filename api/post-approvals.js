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

// Post approval (module approve-post-count): a member's first few posts and
// replies wait for staff. A waiting post is an ordinary hidden post with a
// 'pending' row in post_approvals, written in the same transaction, so it is
// never public for a moment. Nobody is pinged about it. Staff never wait.
//
//   GET  /api/admin/post-approvals                { pending, rejected }
//   POST /api/admin/post-approvals/:id/approve    also undoes a rejection
//   POST /api/admin/post-approvals/:id/reject     stays hidden, nothing is deleted
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { sha256Hex } from "./core/crypto.js";
import { db, nowSeconds, rows, scalar, wroteRow } from "./core/db.js";
import { NO_HOLDS_SQL, liveHolds, stillHeldAnswer, thesePosts } from "./core/holds.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { isAdminOrOwner } from "./core/roles.js";
import { getNumberSetting } from "./core/settings.js";
import { maskSpoilers } from "./core/spoilers.js";
import { descriptionsIn, descriptionsSql, pictureWordsSql } from "./core/described.js";
import { withWords } from "./picture-words.js";
import { afterTextStored } from "./post-text.js";
import { callAboutPost } from "./webhook-calls.js";

const POST_APPROVAL_MODULE = "approve-post-count";
const APPROVED_LABEL = "approval:post";
const LIST_LIMIT = 100;
const PREVIEW_CHARS = 500;
const ROUTE = "/api/admin/post-approvals";

/** Does this member's next post wait for staff? */
export async function mustWaitForStaff(env, request, user) {
  if (isAdminOrOwner(user.role) || !(await isModuleOn(env, POST_APPROVAL_MODULE, request))) return false;
  const needed = await getNumberSetting(env, "approve_post_count", request);
  if (!(needed >= 1)) return false;
  const published = await scalar(db(env).prepare(
    "SELECT COUNT(*) AS n FROM (SELECT 1 FROM posts WHERE author_id = ? AND visibility = 'public' LIMIT ?)",
  ).bind(user.id, needed), "n");
  return Number(published) < needed;
}

/**
 * Goes in the batch right behind the post's own INSERT. If that one was
 * refused, changes() is 0 and last_insert_rowid() is some older row, so
 * nothing is queued.
 */
export const queueForStaff = (database, authorId, now) => database.prepare(
  "INSERT INTO post_approvals (post_id, status, created_at) SELECT id, 'pending', ? FROM posts " +
    "WHERE changes() = 1 AND id = last_insert_rowid() AND author_id = ? AND visibility = 'hidden'",
).bind(now, authorId);

/** "This row of posts isn't let out by staff": it waits, or they said no. */
export const HELD_BACK_SQL = "EXISTS (SELECT 1 FROM post_approvals pa WHERE pa.post_id = posts.id AND pa.status IN ('pending', 'rejected'))";
/** "This row of posts waits for staff". */
export const WAITING_SQL = "EXISTS (SELECT 1 FROM post_approvals pa WHERE pa.post_id = posts.id AND pa.status = 'pending')";

export const waitingReply = (id) => json({ id, held: true }, 202);

// Names the exact text the desk was shown. Approving sends it back, so words
// that were changed after the admin read them never go out.
const VERSION_CHARS = 32;
const versionOf = async (body) => (await sha256Hex(String(body ?? ""))).slice(0, VERSION_CHARS);

/** The text to approve, or a 409 when it isn't the one that was read. */
async function textToApprove(request, env, postId) {
  const { version } = (await readJson(request).catch(() => null)) ?? {};
  const post = await db(env).prepare(
    "SELECT p.body FROM posts p JOIN post_approvals a ON a.post_id = p.id WHERE p.id = ? AND p.visibility = 'hidden' AND a.status IN ('pending', 'rejected')",
  ).bind(postId).first() ?? fail(404, "not_found");
  if (version !== await versionOf(post.body)) throw new HttpError(409, "this post was edited after you opened the list. read it again, then approve it.");
  return post.body;
}

const toIso = (seconds) => (seconds === null ? null : new Date(Number(seconds) * 1000).toISOString());

async function list(request, env) {
  await requireStaff(request, env, false);
  const withStatus = async (status) => Promise.all((await withWords((there) => rows(db(env).prepare(
    `SELECT a.post_id, p.parent_id, p.body, ${descriptionsSql("p.id")} AS pictures, ${pictureWordsSql("p.id", there)} AS picture_words, u.username, a.created_at, a.decided_at FROM post_approvals a ` +
      `JOIN posts p ON p.id = a.post_id JOIN users u ON u.id = p.author_id WHERE a.status = ? ORDER BY a.created_at, a.post_id LIMIT ${LIST_LIMIT}`,
  ).bind(status)))).map(async (row) => ({
    id: Number(row.post_id),
    version: await versionOf(row.body),
    isReply: row.parent_id !== null,
    username: row.username,
    preview: maskSpoilers(String(row.body ?? "")).slice(0, PREVIEW_CHARS),
    pictureDescriptions: descriptionsIn(row.pictures),
    pictureWords: descriptionsIn(row.picture_words),
    createdAt: toIso(row.created_at),
    decidedAt: toIso(row.decided_at),
  })));
  const [pending, rejected] = await Promise.all(["pending", "rejected"].map(withStatus));
  return json({ pending, rejected });
}

// One ping per approved post. It opens the post the reply hangs under.
const tellAuthor = (database, postId, now) => database.prepare(
  "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) " +
    "SELECT p.author_id, COALESCE(parent.parent_id, parent.id, p.id), p.id, ?, ? FROM posts p LEFT JOIN posts parent ON parent.id = p.parent_id " +
    "JOIN post_approvals a ON a.post_id = p.id AND a.status = 'approved' WHERE p.id = ? AND p.visibility = 'public' " +
    "AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = p.author_id AND n.reply_id = p.id AND n.label = ?)",
).bind(now, APPROVED_LABEL, postId, APPROVED_LABEL);

const DECISIONS = Object.freeze({
  approve: { status: "approved", from: "status IN ('pending', 'rejected')", onlyIf: ` AND ${NO_HOLDS_SQL}` },
  reject: { status: "rejected", from: "status = 'pending'", onlyIf: "" },
});

async function decide(request, env, ctx, postId, { status, from, onlyIf }) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", `post-approvals:${user.id}`);
  const database = db(env);
  const now = nowSeconds();
  if (status === "approved") {
    // A case or another admin wants it hidden too, so they go first.
    const held = await liveHolds(database, thesePosts([postId]));
    if (held.length) return json(stillHeldAnswer([{ postId, holds: held }], user), 409);
  }
  const text = status === "approved" ? await textToApprove(request, env, postId) : null;
  const statements = [database.prepare(
    `UPDATE post_approvals SET status = ?1, decided_by = ?2, decided_at = ?3 WHERE post_id = ?4 AND ${from} ` +
      `AND EXISTS (SELECT 1 FROM posts WHERE posts.id = post_approvals.post_id AND posts.visibility = 'hidden' AND (?5 IS NULL OR posts.body = ?5)${onlyIf})`,
  ).bind(status, user.id, now, postId, text)];
  if (status === "approved") {
    statements.push(
      // Only the approval from the line above counts, or a post hidden later
      // for another reason could come back.
      database.prepare(
        `UPDATE posts SET visibility = 'public' WHERE id = ? AND visibility = 'hidden' AND staged_at IS NULL AND ${NO_HOLDS_SQL} ` +
          "AND EXISTS (SELECT 1 FROM post_approvals WHERE post_id = ? AND status = 'approved' AND decided_at = ?) AND body = ?",
      ).bind(postId, postId, now, text),
      tellAuthor(database, postId, now),
    );
  }
  const [decided, shown] = await database.batch(statements);
  if (!wroteRow(decided)) {
    // The body may have changed between textToApprove reading it and this
    // write; if the post is still hidden, tell the desk to refresh (409) so it
    // re-reads, rather than 404, which leaves it showing a stale preview.
    if (text !== null && await database.prepare(
      "SELECT 1 FROM posts WHERE id = ? AND visibility = 'hidden' AND body != ?",
    ).bind(postId, text).first()) {
      throw new HttpError(409, "this post was edited after you opened the list. read it again, then approve it.");
    }
    fail(404, "not_found");
  }
  if (shown && wroteRow(shown)) {
    const { body } = await database.prepare("SELECT body FROM posts WHERE id = ?").bind(postId).first() ?? {};
    if (body !== undefined) afterTextStored(env, request, ctx, { postId, body });
    callAboutPost(env, request, ctx, postId);
  }
  return json({ ok: true, id: postId, status });
}

export function handlePostApprovalRoutes(request, env, url, path, method, ctx) {
  if (path === ROUTE) return method === "GET" ? list(request, env) : fail(405, "method_not_supported");
  if (!path.startsWith(`${ROUTE}/`)) return null;
  const [, id, decision] = /^\/([1-9]\d{0,14})\/(approve|reject)$/.exec(path.slice(ROUTE.length)) ?? fail(404, "not_found");
  return method === "POST" ? decide(request, env, ctx, Number(id), DECISIONS[decision]) : fail(405, "method_not_supported");
}
