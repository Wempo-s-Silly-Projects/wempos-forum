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

// Writing a post or a reply:
//   POST /api/posts               { body, board?, gifIds?, descriptions? }
//   POST /api/posts/:id/replies   { body, gifIds?, descriptions? }
// or the same fields as a form, with the files under "images" and,
// as "pictureWords", what those say (picture-words.js).
//
// Replies go two deep: under the post, or under a reply to it. A post with
// pictures is stored hidden and shown once they are all in. The answer is 201
// { id }, 200 for a repeat of the same try, or 202 { id, held } when it waits
// for staff.
import { aiAfterWrite } from "./ai/after-write.js";
import { readComposed, storePictures } from "./attachment-intake.js";
import { actAsStaff, assertCanPublish, requireUser } from "./core/auth.js";
import { inBackground } from "./core/background.js";
import { GENERAL_BOARD, boardField, isStaffOnlyBoard } from "./core/boards.js";
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { NO_HOLDS_SQL } from "./core/holds.js";
import { HttpError, fail, json, rateLimit } from "./core/http.js";
import { assertNotKidAccount } from "./core/kid-limits.js";
import { isReply, postIdFrom } from "./core/post-access.js";
import { isAdminOrOwner } from "./core/roles.js";
import { ACTIVE_BAN_SQL, canViewPost } from "./core/visibility.js";
import { assertNewUserLimits } from "./newuser-limits.js";
import { HELD_BACK_SQL, mustWaitForStaff, queueForStaff, waitingReply } from "./post-approvals.js";
import { withPictureWords } from "./picture-words.js";
import { noteNewOrReturning } from "./post-notices.js";
import { withDescriptions } from "./picture-descriptions.js";
import { pingAboutPost, pingAboutReply } from "./post-pings.js";
import { earlierTry, fingerprintOf, replayKey, replayed } from "./post-replay.js";
import { afterTextStored, readPostText, reportWatchedWords } from "./post-text.js";
import { pushAboutPost } from "./push.js";
import { UNLOCKED_SQL, assertNotTooSoon, assertUnlocked, tooSoonSql } from "./thread-gates.js";
import { callAboutPost } from "./webhook-calls.js";

// ---- reading what was sent --------------------------------------------------------

/** Everything about the new post that doesn't depend on where it goes. */
async function readDraft(request, env, user, key, name) {
  const earlier = await earlierTry(env, user.id, key);
  const sent = await readComposed(request, env, user, earlier && Number(earlier.id));
  if (sent.files.length) await assertNotKidAccount(env, user.id);
  const text = await readPostText(env, request, user, sent.fields, { name, canHold: true });
  const { hold, flagged, ...pictures } = await withDescriptions(env, request, user, sent);
  const seen = await withPictureWords(env, request, user, { fields: sent.fields, files: pictures.files });
  return {
    ...sent, ...text, ...pictures, files: seen.files, hold: text.hold || hold || seen.hold,
    flagged: [...new Set([...text.flagged, ...flagged, ...seen.flagged])], key,
  };
}

/** A repeat of a try that worked costs nothing; anything else uses up the member's limits. */
async function replayedOrCounted(request, env, user, draft, fingerprint) {
  const before = draft.key && await replayed(env, user.id, draft.key, fingerprint);
  if (before) return before;
  await rateLimit(request, env, "write");
  await rateLimit(request, env, "post-write", String(user.id));
  if (draft.hasUpload) await rateLimit(request, env, "image-upload", String(user.id));
  return null;
}

const fingerprintFor = (draft, place) =>
  (draft.key ? fingerprintOf({ ...place, body: draft.body, pictures: [...draft.files, ...draft.gifs] }) : null);

// ---- storing it -------------------------------------------------------------------

/**
 * Stores the row, or returns no id when it was refused. A ban, a deleted
 * earlier try and `conditions` ({ sql, binds }) are checked by the INSERT
 * itself, so nothing slips in between the checks and the write.
 */
export async function insertPost(env, user, draft, { parentId = null, board, fingerprint, now, waits, conditions = [] }) {
  const staged = draft.pictures > 0;
  const row = {
    author_id: user.id, parent_id: parentId, body: draft.body, visibility: staged || waits ? "hidden" : "public", created_at: now,
    last_activity_at: now, board, idempotency_key: draft.key, idempotency_fingerprint: fingerprint, staged_at: staged ? now : null,
  };
  const all = [
    { sql: `NOT ${ACTIVE_BAN_SQL("?")}`, binds: [user.id] },
    ...(draft.key ? [{ sql: "NOT EXISTS (SELECT 1 FROM post_archive WHERE author_id = ? AND idempotency_key = ?)", binds: [user.id, draft.key] }] : []),
    ...conditions,
  ];
  const database = db(env);
  const insert = database.prepare(
    `INSERT INTO posts (${Object.keys(row).join(", ")}) SELECT ${Object.keys(row).map(() => "?").join(", ")} ` +
      `WHERE ${all.map(({ sql }) => sql).join(" AND ")} RETURNING id`,
  ).bind(...Object.values(row), ...all.flatMap(({ binds }) => binds));
  const [{ results }] = await database.batch(waits ? [insert, queueForStaff(database, user.id, now)] : [insert]);
  return results?.[0] ? Number(results[0].id) : null;
}

/** insertPost, but a try that lost a race with its own repeat gets that one's answer: { postId } or { answer }. */
async function insertOnce(env, user, draft, place) {
  const theOther = () => (draft.key ? replayed(env, user.id, draft.key, place.fingerprint) : null);
  let postId;
  try {
    postId = await insertPost(env, user, draft, place);
  } catch (error) {
    const answer = await theOther();
    if (answer) return { answer };
    throw error;
  }
  return postId === null ? { answer: await theOther() } : { postId };
}

const PARENTS_PUBLIC_SQL = "(parent_id IS NULL OR EXISTS (SELECT 1 FROM posts target LEFT JOIN posts root ON root.id = target.parent_id " +
  "WHERE target.id = posts.parent_id AND target.visibility = 'public' AND (target.parent_id IS NULL OR root.visibility = 'public')))";

/** Shows a post whose pictures are all in, unless it waits for staff. */
async function publish(env, postId) {
  return wroteRow(await db(env).prepare(
    `UPDATE posts SET visibility = CASE WHEN ${HELD_BACK_SQL} THEN 'hidden' ELSE 'public' END, staged_at = NULL ` +
      `WHERE id = ? AND visibility = 'hidden' AND staged_at IS NOT NULL AND ${NO_HOLDS_SQL} AND ${PARENTS_PUBLIC_SQL} ` +
      "AND NOT EXISTS (SELECT 1 FROM attachments a JOIN revoked_attachment_hashes r ON r.hash = a.hash WHERE a.post_id = posts.id AND a.status = 'approved')",
  ).bind(postId).run());
}

async function addPictures(env, user, postId, draft, failure) {
  if (!draft.pictures) return;
  try {
    await storePictures(env, postId, user.id, draft);
    if (!(await publish(env, postId))) fail(409, failure);
  } catch (error) {
    // Take the hidden half of a post away, so trying again doesn't make two.
    await db(env).prepare("DELETE FROM posts WHERE id = ? AND visibility = 'hidden' AND staged_at IS NOT NULL").bind(postId).run()
      .catch((cleanup) => console.error("a post without its pictures couldn't be removed:", postId, cleanup?.message ?? cleanup));
    throw error;
  }
}

/** The last steps, the same for a post and a reply. `ping` tells whoever wants to know. */
async function finish(request, env, ctx, { postId, user, draft, waits, ping }) {
  await reportWatchedWords(env, { postId, authorId: user.id, words: draft.flagged });
  // Nobody hears about a post they can't open yet.
  if (waits) return waitingReply(postId);
  inBackground(ctx, "telling members about a post", async () => {
    await ping();
    await pushAboutPost(env, { postId, author: user });
    await callAboutPost(env, request, ctx, postId);
  });
  afterTextStored(env, request, ctx, { postId, body: draft.body });
  aiAfterWrite(env, request, ctx, { id: postId, body: draft.body });
  // Awaited: the page shows the notice as soon as it opens the new post.
  await inBackground(ctx, "noting a new or returning member", () => noteNewOrReturning(env, { postId, authorId: user.id }));
  return json({ id: postId }, 201);
}

// ---- a new post -------------------------------------------------------------------

async function createPost(request, env, ctx) {
  const { user } = await requireUser(request, env);
  await assertCanPublish(env, user.id);
  const draft = await readDraft(request, env, user, replayKey(request), "post");
  const board = boardField(draft.fields.board);
  if (isStaffOnlyBoard(board)) {
    if (!isAdminOrOwner(user.role)) throw new HttpError(403, "only admins can start posts on this board.");
    actAsStaff(request, user);
  }
  await assertNewUserLimits(env, request, user, draft);
  const fingerprint = await fingerprintFor(draft, { board });
  const before = await replayedOrCounted(request, env, user, draft, fingerprint);
  if (before) return before;

  const now = nowSeconds();
  const waits = draft.hold || await mustWaitForStaff(env, request, user);
  const { postId, answer } = await insertOnce(env, user, draft, { board, fingerprint, now, waits });
  if (!postId) return answer ?? fail(403, "account_banned");
  await addPictures(env, user, postId, draft, "post_publish_failed");
  const ping = () => pingAboutPost(env, request, { postId, author: user, board, body: draft.body, now });
  return finish(request, env, ctx, { postId, user, draft, waits, ping });
}

// ---- a new reply ------------------------------------------------------------------

/** { target, rootId, board }: what is being answered, and the post it all hangs under. */
export async function findTarget(env, user, targetId) {
  const target = await db(env).prepare(
    "SELECT t.id, t.author_id, t.parent_id, t.visibility, t.board, p.visibility AS parent_visibility, p.parent_id AS grandparent_id, " +
      "p.board AS parent_board FROM posts t LEFT JOIN posts p ON p.id = t.parent_id WHERE t.id = ?",
  ).bind(targetId).first();
  // Before anything that would tell a hidden post from a missing one.
  if (!(await canViewPost(env, target, user))) fail(404, "post_not_found");
  const nested = isReply(target);
  if (target.visibility !== "public" || (nested && target.parent_visibility !== "public")) {
    throw new HttpError(400, "replies go on a public post, not on another reply.");
  }
  if (nested && target.grandparent_id !== null) fail(400, "replies_one_level");
  return nested
    ? { target, rootId: Number(target.parent_id), board: target.parent_board || GENERAL_BOARD }
    : { target, rootId: targetId, board: target.board || GENERAL_BOARD };
}

const STILL_OPEN_SQL = "EXISTS (SELECT 1 FROM posts t LEFT JOIN posts root ON root.id = t.parent_id WHERE t.id = ? AND t.visibility = 'public' " +
  "AND (t.parent_id IS NULL OR (root.parent_id IS NULL AND root.visibility = 'public')))";

/** What must still hold when a reply is stored, for insertPost. Staff are held back by neither a lock nor slow mode. */
export function replyConditions(user, targetId, rootId, now) {
  const tooSoon = tooSoonSql(user, rootId, now);
  return [
    { sql: STILL_OPEN_SQL, binds: [targetId] },
    ...(tooSoon ? [{ sql: UNLOCKED_SQL, binds: [rootId] }, { sql: `NOT ${tooSoon.sql}`, binds: tooSoon.binds }] : []),
  ];
}

/** Moves the post up the feed. Missing it is no reason to refuse a reply that is already there. */
export async function bump(env, rootId, replyId, now) {
  await db(env).prepare(
    "UPDATE posts SET last_activity_at = MAX(COALESCE(last_activity_at, 0), ?) WHERE id = ? AND visibility = 'public' " +
      "AND EXISTS (SELECT 1 FROM posts r WHERE r.id = ? AND r.visibility = 'public')",
  ).bind(now, rootId, replyId).run().catch((error) => console.error("moving a post up failed:", rootId, error?.message ?? error));
}

async function createReply(request, env, ctx, idText) {
  const { user } = await requireUser(request, env);
  await assertCanPublish(env, user.id);
  const key = replayKey(request);
  const targetId = postIdFrom(idText);
  const draft = await readDraft(request, env, user, key, "reply");
  const fingerprint = await fingerprintFor(draft, { targetId });
  const before = await replayedOrCounted(request, env, user, draft, fingerprint);
  if (before) return before;

  const { target, rootId, board } = await findTarget(env, user, targetId);
  await assertUnlocked(env, user, rootId);
  await assertNewUserLimits(env, request, user, { ...draft, rootId });
  await assertNotTooSoon(env, user, rootId);

  const now = nowSeconds();
  const waits = draft.hold || await mustWaitForStaff(env, request, user);
  const conditions = replyConditions(user, targetId, rootId, now);
  const { postId, answer } = await insertOnce(env, user, draft, { parentId: targetId, board, fingerprint, now, waits, conditions });
  if (!postId) {
    if (answer) return answer;
    // Staff may have locked it, or another reply of theirs landed, just before this one.
    await assertUnlocked(env, user, rootId);
    await assertNotTooSoon(env, user, rootId);
    throw new HttpError(409, "this post isn't public anymore, or your account can't post right now.");
  }
  await addPictures(env, user, postId, draft, "reply_conversation_changed");
  if (!waits) await bump(env, rootId, postId, now);
  const ping = () => pingAboutReply(env, request, { replyId: postId, author: user, target, rootId, body: draft.body, now });
  return finish(request, env, ctx, { postId, user, draft, waits, ping });
}

export function handlePostCreateRoutes(request, env, url, path, method, ctx) {
  if (method !== "POST") return null;
  if (path === "/api/posts") return createPost(request, env, ctx);
  const reply = /^\/api\/posts\/([0-9]+)\/replies$/.exec(path);
  return reply ? createReply(request, env, ctx, reply[1]) : null;
}
