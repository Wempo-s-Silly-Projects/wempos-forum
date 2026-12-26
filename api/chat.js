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

// The forum's own chat room, and who's online.
//   GET    /api/chat?after=<message id>   newer messages, who's online, and your unread counts
//   POST   /api/chat {body}
//   DELETE /api/chat/:id                  admins only
//   GET    /api/presence                  who's online
//   POST   /api/presence {invisible, roster}   "still here", once a minute from a tab with no live connection
import { aiAfterWrite } from "./ai/after-write.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";
import { assertCanPublish, readSession, requireUser } from "./core/auth.js";
import { blockedIdList, viewerBlockFilterSql } from "./core/blocks.js";
import { unreadMessages } from "./core/conversations.js";
import { db, isoTime, nowSeconds, rows } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { assertNotKidAccount } from "./core/kid-limits.js";
import { bodyCapFor, isStaffViewer, jsonBytesFor, publicRole } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { normalizeBodyText } from "./core/text.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { startStaffWrite } from "./core/writers.js";
import { liveMemberIds, markPresent, pokeLiveHub } from "./live/live.js";
import { readOnline } from "./live/news.js";
import { mentionedMembers } from "./mentions.js";
import { chatMentionLabel, fanOutStatements, unreadCount } from "./notifications.js";

const MAX_MESSAGE_CHARS = 500;
const PAGE_SIZE = 50;
// A tab says it's still there once a minute.
const ONLINE_SECONDS = 300;
const IN_CHAT_SECONDS = 180;
const MAX_NAMES_IN_CHAT = 60;

// ---- who's online ------------------------------------------------------------------

/**
 * { count, members }: who was here in the last `seconds`. The count is
 * everybody; somebody in a block with the viewer isn't named.
 */
async function whoIsOnline(env, viewer, seconds) {
  const online = await readOnline(db(env), await liveMemberIds(env), nowSeconds() - seconds);
  const apart = new Set(viewer && !isStaffViewer(viewer) ? await blockedIdList(env, viewer.id) : []);
  return { count: online.length, members: online.filter((member) => !apart.has(member.id)) };
}

/** Who is in the chat room right now. Exactly that long ago is too long ago. */
export const peopleInChat = (env, viewer) => whoIsOnline(env, viewer, IN_CHAT_SECONDS - 1);

async function roster(env, viewer) {
  const now = nowSeconds();
  return { now, online: (await whoIsOnline(env, viewer, ONLINE_SECONDS)).members };
}

const readRoster = async (request, env) => json(await roster(env, (await readSession(request, env))?.user));

function readInvisible({ invisible }) {
  if (invisible === undefined) return null;
  if (invisible === true || invisible === 1) return 1;
  if (invisible === false || invisible === 0) return 0;
  throw new HttpError(400, "that presence flag is not valid.");
}

async function stillHere(request, env, ctx) {
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "write", `presence:${user.id}`);
  const body = await readJson(request);
  const invisible = readInvisible(body);
  // One request a minute instead of two: the list comes along when asked for.
  const more = body.roster === true ? await roster(env, user) : {};
  const stored = await markPresent(env, user.id, invisible);
  if (stored && invisible !== null) {
    // Other tabs hear of the change soon, not at the next one.
    const poke = pokeLiveHub(env, true);
    if (poke) ctx?.waitUntil?.(poke);
  }
  return json({ ok: true, invisible: Number(stored?.invisible ?? invisible ?? 0), ...more });
}

// ---- the room ------------------------------------------------------------------------

const shapeMessage = (row) => ({
  id: Number(row.id),
  body: row.body,
  createdAt: isoTime(row.created_at),
  author: { id: Number(row.user_id), username: row.username, role: publicRole(row.role) },
});

/** Oldest first: what came after a message, or the newest ones. */
export async function lobbyMessages(env, viewer, after = null, limit = PAGE_SIZE) {
  const apart = viewerBlockFilterSql(viewer, "c.user_id");
  const found = await rows(db(env).prepare(
    "SELECT c.id, c.body, c.created_at, c.user_id, u.username, u.role FROM chat_messages c JOIN users u ON u.id = c.user_id " +
      `WHERE c.id > ? AND NOT ${ACTIVE_BAN_SQL("c.user_id")}${apart} ORDER BY c.id ${after === null ? "DESC" : "ASC"} LIMIT ?`,
  ).bind(after ?? 0, ...(apart ? [viewer.id, viewer.id] : []), limit));
  return (after === null ? found.toReversed() : found).map(shapeMessage);
}

/** Stores a message and tells whoever it mentions. The caller checks that this author may write. */
export async function postToLobby(env, user, text) {
  const cut = String(normalizeBodyText(text) ?? "").trim().slice(0, bodyCapFor(user.role, MAX_MESSAGE_CHARS));
  const body = applyWordFilter(cut, filterWords(env));
  if (!body) fail(400, "write_message");
  const now = nowSeconds();
  const stored = await db(env).prepare(
    `INSERT INTO chat_messages (user_id, body, created_at) VALUES (?1, ?2, ?3)
     RETURNING id, body, created_at, user_id, (SELECT role FROM users WHERE id = ?1) AS role`,
  ).bind(user.id, body, now).first();
  try {
    const pings = fanOutStatements(db(env), await mentionedMembers(env, body, user.id), {
      targetPostId: null, replyId: null, now, label: chatMentionLabel(user.username), kind: "chat_mention",
    });
    if (pings.length) await db(env).batch(pings);
  } catch (error) {
    // The message is up; a missed ping is no reason to say it isn't.
    console.error("telling who a chat message mentions failed:", error?.message ?? error);
  }
  return shapeMessage({ ...stored, username: user.username });
}

function readCursor(request) {
  const after = new URL(request.url).searchParams.get("after");
  if (!after) return null;
  if (!/^[0-9]{1,15}$/.test(after)) throw new HttpError(400, "that chat cursor is invalid.");
  return Number(after);
}

async function read(request, env) {
  const after = readCursor(request);
  const user = (await readSession(request, env).catch(() => null))?.user;
  const messages = await lobbyMessages(env, user, after);
  const { count, members } = await peopleInChat(env, user);
  const byName = members.toSorted((a, b) => (a.username < b.username ? -1 : 1));
  return json({
    messages,
    lastId: messages.at(-1)?.id ?? after ?? 0,
    online: count,
    onlineMembers: byName.slice(0, MAX_NAMES_IN_CHAT),
    dmUnread: user ? (await unreadMessages(env, user.id)).total : 0,
    bellUnread: user ? await unreadCount(env, user.id, user.role) : 0,
  });
}

async function send(request, env, ctx) {
  const { user } = await requireUser(request, env);
  await assertCanPublish(env, user.id);
  await assertNotKidAccount(env, user.id);
  await rateLimit(request, env, "write", `chat:${user.id}`);
  const { body } = await readJson(request, jsonBytesFor(user.role));
  const message = await postToLobby(env, user, body);
  aiAfterWrite(env, request, ctx, { kind: "chat", id: message.id, body: message.body });
  return json({ message }, 201);
}

/** Deleting one that is already gone is fine: two admins can press it at once. */
export async function deleteLobbyMessage(request, env, ctx, id) {
  await startStaffWrite(request, env, "");
  await db(env).prepare("DELETE FROM chat_messages WHERE id = ?").bind(Number(id)).run();
  return json({ ok: true });
}

export const handleChatRoutes = routesFrom([
  { path: /^\/api\/chat$/, GET: read, POST: send },
  { path: /^\/api\/chat\/([0-9]{1,15})$/, DELETE: deleteLobbyMessage, strict: true },
  { path: /^\/api\/presence$/, GET: readRoster, POST: stillHere },
]);
