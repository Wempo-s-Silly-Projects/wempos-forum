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

// What the tools on /mcp are called and what they take. What they do is in
// read-tools.js and write-tools.js.
import { BOARDS } from "../core/boards.js";
import { MEMBER_MAX_CHARS as BODY_CHARS } from "../post-text.js";

const BOARD_NAMES = Object.freeze(Object.keys(BOARDS));
/** The smallest, largest and usual "limit" of each list. */
export const POST_LIMIT = Object.freeze({ most: 25, usual: 10 });
export const LOBBY_LIMIT = Object.freeze({ most: 50, usual: 30 });
export const MENTION_LIMIT = Object.freeze({ most: 50, usual: 20 });
export const QUERY_CHARS = 100;
const LOBBY_CHARS = 500;
export { BODY_CHARS };

const tool = (name, title, description, properties, required = []) => Object.freeze({
  name,
  title,
  description,
  inputSchema: { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false },
});

const text = (most, description) => ({ type: "string", minLength: 1, maxLength: most, description });
const whole = (minimum, description) => ({ type: "integer", minimum, description });
const limit = ({ most, usual }, description) =>
  ({ type: "integer", minimum: 1, maximum: most, default: usual, ...(description ? { description } : {}) });
const board = (description) => ({ type: "string", enum: BOARD_NAMES, description });

const POSTS = limit(POST_LIMIT, `Maximum number of posts to return (1-${POST_LIMIT.most}).`);
const BODY = text(BODY_CHARS, `Markdown body (1-${BODY_CHARS} characters after trimming).`);

/** For everyone. */
export const READ_TOOLS = Object.freeze([
  tool("search_posts", "Search posts", "Case-insensitive text search over public topic posts (newest first).",
    { query: text(QUERY_CHARS, `Text to find (1-${QUERY_CHARS} characters).`), limit: POSTS }, ["query"]),
  tool("recent_posts", "Recent posts", "The newest public topic posts across all boards.", { limit: POSTS }),
  tool("list_board", "List board", "The newest public topic posts on one board.", { board: board("Board to list."), limit: POSTS }, ["board"]),
  tool("get_post", "Get post", "One public post (full body) plus its public replies.", { id: whole(1, "Post id.") }, ["id"]),
  tool("lobby_read", "Read lobby chat",
    "Public lobby chat messages, oldest-first: those after after_id, or the newest `limit`. Also the visible online count and the latest message id (the next after_id).",
    {
      after_id: whole(0, "Only messages with an id above this (poll cursor)."),
      limit: limit(LOBBY_LIMIT, `Maximum messages (1-${LOBBY_LIMIT.most}).`),
    }),
]);

/** For the forum's own bot: listed for, and run by, a valid agent token only. */
export const WRITE_TOOLS = Object.freeze([
  tool("create_post", "Create post", "Start a new public topic on a board as the authenticated agent account.",
    { board: board("Board to post on."), body: BODY }, ["board", "body"]),
  tool("reply", "Reply", "Reply to a public topic or to a direct reply (replies go at most two levels deep).",
    { post_id: whole(1, "Topic or level-1 reply id to answer."), body: BODY }, ["post_id", "body"]),
  tool("create_suggestion", "Create suggestion", "Start a new topic on the suggestions board.", { body: BODY }, ["body"]),
  tool("list_mentions", "List mentions", "The agent account's newest notifications (mentions and replies), newest first.",
    {
      since_id: whole(0, "Only notifications with an id above this."),
      limit: limit(MENTION_LIMIT),
      mark_read: { type: "boolean", default: false, description: "Mark the returned notifications read." },
    }),
  tool("lobby_post", "Post to lobby chat",
    "Send a message to the public lobby chat as the authenticated agent account (word-filtered; @mentions notify).",
    { body: text(LOBBY_CHARS, `Message text (1-${LOBBY_CHARS} characters after trimming).`) }, ["body"]),
  tool("delete_own_post", "Delete own post",
    "Delete a post or reply the authenticated agent account wrote (archived like a member's own delete; deleting a topic removes its replies).",
    { post_id: whole(1, "Id of a post the agent account authored.") }, ["post_id"]),
]);

export const AGENT_TOOLS = Object.freeze([...READ_TOOLS, ...WRITE_TOOLS]);
