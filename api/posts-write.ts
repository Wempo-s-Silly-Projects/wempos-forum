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

// v4.0 plan 2, Task 5: the write side of the posts surface — post/reply
// creation plumbing (idempotency family, staged attachments), the edit,
// history, delete, and reaction routes. Moved verbatim from api/posts.ts.
// replies.mjs (Task 4) imports the shared create-side plumbing through here;
// the plan's "resolve at implementation" ruling places it here because both
// create routes (post + reply) consume it. Vision scheduling went away with
// the auto-mod removal (v4.2); the staged-attachment plumbing stayed.
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { isModuleOn } from "./core/modules.ts";
import { REACTION_VALUES, REPLY_BUMP_SQL } from "../constants.ts";
import {
  insertAttachments,
  MAX_ATTACHMENT_FILES,
  readComposedBody,
} from "./attachments.ts";
import type { ComposedFile, GifEntry } from "./attachments.ts";
import { applyWordFilter } from "./filter.ts";
import { filterWords } from "./filterstore.ts";
import { applyWatchedWords, flagWatchedPost } from "./watched-words.ts";
import { boardField, isStaffOnlyBoard } from "./boards.ts";
import { mentionFanOutStatements } from "./mentions.ts";
import { followerFanOutStatements } from "./follows.ts";
import { BOARD_WATCH_MODULE, boardWatchNewPostStatements } from "./board-watch.ts";
import { deletedPostMarkerStatement } from "./core/archive.ts";
import { assertCanPublish, assertNotBanned, readSession, requireUser } from "./core/auth.ts";
import { assertKidText, assertNotKidAccount } from "./core/kid-limits.ts";
import { bodyCapFor, isAdminOrOwner, jsonBytesFor } from "./core/roles.ts";
import {
  PUBLISH_VISIBILITY_SQL, heldPostResponse, isPendingApproval, queueHeldPostStatement, shouldHoldPost,
} from "./post-approvals.ts";
import { noLiveHoldSql, reparentGuardStatements } from "./publish-gate.ts";
import { nowSeconds, sha256Hex } from "./core/crypto.ts";
import { HttpError, isMultipartRequest, json, rateLimit, readJson, requireMutationApplied, requiredText } from "./core/http.ts";
import { normalizeBodyText } from "./core/text.ts";
import { postById } from "./core/shapers.ts";
import { assertEditWindow, tryQuietEdit } from "./core/edit-rules.ts";
import { canEditWiki, WIKI_EDIT_GUARD_SQL } from "./wiki-posts.ts";
import { canViewPost } from "./core/visibility.ts";
import { syncSearchPosts } from "./search-index.ts";
import { schedulePostPush } from "./push.ts";
import { scheduleWemposClaude } from "./wemposclaude.ts";
import { scheduleAutoModReviewAfterEdit, scheduleWemposClaudeAutoModReview } from "./automod.ts";
import { scheduleClefSort } from "./ai/clef-sorter.ts";
import { queueLookoutRead } from "./lookout/lookout.ts";
import { scheduleScreenPost } from "./screened-urls.ts";
import { assertNewUserLimits } from "./newuser-limits.ts";
import { scheduleAutoNotice } from "./post-notices.ts";
import { wroteRow } from "./core/write-result.ts";

// Vision first-pass (v3.1): every freshly PENDING direct upload is background-
// Composer body cap (owner-set): root post AND reply bodies accept at most
// 4,750 characters for members (bumped from 1,000 on main, 2026-11-05).
// Admins and the owner use STAFF_BODY_MAX_CHARS instead (bodyCapFor). Kept module-local
// because constants.ts holds platform-only constants; the frontend mirrors the
// number in public/js/composer-limits.js (COMPOSER_MAX_CHARS feeds both the
// textarea maxLength and the live counter — already at 4,750 there).
export const MAX_COMPOSER_BODY_CHARS = 4750;

export function getPostIdempotencyKey(request: Request) {
  const key = request.headers.get("Idempotency-Key");
  if (key === null || key === "") return null;
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) {
    throw new HttpError(400, "invalid Idempotency-Key header.");
  }
  return key;
}

export const STAGED_IDEMPOTENCY_TTL_SECONDS = 30 * 60;

type IdempotentPost = Record<string, unknown> & { archived: boolean };
type MediaRef = { readonly hash?: unknown; readonly mime?: unknown };
export interface PostDeletionOptions {
  archiveReason?: string;
  deletedAt?: number;
  deletedByUserId?: number | string | null;
}

export async function existingIdempotentPost(db: ForumDb, authorId: unknown, key: unknown): Promise<IdempotentPost | null> {
  if (!key) return null;
  const live = await db.prepare(
    "SELECT id, visibility, created_at, staged_at, idempotency_key, idempotency_fingerprint, " +
    "parent_id, body, board FROM posts WHERE author_id = ? AND idempotency_key = ? LIMIT 1",
  ).bind(authorId, key).first<Record<string, unknown>>();
  if (live) return { ...live, archived: false };
  const archived = await db.prepare(
    "SELECT original_post_id AS id, 'archived' AS visibility, deleted_at AS created_at, " +
    "idempotency_key, idempotency_fingerprint FROM post_archive " +
    "WHERE author_id = ? AND idempotency_key = ? ORDER BY id DESC LIMIT 1",
  ).bind(authorId, key).first<Record<string, unknown>>();
  return archived ? { ...archived, archived: true } : null;
}

export async function throwIfArchivedIdempotencyKey(db: ForumDb, authorId: unknown, key: unknown): Promise<void> {
  if (!key) return;
  const archived = await db.prepare(
    "SELECT 1 FROM post_archive WHERE author_id = ? AND idempotency_key = ? LIMIT 1",
  ).bind(authorId, key).first();
  if (archived) {
    throw new HttpError(410, "this already went through, but that post has been deleted since.");
  }
}

export async function storedPostFingerprint(db: ForumDb, existing: IdempotentPost, fingerprint: unknown): Promise<unknown> {
  if (existing.idempotency_fingerprint || !fingerprint || existing.archived) {
    return existing.idempotency_fingerprint || null;
  }
  // Legacy rows predate persisted fingerprints. The current body is mutable:
  // the earliest post_edits snapshot is the original body (the edit route
  // snapshots the replaced version atomically with its first update).
  const originalEdit = await db.prepare(
    "SELECT body FROM post_edits WHERE post_id = ? ORDER BY id ASC LIMIT 1",
  ).bind(Number(existing.id)).first();
  if (originalEdit) {
    // The earliest edit snapshot establishes the original text, but legacy
    // rows have no creation-time media snapshot. Moderation may have removed
    // one or more attachments since creation, so combining that body with the
    // current attachment rows could falsely accept a changed payload. Fail
    // closed rather than claim a reliable full fingerprint we cannot prove.
    throw new HttpError(409, "this older creation request cannot be safely verified after edits. submit again with a new Idempotency-Key.");
  }
  const storedAttachments = await db.prepare(
    "SELECT hash, mime FROM attachments WHERE post_id = ? ORDER BY hash, mime",
  ).bind(Number(existing.id)).all<MediaRef>();
  return postCreationFingerprint({
    kind: existing.parent_id === null || existing.parent_id === undefined ? "post" : "reply",
    targetId: existing.parent_id === null || existing.parent_id === undefined ? null : Number(existing.parent_id),
    message: String(existing.body ?? ""),
    board: existing.board ?? null,
    attachments: storedAttachments.results || [],
  });
}

export function assertIdempotencyFingerprint(existingFingerprint: unknown, fingerprint: unknown): void {
  if (existingFingerprint && fingerprint && existingFingerprint !== fingerprint) {
    throw new HttpError(409, "Idempotency-Key was already used for a different submission. submit again to create the changed content.");
  }
}

export async function replayIdempotentPost(db: ForumDb, authorId: unknown, key: unknown, fingerprint: unknown): Promise<Response | null> {
  if (!key) return null;
  let existing = await existingIdempotentPost(db, authorId, key);
  if (!existing) return null;
  let storedFingerprint = await storedPostFingerprint(db, existing, fingerprint);
  assertIdempotencyFingerprint(storedFingerprint, fingerprint);
  if (existing.archived) {
    throw new HttpError(410, "this already went through, but that post has been deleted since.");
  }

  // Only explicit staged submissions are eligible for expiry. mod-hidden
  // posts have staged_at=NULL and must never be deleted by retry cleanup.
  if (existing.visibility === "hidden" && existing.staged_at !== null &&
      existing.staged_at !== undefined &&
      Number(existing.staged_at) <= nowSeconds() - STAGED_IDEMPOTENCY_TTL_SECONDS) {
    await db.prepare(
      "DELETE FROM posts WHERE id = ? AND author_id = ? AND idempotency_key = ? " +
      "AND visibility = 'hidden' AND staged_at IS NOT NULL AND staged_at <= ?",
    ).bind(Number(existing.id), authorId, key, nowSeconds() - STAGED_IDEMPOTENCY_TTL_SECONDS).run();
    existing = await existingIdempotentPost(db, authorId, key);
    if (!existing) return null;
    storedFingerprint = await storedPostFingerprint(db, existing, fingerprint);
    assertIdempotencyFingerprint(storedFingerprint, fingerprint);
    if (existing.archived) {
      throw new HttpError(410, "this already went through, but that post has been deleted since.");
    }
  }

  // Post approval (F1): a retry of a post that is waiting for staff gets the
  // same 202 the first try got, not a "still processing" 409.
  if (existing.visibility === "hidden" && (existing.staged_at === null || existing.staged_at === undefined) &&
      await isPendingApproval(db, existing.id)) {
    return heldPostResponse(Number(existing.id));
  }
  if (existing.visibility !== "public") {
    throw new HttpError(409, "your post is still being processed. try again in a sec.");
  }
  return json({ id: Number(existing.id) }, 200);
}
export async function postCreationFingerprint({
  kind, targetId = null, message, board = null, files = [], gifEntries = [], attachments = null,
}: {
  kind: string; targetId?: unknown; message: string; board?: unknown;
  files?: readonly MediaRef[]; gifEntries?: readonly MediaRef[]; attachments?: readonly MediaRef[] | null;
}): Promise<string> {
  // Direct uploads and library GIFs have the same visible effect. A sorted
  // multiset of (hash, MIME) pairs lets older rows be verified even though
  // source_kind did not exist when those rows were written.
  const media = (attachments || [
    ...files.map((file) => ({ hash: file.hash, mime: file.mime })),
    ...gifEntries.map((gif) => ({ hash: gif.hash, mime: gif.mime })),
  ]).map((item) => ({ hash: String(item.hash || ""), mime: String(item.mime || "") }))
    .sort((a, b) => (a.hash + ":" + a.mime).localeCompare(b.hash + ":" + b.mime));
  return sha256Hex(JSON.stringify({
    kind,
    targetId,
    message,
    board: kind === "post" ? board : null,
    attachments: media,
  }));
}

// L8 (v5.63): the thread bump after a landed reply is best-effort. It only
// orders the "active" feed and the reply row is already committed, so a
// failed bump is logged server-side and the caller carries on to its
// notifications and response (a thrown bump made the web route answer 500 and
// an MCP retry post a duplicate). The SQL stays row-bound (L3): it moves the
// root only when this reply is public and sits under it.
export async function bumpThreadForReply(db: ForumDb, now: number, bumpTargetId: unknown, replyId: unknown): Promise<void> {
  try {
    await db.prepare(REPLY_BUMP_SQL).bind(now, bumpTargetId, replyId).run();
  } catch (error) {
    console.error("Reply thread bump failed; the reply stands:", { replyId, bumpTargetId, error });
  }
}

// Attachment rows reference a post id, so they are written after the post INSERT.
// Keep attachment-bearing posts hidden during that interval. If storage fails,
// the D1 attachment batch is atomic and deleting the hidden post removes any
// dependent rows; the client receives an error without a live duplicate on retry.
export async function persistStagedPostAttachments(
  db: ForumDb, postId: unknown, authorId: unknown, files: readonly ComposedFile[], gifEntries: readonly GifEntry[],
  options: { bumpTargetId?: unknown; env?: Env | null } = {},
) {
  const { bumpTargetId = null, env = null } = options;
  try {
    // The inserted attachment ids ride back out for the Vision first-pass
    // — but ONLY after the publish below
    // runs: an early return here would strand every staged post hidden.
    const attachmentIds = await insertAttachments(db, postId, authorId, files, gifEntries, env);
    const publish = db.prepare(
      // Post approval (F1): a post with a pending approval row stays hidden.
      "UPDATE posts SET visibility = " + PUBLISH_VISIBILITY_SQL + ", staged_at = NULL WHERE id = ? AND author_id = ? AND visibility = 'hidden' " +
      "AND staged_at IS NOT NULL AND " + noLiveHoldSql("posts.id") + " " +
      "AND (parent_id IS NULL OR EXISTS (" +
      "SELECT 1 FROM posts target WHERE target.id = posts.parent_id AND target.visibility = 'public' AND (" +
      "target.parent_id IS NULL OR EXISTS (SELECT 1 FROM posts root WHERE root.id = target.parent_id " +
      "AND root.parent_id IS NULL AND root.visibility = 'public')))) " +
      "AND NOT EXISTS (SELECT 1 FROM attachments a WHERE a.post_id = posts.id AND a.status = 'approved' " +
      "AND EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = a.hash))",
    ).bind(postId, authorId);
    if (bumpTargetId !== null) {
      // Publish first, then bump: the row-bound bump moves the root only once
      // this reply is public, so a reply whose attachments failed to commit
      // never advances the activity clock, and a failed bump (L8) no longer
      // rolls back a publish that already succeeded.
      const result = await publish.run();
      if (!wroteRow(result)) {
        throw new HttpError(409, "the conversation changed while your reply was going up. try again?");
      }
      await bumpThreadForReply(db, nowSeconds(), bumpTargetId, postId);
    } else {
      const result = await publish.run();
      if (!wroteRow(result)) {
        throw new HttpError(409, "your post didn't go up. try again?");
      }
    }
    return attachmentIds;
  } catch (error) {
    try {
      const cleanup = await db.prepare(
        "DELETE FROM posts WHERE id = ? AND author_id = ? AND visibility = 'hidden' AND staged_at IS NOT NULL",
      ).bind(postId, authorId).run();
      if (!wroteRow(cleanup)) {
        console.error("Could not remove a staged post after attachment failure:", {
          postId, attachmentError: error, cleanupResult: cleanup,
        });
      }
    } catch (cleanupError) {
      console.error("Could not remove a staged post after attachment failure:", {
        postId, attachmentError: error, cleanupError,
      });
    }
    throw error;
  }
}

// The guarded root-post INSERT, shared by the human create route below and
// the MCP agent write path (api/mcp.ts). visibilitySql is a fixed
// server-owned SQL literal ("'public'" or "'hidden'"), never user input.
// Bind order: author_id, body, created_at, last_activity_at, board,
// idempotency_key, idempotency_fingerprint, staged_at, ban user_id, ban now,
// archive-guard key, archive-guard author_id, archive-guard key.
export function rootPostInsertSql(visibilitySql: string): string {
  return "INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board, idempotency_key, idempotency_fingerprint, staged_at) " +
    "SELECT ?, NULL, ?, " + visibilitySql + ", ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (" +
    "SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
    "AND (expires_at IS NULL OR expires_at > ?)) " +
    "AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM post_archive archived " +
    "WHERE archived.author_id = ? AND archived.idempotency_key = ?))";
}

export async function handlePostCreateRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/posts" && method === "POST") {
    const session = await requireUser(request, env);
    await assertCanPublish(env, session.user.id);
    const idempotencyKey = getPostIdempotencyKey(request);
    const priorIdempotent = await existingIdempotentPost(db, session.user.id, idempotencyKey);
    if (priorIdempotent?.archived) {
      throw new HttpError(410, "this already went through, but that post has been deleted since.");
    }
    const isMultipart = isMultipartRequest(request);
    const { fields, files, gifIds, gifEntries } = await readComposedBody(request, env, {
      replayPostId: priorIdempotent ? Number(priorIdempotent.id) : null,
      autoApprove: isAdminOrOwner(session.user.role),
      uploaderId: Number(session.user.id),
      jsonBytes: jsonBytesFor(session.user.role),
    });
    if (files.length + gifIds.length > MAX_ATTACHMENT_FILES) {
      throw new HttpError(400, "attach up to " + MAX_ATTACHMENT_FILES + " images and GIFs.");
    }
    // Kid accounts: no photo uploads, and the personal-info backstop on the text.
    if (files.length > 0) await assertNotKidAccount(env, session.user.id);
    await assertKidText(env, session.user.id, fields.body, fields.title);
    // Admins and the owner get the staff safety cap instead (api/core/roles.ts).
    const bodyCap = bodyCapFor(session.user.role, MAX_COMPOSER_BODY_CHARS);
    // Watched words (F6) run on the raw text, before the word filter masks it.
    const watched = await applyWatchedWords(env, request, session.user,
      requiredText(normalizeBodyText(fields.body), "post", bodyCap),
      { canHold: true, maxChars: bodyCap });
    const message = applyWordFilter(watched.body, filterWords(env));
    // The board rides the same fields object in both wire formats (JSON field
    // or multipart text part); absent/empty defaults to 'general', unknown
    // values 400 before any insert.
    const board = boardField(fields.board);
    // Updates category (v3.1): staff-only topics — everyone can read and
    // reply, but only admins and the owner start them. The session's public
    // role is the gate (member → 403).
    // v5.15: every staff-only board (Updates, Polls) shares this gate.
    if (isStaffOnlyBoard(board) &&
        session.user.role !== "owner" && session.user.role !== "admin") {
      throw new HttpError(403, "only admins can start posts on this board.");
    }
    await assertNewUserLimits(env, request, session.user, { body: message, attachments: files.length + gifIds.length });
    const idempotencyFingerprint = idempotencyKey
      ? await postCreationFingerprint({ kind: "post", message, board, files, gifEntries })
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

    const now = nowSeconds();
    // A fresh root starts its activity clock at creation time. When it carries
    // attachments it stays hidden until their batch is durable, so a failed
    // upload cannot leave a live post that the user unknowingly duplicates.
    const hasAttachments = files.length > 0 || gifEntries.length > 0;
    // Both values are fixed server-owned SQL literals; keeping visibility out of
    // the bind list preserves the established root-post bind order.
    // Post approval (F1): a held post is written hidden, with its pending
    // row in the same batch (api/post-approvals.ts).
    const held = watched.hold || await shouldHoldPost(env, request, session.user);
    const visibilitySql = hasAttachments || held ? "'hidden'" : "'public'";
    let result;
    try {
      const insert = db.prepare(rootPostInsertSql(visibilitySql)).bind(session.user.id, message, now, now, board, idempotencyKey, idempotencyFingerprint, hasAttachments ? now : null, session.user.id, now, idempotencyKey, session.user.id, idempotencyKey);
      result = held
        ? (await db.batch([insert, queueHeldPostStatement(db, session.user.id, now)]))[0]
        : await insert.run();
    } catch (error) {
      await throwIfArchivedIdempotencyKey(db, session.user.id, idempotencyKey);
      const replay = await replayIdempotentPost(db, session.user.id, idempotencyKey, idempotencyFingerprint);
      if (replay) return replay;
      throw error;
    }
    if (!wroteRow(result)) {
      // A concurrent delete may archive the same author/key after the replay
      // lookup. The INSERT guard prevents resurrection; surface the archived
      // request as gone rather than a generic mutation failure.
      await throwIfArchivedIdempotencyKey(db, session.user.id, idempotencyKey);
      const archivedReplay = await replayIdempotentPost(db, session.user.id, idempotencyKey, idempotencyFingerprint);
      if (archivedReplay) return archivedReplay;
      requireMutationApplied(result);
    }
    const postId = Number(result?.meta.last_row_id);
    if (hasAttachments) {
      await persistStagedPostAttachments(db, postId, session.user.id, files, gifEntries, { env });
    } else {
      await insertAttachments(db, postId, session.user.id, files, gifEntries);
    }
    await flagWatchedPost(env, postId, session.user.id, watched.flagged);
    // A held post waits for staff: no pings, no search sync, no AI hooks.
    if (held) return heldPostResponse(postId);
    try {
      // Mentions (C2): @username tokens in the FILTERED body notify their
      // members, best-effort — a failed mention never fails the post. There
      // is no reply id yet, and the fresh root's own id is the target.
      const mentionStatements = await mentionFanOutStatements(db, message, {
        actorId: session.user.id,
        actorUsername: session.user.username,
        targetPostId: postId,
        replyId: postId,
        now,
        excludeIds: [],
      });
      if (mentionStatements.length > 0) await db.batch(mentionStatements);
    } catch {
      // Ignore: mentions are a convenience, not a post precondition.
    }
    try {
      // Follows (v5.39.0): followers of the author get one bell row for this
      // new public root, after the mentions so a mentioned follower keeps
      // the single mention row. One bounded statement pair (capped fan-out,
      // fixed binds); best-effort like the mentions.
      const boardWatchOn = await isModuleOn(env, BOARD_WATCH_MODULE, request).catch(() => false);
      await db.batch([
        ...followerFanOutStatements(db, {
          authorId: session.user.id, postId, username: session.user.username, now, skipMutedBoards: boardWatchOn,
        }),
        // Board watches (A18): after the follows, so a follower keeps one row.
        ...(boardWatchOn ? boardWatchNewPostStatements(db, { authorId: session.user.id, postId, board, now }) : []),
      ]);
    } catch {
      // Ignore: a follow ping is a convenience, not a post precondition.
    }
    // Phone notifications for the mentions above: detached, visibility re-checked.
    void schedulePostPush(env, request, { postId, actorId: Number(session.user.id), actorUsername: session.user.username });
    // Search module: detached, best-effort; never fails the post.
    void syncSearchPosts(env, request, [postId]);
    // wemposclaude module: a tag answers detached, after the write.
    void scheduleWemposClaude(env, request, { kind: "post", id: postId, body: message });
    void scheduleWemposClaudeAutoModReview(env, request, { kind: "post", id: postId });
    void scheduleClefSort(env, request, { kind: "post", id: postId });
    void scheduleScreenPost(env, request, { postId, body: message });
    await scheduleAutoNotice(env, request, { postId, authorId: session.user.id });
    return json({ id: postId }, 201);
  }
  return null;
}

// Author post edits (v2.4): PATCH /api/posts/:id covers BOTH roots and replies
// (both are rows in posts). Access is author-only by session identity — no role
// path (a mod gets no edit power here), and the author may edit even a
// hidden own post. Content gates mirror create exactly: requiredText semantics
// with MAX_COMPOSER_BODY_CHARS and the word filter REAPPLIED, storing the
// masked body. last_activity_at is deliberately absent from the UPDATE — an
// edit must never bump the feed; edited_at (migration 0005) marks the edit
// instead. CAPTCHA is deliberately NOT required here (owner-approved default):
// the editor is already session-verified (same-origin + CSRF + session via
// requireUser) and the content path reuses create's filter/limit gates, so a
// token would add friction without any new trust decision. Edits are text-only
// in v1: attachments stay exactly as originally posted.
export async function handlePostEditRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  const editMatch = path.match(/^\/api\/posts\/([0-9]+)$/);
  if (editMatch && method === "PATCH") {
    const session = await requireUser(request, env);
    await assertCanPublish(env, session.user.id);
    await rateLimit(request, env, "write");
    await rateLimit(request, env, "post-write", String(session.user.id));
    const postId = Number(editMatch[1]);
    if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, "couldn't find that post.");
    const post = await postById(env, postId, session.user.id);
    if (!post) throw new HttpError(404, "couldn't find that post.");
    // Wiki posts (A6, module wiki-posts): a wiki can be edited by whoever
    // edit_wiki_post_allowed_groups names, and (like Discourse) a wiki edit
    // skips the edit window. Everyone else stays author-only.
    const isAuthor = Number(post.author_id) === session.user.id;
    const wikiEdit = await canEditWiki(env, request, post, session.user);
    if (!isAuthor && !wikiEdit) {
      // A post the actor can't view answers like a missing one (no 403 oracle).
      if (!(await canViewPost(env, post, session.user))) throw new HttpError(404, "couldn't find that post.");
      throw new HttpError(403, "only the author can edit this post.");
    }
    if (!wikiEdit) await assertEditWindow(env, request, post);
    // The editor's role sets the cap (a staff wiki edit gets the staff cap).
    const body = await readJson(request, jsonBytesFor(session.user.role));
    await assertKidText(env, session.user.id, body.body, body.title);
    const bodyCap = bodyCapFor(session.user.role, MAX_COMPOSER_BODY_CHARS);
    const watched = await applyWatchedWords(env, request, session.user,
      requiredText(normalizeBodyText(body.body), "post", bodyCap),
      { canHold: false, maxChars: bodyCap });
    const message = applyWordFilter(watched.body, filterWords(env));
    // New-member limits (F4) hold on edits too: the editor is the one limited.
    await assertNewUserLimits(env, request, session.user, { body: message });
    // Discourse editing_grace_period (A22): a small fix right after posting,
    // before anyone answered, replaces the body without a history row.
    // Only the author gets the quiet edit: anyone else always leaves a history row.
    if (isAuthor && await tryQuietEdit(env, request, post, session.user.id, message)) {
      await flagWatchedPost(env, postId, post.author_id, watched.flagged);
      void syncSearchPosts(env, request, [postId]);
      void scheduleScreenPost(env, request, { postId, body: message });
      void scheduleAutoModReviewAfterEdit(env, request, postId, session.user.id);
      void queueLookoutRead(env, request, postId);
      return json({ id: postId, editedAt: post.edited_at ? new Date(Number(post.edited_at) * 1000).toISOString() : null });
    }
    const editedAt = nowSeconds();
    // Edit history (v2.4.1): the version being REPLACED is snapshotted into
    // post_edits inside the same atomic batch as the UPDATE, stamped with the
    // time it became current (COALESCE(edited_at, created_at) — a first edit
    // therefore snapshots the original at its creation). Past versions only:
    // the current body always lives on the posts row itself.
    const replacedBody = String(post.body ?? "");
    const becameCurrentAt = Number(post.edited_at || post.created_at);
    // The author_id clause re-checks ownership at write time (TOCTOU guard) and
    // doubles as the no-race 404: a row deleted between the read and the write
    // changes nothing (the batch rolls back, history included).
    const results = await db.batch([
      db.prepare(
        "INSERT INTO post_edits (post_id, editor_id, body, edited_at) VALUES (?, ?, ?, ?)",
      ).bind(postId, session.user.id, replacedBody, becameCurrentAt),
      // A wiki edit re-checks the flag and the post's public state at write time.
      wikiEdit
        ? db.prepare(
          "UPDATE posts SET body = ?, edited_at = ? WHERE id = ? AND author_id = ? AND " + WIKI_EDIT_GUARD_SQL,
        ).bind(message, editedAt, postId, Number(post.author_id))
        : db.prepare(
          "UPDATE posts SET body = ?, edited_at = ? WHERE id = ? AND author_id = ?",
        ).bind(message, editedAt, postId, session.user.id),
    ]);
    if (!wroteRow(results[1])) throw new HttpError(404, "couldn't find that post.");
    await flagWatchedPost(env, postId, post.author_id, watched.flagged);
    void syncSearchPosts(env, request, [postId]);
    void scheduleScreenPost(env, request, { postId, body: message });
    void scheduleAutoModReviewAfterEdit(env, request, postId, session.user.id);
    void queueLookoutRead(env, request, postId);
    return json({ id: postId, editedAt: new Date(editedAt * 1000).toISOString() });
  }
  return null;
}

// Public edit history: anyone who can view the post can view every past
// version — the anti-abuse property trouserpants called for (edits can't
// quietly rewrite context). Guests included; visibility of a hidden post
// still applies via canViewPost. Past versions only, newest first.
export async function handlePostEditHistoryRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  const historyMatch = path.match(/^\/api\/posts\/([0-9]+)\/edits$/);
  if (historyMatch && method === "GET") {
    const postId = Number(historyMatch[1]);
    if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, "couldn't find that post.");
    const session = await readSession(request, env);
    const viewer = session && session.user ? session.user : null;
    const row = await postById(env, postId, viewer && viewer.id ? viewer.id : null);
    if (!(await canViewPost(env, row, viewer)) || !row) throw new HttpError(404, "couldn't find that post.");
    const result = await db.prepare(
      "SELECT body, edited_at FROM post_edits WHERE post_id = ? ORDER BY edited_at DESC, id DESC",
    ).bind(postId).all();
    return json({
      edits: (result.results || []).map((edit) => ({
        body: edit.body,
        editedAt: new Date(Number(edit.edited_at) * 1000).toISOString(),
      })),
    });
  }
  return null;
}

// Author post deletion (v2.4.1 feature, shipped without a version bump): DELETE /api/posts/:id. Access is author-only
// by session identity — no role path (a mod gets no delete power here),
// exactly the same gates as the edit route (requireUser + assertNotBanned +
// the write and post-write rate limit scopes). The TOCTOU guard mirrors the
// edit route: the author_id clause runs at write time, so a non-author racing
// the ownership read cannot delete, and an already-gone post reports 404.
//
// FK analysis (migrations 0001/0002/0003/0004, D1 keeps enforcement ON, all
// actions fire immediately, no post-deletion statements may be orphaned):
//   posts.parent_id    → posts(id) ON DELETE CASCADE — replies cascade
//   reactions.post_id  → posts(id) ON DELETE CASCADE
//   reports.post_id    → posts(id) ON DELETE CASCADE
//   notifications.target_post_id / reply_id → posts(id) ON DELETE CASCADE
//   attachments.post_id → posts(id) ON DELETE CASCADE; attachment_chunks →
//     attachments(id) ON DELETE CASCADE (chunk bytes die with the attachment)
// So deleting a ROOT post takes the whole thread (including other users'
// replies and every child row above) with ONE guarded DELETE — no explicit
// child cleanup is needed or performed. Deleting a REPLY must preserve the
// conversation: its sub-replies are REPARENTED to the thread root first (one
// UPDATE, in the same atomic batch as the delete), so nobody else's content
// is lost; the reply's own reactions/reports/notifications/attachments
// cascade away with the reply row. The reparent is also why the batch order
// is fixed: parent_id must leave the deleted id before the CASCADE runs, or
// SQLite would cascade the sub-replies away instead.
export const POST_DELETE_SQL =
  "DELETE FROM posts WHERE id = ? AND author_id = ?";
export const REPLY_REPARENT_SQL = "UPDATE posts SET parent_id = ? WHERE parent_id = ?";

// Statement builder pinning the exact FK-safe SQL strings (POST_DELETE_SQL's
// cascade and REPLY_REPARENT_SQL's reparent semantics; tests/posts-write-
// module.test.ts asserts the exact strings). parentId null means the target
// is a thread root.
export function postDeletionStatements(
  db: ForumDb, authorId: number, postId: number, parentId: number | null | undefined,
  { archiveReason, deletedAt, deletedByUserId = authorId }: PostDeletionOptions = {},
): ForumStatement[] {
  // An empty marker per doomed row goes into post_archive FIRST, in the same
  // atomic batch (no text, no names: see api/core/archive.ts). A root delete
  // marks the whole thread, including other members' replies, which cascade
  // away with it. A reply delete marks just that row (its sub-replies are
  // reparented, so their content stays live). Omit {archiveReason, deletedAt}
  // to delete without a marker (legacy callers / tests).
  const archiveStatements: ForumStatement[] = [];
  if (archiveReason) {
    if (deletedAt === undefined) throw new TypeError("postDeletionStatements: archiveReason needs deletedAt");
    const isRoot = parentId === null || parentId === undefined;
    archiveStatements.push(deletedPostMarkerStatement(
      db,
      isRoot
        ? "p.id = ? OR p.parent_id = ? OR p.parent_id IN (SELECT id FROM posts WHERE parent_id = ?)"
        : "p.id = ?",
      isRoot ? [postId, postId, postId] : [postId],
      archiveReason,
      deletedAt,
      deletedByUserId,
    ));
  }
  const deletePost = db.prepare(POST_DELETE_SQL).bind(postId, authorId);
  if (parentId === null || parentId === undefined) {
    return [...archiveStatements, deletePost];
  }
  // Publish gate: children of a hidden/held reply stay hidden after the move.
  const guard = reparentGuardStatements(db, postId, Number(deletedAt ?? nowSeconds()));
  return [...archiveStatements, ...guard, db.prepare(REPLY_REPARENT_SQL).bind(parentId, postId), deletePost];
}

export async function handlePostDeleteRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const deleteMatch = path.match(/^\/api\/posts\/([0-9]+)$/);
  if (deleteMatch && method === "DELETE") {
    const session = await requireUser(request, env);
    await assertNotBanned(env, session.user.id);
    await rateLimit(request, env, "write");
    await rateLimit(request, env, "post-write", String(session.user.id));
    await deleteAuthoredPost(env, session.user, Number(deleteMatch[1]));
    void syncSearchPosts(env, request, [Number(deleteMatch[1])]);
    return json({ deleted: true });
  }
  return null;
}

// Shared author-delete core: the DELETE /api/posts/:id route and the MCP
// delete_own_post tool both run it, so archival ('post-delete'), the reply
// reparent / root cascade, and the 0-change 404 are identical. The caller
// owns the gates (auth, ban, rate limits). Ownership is identity-only — no
// role path. Throws 404 (missing/vanished) or 403 (not the author).
export async function deleteAuthoredPost(env: Env, user: { readonly id: number; readonly username: unknown; readonly role?: unknown }, postId: number): Promise<void> {
  const db = forumDb(env);
  if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, "couldn't find that post.");
  const post = await postById(env, postId, user.id);
  if (!post) throw new HttpError(404, "couldn't find that post.");
  if (Number(post.author_id) !== user.id) {
    // A post the actor can't view answers like a missing one (no 403 oracle).
    if (!(await canViewPost(env, post, user))) throw new HttpError(404, "couldn't find that post.");
    throw new HttpError(403, "only the author can delete this post.");
  }
  const parentId = post.parent_id === null || post.parent_id === undefined
    ? null
    : Number(post.parent_id);
  const results = await db.batch(postDeletionStatements(
    db, user.id, postId, parentId,
    { archiveReason: "post-delete", deletedAt: nowSeconds(), deletedByUserId: user.id },
  ));
  // The author-guarded DELETE must be the statement that changed exactly one
  // row; a 0-change delete means the post vanished between the read and the
  // write (or ownership shifted) — report 404, never a false success. A
  // 0-change reparent only means the reply had no sub-replies.
  if (!wroteRow(results[results.length - 1])) {
    throw new HttpError(404, "couldn't find that post.");
  }
}

export async function handleReactionRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  const reactionMatch = path.match(/^\/api\/posts\/([0-9]+)\/reaction$/);
  if (reactionMatch && method === "PUT") {
    const session = await requireUser(request, env);
    await assertNotBanned(env, session.user.id);
    await rateLimit(request, env, "reaction", String(session.user.id));
    const postId = Number(reactionMatch[1]);
    if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, "couldn't find that post.");
    const post = await postById(env, postId, session.user.id);
    if (!(await canViewPost(env, post, session.user))) throw new HttpError(404, "couldn't find that post.");
    const body = await readJson(request);
    if (!REACTION_VALUES.includes(body.value as string)) {
      throw new HttpError(400, "pick like or dislike.");
    }
    const result = await db.prepare(
      "INSERT INTO reactions (post_id, user_id, value, created_at) " +
        "SELECT ?, ?, ?, ? WHERE NOT EXISTS (" +
        "SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
        "AND (expires_at IS NULL OR expires_at > ?)) " +
        "ON CONFLICT(post_id, user_id) DO UPDATE SET value = excluded.value, created_at = excluded.created_at",
    ).bind(postId, session.user.id, body.value, nowSeconds(), session.user.id, nowSeconds()).run();
    requireMutationApplied(result);
    return json({ ok: true });
  }
  return null;
}

// Reaction removal mirror of the PUT toggle. Registered after handleReactionRoute
// so PUT keeps its behavior; anything else hitting this path is a 405 method gate.
// Idempotent by design: 0 changed rows is still { ok: true } — a missing reaction
// is exactly the state the caller wanted. The request body is never read.
export async function handleReactionDeleteRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  const reactionMatch = path.match(/^\/api\/posts\/([0-9]+)\/reaction$/);
  if (reactionMatch) {
    if (method !== "DELETE") throw new HttpError(405, "that method isn't supported.");
    const session = await requireUser(request, env);
    await assertNotBanned(env, session.user.id);
    await rateLimit(request, env, "reaction", String(session.user.id));
    const postId = Number(reactionMatch[1]);
    if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, "couldn't find that post.");
    const post = await postById(env, postId, session.user.id);
    if (!(await canViewPost(env, post, session.user))) throw new HttpError(404, "couldn't find that post.");
    await db.prepare("DELETE FROM reactions WHERE post_id = ? AND user_id = ?")
      .bind(postId, session.user.id).run();
    return json({ ok: true });
  }
  return null;
}
