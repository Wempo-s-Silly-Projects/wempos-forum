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

// The /mcp tools everybody may use. They read what a guest can read; an agent
// token reads as its member, so blocks count for it too. Spoilers are masked.
// Each tool is (env, args, { viewer, origin }) and refuses with an HttpError.
import { lobbyMessages, peopleInChat } from "../chat.js";
import { BOARDS, boardNamed } from "../core/boards.js";
import { HttpError, rateLimit } from "../core/http.js";
import { isModuleOn } from "../core/modules.js";
import { siteOrigin } from "../core/site.js";
import { maskSpoilers, maskedExcerpt } from "../core/spoilers.js";
import { canViewPost } from "../core/visibility.js";
import { newestRoots, openReplies, postRow } from "../public-posts.js";
import { LOBBY_LIMIT, POST_LIMIT, QUERY_CHARS } from "./tools.js";

const LIST_CHARS = 500;
const MOST_REPLIES = 100;

export const isoTime = (seconds) => new Date(Number(seconds) * 1000).toISOString();

/** The "limit" a caller sent, or the usual one. */
export function readLimit(sent, { most, usual }) {
  const limit = sent ?? usual;
  if (!Number.isInteger(limit) || limit < 1 || limit > most) throw new HttpError(400, `limit must be an integer from 1 to ${most}.`);
  return limit;
}

/** An id to start after, or null when there is none. */
export function readAfter(name, sent) {
  if (sent === undefined || sent === null) return null;
  if (!Number.isSafeInteger(sent) || sent < 0) throw new HttpError(400, `${name} must be an integer >= 0.`);
  return sent;
}

function shapePost(row, origin, most = Infinity) {
  const masked = maskSpoilers(row.body);
  const isCut = masked.length > most;
  return {
    id: Number(row.id),
    url: `${origin}/posts/${row.id}`,
    board: row.board || null,
    author: row.author_username || null,
    created_at: isoTime(row.created_at),
    body: isCut ? maskedExcerpt(row.body, most) : masked,
    ...(isCut ? { truncated: true } : {}),
  };
}

async function listPosts(env, args, { viewer, origin }, filter = {}) {
  const limit = readLimit(args.limit, POST_LIMIT);
  return (await newestRoots(env, viewer, { ...filter, limit })).map((row) => shapePost(row, origin, LIST_CHARS));
}

function searchPosts(env, args, caller) {
  const word = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
  if (!word || word.length > QUERY_CHARS) throw new HttpError(400, `query must be a string of 1-${QUERY_CHARS} characters.`);
  return listPosts(env, args, caller, { word });
}

function listBoard(env, args, caller) {
  if (!boardNamed(args.board)) throw new HttpError(400, `board must be one of: ${Object.keys(BOARDS).join(", ")}.`);
  return listPosts(env, args, caller, { board: args.board });
}

async function getPost(env, { id }, { viewer, origin }) {
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, "id must be an integer >= 1.");
  const row = await postRow(env, id);
  if (!row || !(await canViewPost(env, row, viewer))) throw new HttpError(404, "couldn't find that post.");
  const replies = await openReplies(env, viewer, id, MOST_REPLIES);
  return { ...shapePost(row, origin), replies: replies.map((reply) => ({ ...shapePost(reply, origin), parent_id: Number(reply.parent_id) })) };
}

/** The chat tools are gone when the chat is switched off. */
export async function assertChatOn(env, request) {
  if (!(await isModuleOn(env, "chat", request))) throw new HttpError(404, "couldn't find that.");
}

async function readLobby(env, args, { viewer, request }) {
  await assertChatOn(env, request);
  const after = readAfter("after_id", args.after_id);
  const messages = await lobbyMessages(env, viewer, after, readLimit(args.limit, LOBBY_LIMIT));
  const { count } = await peopleInChat(env, null);
  return {
    messages: messages.map(({ id, author, body, createdAt }) =>
      ({ id, author: author.username || null, role: author.role, body, created_at: createdAt })),
    online: count,
    latest_id: messages.at(-1)?.id ?? after ?? 0,
  };
}

export const READERS = Object.freeze({
  search_posts: searchPosts,
  recent_posts: (env, args, caller) => listPosts(env, args, caller),
  list_board: listBoard,
  get_post: getPost,
  lobby_read: readLobby,
});

/** Counts one read: guests by their network, an agent by its member. */
export const countRead = (env, { request, viewer }) => rateLimit(request, env, "read", viewer ? `agent:${viewer.id}` : "");

/** One of these tools for a guest, counted: { data } or { error }. This is how /a2a reads. */
export async function readAsGuest(env, request, name, args) {
  const caller = { request, viewer: null, origin: siteOrigin(env, request) };
  try {
    await countRead(env, caller);
    return { data: await READERS[name](env, args, caller) };
  } catch (error) {
    if (error instanceof HttpError) return { error: error.message };
    throw error;
  }
}
