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

// The lists robots follow:
//   GET /feed.xml              RSS: the latest public posts
//   GET /c/<board>/feed.xml    RSS: the same for one board
//   GET /sitemap.xml           every public post and board
//   GET /sitemap.xml?old=all   the files with the threads of old forums that are still packed
//   GET /sitemap.xml?old=2-1   one of them: import 2, file 1
//   GET /llms.txt              what the forum is and where to read it, for AI tools
//
// They are what a guest sees, whoever asks: cookies are never looked at.
import escapeHtml from "escape-html";
import { readBranding } from "./branding.js";
import { BOARDS, boardNamed } from "./core/boards.js";
import { boundDb, db, rows } from "./core/db.js";
import { LIVE_CACHE, PLAIN_TEXT, documentReply, noDatabase } from "./core/documents.js";
import { edgeCachedGuestText } from "./core/edge-cache.js";
import { siteOrigin, sourceUrl } from "./core/site.js";
import { hiddenAuthors } from "./core/post-cards.js";
import { maskSpoilers, maskedExcerpt, postTitle } from "./core/spoilers.js";
import { packedSitemapFiles, packedSitemapIds } from "./packed/lists.js";
import { hasPackedForums } from "./packed/store.js";
import { listedPosts } from "./posts-feed.js";
import { latestRoots } from "./public-posts.js";

const RSS_ITEMS = 20;
const RSS_EXCERPT_CHARS = 300;
// sitemaps.org's own limit for one file.
const SITEMAP_URLS = 50_000;
const BOARD_NAMES = Object.freeze(Object.keys(BOARDS));

export const feedPath = (board) => (board ? `/c/${board}/feed.xml` : "/feed.xml");
export const agentSearchOn = (env) => env.AGENT_SEARCH === "on";

const isoTime = (seconds) => new Date(Number(seconds) * 1000).toISOString();

// ---- XML ------------------------------------------------------------------------

// XML can't carry these at all, not even escaped: a post with one in it would
// break the feed for every reader.
function isXmlCharacter(character) {
  const code = character.charCodeAt(0);
  return code >= 0x20 ? code !== 0xfffe && code !== 0xffff : code === 0x09 || code === 0x0a || code === 0x0d;
}

const xml = (value) => escapeHtml([...String(value ?? "")].filter(isXmlCharacter).join(""));
const element = (name, value) => `<${name}>${xml(value)}</${name}>`;
const XML_START = '<?xml version="1.0" encoding="UTF-8"?>\n';

// ---- RSS ------------------------------------------------------------------------

const oneLine = (body) => maskedExcerpt(maskSpoilers(body).replace(/\s+/g, " ").trim(), RSS_EXCERPT_CHARS);

function rssItem(row, origin) {
  const link = `${origin}/posts/${row.id}`;
  return "<item>" + element("title", postTitle(row)) + element("link", link) +
    `<guid isPermaLink="true">${xml(link)}</guid>` +
    element("pubDate", new Date(Number(row.created_at) * 1000).toUTCString()) +
    element("dc:creator", row.author_username) + element("category", row.board) +
    element("description", oneLine(row.body)) + "</item>";
}

async function rssFeed(env, origin, board) {
  const [posts, { name, tagline }] = await Promise.all([latestRoots(env, board, RSS_ITEMS), readBranding(env)]);
  return XML_START +
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">\n<channel>' +
    element("title", board ? `${name} — ${board}` : name) + element("link", origin + (board ? `/c/${board}` : "/")) +
    element("description", tagline) +
    `<atom:link href="${xml(origin + feedPath(board))}" rel="self" type="application/rss+xml"/>` +
    "<generator>Wempo's Forum</generator>" +
    posts.map((row) => rssItem(row, origin)).join("") + "</channel>\n</rss>\n";
}

async function answerRss(request, env, path, board) {
  if (board && !boardNamed(board)) {
    return documentReply(request, "couldn't find that.\n", PLAIN_TEXT, { status: 404, cache: "public, max-age=60" });
  }
  if (!boundDb(env)) return noDatabase(request);
  const text = await edgeCachedGuestText(request, env, path, () => rssFeed(env, siteOrigin(env, request), board));
  return documentReply(request, text, "application/rss+xml; charset=utf-8", { cache: LIVE_CACHE });
}

// ---- the sitemap ------------------------------------------------------------------

const CHANGED_SQL = "MAX(p.created_at, COALESCE(p.edited_at, 0))";

// The list of posts already has every board's newest change in it, unless it
// was cut off: only then the database is asked again.
async function boardChanges(env, posts, wasCut) {
  const { sql, binds } = listedPosts(null);
  const found = wasCut
    ? await rows(db(env).prepare(`SELECT p.board, MAX(${CHANGED_SQL}) AS changed FROM posts p WHERE ${sql} GROUP BY p.board`).bind(...binds))
    : posts;
  const newest = new Map();
  for (const { board, changed } of found) newest.set(board, Math.max(newest.get(board) ?? 0, Number(changed) || 0));
  return newest;
}

async function sitemap(env, origin) {
  const { sql, binds } = listedPosts(null);
  const room = SITEMAP_URLS - BOARD_NAMES.length - 2;
  const posts = await rows(db(env).prepare(
    `SELECT p.id, p.board, ${CHANGED_SQL} AS changed FROM posts p WHERE ${sql} ORDER BY p.id DESC LIMIT ?`,
  ).bind(...binds, room));
  const changes = await boardChanges(env, posts, posts.length >= room);
  const entry = (path, changed) => `<url>${element("loc", origin + path)}${changed ? element("lastmod", isoTime(changed)) : ""}</url>`;
  // Members aren't in here: nobody asked for their profile to be advertised.
  const entries = [
    entry("/", Math.max(0, ...changes.values())),
    ...BOARD_NAMES.map((board) => entry(`/c/${board}`, changes.get(board))),
    ...posts.map(({ id, changed }) => entry(`/posts/${id}`, changed)),
  ];
  return `${XML_START}<urlset ${SITEMAP_NS}>\n${entries.join("\n")}\n</urlset>\n`;
}

const SITEMAP_NS = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

/** Old threads have files of their own (robots.txt points there), so /sitemap.xml stays as it is. Null: no such file. */
async function oldSitemap(env, origin, name) {
  if (name === "all") {
    const files = await packedSitemapFiles(env);
    const entries = files.map(({ forumId, page }) => `<sitemap>${element("loc", `${origin}/sitemap.xml?old=${forumId}-${page}`)}</sitemap>`);
    return files.length ? `${XML_START}<sitemapindex ${SITEMAP_NS}>\n${entries.join("\n")}\n</sitemapindex>\n` : null;
  }
  const [forumId, page] = name.split("-").map(Number);
  const ids = await packedSitemapIds(env, { forumId, page }, (await hiddenAuthors(env, null)).all);
  return ids && `${XML_START}<urlset ${SITEMAP_NS}>\n${ids.map((id) => `<url>${element("loc", `${origin}/posts/${id}`)}</url>`).join("\n")}\n</urlset>\n`;
}

async function answerOldSitemap(request, env, path, name) {
  const isName = name === "all" || /^[1-9]\d{0,8}-[1-9]\d{0,8}$/.test(name);
  const text = isName && await hasPackedForums(env)
    ? await edgeCachedGuestText(request, env, `${path}?old=${name}`, () => oldSitemap(env, siteOrigin(env, request), name)) : null;
  if (text === null) return documentReply(request, "couldn't find that.\n", PLAIN_TEXT, { status: 404, cache: "public, max-age=60" });
  return documentReply(request, text, "application/xml; charset=utf-8", { cache: LIVE_CACHE });
}

async function answerSitemap(request, env, path) {
  if (!boundDb(env)) return noDatabase(request);
  const old = new URL(request.url).searchParams.get("old");
  if (old !== null) return answerOldSitemap(request, env, path, old);
  const text = await edgeCachedGuestText(request, env, path, () => sitemap(env, siteOrigin(env, request)));
  return documentReply(request, text, "application/xml; charset=utf-8", { cache: LIVE_CACHE });
}

// ---- llms.txt -----------------------------------------------------------------------

function llmsText(env, origin, { name, tagline }) {
  const source = sourceUrl(env);
  const boards = BOARD_NAMES.map((board) => `- [${board}](${origin}/c/${board}): RSS ${origin}${feedPath(board)}`).join("\n");
  const search = `- Search (Markdown results, public posts only): ${origin}/.well-known/search?q={query}\n`;
  return `# ${name}

> ${tagline}

${name} is a community forum: members start topics in boards, reply and react. Everything below is public and can be read without signing in.

## Boards

${boards}

## For AI assistants and other tools

- Home: ${origin}/
${agentSearchOn(env) ? search : ""}- Markdown rendering: send \`Accept: text/markdown\` to ${origin}/, /c/<board> or /posts/<id>
- OpenAPI description of the public API: ${origin}/openapi.json
- MCP endpoint (public read tools): ${origin}/mcp
- A2A agent (read-only, JSON-RPC): ${origin}/a2a (card: ${origin}/.well-known/agent-card.json)
- How auth works: ${origin}/auth.md
- Sitemap: ${origin}/sitemap.xml
- Threads of old forums that moved here: ${origin}/sitemap.xml?old=all (404 when there are none)
- RSS feed of the latest public topics: ${origin}/feed.xml
- API catalog: ${origin}/.well-known/api-catalog
- Crawler policy: ${origin}/robots.txt (search and citation yes, model training no)
${source ? `- Source code (AGPL-3.0-or-later): ${source}\n` : ""}
## Privacy

Only public posts are ever served to tools: hidden posts, posts by banned members and private messages never are. The forum runs no ads, trackers or third-party scripts; page counts are aggregate only, with no per-visitor records. Please quote and link to posts rather than republishing them, and do not use members' posts to train models.
`;
}

const answerLlms = async (request, env) =>
  documentReply(request, llmsText(env, siteOrigin(env, request), await readBranding(env)), PLAIN_TEXT);

/** The answer for one of these addresses, or null. */
export function answerFeed(request, env, path) {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (path === "/llms.txt") return answerLlms(request, env);
  if (path === "/sitemap.xml") return answerSitemap(request, env, path);
  if (path === "/feed.xml") return answerRss(request, env, path, null);
  const board = /^\/c\/([a-z0-9-]+)\/feed\.xml$/.exec(path)?.[1];
  return board ? answerRss(request, env, path, board) : null;
}
