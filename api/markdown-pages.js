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

// The pages an automated reader can have as markdown: the home page, a board
// and a post with its replies. It asks with "Accept: text/markdown". Only what
// a guest may read is in them, and spoilers stay masked: there is no click to
// open one here.
import { siteName } from "./branding.js";
import { BOARDS, boardNamed } from "./core/boards.js";
import { boundDb } from "./core/db.js";
import { LIVE_CACHE, MARKDOWN, documentReply, noDatabase } from "./core/documents.js";
import { edgeCachedGuestText } from "./core/edge-cache.js";
import { siteOrigin } from "./core/site.js";
import { maskSpoilers, postTitle } from "./core/spoilers.js";
import { canViewPost } from "./core/visibility.js";
import { agentSearchOn } from "./feeds.js";
import { latestRoots, openReplies, postRow, replyCountsOf } from "./public-posts.js";

const LIST_LENGTH = 30;
const MOST_REPLIES = 500;

// ---- who wants markdown -------------------------------------------------------------

// How much the Accept header wants exactly this type: 0 (not named) to 1.
function wish(accept, type) {
  const wishes = accept.toLowerCase().split(",").map((part) => part.split(";").map((text) => text.trim()))
    .filter(([name]) => name === type)
    .map(([, ...params]) => Number(params.find((param) => param.startsWith("q="))?.slice(2) ?? 1));
  return Math.max(0, ...wishes.filter(Number.isFinite));
}

export function wantsMarkdown(request) {
  const accept = request.headers.get("Accept") ?? "";
  const markdown = wish(accept, "text/markdown");
  return markdown > 0 && markdown >= wish(accept, "text/html");
}

/** Which page with a markdown version this is ({ home }, { board } or { post }), or null. */
export function markdownPageAt(path) {
  if (path === "/") return { home: true };
  const [, kind, name] = /^\/(c|posts)\/([a-z0-9-]+)$/.exec(path) ?? [];
  if (kind === "c") return { board: name };
  return kind === "posts" && /^[0-9]+$/.test(name) ? { post: Number(name) } : null;
}

// ---- writing it -----------------------------------------------------------------------

const isoTime = (seconds) => new Date(Number(seconds) * 1000).toISOString();
const escaped = (text) => String(text).replace(/[\\`*_[\]<>|#]/g, "\\$&");
const memberLink = (name, origin) => `[${escaped(name)}](${origin}/users/${encodeURIComponent(name)})`;

// A line that would start a heading, a quote, HTML, a code fence or a rule
// gets a backslash, so a post can't fake a "## Replies" of its own.
const OPENS_A_BLOCK = /^ {0,3}(?:[#><]|```|~~~|[-*_=][-*_=\s]*$)/;
const safeBody = (body) => maskSpoilers(body).split("\n")
  .map((line) => (OPENS_A_BLOCK.test(line) ? line.replace(/^ {0,3}/, "$&\\") : line)).join("\n");

async function postList(env, board, origin) {
  const posts = await latestRoots(env, board, LIST_LENGTH);
  if (!posts.length) return "_No public posts yet._";
  const counts = await replyCountsOf(env, null, posts);
  return posts.map((row) => {
    const replies = counts.get(Number(row.id));
    return `- [${escaped(postTitle(row))}](${origin}/posts/${row.id}) — by ${memberLink(row.author_username, origin)} ` +
      `in [${row.board}](${origin}/c/${row.board}) · ${replies} ${replies === 1 ? "reply" : "replies"} · ${isoTime(row.created_at)}`;
  }).join("\n");
}

const homePage = async (env, origin) => `# ${await siteName(env)}

A community forum. This is the markdown rendering of ${origin}/ for automated readers.

## Boards

${Object.keys(BOARDS).map((board) => `- [${board}](${origin}/c/${board})`).join("\n")}

## Recent public posts

${await postList(env, null, origin)}

## More

- Sitemap: ${origin}/sitemap.xml
- API description: ${origin}/openapi.json
- MCP endpoint: ${origin}/mcp
- A2A agent card: ${origin}/.well-known/agent-card.json
- Auth notes: ${origin}/auth.md
`;

const boardPage = async (env, board, origin) => `# ${await siteName(env)} — ${board}

Recent public posts in the ${board} board (${origin}/c/${board}).

${await postList(env, board, origin)}
`;

function replyList(postId, replies, origin) {
  if (!replies.length) return "## Replies (0)\n\n_No public replies._\n";
  const answersTo = Map.groupBy(replies, (row) => Number(row.parent_id));
  const block = (row, heading) =>
    `${heading}${escaped(row.author_username)} · ${isoTime(row.created_at)} · ${origin}/posts/${row.id}\n\n${safeBody(row.body)}\n`;
  const blocks = (answersTo.get(postId) ?? []).flatMap((reply) =>
    [block(reply, "### "), ...(answersTo.get(Number(reply.id)) ?? []).map((answer) => block(answer, "#### ↳ "))]);
  return `## Replies (${replies.length})\n\n${blocks.join("\n")}`;
}

async function postPage(env, id, origin) {
  const row = Number.isSafeInteger(id) && id > 0 ? await postRow(env, id) : null;
  if (!row || !(await canViewPost(env, row, null))) return null;
  const replies = await openReplies(env, null, id, MOST_REPLIES);
  return `# ${escaped(postTitle(row))}

- Author: ${memberLink(row.author_username, origin)}
- Board: [${row.board}](${origin}/c/${row.board})
- Posted: ${isoTime(row.created_at)}${row.edited_at ? ` (edited ${isoTime(row.edited_at)})` : ""}
- URL: ${origin}/posts/${row.id}${row.parent_id ? `\n- In reply to: ${origin}/posts/${row.parent_id}` : ""}

---

${safeBody(row.body)}

---

${replyList(id, replies, origin)}`;
}

// ---- answering ---------------------------------------------------------------------------

// Cloudflare's "Search for Agents" answers this address, on the live site
// only: AGENT_SEARCH="on" says it is there.
const searchHint = (origin) => `---
agent:
  instructions: "Use this search API to find relevant content across this site with keywords or natural-language queries, instead of crawling individual pages. Results are returned in Markdown."
  endpoint: "${origin}/.well-known/search?q={query}"
  method: "GET"
  documentation: "https://developers.cloudflare.com/ai-search/how-to/search-for-agents/"
---

`;

export const markdownReply = (request, text, options) => documentReply(request, text, MARKDOWN, {
  cache: LIVE_CACHE, ...options, headers: { Vary: "Accept", ...options?.headers },
});

function writePage(env, page, origin) {
  if (page.home) return homePage(env, origin);
  if (page.board) return boardNamed(page.board) ? boardPage(env, page.board, origin) : null;
  return postPage(env, page.post, origin);
}

/** The markdown version of a page. `headers` go on the home page. */
export async function answerMarkdownPage(request, env, path, headers) {
  const page = markdownPageAt(path);
  if (!page) return null;
  if (!boundDb(env)) return noDatabase(request);
  const origin = siteOrigin(env, request);
  const text = await edgeCachedGuestText(request, env, `/md${path}`, () => writePage(env, page, origin));
  if (text === null) {
    return markdownReply(request, "# Not found\n\nNo public page exists at this address.\n", { status: 404, cache: "no-store" });
  }
  return markdownReply(request, (agentSearchOn(env) ? searchHint(origin) : "") + text, page.home ? { headers } : {});
}
