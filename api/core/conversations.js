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

// Private conversations: a chat between two members, or a group of up to ten.
// What their routes share: who is in one, which messages somebody may read,
// and how many of those are unread.
//
// A message by a banned member, or by someone in a block with the reader, is
// left out when it is read. Nothing is written, so it comes back when the ban
// or the block ends.
import { applyWordFilter } from "../filter.js";
import { filterWords } from "../filterstore.js";
import { assertCanPublish } from "./auth.js";
import { blockPairSql } from "./blocks.js";
import { db, isoTime, rows } from "./db.js";
import { HttpError, fail, rateLimit, readJson } from "./http.js";
import { bodyCapFor, jsonBytesFor, publicRole } from "./roles.js";
import { normalizeBodyText } from "./text.js";
import { ACTIVE_BAN_SQL } from "./visibility.js";

const MAX_MESSAGE_CHARS = 1000;
const MAX_PREVIEW_CHARS = 80;
const PICTURE_MESSAGE = /^\[img:[0-9a-f-]{36}\]$/;

/** The body of a message that is a picture. Only an upload may write one. */
export const pictureMessage = (id) => `[img:${id}]`;

/** The id of the picture that message m shows, or null. */
export const PICTURE_ID_SQL = "CASE WHEN m.body = '[img:' || substr(m.body, 6, 36) || ']' THEN substr(m.body, 6, 36) END";

/** "?1 may read message m". */
export const READABLE_SQL = `NOT ${ACTIVE_BAN_SQL("m.user_id")} AND NOT ${blockPairSql("?1", "m.user_id")}`;

export const shapeMember = (row) => ({ id: Number(row.id), username: row.username, role: publicRole(String(row.role ?? "")) });

export const shapeMessage = (row, viewerId) => ({
  id: Number(row.id),
  body: row.body,
  authorId: Number(row.user_id),
  authorUsername: row.author_username,
  mine: Number(row.user_id) === viewerId,
  createdAt: isoTime(row.created_at),
});

export const preview = (body) => String(body ?? "").trim().slice(0, MAX_PREVIEW_CHARS);

/** The message a page of older ones starts before, or null for the newest page. */
export function olderThan(request) {
  const id = Number(new URL(request.url).searchParams.get("after") || 0);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// ---- who is in it ----------------------------------------------------------------

/**
 * The chat for one of its two members: its other member, and whether anything
 * keeps the two apart. Null for anyone else, and when there's no such chat.
 */
export async function findThread(env, id, viewerId) {
  const row = await db(env).prepare(
    `SELECT t.id, t.user_a = ?2 AS is_a, u.id AS other_id, u.username, u.role,
       ${ACTIVE_BAN_SQL("u.id")} AS banned, ${blockPairSql("?2", "u.id")} AS blocked
     FROM dm_threads t JOIN users u ON u.id = CASE WHEN t.user_a = ?2 THEN t.user_b ELSE t.user_a END
     WHERE t.id = ?1 AND ?2 IN (t.user_a, t.user_b)`,
  ).bind(Number(id), viewerId).first();
  if (!row) return null;
  return {
    id: Number(row.id),
    other: shapeMember({ ...row, id: row.other_id }),
    myUnread: Number(row.is_a) ? "unread_a" : "unread_b",
    theirUnread: Number(row.is_a) ? "unread_b" : "unread_a",
    isBlocked: Boolean(Number(row.blocked)),
    isOtherHidden: Boolean(Number(row.banned) || Number(row.blocked)),
  };
}

export const requireThread = async (env, id, viewerId) => (await findThread(env, id, viewerId)) ?? fail(404, "conversation_missing");

/** The group for one of its members. Anyone else gets the 404 of a group that isn't there. */
export async function requireGroup(env, id, viewerId) {
  const row = await db(env).prepare(
    "SELECT g.id, g.name, g.creator_id FROM dm_groups g JOIN dm_group_members gm ON gm.group_id = g.id AND gm.user_id = ?2 WHERE g.id = ?1",
  ).bind(Number(id), viewerId).first();
  if (!row) fail(404, "conversation_missing");
  return { id: Number(row.id), name: row.name, creatorId: row.creator_id === null ? null : Number(row.creator_id) };
}

/** Who shows as a member of these groups, by group: banned members don't. */
export async function groupMembers(env, groupIds) {
  const found = await rows(db(env).prepare(
    `SELECT gm.group_id, u.id, u.username, u.role FROM dm_group_members gm JOIN users u ON u.id = gm.user_id
     WHERE gm.group_id IN (SELECT value FROM json_each(?)) AND NOT ${ACTIVE_BAN_SQL("u.id")} ORDER BY u.username_key`,
  ).bind(JSON.stringify(groupIds)));
  return new Map(groupIds.map((id) => [id, found.filter((row) => Number(row.group_id) === id).map(shapeMember)]));
}

// ---- unread ------------------------------------------------------------------------

// A conversation stores how many of the newest messages by others are unread.
// Of those, only the ones the viewer may read count.
const unreadSql = (kind, messages, conversation, mine) => `
  SELECT '${kind}' AS kind, r.id, SUM(r.readable) AS unread FROM (
    SELECT m.${conversation} AS id, mine.unread, CASE WHEN ${READABLE_SQL} THEN 1 ELSE 0 END AS readable,
      ROW_NUMBER() OVER (PARTITION BY m.${conversation} ORDER BY m.id DESC) AS place
    FROM (${mine}) mine JOIN ${messages} m ON m.${conversation} = mine.id WHERE mine.unread > 0 AND m.user_id <> ?1
  ) r WHERE r.place <= r.unread GROUP BY r.id`;

const UNREAD_SQL = [
  unreadSql("threads", "dm_messages", "thread_id",
    "SELECT id, CASE WHEN user_a = ?1 THEN unread_a ELSE unread_b END AS unread FROM dm_threads WHERE user_a = ?1 OR user_b = ?1"),
  unreadSql("groups", "dm_group_messages", "group_id", "SELECT group_id AS id, unread FROM dm_group_members WHERE user_id = ?1"),
].join(" UNION ALL ");

/** { threads, groups, total }: a member's unread messages, the first two by conversation id. */
export async function unreadMessages(env, viewerId) {
  const found = await rows(db(env).prepare(UNREAD_SQL).bind(viewerId));
  const of = (kind) => new Map(found.filter((row) => row.kind === kind).map((row) => [Number(row.id), Number(row.unread)]));
  return { threads: of("threads"), groups: of("groups"), total: found.reduce((sum, row) => sum + Number(row.unread), 0) };
}

// ---- writing ------------------------------------------------------------------------

/** May this member write messages now? Everything here shares one limit per member. */
export async function assertCanMessage(request, env, user, scope = "write") {
  await assertCanPublish(env, user.id);
  await rateLimit(request, env, scope, `dm:${user.id}`);
}

/** The text of a message to send. */
export async function readMessageText(request, env, user) {
  const { body } = await readJson(request, jsonBytesFor(user.role));
  const cut = String(normalizeBodyText(body) ?? "").trim().slice(0, bodyCapFor(user.role, MAX_MESSAGE_CHARS));
  const text = applyWordFilter(cut, filterWords(env));
  if (!text) fail(400, "write_something");
  if (PICTURE_MESSAGE.test(text)) throw new HttpError(400, "that message is not valid.");
  return text;
}

/** "Member ?2 is in group ?1". */
export const IN_GROUP_SQL = "EXISTS (SELECT 1 FROM dm_group_members WHERE group_id = ?1 AND user_id = ?2)";

/** Stores a message and counts it as unread for the others: the first statement returns its id. */
export const threadMessageStatements = (database, thread, userId, body, now) => [
  database.prepare("INSERT INTO dm_messages (thread_id, user_id, body, created_at) VALUES (?, ?, ?, ?) RETURNING id").bind(thread.id, userId, body, now),
  database.prepare(`UPDATE dm_threads SET ${thread.theirUnread} = ${thread.theirUnread} + 1 WHERE id = ?`).bind(thread.id),
];

/** The same for a group. Somebody taken out of it meanwhile sends nothing. */
export const groupMessageStatements = (database, group, userId, body, now) => [
  database.prepare(`INSERT INTO dm_group_messages (group_id, user_id, body, created_at) SELECT ?1, ?2, ?3, ?4 WHERE ${IN_GROUP_SQL} RETURNING id`)
    .bind(group.id, userId, body, now),
  database.prepare(`UPDATE dm_group_members SET unread = unread + 1 WHERE group_id = ?1 AND user_id <> ?2 AND ${IN_GROUP_SQL}`).bind(group.id, userId),
];

/** Runs those statements, after any that belong with them, and answers with the message. */
export async function sendMessage(env, user, body, now, messageStatements, first = []) {
  const results = await db(env).batch([...first, ...messageStatements]);
  const { id } = results[first.length].results[0] ?? fail(404, "conversation_missing");
  return { message: shapeMessage({ id, body, user_id: user.id, author_username: user.username, created_at: now }, user.id) };
}
