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

// v4.0 plan 2, Task 4: the reply routes — the replies page read and reply
// creation. Moved verbatim from api/posts.ts.
//
// Seams (both one-directional): decorations come from posts-feed.mjs
// (listReplies, attachSubReplyCounts — the Task-3 ruling keeps listReplies in
// the read module); shared creation plumbing comes from posts-write.mjs
// (idempotency family, staged persistence, attachment staging —
// the Task-5 ruling places it there since both create routes consume it).
import { forumDb } from "./core/forum-db.ts";
import { isModuleOn } from "./core/modules.ts";
import { THREAD_REPLY_INSERT_SQL, THREAD_REPLY_INSERT_STAGED_SQL } from "../constants.ts";
import { heldPostResponse, queueHeldPostStatement, shouldHoldPost } from "./post-approvals.ts";
import { applyWatchedWords, flagWatchedPost } from "./watched-words.ts";
import { insertAttachments, MAX_ATTACHMENT_FILES, readComposedBody } from "./attachments.ts";
import { applyWordFilter } from "./filter.ts";
import { filterWords } from "./filterstore.ts";
import { GENERAL_BOARD_DEFAULT } from "./boards.ts";
import { notificationBatchStatements } from "./notifications.ts";
import { mentionFanOutStatements } from "./mentions.ts";
import { schedulePostPush } from "./push.ts";
import { runFanOutChunks, subscriptionReplyFanOut } from "./subscriptions.ts";
import { BOARD_WATCH_MODULE } from "./board-watch.ts";
import { attachSubReplyCounts, listReplies } from "./posts-feed.ts";
import {
  MAX_COMPOSER_BODY_CHARS,
  bumpThreadForReply,
  existingIdempotentPost,
  getPostIdempotencyKey,
  persistStagedPostAttachments,
  postCreationFingerprint,
  replayIdempotentPost,
  throwIfArchivedIdempotencyKey,
} from "./posts-write.ts";
import { assertCanPublish, readSession, requireUser } from "./core/auth.ts";
import { assertKidText, assertNotKidAccount } from "./core/kid-limits.ts";
import { assertNewUserLimits } from "./newuser-limits.ts";
import { bodyCapFor, isAdminOrOwner, jsonBytesFor } from "./core/roles.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, isMultipartRequest, json, rateLimit, requiredText } from "./core/http.ts";
import { normalizeBodyText } from "./core/text.ts";
import { postById } from "./core/shapers.ts";
import { canViewPost } from "./core/visibility.ts";
import { syncSearchPosts } from "./search-index.ts";
import { scheduleWemposClaude } from "./wemposclaude.ts";
import { scheduleWemposClaudeAutoModReview } from "./automod.ts";
import { scheduleClefSort } from "./ai/clef-sorter.ts";
import { scheduleScreenPost } from "./screened-urls.ts";
import { attachPostNotices, scheduleAutoNotice } from "./post-notices.ts";
import { assertSlowModeAllows, withSlowModeGuard } from "./admin-tools.ts";
import { assertThreadUnlocked } from "./thread-locks.ts";
import { wroteRow } from "./core/write-result.ts";

export async function handleRepliesReadRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const repliesReadMatch = path.match(/^\/api\/posts\/([0-9]+)\/replies$/);
  if (repliesReadMatch && method === "GET") {
    const postId = Number(repliesReadMatch[1]);
    if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, "couldn't find that post.");
    const session = await readSession(request, env);
    const viewer = session && session.user ? session.user : null;
    const parent = await postById(env, postId, viewer ? viewer.id : null);
    if (!parent || !(await canViewPost(env, parent, viewer))) {
      throw new HttpError(404, "couldn't find that post.");
    }
    const beforeRaw = url.searchParams.get("before");
    let before: number | null = null;
    if (beforeRaw !== null) {
      if (!/^[1-9][0-9]{0,14}$/.test(beforeRaw)) throw new HttpError(400, "that reply cursor is invalid.");
      before = Number(beforeRaw);
    }
    // Each returned child is one level below the target: target is a root when
    // its parent_id is null (children are level-1), else a level-1 reply
    // (children are level-2).
    const targetDepth = parent.parent_id ? 1 : 0;
    // Nuke rule (v3.0.1): replies never carry hidden/banned content inline —
    // showAll is gone; the desk's hidden-posts page is the only mod door.
    const page = await listReplies(env, postId,
      viewer, false, before, targetDepth + 1);
    // Level-1 rows can be replied to, so they need expand-counts; level-2 rows
    // never do (replying to them is server-forbidden), so no batch runs.
    const replies = targetDepth === 0
      ? await attachSubReplyCounts(env, page.replies, {
        showAll: false,
        viewerId: viewer ? viewer.id : null,
        viewer,
      })
      : page.replies;
    await attachPostNotices(env, viewer, replies);
    return json({ replies, nextBefore: page.nextBefore });
  }
  return null;
}

export async function handleReplyCreateRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  const replyMatch = path.match(/^\/api\/posts\/([0-9]+)\/replies$/);
  if (replyMatch && method === "POST") {
    const session = await requireUser(request, env);
    await assertCanPublish(env, session.user.id);
    const idempotencyKey = getPostIdempotencyKey(request);
    const priorIdempotent = await existingIdempotentPost(db, session.user.id, idempotencyKey);
    if (priorIdempotent?.archived) {
      throw new HttpError(410, "this already went through, but that post has been deleted since.");
    }
    const targetId = Number(replyMatch[1]);
    if (!Number.isSafeInteger(targetId) || targetId < 1) throw new HttpError(404, "couldn't find that post.");
    const isMultipart = isMultipartRequest(request);
    const { fields, files, gifIds, gifEntries } = await readComposedBody(request, env, {
      replayPostId: priorIdempotent ? Number(priorIdempotent.id) : null,
      autoApprove: isAdminOrOwner(session.user.role),
      jsonBytes: jsonBytesFor(session.user.role),
    });
    if (files.length + gifIds.length > MAX_ATTACHMENT_FILES) {
      throw new HttpError(400, "attach up to " + MAX_ATTACHMENT_FILES + " images and GIFs.");
    }
    // Kid accounts: no photo uploads, and the personal-info backstop on the text.
    if (files.length > 0) await assertNotKidAccount(env, session.user.id);
    await assertKidText(env, session.user.id, fields.body, fields.title);
    // Watched words (F6) run on the raw text, before the word filter masks it.
    const watched = await applyWatchedWords(env, request, session.user,
      requiredText(normalizeBodyText(fields.body), "reply", bodyCapFor(session.user.role, MAX_COMPOSER_BODY_CHARS)),
      { canHold: true, maxChars: bodyCapFor(session.user.role, MAX_COMPOSER_BODY_CHARS) });
    const message = applyWordFilter(watched.body, filterWords(env));
    const idempotencyFingerprint = idempotencyKey
      ? await postCreationFingerprint({ kind: "reply", targetId, message, files, gifEntries })
      : null;
    const replay = await replayIdempotentPost(db, session.user.id, idempotencyKey, idempotencyFingerprint);
    if (replay) return replay;
    // Idempotent replays are checked before quota-consuming limits. Body parsing
    // is bounded; only a genuinely new submission consumes write/upload quota.
    await rateLimit(request, env, "write");
    await rateLimit(request, env, "post-write", String(session.user.id));
    if (isMultipart || files.length > 0 || gifIds.length > 0) {
      await rateLimit(request, env, "image-upload", String(session.user.id));
    }

    const target = await postById(env, targetId, session.user.id);
    if (!target || target.visibility !== "public") {
      throw new HttpError(400, "replies go on a public post, not on another reply.");
    }
    // The bump lands on the conversation root: the target itself, or the
    // target's parent (a public root) when replying to a level-1 reply.
    let bumpTargetId = Number(target.id);
    // Boards (v2.4.1): replies carry their thread ROOT's board, resolved from
    // the same rows the bump logic already fetched (the target when it is a
    // root, else its parent). The || normalization keeps rows from pre-board
    // projections at 'general'.
    let threadBoard = target.board || GENERAL_BOARD_DEFAULT;
    if (target.parent_id !== null && target.parent_id !== undefined) {
      const parent = await postById(env, Number(target.parent_id), session.user.id);
      if (!parent || parent.visibility !== "public") {
        throw new HttpError(400, "replies go on a public post, not on another reply.");
      }
      if (parent.parent_id !== null && parent.parent_id !== undefined) {
        throw new HttpError(400, "replies only go one level deep.");
      }
      bumpTargetId = Number(parent.id);
      threadBoard = parent.board || GENERAL_BOARD_DEFAULT;
    }
    // Banning auto-hides posts (v2.4.1): a reply into a banned author's thread
    // would create content nobody can see while the ban holds (hidden-post
    // parity — hidden roots already refuse replies via the visibility check
    // above). The viewer's exemptions mirror canViewPost: their own threads
    // and admins still pass. The depth refusal above stays authoritative; this
    // check runs after it so its own message is not shadowed.
    if (!(await canViewPost(env, target, session.user))) {
      throw new HttpError(400, "replies are closed while this post's author is banned.");
    }
    // Thread lock (v5.51): one primary-key lookup on the conversation root;
    // staff are exempt. Refuses with 423 before anything is written.
    await assertThreadUnlocked(db, session.user, bumpTargetId);
    // New-member limits (F4): links, images, mentions, replies on this root.
    await assertNewUserLimits(env, request, session.user, { body: message, attachments: files.length + gifIds.length, rootId: bumpTargetId });
    // Slow mode (v5.43): one indexed lookup on the conversation root; staff
    // are exempt. Refuses with 429 before anything is written.
    await assertSlowModeAllows(db, session.user, bumpTargetId);
    const now = nowSeconds();
    const recipientId = target.author_id === null || target.author_id === undefined
      ? null
      : Number(target.author_id);
    const hasAttachments = files.length > 0 || gifEntries.length > 0;
    // Post approval (F1): a held reply is written hidden (the staged SQL
    // takes visibility as a bind; staged_at stays NULL without attachments)
    // with its pending row in the same batch.
    const held = watched.hold || await shouldHoldPost(env, request, session.user);
    const baseSql = hasAttachments || held ? THREAD_REPLY_INSERT_STAGED_SQL : THREAD_REPLY_INSERT_SQL;
    const baseValues = hasAttachments || held
      ? [session.user.id, targetId, message, "hidden", now, now, threadBoard, idempotencyKey, idempotencyFingerprint, hasAttachments ? now : null, targetId, session.user.id, now, idempotencyKey, session.user.id, idempotencyKey]
      : [session.user.id, targetId, message, now, now, threadBoard, idempotencyKey, idempotencyFingerprint, null, targetId, session.user.id, now, idempotencyKey, session.user.id, idempotencyKey];
    const [insertSql, insertValues] = withSlowModeGuard(baseSql, baseValues, session.user, bumpTargetId, now);
    let results;
    try {
      const insert = db.prepare(insertSql).bind(...insertValues);
      results = await db.batch(held ? [insert, queueHeldPostStatement(db, session.user.id, now)] : [insert]);
    } catch (error) {
      await throwIfArchivedIdempotencyKey(db, session.user.id, idempotencyKey);
      const replay = await replayIdempotentPost(db, session.user.id, idempotencyKey, idempotencyFingerprint);
      if (replay) return replay;
      throw error;
    }
    if (!wroteRow(results[0])) {
      // The atomic archive guard can reject a retry whose original post was
      // deleted after the earlier lookup. Re-read the archive to return 410.
      await throwIfArchivedIdempotencyKey(db, session.user.id, idempotencyKey);
      const archivedReplay = await replayIdempotentPost(db, session.user.id, idempotencyKey, idempotencyFingerprint);
      if (archivedReplay) return archivedReplay;
      // A parallel reply landed inside the cooldown: the same 429 slow_mode.
      await assertSlowModeAllows(db, session.user, bumpTargetId);
      throw new HttpError(409, "this post isn't public anymore, or your account can't post right now.");
    }
    const replyId = Number(results[0]?.meta.last_row_id);
    await flagWatchedPost(env, replyId, session.user.id, watched.flagged);
    // L3 (v5.59): the bump runs only once the INSERT has landed, bound to the
    // new reply row, so a refused reply never moves the thread. Staged
    // (attachment) replies bump when they publish instead. Best-effort (L8).
    if (!hasAttachments && !held) await bumpThreadForReply(db, now, bumpTargetId, replyId);
    // Attachment-bearing replies stay hidden until the entire attachment batch
    // succeeds. The row id is always the new reply, not its bump target.
    if (hasAttachments) {
      await persistStagedPostAttachments(db, replyId, session.user.id, files, gifEntries, {
        bumpTargetId,
      });
    } else {
      await insertAttachments(db, replyId, session.user.id, files, gifEntries);
    }
    // A held reply waits for staff: no pings, no search sync, no AI hooks.
    if (held) return heldPostResponse(replyId);
    try {
      // Best-effort fan-out in a second batch: the reply id only exists after
      // the insert above, and a failed notification must never fail the reply.
      // Thread subscriptions (C1) ride the same batch: every subscriber of the
      // ROOT is notified except the reply author and the reply's ordinary
      // target (both excluded in subscriptionReplyFanOut; the INSERT's own
      // NOT EXISTS guard dedupes both halves regardless).
      const statements = notificationBatchStatements(
        db, recipientId, session.user.id, targetId, replyId, now,
      );
      // Mentions (C2): @username tokens in the FILTERED body notify their
      // members unless that member is the ordinary target already notified
      // above (deduped; the INSERT's NOT EXISTS guard is the second net).
      statements.push(...await mentionFanOutStatements(db, message, {
        actorId: session.user.id,
        actorUsername: session.user.username,
        targetPostId: targetId,
        replyId,
        now,
        excludeIds: [recipientId],
      }));
      statements.push(...await subscriptionReplyFanOut(db, {
        boardWatch: await isModuleOn(env, BOARD_WATCH_MODULE, request).catch(() => false),
        rootPostId: bumpTargetId,
        replyAuthorId: session.user.id,
        replyTargetId: recipientId,
        targetPostId: targetId,
        replyId,
        now,
      }));
      // Chunked best-effort (fix round 1): ≤50-statement batches, one chunk
      // failing never killing the later chunks' notifications.
      await runFanOutChunks(db, statements);
    } catch {
      // Ignore: notifications are a convenience, not a reply precondition.
    }
    // Phone notifications: detached, re-checks visibility per recipient.
    void schedulePostPush(env, request, { postId: replyId, actorId: Number(session.user.id), actorUsername: session.user.username });
    // Search module: detached, best-effort; never fails the reply.
    void syncSearchPosts(env, request, [replyId]);
    // wemposclaude module: a tag answers detached, after the write.
    void scheduleWemposClaude(env, request, { kind: "post", id: replyId, body: message });
    void scheduleWemposClaudeAutoModReview(env, request, { kind: "post", id: replyId });
    void scheduleClefSort(env, request, { kind: "post", id: replyId });
    void scheduleScreenPost(env, request, { postId: replyId, body: message });
    await scheduleAutoNotice(env, request, { postId: replyId, authorId: session.user.id });
    return json({ id: replyId }, 201);
  }
  return null;
}
