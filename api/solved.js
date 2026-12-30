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

// Solved posts (module discourse-solved): on the help board (or everywhere,
// with allow_solved_on_all_topics) a post's author or staff pick one direct
// reply as the answer.
//
//   GET    /api/solved?post=1      { eligible, canMark, solved, answerId }
//   GET    /api/solved?posts=1,2   { solved: [ids] }  for the badges in lists
//   PUT    /api/solved?post=1      { replyId }
//   DELETE /api/solved?post=1
//
// The mark is a site_settings row, "solved.<post id>" = { answer, author, by,
// at }. It counts only while the answer is a public direct reply by that same
// author; the row of one that doesn't is dropped when somebody reads it.
import { actAsStaff, readSession } from "./core/auth.js";
import { blockPairExists } from "./core/blocks.js";
import { db, nowSeconds, rows, saveSettingRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { isReply, sentPostId, viewablePost } from "./core/post-access.js";
import { isStaffViewer } from "./core/roles.js";
import { getSetting } from "./core/settings.js";
import { publicChainSql, viewableBySql } from "./core/visibility.js";
import { startMemberWrite } from "./core/writers.js";
import { fanOutStatements } from "./notifications.js";

const SOLVED_PREFIX = "solved.";
const BOARD = "help";
const MAX_POSTS = 50;

const inMark = (alias, field) => `CASE WHEN json_valid(${alias}.value) THEN CAST(json_extract(${alias}.value, '$.${field}') AS INTEGER) END`;
/** The post a mark's row is about. */
const markedPostSql = (alias) => `CAST(substr(${alias}.key, ${SOLVED_PREFIX.length + 1}) AS INTEGER)`;
const answerCountsSql = (alias) =>
  `EXISTS (SELECT 1 FROM posts a WHERE a.id = ${inMark(alias, "answer")} AND a.author_id = ${inMark(alias, "author")} ` +
  `AND a.parent_id = ${markedPostSql(alias)} AND a.visibility = 'public')`;

/** "This post has an answer that counts", over a posts alias. */
export const solvedSql = (alias) =>
  `EXISTS (SELECT 1 FROM site_settings s WHERE s.key = '${SOLVED_PREFIX}' || ${alias}.id AND ${answerCountsSql("s")})`;

const canBeSolved = async (env, post) =>
  !isReply(post) && ((post.board || "general") === BOARD || (await getSetting(env, "allow_solved_on_all_topics")) === true);

const mayMark = (post, viewer) => viewer !== null && (isStaffViewer(viewer) || Number(post.author_id) === viewer.id);

/** The id of the reply that answers this post, or null. */
async function answerOf(env, postId) {
  const mark = await db(env).prepare(
    `SELECT s.value, ${inMark("s", "answer")} AS answer, ${answerCountsSql("s")} AS counts FROM site_settings s WHERE s.key = ?`,
  ).bind(SOLVED_PREFIX + postId).first();
  if (!mark) return null;
  if (Number(mark.counts) === 1) return Number(mark.answer);
  await db(env).prepare("DELETE FROM site_settings WHERE key = ? AND value = ?").bind(SOLVED_PREFIX + postId, mark.value).run();
  return null;
}

async function readOne(request, env, url) {
  const postId = sentPostId(url.searchParams.get("post"));
  const viewer = (await readSession(request, env))?.user ?? null;
  const post = await viewablePost(env, postId, viewer);
  if (!post || !(await canBeSolved(env, post))) return json({ eligible: false, canMark: false, answerId: null });
  const answerId = await answerOf(env, postId);
  // Still "solved" for someone who can't see the answer itself.
  const shown = answerId !== null && await viewablePost(env, answerId, viewer);
  return json({ eligible: true, canMark: mayMark(post, viewer), solved: answerId !== null, answerId: shown ? answerId : null });
}

async function readMany(request, env, list) {
  const ids = [...new Set(list.split(",").map((part) => sentPostId(part.trim(), "send post ids, separated by commas.")))];
  if (ids.length > MAX_POSTS) throw new HttpError(400, "that's too many posts at once.");
  const viewer = (await readSession(request, env))?.user;
  const viewable = viewer ? viewableBySql("p", viewer) : { sql: "1", binds: [] };
  const solved = await rows(db(env).prepare(
    `SELECT p.id FROM json_each(?) j JOIN posts p ON p.id = j.value WHERE ${solvedSql("p")} AND ${publicChainSql("p")} AND ${viewable.sql} ORDER BY p.id`,
  ).bind(JSON.stringify(ids), ...viewable.binds));
  return json({ solved: solved.map(({ id }) => Number(id)) });
}

async function read(request, env, url) {
  await rateLimit(request, env, "read");
  const list = url.searchParams.get("posts");
  return list === null ? readOne(request, env, url) : readMany(request, env, list);
}

async function startMarking(request, env, url) {
  const postId = sentPostId(url.searchParams.get("post"));
  const user = await startMemberWrite(request, env, "solved:");
  const post = await viewablePost(env, postId, user) ?? fail(404, "thread_not_found");
  if (!(await canBeSolved(env, post))) throw new HttpError(400, "answers can't be marked on this post.");
  if (!mayMark(post, user)) throw new HttpError(403, "only the post's author or an admin can pick the answer.");
  if (Number(post.author_id) !== user.id) actAsStaff(request, user);
  return { post, postId, user };
}

async function mark(request, env, url) {
  const { post, postId, user } = await startMarking(request, env, url);
  // Its author and staff still see a hidden post, but nobody else should hear about it.
  if (post.visibility !== "public") throw new HttpError(400, "answers can't be marked while this post is hidden.");
  const replyId = sentPostId((await readJson(request)).replyId, "pick a reply to mark as the answer.");
  const reply = await viewablePost(env, replyId, user);
  if (Number(reply?.parent_id) !== postId || reply.visibility !== "public") {
    throw new HttpError(400, "only a visible reply to this post can be the answer.");
  }
  const now = nowSeconds();
  const authorId = Number(reply.author_id);
  const tellAuthor = authorId !== user.id && !(await blockPairExists(env, authorId, user.id));
  await db(env).batch([
    saveSettingRow(db(env), SOLVED_PREFIX + postId, JSON.stringify({ answer: replyId, author: authorId, by: user.id, at: now }), now),
    ...fanOutStatements(db(env), tellAuthor ? [authorId] : [], { targetPostId: postId, replyId, now, label: "solved:answer", kind: "reply" }),
  ]);
  return json({ ok: true, answerId: replyId });
}

async function unmark(request, env, url) {
  const { postId } = await startMarking(request, env, url);
  await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(SOLVED_PREFIX + postId).run();
  return json({ ok: true, answerId: null });
}

/**
 * Batch this just before a hidden reply is made public again: an answer that
 * was hidden comes back unmarked. Does nothing for a reply that is public.
 */
export const forgetHiddenAnswer = (database, replyId) => database.prepare(
  `DELETE FROM site_settings AS s WHERE substr(s.key, 1, ${SOLVED_PREFIX.length}) = '${SOLVED_PREFIX}' AND ${inMark("s", "answer")} = ?1 ` +
    "AND EXISTS (SELECT 1 FROM posts WHERE id = ?1 AND visibility = 'hidden')",
).bind(replyId);

/** Batch this right after a reply moved to another post: it stops being the old one's answer. */
export const forgetMovedAnswer = (database, replyId) => database.prepare(
  `DELETE FROM site_settings AS s WHERE substr(s.key, 1, ${SOLVED_PREFIX.length}) = '${SOLVED_PREFIX}' AND ${inMark("s", "answer")} = ?1 ` +
    `AND EXISTS (SELECT 1 FROM posts WHERE id = ?1 AND parent_id <> ${markedPostSql("s")})`,
).bind(replyId);

const METHODS = Object.freeze({ GET: read, PUT: mark, DELETE: unmark });

export function handleSolvedRoutes(request, env, url, path, method) {
  if (path !== "/api/solved") return null;
  return (METHODS[method] ?? fail(405, "method_not_supported"))(request, env, url);
}
