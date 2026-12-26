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

// The /mcp tools of the forum's own bot. It acts as its member account and
// passes the same bans, limits, locks and word filter as a person; its token
// takes the place of the session and the browser check.
// Each tool is (env, args, { viewer, origin, request, ctx }).
import { postToLobby } from "../chat.js";
import { assertCanPublish, assertNotBanned } from "../core/auth.js";
import { inBackground } from "../core/background.js";
import { SUGGESTIONS_BOARD, boardField, isStaffOnlyBoard } from "../core/boards.js";
import { db, nowSeconds, rows } from "../core/db.js";
import { HttpError, fail, rateLimit, requiredText } from "../core/http.js";
import { isAdminOrOwner } from "../core/roles.js";
import { maskedExcerpt } from "../core/spoilers.js";
import { normalizeBodyText } from "../core/text.js";
import { VIEWABLE_POST_BINDS, viewablePostSql } from "../core/visibility.js";
import { applyWordFilter } from "../filter.js";
import { ensureFilterWords, filterWords } from "../filterstore.js";
import { bump, findTarget, insertPost, replyConditions } from "../post-create.js";
import { deleteOwnPost } from "../post-edit.js";
import { pingAboutPost, pingAboutReply } from "../post-pings.js";
import { updateSearchIndex } from "../search-index.js";
import { assertNotTooSoon, assertUnlocked } from "../thread-gates.js";
import { assertChatOn, isoTime, readAfter, readLimit } from "./read-tools.js";
import { BODY_CHARS, MENTION_LIMIT } from "./tools.js";

const EXCERPT_CHARS = 200;

// ---- writing posts ------------------------------------------------------------------

async function readBody(env, author, sent, name) {
  await assertCanPublish(env, author.id);
  await ensureFilterWords(env);
  return applyWordFilter(requiredText(normalizeBodyText(sent), name, BODY_CHARS), filterWords(env));
}

async function countWrite(env, { request, viewer }) {
  await rateLimit(request, env, "write");
  await rateLimit(request, env, "post-write", String(viewer.id));
}

const draftOf = (body) => ({ body, key: null, pictures: 0 });

/** A missed ping is no reason to say that the post isn't there. */
async function announce(env, { request, ctx }, postId, ping) {
  await ping().catch((error) => console.error("mcp: telling members about a post failed:", postId, error?.message ?? error));
  updateSearchIndex(env, request, ctx, [postId]);
}

async function createPost(env, args, caller) {
  const { viewer: author, request, origin } = caller;
  const body = await readBody(env, author, args.body, "post");
  const board = boardField(args.board);
  if (isStaffOnlyBoard(board) && !isAdminOrOwner(author.role)) throw new HttpError(403, "only admins can start posts on this board.");
  await countWrite(env, caller);
  const now = nowSeconds();
  const postId = await insertPost(env, author, draftOf(body), { board, fingerprint: null, now, waits: false }) ?? fail(409, "row_changed");
  await announce(env, caller, postId, () => pingAboutPost(env, request, { postId, author, board, body, now, toLists: false }));
  return { id: postId, url: `${origin}/posts/${postId}`, board };
}

async function createReply(env, args, caller) {
  const { viewer: author, request, origin } = caller;
  const targetId = args.post_id;
  if (!Number.isSafeInteger(targetId) || targetId < 1) fail(404, "post_not_found");
  const body = await readBody(env, author, args.body, "reply");
  await countWrite(env, caller);
  const { target, rootId, board } = await findTarget(env, author, targetId);
  await assertUnlocked(env, author, rootId);
  await assertNotTooSoon(env, author, rootId);
  const now = nowSeconds();
  const conditions = replyConditions(author, targetId, rootId, now);
  const postId = await insertPost(env, author, draftOf(body), { parentId: targetId, board, fingerprint: null, now, waits: false, conditions });
  if (!postId) {
    // Something changed right before the write: say which, when it can be told.
    await assertUnlocked(env, author, rootId);
    await assertNotTooSoon(env, author, rootId);
    throw new HttpError(409, "this post isn't public anymore, or your account can't post right now.");
  }
  await bump(env, rootId, postId, now);
  await announce(env, caller, postId, () => pingAboutReply(env, request, { replyId: postId, author, target, rootId, body, now, toLists: false }));
  return { id: postId, url: `${origin}/posts/${postId}`, parent_id: targetId };
}

// Someone else's post and no post at all get the same answer, so this never
// tells whether an id exists.
async function deletePost(env, args, caller) {
  const { viewer: author, request, ctx } = caller;
  const missing = () => new HttpError(404, "Post not found or not yours.");
  await assertNotBanned(env, author.id);
  await countWrite(env, caller);
  if (!Number.isSafeInteger(args.post_id) || args.post_id < 1) throw missing();
  const postId = await deleteOwnPost(env, author, String(args.post_id)).catch((error) => {
    throw error instanceof HttpError && [403, 404].includes(error.status) ? missing() : error;
  });
  inBackground(ctx, "taking a deleted post out of the search", async () => updateSearchIndex(env, request, ctx, [postId]));
  return { deleted: true, id: postId };
}

// ---- the bot's bell --------------------------------------------------------------------

const MENTIONS_SQL = "SELECT n.id, n.target_post_id, n.reply_id, n.created_at, n.read_at, n.label, p.body, u.username " +
  "FROM notifications n JOIN posts p ON p.id = n.reply_id JOIN users u ON u.id = p.author_id " +
  `WHERE n.user_id = ? AND n.id > ? AND n.target_post_id IS NOT NULL AND ${viewablePostSql("n.reply_id")} ORDER BY n.id DESC LIMIT ?`;

const shapeMention = (row, origin) => ({
  id: Number(row.id),
  post_id: Number(row.reply_id),
  target_post_id: Number(row.target_post_id),
  post_url: `${origin}/posts/${row.reply_id}`,
  author: row.username || null,
  label: row.label,
  excerpt: maskedExcerpt(row.body, EXCERPT_CHARS),
  read: row.read_at !== null,
  created_at: isoTime(row.created_at),
});

async function listMentions(env, args, { viewer, origin }) {
  const after = readAfter("since_id", args.since_id) ?? 0;
  const limit = readLimit(args.limit, MENTION_LIMIT);
  if (args.mark_read !== undefined && typeof args.mark_read !== "boolean") throw new HttpError(400, "mark_read must be a boolean.");
  const found = await rows(db(env).prepare(MENTIONS_SQL).bind(viewer.id, after, ...Array(VIEWABLE_POST_BINDS).fill(viewer.id), limit));
  const mentions = found.map((row) => shapeMention(row, origin));
  const unread = args.mark_read ? mentions.filter(({ read }) => !read).map(({ id }) => id) : [];
  if (unread.length) {
    await db(env).prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND id IN (SELECT value FROM json_each(?))")
      .bind(nowSeconds(), viewer.id, JSON.stringify(unread)).run();
  }
  return { mentions, marked_read: unread.length };
}

// ---- the chat room -----------------------------------------------------------------------

async function postInLobby(env, args, { viewer, request }) {
  await assertChatOn(env, request);
  if (typeof args.body !== "string") fail(400, "write_message");
  await assertCanPublish(env, viewer.id);
  await rateLimit(request, env, "write");
  await ensureFilterWords(env);
  const { id, body } = await postToLobby(env, viewer, args.body);
  return { id, body };
}

export const WRITERS = Object.freeze({
  create_post: createPost,
  reply: createReply,
  create_suggestion: (env, args, caller) => createPost(env, { ...args, board: SUGGESTIONS_BOARD }, caller),
  list_mentions: listMentions,
  lobby_post: postInLobby,
  delete_own_post: deletePost,
});
