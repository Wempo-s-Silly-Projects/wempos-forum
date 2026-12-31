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

// Tools for an AI in the reader's own browser (WebMCP, navigator.modelContext):
// it can search, list what's new, and open a post or a board, as the reader.
// The texts are for the AI, so they're English.
import { api } from "../core/api.js";
import { maskedExcerpt } from "../shared/markdown-core.js";
import { BOARDS } from "../shared/boards.js";

const MOST_POSTS = 20;
const SOME_POSTS = 10;
const EXCERPT_CHARS = 280;
const QUERY_CHARS = 100;

const answer = (value) => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }] });
const limit = { type: "integer", minimum: 1, maximum: MOST_POSTS, description: `Maximum number of posts to return (default ${SOME_POSTS}).` };

const inShort = ({ id, body, board, author, createdAt, replyCount }) => ({
  id, url: `${location.origin}/posts/${id}`, board, author: author?.username ?? null, createdAt, replyCount: replyCount ?? 0,
  excerpt: maskedExcerpt(String(body ?? ""), EXCERPT_CHARS),
});
const some = ({ posts }, most) => answer(posts.slice(0, Number.isInteger(most) ? Math.min(Math.max(most, 1), MOST_POSTS) : SOME_POSTS).map(inShort));

function open(path) {
  const { href } = new URL(path, location.origin);
  location.assign(href);
  return answer(`Navigating to ${href}`);
}

const SLUGS = Object.keys(BOARDS);

export const TOOLS = [
  {
    name: "search_posts",
    description: "Search Wempo's Forum posts by text. Returns matching posts with id, URL, board, author, date, reply count, and a body excerpt.",
    inputSchema: { type: "object", required: ["query"], properties: { query: { type: "string", minLength: 1, maxLength: QUERY_CHARS, description: "Text to search for." }, limit } },
    async execute({ query, limit: most } = {}) {
      const words = typeof query === "string" ? query.trim() : "";
      if (!words || words.length > QUERY_CHARS) return answer(`query must be 1-${QUERY_CHARS} characters.`);
      return some(await api(`/api/search?q=${encodeURIComponent(words)}`), most);
    },
  },
  {
    name: "recent_posts",
    description: "List the most recently active posts across all boards of Wempo's Forum.",
    inputSchema: { type: "object", properties: { limit } },
    execute: async ({ limit: most } = {}) => some(await api("/api/posts"), most),
  },
  {
    name: "open_post",
    description: "Open a forum post (thread) by its numeric id in the current page. Returns the post URL.",
    inputSchema: { type: "object", required: ["id"], properties: { id: { type: "integer", minimum: 1, description: "The post id." } } },
    execute: async ({ id } = {}) => (Number.isSafeInteger(id) && id > 0 ? open(`/posts/${id}`) : answer("id must be a positive integer.")),
  },
  {
    name: "open_board",
    description: "Open a forum board (category) in the current page. Returns the board URL.",
    inputSchema: { type: "object", required: ["board"], properties: { board: {
      type: "string", enum: SLUGS, description: `Board slug: ${SLUGS.map((slug) => `${slug} (${BOARDS[slug].label})`).join(", ")}.`,
    } } },
    execute: async ({ board } = {}) => (SLUGS.includes(board) ? open(`/c/${board}`) : answer("Unknown board slug.")),
  },
];

/** Offers the tools until the page is left. */
export function offerTools(context) {
  const controller = new AbortController();
  for (const tool of TOOLS) {
    try {
      context.registerTool(tool, { signal: controller.signal });
    } catch (error) {
      // One the browser won't take doesn't stop the others.
      console.warn("WebMCP:", error);
    }
  }
  addEventListener("pagehide", () => controller.abort(), { once: true });
}
