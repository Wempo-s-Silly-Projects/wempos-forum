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

// Private messages between two members.
//   GET  /api/dm/threads                      your chats, and your groups a page at a time
//   POST /api/dm/threads {userId | username}  open one, or get the one there is
//   GET  /api/dm/threads/:id                  the newest messages; ?after=<message id> for older ones
//   POST /api/dm/threads/:id {body}           send
//   POST /api/dm/threads/:id/read             nothing is unread any more
//   PUT | DELETE /api/dm/messages/:id/reaction {value}
import { aiAfterWrite } from "./ai/after-write.js";
import { assertNoUnackedWarning, assertNotBanned, requireSignedInRead, requireUser } from "./core/auth.js";
import { blockPairExists, blockPairSql } from "./core/blocks.js";
import {
  READABLE_SQL, assertCanMessage, olderThan, preview, readMessageText, requireThread, sendMessage, shapeMember, shapeMessage,
  threadMessageStatements, unreadMessages,
} from "./core/conversations.js";
import { db, isoTime, nowSeconds, rows } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { assertKidDmPair, assertKidText } from "./core/kid-limits.js";
import { routesFrom } from "./core/routes.js";
import { startMemberWrite } from "./core/writers.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { groupPage, readGroupCursor } from "./dm-groups.js";

const MAX_THREADS = 50;
const PAGE_SIZE = 50;
const REACTIONS = Object.freeze(["like", "dislike"]);

// ---- reading ---------------------------------------------------------------------

async function list(request, env) {
  const { user } = await requireSignedInRead(request, env);
  const cursor = readGroupCursor(new URL(request.url).searchParams.get("before"));
  if (cursor) return json({ ...await groupPage(env, user.id, null, cursor), threads: [] });
  const found = await rows(db(env).prepare(
    `SELECT t.id AS thread_id, u.id, u.username, u.role, m.body, m.created_at FROM (
       SELECT id, CASE WHEN user_a = ?1 THEN user_b ELSE user_a END AS other_id, (SELECT m.id FROM dm_messages m
         WHERE m.thread_id = dm_threads.id AND ${READABLE_SQL} ORDER BY m.id DESC LIMIT 1) AS newest
       FROM dm_threads WHERE user_a = ?1 OR user_b = ?1
     ) t JOIN users u ON u.id = t.other_id LEFT JOIN dm_messages m ON m.id = t.newest
     ORDER BY COALESCE(t.newest, 0) DESC, t.id LIMIT ${MAX_THREADS}`,
  ).bind(user.id));
  const unread = await unreadMessages(env, user.id);
  return json({
    dmUnread: unread.total,
    ...await groupPage(env, user.id, unread),
    threads: found.map((row) => ({
      id: Number(row.thread_id),
      other: shapeMember(row),
      unread: unread.threads.get(Number(row.thread_id)) ?? 0,
      lastMessageAt: isoTime(row.created_at),
      lastMessagePreview: preview(row.body),
    })),
  });
}

/** Reactions by message id. A hidden other member's own don't show. */
async function reactionsTo(env, messageIds, viewerId, isOtherHidden) {
  const found = await rows(db(env).prepare(
    `SELECT message_id, emoji, COUNT(*) AS n, SUM(CASE WHEN user_id = ?1 THEN 1 ELSE 0 END) AS mine
     FROM dm_message_reactions WHERE message_id IN (SELECT value FROM json_each(?2)) AND NOT ${ACTIVE_BAN_SQL("dm_message_reactions.user_id")}
       AND (?3 = 0 OR user_id = ?1) GROUP BY message_id, emoji`,
  ).bind(viewerId, JSON.stringify(messageIds), isOtherHidden ? 1 : 0));
  return (messageId) => {
    const here = found.filter((row) => Number(row.message_id) === messageId);
    const count = (emoji) => Number(here.find((row) => row.emoji === emoji)?.n ?? 0);
    return { like: count("like"), dislike: count("dislike"), mine: here.find((row) => Number(row.mine))?.emoji ?? null };
  };
}

async function read(request, env, ctx, id) {
  const { user } = await requireSignedInRead(request, env);
  const thread = await requireThread(env, id, user.id);
  const messages = await rows(db(env).prepare(
    `SELECT m.id, m.body, m.user_id, m.created_at, u.username AS author_username FROM dm_messages m JOIN users u ON u.id = m.user_id
     WHERE m.thread_id = ?2 AND ${READABLE_SQL} AND (?3 IS NULL OR m.id < ?3) ORDER BY m.id DESC LIMIT ${PAGE_SIZE}`,
  ).bind(user.id, thread.id, olderThan(request)));
  const reactions = await reactionsTo(env, messages.map((row) => Number(row.id)), user.id, thread.isOtherHidden);
  return json({
    id: thread.id,
    other: thread.other,
    unread: (await unreadMessages(env, user.id)).threads.get(thread.id) ?? 0,
    messages: messages.map((row) => ({ ...shapeMessage(row, user.id), reactions: reactions(Number(row.id)) })),
  });
}

// ---- writing ---------------------------------------------------------------------

async function findMember(env, { userId, username }) {
  const name = typeof username === "string" ? username.trim().toLowerCase() : "";
  const id = Number(userId);
  if (!name && !(Number.isInteger(id) && id > 0)) return null;
  return db(env).prepare(`SELECT id, username, role FROM users WHERE ${name ? "username_key" : "id"} = ?`).bind(name || id).first();
}

async function open(request, env) {
  const { user } = await requireUser(request, env);
  await assertNotBanned(env, user.id);
  await assertNoUnackedWarning(env, user.id);
  await rateLimit(request, env, "write", `dm:${user.id}`);
  const member = await findMember(env, await readJson(request));
  if (!member) throw new HttpError(400, "that member doesn't exist.");
  const memberId = Number(member.id);
  if (memberId === user.id) fail(400, "message_self");
  if (await blockPairExists(env, user.id, memberId)) fail(403, "conversation_unavailable");
  await assertKidDmPair(env, user.id, [memberId]);
  const pair = [Math.min(user.id, memberId), Math.max(user.id, memberId)];
  await db(env).prepare("INSERT OR IGNORE INTO dm_threads (user_a, user_b, created_at) VALUES (?, ?, ?)").bind(...pair, nowSeconds()).run();
  const thread = await db(env).prepare("SELECT id FROM dm_threads WHERE user_a = ? AND user_b = ?").bind(...pair).first();
  return json({ id: Number(thread.id), other: shapeMember(member) });
}

async function send(request, env, ctx, id) {
  const { user } = await requireUser(request, env);
  const thread = await requireThread(env, id, user.id);
  await assertCanMessage(request, env, user);
  if (thread.isBlocked) fail(403, "conversation_unavailable");
  await assertKidDmPair(env, user.id, [thread.other.id]);
  const text = await readMessageText(request, env, user);
  await assertKidText(env, user.id, text);
  const now = nowSeconds();
  const sent = await sendMessage(env, user, text, now, threadMessageStatements(db(env), thread, user.id, text, now));
  aiAfterWrite(env, request, ctx, { kind: "dm", id: sent.message.id, body: text });
  return json(sent, 201);
}

async function markRead(request, env, ctx, id) {
  const { user } = await requireUser(request, env);
  const thread = await requireThread(env, id, user.id);
  await db(env).prepare(`UPDATE dm_threads SET ${thread.myUnread} = 0 WHERE id = ?`).bind(thread.id).run();
  return json({ ok: true });
}

// ---- reactions -------------------------------------------------------------------

/** Signs in somebody who may react to this message. One they can't see is a 404, whoever asks. */
async function startReacting(request, env, messageId) {
  const user = await startMemberWrite(request, env, "", "reaction");
  const message = await db(env).prepare(
    `SELECT CASE WHEN t.user_a = ?2 THEN t.user_b ELSE t.user_a END AS other_id, ${blockPairSql("t.user_a", "t.user_b")} AS blocked FROM dm_messages m JOIN dm_threads t ON t.id = m.thread_id
     WHERE m.id = ?1 AND ?2 IN (t.user_a, t.user_b) AND NOT ${ACTIVE_BAN_SQL("m.user_id")}`,
  ).bind(messageId, user.id).first();
  if (!message) fail(404, "message_not_found");
  if (Number(message.blocked)) fail(403, "conversation_unavailable");
  return { user, otherId: Number(message.other_id) };
}

async function react(request, env, ctx, id) {
  const { user, otherId } = await startReacting(request, env, Number(id));
  await assertKidDmPair(env, user.id, [otherId]);
  const { value } = await readJson(request);
  if (!REACTIONS.includes(value)) throw new HttpError(400, "pick like or dislike.");
  await db(env).prepare(
    "INSERT INTO dm_message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(message_id, user_id) DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at",
  ).bind(Number(id), user.id, value, nowSeconds()).run();
  return json({ ok: true, mine: value });
}

async function unreact(request, env, ctx, id) {
  const { user } = await startReacting(request, env, Number(id));
  await db(env).prepare("DELETE FROM dm_message_reactions WHERE message_id = ? AND user_id = ?").bind(Number(id), user.id).run();
  return json({ ok: true, mine: null });
}

export const handleDmThreadRoutes = routesFrom([
  { path: /^\/api\/dm\/threads$/, GET: list, POST: open },
  { path: /^\/api\/dm\/threads\/([0-9]{1,15})$/, GET: read, POST: send },
  { path: /^\/api\/dm\/threads\/([0-9]{1,15})\/read$/, POST: markRead },
  { path: /^\/api\/dm\/messages\/([0-9]{1,15})\/reaction$/, PUT: react, DELETE: unreact, strict: true },
]);
