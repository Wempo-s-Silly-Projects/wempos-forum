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

// Agent discovery surface: everything an automated reader needs to find and
// read the forum's PUBLIC content, served by the worker ahead of the SPA
// assets fallback (which would otherwise answer every unknown path with
// index.html). Every document here describes only what really exists:
//   GET /robots.txt                        crawler policy + Sitemap line
//   GET /sitemap.xml                       sitemaps.org urlset, built from D1
//   (RSS feeds + /llms.txt live in api/feeds.ts, v5.34)
//   GET /.well-known/api-catalog           RFC 9727 linkset
//   GET /openapi.json                      OpenAPI 3.1 for the public reads
//   GET /auth.md                           how auth actually works (no OAuth)
//   GET /.well-known/mcp/server-card.json  the /mcp endpoint's card
//   GET /.well-known/agent-card.json       the /a2a endpoint's A2A agent card
//   GET /.well-known/agent-skills/index.json + published SKILL.md artifact
//   Accept: text/markdown on /, /c/<slug>, /posts/<id>  markdown renderings
//
// Visibility law: a post is public only when visibility = 'public' AND its
// author has no active ban AND every ancestor passes the same test. List
// queries carry it in SQL (banFilterSql is the one active-ban predicate);
// the single-post read goes through canViewPost with a guest viewer.
//
// Self-hosting (v5.17.0): every absolute URL is built on siteOrigin(env,
// request) — the configured SITE_ORIGIN, else the request's own origin.
import { forumDb } from "./core/forum-db.ts";
import escapeHtml from "escape-html";
import { BOARD_VALUES } from "./boards.ts";
import { banFilterSql } from "./posts-feed.ts";
import { conditionalResponse } from "./core/conditional.ts";
import { securityHeaders } from "./core/http.ts";
import { canViewPost } from "./core/visibility.ts";
import { maskSpoilers, maskedExcerpt } from "./core/spoilers.ts";
import { accountsOrigin, siteOrigin } from "./core/site.ts";
import { siteName } from "./branding.ts";
import { PROFILE_HEADER_STYLES } from "../constants.ts";
import { unlistedFilterSql } from "./core/unlisted.ts";
import { agentCard } from "./a2a.ts";
import { edgeCachedGuestText } from "./core/edge-cache.ts";
import { MCP_PROTOCOL_VERSIONS } from "./mcp.ts";

const README_URL = "https://github.com/Wempo-s-Silly-Projects/wempos-forum#readme";
const DEFAULT_VERSION = "4.4.0";
const SITEMAP_URL_CAP = 50000;
const MARKDOWN_FEED_LIMIT = 30;
const MARKDOWN_REPLY_LIMIT = 500;
const AGENT_SKILLS_SCHEMA = "https://schemas.agentskills.io/discovery/0.2.0/schema.json";
const AGENT_SKILL_PATH = "/.well-known/agent-skills/wempos-forum-public-api/SKILL.md";
const AGENT_SKILL_DIGEST = "sha256:653ef292c752f997c94dfaf184327e39c56a3655d63b5473191c20bf9489ca32";
const AGENT_SKILL_MD = "---\nname: wempos-forum-public-api\ndescription: Read public Wempo's Forum boards, posts, search results, and feeds using its unauthenticated HTTP API or MCP read tools.\n---\n\n# Wempo's Forum public API\n\nUse this skill when asked to find, read, or summarise public content on Wempo's Forum: https://wempos-forum.com.\n\n## Access rules\n\n- Public reads do not require an account, session, API key, or bearer token.\n- Use only the public read surfaces below. Do not attempt to create posts, replies, chat messages, or other writes.\n- Hidden posts and content by banned members are excluded by the service. Do not try to infer or retrieve content that the service does not expose.\n\n## HTTP API\n\n- `GET /api/posts` returns recent public threads. It accepts optional `board` and `before` pagination parameters.\n- `GET /api/posts/{id}` reads one public post.\n- `GET /api/posts/{id}/replies` reads its public replies.\n- `GET /api/search?q={query}` searches public forum content.\n- `GET /api/version` reports the deployed service version.\n- `GET /feed.xml` provides the latest public topics; `GET /c/{board}/feed.xml` provides a board feed.\n- Send `Accept: text/markdown` when requesting `/`, `/c/{slug}`, or `/posts/{id}` to receive a Markdown rendering.\n\n## MCP\n\nThe Streamable HTTP MCP endpoint is `https://wempos-forum.com/mcp`. Its public read tools are:\n\n- `search_posts` with `{ \"query\": \"...\" }`\n- `recent_posts` with `{ \"limit\": 10 }`\n- `list_board` with `{ \"board\": \"lobby\", \"limit\": 10 }`\n- `get_post` with `{ \"id\": 123 }`\n- `lobby_read` with `{ \"after_id\": 0, \"limit\": 20 }`\n\nUse only these read tools. Do not call token-gated write tools. No public agent registration or token-issuance endpoint exists.\n\n## Discovery\n\n- `https://wempos-forum.com/robots.txt` describes crawler policy.\n- `https://wempos-forum.com/sitemap.xml` lists public threads and boards.\n- `https://wempos-forum.com/openapi.json` describes the public read API.\n- `https://wempos-forum.com/.well-known/mcp/server-card.json` describes the MCP service.\n- `https://wempos-forum.com/.well-known/agent-card.json` is the A2A agent card for the read-only `/a2a` agent.\n";
const AGENT_SKILLS_INDEX = {
  "$schema": AGENT_SKILLS_SCHEMA,
  skills: [{
    name: "wempos-forum-public-api",
    type: "skill-md",
    description: "Read public Wempo's Forum boards, posts, search results, and feeds using its unauthenticated HTTP API or MCP read tools.",
    url: AGENT_SKILL_PATH,
    digest: AGENT_SKILL_DIGEST,
  }],
};
const TITLE_MAX = 100;
// Edge-cacheable: DB-backed renderings (sitemap, markdown) briefly, the
// static documents longer, so repeat hits are served without a D1 read.
const FEED_CACHE = "public, max-age=60, s-maxage=300";
const DOC_CACHE = "public, max-age=300, s-maxage=3600";
const MCP_TOOL_NAMES = ["search_posts", "recent_posts", "list_board", "get_post", "lobby_read"];
// Token-gated (api/mcp.ts WRITE_TOOLS): listed by name for discovery only;
// tools/list shows them solely to a valid bearer.
const MCP_WRITE_TOOL_NAMES = ["create_post", "reply", "create_suggestion", "list_mentions", "lobby_post", "delete_own_post"];

export const DISCOVERY_LINK_HEADER =
  '</.well-known/api-catalog>; rel="api-catalog", ' +
  '</openapi.json>; rel="service-desc"; type="application/openapi+json", ' +
  "<" + README_URL + '>; rel="service-doc", ' +
  '</auth.md>; rel="describedby"; type="text/markdown"';

// ---- visibility SQL ------------------------------------------------------

const PUBLIC_ROOT_WHERE =
  "p.parent_id IS NULL AND p.visibility = 'public' AND " + banFilterSql("p") + unlistedFilterSql("p.id");

// Public replies under one target (bound twice, both slots = target id):
// direct children, plus grandchildren whose middle post is itself public and
// unbanned. The target's own chain is checked by canViewPost before this runs.
// Two UNION ALL halves, not `r.parent_id = ? OR l1.parent_id = ?`: an OR
// across two joined tables can't use idx_posts_parent_replies and read the
// whole posts table on every call (12-17 D1 free-tier outage).
const REPLY_COLUMNS = "SELECT r.id AS id, r.parent_id AS parent_id, r.body AS body, r.created_at AS created_at, " +
  "r.edited_at AS edited_at, u.username AS author_username ";
const PUBLIC_REPLY_WHERE = "r.visibility = 'public' AND " + banFilterSql("r");
const PUBLIC_MIDDLE_WHERE = "l1.visibility = 'public' AND " + banFilterSql("l1");
export const PUBLIC_REPLIES_SQL =
  REPLY_COLUMNS + "FROM posts r JOIN users u ON u.id = r.author_id " +
  "WHERE r.parent_id = ? AND " + PUBLIC_REPLY_WHERE + " " +
  "UNION ALL " +
  REPLY_COLUMNS + "FROM posts l1 JOIN posts r ON r.parent_id = l1.id JOIN users u ON u.id = r.author_id " +
  "WHERE l1.parent_id = ? AND " + PUBLIC_MIDDLE_WHERE + " AND " + PUBLIC_REPLY_WHERE + " " +
  "ORDER BY created_at ASC, id ASC LIMIT " + MARKDOWN_REPLY_LIMIT;

// Same reply visibility as above, counted per root for the feed listings:
// direct replies + grandchildren under a public, unbanned middle reply, each
// half driven by idx_posts_parent_replies. `extraWhere` (v5.32) appends a
// caller's own predicate on rc (the counted reply) / rl (its parent) — the
// page head adds the viewer's block filter. It is placed in BOTH halves, so
// a caller binds its values twice (see seo.ts / tags.ts).
export function publicReplyCountSql(extraWhere = "") {
  const replyOk = "rc.visibility = 'public' AND " + banFilterSql("rc") + extraWhere;
  return "((SELECT COUNT(*) FROM posts rc JOIN posts rl ON rl.id = rc.parent_id " +
    "WHERE rc.parent_id = p.id AND rl.id = p.id AND " + replyOk + ") + " +
    "(SELECT COUNT(*) FROM posts rl JOIN posts rc ON rc.parent_id = rl.id " +
    "WHERE rl.parent_id = p.id AND rl.visibility = 'public' AND " + banFilterSql("rl") + " AND " + replyOk + "))";
}

export const PUBLIC_REPLY_COUNT_SQL = publicReplyCountSql();

export const SITEMAP_POSTS_SQL =
  "SELECT p.id, p.board, MAX(p.created_at, COALESCE(p.edited_at, 0)) AS lastmod FROM posts p " +
  "WHERE " + PUBLIC_ROOT_WHERE + " ORDER BY p.id DESC LIMIT ?";

// v5.96.0 B4: each board's latest public activity (the same public-root
// created/edited time the thread entries use, so a hidden or banned post
// never moves a date). Member profiles are no longer listed (privacy: the
// sitemap does not advertise members to crawlers).
export const SITEMAP_BOARD_LASTMOD_SQL =
  "SELECT p.board, MAX(MAX(p.created_at, COALESCE(p.edited_at, 0))) AS lastmod FROM posts p " +
  "WHERE " + PUBLIC_ROOT_WHERE + " GROUP BY p.board";

// Exported (v5.34): the RSS feeds (api/feeds.ts) page the same SQL.
type Row = Record<string, unknown>;
type DocumentRoute = (request: Request, env: Env, origin: string) => Response | Promise<Response>;
interface RespondOptions { status?: number; cache?: string; extra?: Record<string, string> }
export type MarkdownTarget = { kind: "home" } | { kind: "board"; board: string } | { kind: "post"; id: number };

// Cost work (2026-12): left alone, SQLite picked idx_posts_feed, computed
// both reply counts for EVERY public root and sorted them all (~5,000 rows
// read per feed). INDEXED BY pins the (parent_id, visibility[, board],
// last_activity_at DESC, id DESC) index from migration 0150: SQLite walks
// it in feed order, filters as it goes, stops at LIMIT, and computes the
// correlated reply counts only for the rows it returns. Same WHERE, same
// ORDER BY, same binds ([board,] limit), so the same rows in the same order.
export function feedSql(withBoard: boolean): string {
  const index = withBoard ? "idx_posts_root_board_activity" : "idx_posts_root_activity";
  return "SELECT p.id, p.body, p.board, p.created_at, u.username AS author_username, " +
    PUBLIC_REPLY_COUNT_SQL + " AS reply_count FROM posts p INDEXED BY " + index +
    " JOIN users u ON u.id = p.author_id " +
    "WHERE " + PUBLIC_ROOT_WHERE + (withBoard ? " AND p.board = ?" : "") +
    " ORDER BY p.last_activity_at DESC, p.id DESC LIMIT ?";
}

export const POST_ROW_SQL =
  "SELECT p.id, p.author_id, p.parent_id, p.body, p.visibility, p.board, p.created_at, p.edited_at, " +
  "u.username AS author_username FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id = ? LIMIT 1";

// ---- response helpers ----------------------------------------------------

// Successful documents carry a content-hash ETag and answer a matching
// If-None-Match with 304 (api/core/conditional.ts); errors carry none.
function respond(
  request: Request, body: string, contentType: string, { status = 200, cache = DOC_CACHE, extra = {} }: RespondOptions = {},
) {
  const headers = securityHeaders(new Headers(extra));
  headers.set("Content-Type", contentType);
  headers.set("Cache-Control", cache);
  headers.set("Access-Control-Allow-Origin", "*");
  if (status === 200) return conditionalResponse(request, body, headers);
  const isHead = request.method.toUpperCase() === "HEAD";
  return new Response(isHead ? null : body, { status, headers });
}

function jsonDoc(request: Request, data: unknown, contentType: string) {
  return respond(request, JSON.stringify(data, null, 2), contentType);
}

const MARKDOWN_TYPE = "text/markdown; charset=utf-8";

function markdownReply(request: Request, body: string, status = 200, path = "") {
  const extra: Record<string, string> = { Vary: "Accept" };
  if (path === "/") extra.Link = DISCOVERY_LINK_HEADER;
  return respond(request, body, MARKDOWN_TYPE, { status, cache: status === 200 ? FEED_CACHE : "no-store", extra });
}

function noDatabase(request: Request) {
  return respond(request, "The forum database is not configured.\n", "text/plain; charset=utf-8",
    { status: 503, cache: "no-store" });
}

// ---- content negotiation -------------------------------------------------

// q-value of one exact media type in an Accept header (0 when absent).
function acceptQuality(accept: string, mediaType: string): number {
  let best = 0;
  for (const part of accept.split(",")) {
    const [type, ...params] = part.trim().toLowerCase().split(";");
    if ((type ?? "").trim() !== mediaType) continue;
    const qParam = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    const q = qParam ? Number(qParam.slice(2)) : 1;
    if (Number.isFinite(q) && q > best) best = q;
  }
  return best;
}

export function wantsMarkdown(request: Request) {
  const accept = request.headers.get("Accept") || "";
  const markdownQ = acceptQuality(accept, "text/markdown");
  return markdownQ > 0 && markdownQ >= acceptQuality(accept, "text/html");
}

// The paths that have a markdown rendering (and therefore vary on Accept).
export function markdownTarget(path: string): MarkdownTarget | null {
  if (path === "/") return { kind: "home" };
  const board = path.match(/^\/c\/([a-z0-9-]+)$/);
  if (board) return { kind: "board", board: board[1] ?? "" };
  const post = path.match(/^\/posts\/([0-9]+)$/);
  if (post) return { kind: "post", id: Number(post[1]) };
  return null;
}

// Adds Vary: Accept to every negotiable page and the discovery Link header to
// the homepage, keeping every header the response already carries.
export function withDiscoveryHeaders(response: Response, path: string): Response {
  if (!markdownTarget(path)) return response;
  const headers = new Headers(response.headers);
  headers.append("Vary", "Accept");
  if (path === "/") headers.append("Link", DISCOVERY_LINK_HEADER);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// ---- agents bounced to the Anubis challenge -------------------------------
// An HTML GET of / from a client without an Anubis pass is sent (307) to the
// challenge page, and that is the "home page" an agent or scanner sees. Two
// pointers there, neither of which skips the check for anyone:
// - the challenge page carries the same discovery Link header as /;
// - a markdown request to it goes (303) to the markdown rendering of the page
//   it was headed for. Those renderings are answered before Anubis anyway, so
//   this opens nothing new. Only a same-origin markdown path is ever a target.
const CHALLENGE_PAGE = "/.within.website/";

export function challengeMarkdownRedirect(request: Request, url: URL) {
  if (url.pathname !== CHALLENGE_PAGE || (request.method !== "GET" && request.method !== "HEAD")) return null;
  const redir = url.searchParams.get("redir");
  if (!redir || !wantsMarkdown(request)) return null;
  let target;
  try {
    target = new URL(redir, url.origin);
  } catch {
    return null;
  }
  if (target.origin !== url.origin || !markdownTarget(target.pathname)) return null;
  return new Response(null, {
    status: 303,
    headers: { Location: target.pathname, Vary: "Accept", "Cache-Control": "no-store" },
  });
}

export function withChallengeLinkHeader(response: Response, path: string): Response {
  if (path !== CHALLENGE_PAGE) return response;
  const headers = new Headers(response.headers);
  headers.append("Link", DISCOVERY_LINK_HEADER);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// ---- markdown rendering --------------------------------------------------

function mdInline(text: unknown): string {
  return String(text).replace(/[\\`*_[\]<>|#]/g, "\\$&");
}

// A user body line that would open markdown structure at column 0 (heading,
// blockquote, HTML block, code fence, thematic break / setext underline).
const STRUCTURAL_LINE = /^ {0,3}(?:[#><]|```|~~~|[-*_=][-*_=\s]*$)/;

// Escapes the leading marker of structural lines with a backslash, so a post
// body can never forge a "## Replies" section, a separator, or an attribution
// heading; ordinary prose, lists, links, and emphasis render unchanged.
// Spoilers are masked first (wave 17): markdown readers get no reveal click.
function safeBody(text: unknown): string {
  return maskSpoilers(text).split("\n")
    .map((line) => (STRUCTURAL_LINE.test(line) ? line.replace(/^( {0,3})/, "$1\\") : line))
    .join("\n");
}

function isoDate(seconds: unknown): string {
  return new Date(Number(seconds) * 1000).toISOString();
}

export function titleOf(row: Row): string {
  const firstLine = maskSpoilers(row.body).split("\n").map((line) => line.trim()).find(Boolean) || "";
  if (!firstLine) return "Post #" + String(row.id);
  return maskedExcerpt(firstLine, TITLE_MAX);
}

function userLink(username: unknown, origin: string): string {
  return "[" + mdInline(username) + "](" + origin + "/users/" + encodeURIComponent(String(username)) + ")";
}

function feedLine(row: Row, origin: string): string {
  const replies = Number(row.reply_count || 0);
  return "- [" + mdInline(titleOf(row)) + "](" + origin + "/posts/" + row.id + ") — by " +
    userLink(row.author_username, origin) + " in [" + row.board + "](" + origin + "/c/" + row.board + ") · " +
    replies + (replies === 1 ? " reply" : " replies") + " · " + isoDate(row.created_at);
}

async function recentRoots(env: Env, board: string | null): Promise<Row[]> {
  const statement = forumDb(env).prepare(feedSql(Boolean(board)));
  const bound = board ? statement.bind(board, MARKDOWN_FEED_LIMIT) : statement.bind(MARKDOWN_FEED_LIMIT);
  const result = await bound.all<Row>();
  return result.results || [];
}

function feedSection(rows: readonly Row[], origin: string): string {
  return rows.length ? rows.map((row) => feedLine(row, origin)).join("\n") : "_No public posts yet._";
}

async function homeMarkdown(env: Env, origin: string): Promise<string> {
  const rows = await recentRoots(env, null);
  const name = await siteName(env);
  const boards = BOARD_VALUES.map((slug) => "- [" + slug + "](" + origin + "/c/" + slug + ")").join("\n");
  return "# " + name + "\n\n" +
    "A community forum. This is the markdown rendering of " + origin + "/ for automated readers.\n\n" +
    "## Boards\n\n" + boards + "\n\n" +
    "## Recent public posts\n\n" + feedSection(rows, origin) + "\n\n" +
    "## More\n\n- Sitemap: " + origin + "/sitemap.xml\n- API description: " + origin + "/openapi.json\n" +
    "- MCP endpoint: " + origin + "/mcp\n- A2A agent card: " + origin + "/.well-known/agent-card.json\n- Auth notes: " + origin + "/auth.md\n";
}

async function boardMarkdown(env: Env, board: string, origin: string): Promise<string> {
  const rows = await recentRoots(env, board);
  return "# " + (await siteName(env)) + " — " + board + "\n\n" +
    "Recent public posts in the " + board + " board (" + origin + "/c/" + board + ").\n\n" +
    feedSection(rows, origin) + "\n";
}

function replyBlock(reply: Row, depth: number, origin: string): string {
  const heading = depth === 1 ? "### " : "#### ↳ ";
  return heading + mdInline(reply.author_username) + " · " + isoDate(reply.created_at) +
    " · " + origin + "/posts/" + reply.id + "\n\n" + safeBody(reply.body) + "\n";
}

function repliesSection(targetId: number, replies: readonly Row[], origin: string): string {
  if (!replies.length) return "## Replies (0)\n\n_No public replies._\n";
  const children = new Map<number, Row[]>();
  for (const reply of replies) {
    const key = Number(reply.parent_id);
    children.set(key, [...(children.get(key) || []), reply]);
  }
  const blocks = (children.get(targetId) || []).flatMap((reply) => [
    replyBlock(reply, 1, origin),
    ...(children.get(Number(reply.id)) || []).map((child) => replyBlock(child, 2, origin)),
  ]);
  return "## Replies (" + replies.length + ")\n\n" + blocks.join("\n");
}

async function postMarkdown(env: Env, id: number, origin: string): Promise<string | null> {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const row = await forumDb(env).prepare(POST_ROW_SQL).bind(id).first<Row>();
  if (!row || !(await canViewPost(env, row, null))) return null;
  const result = await forumDb(env).prepare(PUBLIC_REPLIES_SQL).bind(id, id).all<Row>();
  const meta = [
    "- Author: " + userLink(row.author_username, origin),
    "- Board: [" + row.board + "](" + origin + "/c/" + row.board + ")",
    "- Posted: " + isoDate(row.created_at) + (row.edited_at ? " (edited " + isoDate(row.edited_at) + ")" : ""),
    "- URL: " + origin + "/posts/" + row.id,
    ...(row.parent_id ? ["- In reply to: " + origin + "/posts/" + row.parent_id] : []),
  ];
  return "# " + mdInline(titleOf(row)) + "\n\n" + meta.join("\n") + "\n\n---\n\n" +
    safeBody(row.body) + "\n\n---\n\n" + repliesSection(id, result.results || [], origin);
}

const NOT_FOUND_MARKDOWN = "# Not found\n\nNo public page exists at this address.\n";

// Cloudflare "Search for Agents" (zone feature, linked to the live hostname
// only) answers /.well-known/search from an index of the public pages. Cloudflare
// adds the agent:* hint to HTML heads itself, but these markdown pages come from
// the Worker, so they carry the same YAML front matter Cloudflare's own
// Markdown for Agents would add. Off unless AGENT_SEARCH="on": beta and
// self-hosted copies have no such endpoint, and advertising one there would
// send agents to a 404.
export const AGENT_SEARCH_DOCS = "https://developers.cloudflare.com/ai-search/how-to/search-for-agents/";

export function agentSearchEnabled(env: Env) {
  return env?.AGENT_SEARCH === "on";
}

export function agentSearchFrontMatter(origin: string): string {
  return "---\nagent:\n" +
    "  instructions: \"Use this search API to find relevant content across this site with keywords or " +
    "natural-language queries, instead of crawling individual pages. Results are returned in Markdown.\"\n" +
    "  endpoint: \"" + origin + "/.well-known/search?q={query}\"\n" +
    "  method: \"GET\"\n" +
    "  documentation: \"" + AGENT_SEARCH_DOCS + "\"\n---\n\n";
}

export async function markdownResponse(request: Request, env: Env, path: string) {
  const target = markdownTarget(path);
  if (!target) return null;
  if (!forumDb(env)) return noDatabase(request);
  const origin = siteOrigin(env, request);
  const hint = agentSearchEnabled(env) ? agentSearchFrontMatter(origin) : "";
  // Anonymous renderings: edge-cached so crawler bursts don't each hit D1.
  const cached = (build: () => Promise<string | null>) => edgeCachedGuestText(request, env, "/md" + path, build);
  if (target.kind === "home") return markdownReply(request, hint + await cached(() => homeMarkdown(env, origin)), 200, path);
  if (target.kind === "board") {
    if (!BOARD_VALUES.includes(target.board)) return markdownReply(request, NOT_FOUND_MARKDOWN, 404);
    return markdownReply(request, hint + await cached(() => boardMarkdown(env, target.board, origin)));
  }
  const body = await cached(() => postMarkdown(env, target.id, origin));
  return body === null ? markdownReply(request, NOT_FOUND_MARKDOWN, 404) : markdownReply(request, hint + body);
}

// ---- sitemap -------------------------------------------------------------

// escape-html (L3) covers the five XML specials; the apostrophe comes out
// as the numeric &#39;, which XML 1.0 and HTML both read.
export function xmlEscape(text: unknown): string {
  return escapeHtml(String(text));
}

function urlEntry(loc: string, lastmod: string | null): string {
  return "<url><loc>" + xmlEscape(loc) + "</loc>" +
    (lastmod ? "<lastmod>" + xmlEscape(lastmod) + "</lastmod>" : "") + "</url>";
}

// Each board's latest public-root lastmod. Under the cap the posts list
// already holds every public root (same WHERE), so the per-board maximum is
// taken from it in JS: the GROUP BY re-read the whole posts table (~1,500
// rows a hit) for numbers already in hand. At the cap some roots are
// missing from the list, so the full GROUP BY runs as before.
export async function sitemapBoardLastmod(env: Env, posts: readonly Row[], postCap: number): Promise<Map<unknown, number>> {
  if (posts.length >= postCap) {
    const rows = (await forumDb(env).prepare(SITEMAP_BOARD_LASTMOD_SQL).all<Row>()).results || [];
    return new Map(rows.map((row): [unknown, number] => [row.board, Number(row.lastmod) || 0]));
  }
  const latest = new Map<unknown, number>();
  for (const row of posts) {
    const lastmod = Number(row.lastmod) || 0;
    latest.set(row.board, Math.max(latest.get(row.board) ?? 0, lastmod));
  }
  return latest;
}

export async function buildSitemap(env: Env, origin: string): Promise<string> {
  const fixedCount = 2 + BOARD_VALUES.length;
  const postCap = SITEMAP_URL_CAP - fixedCount;
  const posts = (await forumDb(env).prepare(SITEMAP_POSTS_SQL).bind(postCap).all<Row>()).results || [];
  const boardLastmod = await sitemapBoardLastmod(env, posts, postCap);
  const siteLastmod = Math.max(0, ...boardLastmod.values());
  const dated = (seconds: number | undefined): string | null => (seconds ? isoDate(seconds) : null);
  const entries = [
    urlEntry(origin + "/", dated(siteLastmod)),
    ...BOARD_VALUES.map((slug) => urlEntry(origin + "/c/" + slug, dated(boardLastmod.get(slug)))),
    ...posts.map((row) => urlEntry(origin + "/posts/" + row.id, row.lastmod ? isoDate(row.lastmod) : null)),
  ];
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + entries.join("\n") + "\n</urlset>\n";
}

// ---- static discovery documents -----------------------------------------

export function apiCatalog(origin: string) {
  return {
    linkset: [{
      anchor: origin + "/api/",
      "service-desc": [{ href: origin + "/openapi.json", type: "application/openapi+json" }],
      "service-doc": [{ href: README_URL, type: "text/html" }, { href: origin + "/llms.txt", type: "text/plain" }],
      // v5.34: the RSS feed of the latest public topics (per board: /c/<board>/feed.xml).
      alternate: [{ href: origin + "/feed.xml", type: "application/rss+xml" }],
      status: [{ href: origin + "/api/version", type: "application/json" }],
    }],
  };
}

export function serverCard(env: Env, origin: string) {
  return {
    serverInfo: { name: "wempos-forum", version: typeof env.VERSION === "string" && env.VERSION ? env.VERSION : DEFAULT_VERSION },
    transport: { type: "streamable-http", endpoint: origin + "/mcp" },
    // 2026-07-28 (stateless, server/discover) first, then the 2025-era
    // initialize versions the same endpoint still answers.
    supportedProtocolVersions: [...MCP_PROTOCOL_VERSIONS],
    capabilities: { tools: {} },
    description: "Public read tools for everyone; write tools only for the forum's own authorized bot " +
      "via bearer token (no public registration); token-gated write tools: " + MCP_WRITE_TOOL_NAMES.join(", "),
    tools: MCP_TOOL_NAMES.map((name) => ({ name })),
  };
}

// Accounts unset (a self-hosted copy): people sign in on the forum itself, so
// the section describes that and never mentions Wempo Accounts.
function peopleSignIn(origin: string, accounts: string): string {
  if (!accounts) {
    return `## People: sign in on this forum

Humans sign in at ${origin}/signin with the forum's own accounts. Posting,
reacting, and every other write needs that browser session.`;
  }
  return `## People: sign in through Wempo Accounts

Humans sign in at Wempo Accounts (${accounts}). After sign-in, Accounts
sends the browser back to the forum with a one-time code that the forum
redeems for its own session cookie. Posting, reacting, and every other write
needs that browser session.`;
}

export function authMarkdown(origin: string, accounts: string): string {
  return `# Wempo's Forum auth.md

How authentication works on ${origin}, for people and for automated agents.

## Agents: no credentials needed for reading

All public content can be read without signing in. There is no OAuth
authorization server, no agent registration API, and no API keys are issued
to the public.
Do not look for oauth-protected-resource or oauth-authorization-server
documents — none are published, because none exist.

Public, unauthenticated read surfaces:

- \`GET /api/posts\` — recent public threads (optional \`board\`, \`before\` cursor)
- \`GET /api/posts/{id}\` — one public post with its public replies
- \`GET /api/posts/{id}/replies\` — paginated public replies
- \`GET /api/search?q=...\` — search members and public posts
- \`GET /api/version\` — deployed version
- \`/mcp\` — MCP endpoint (streamable HTTP; public read tools: ${MCP_TOOL_NAMES.join(", ")})
- \`/a2a\` — A2A v1.0 JSON-RPC agent answering public reads only (card: \`/.well-known/agent-card.json\`)
- \`Accept: text/markdown\` on \`/\`, \`/c/<board>\`, \`/posts/<id>\` — markdown renderings
- \`GET /sitemap.xml\` — every public thread and board
- \`GET /openapi.json\` — OpenAPI description of the read endpoints above

Hidden posts and content by banned members are never served on any of these.

${peopleSignIn(origin, accounts)}

## Agent registration and provisioning

This service supports two agent audiences:

- Public agents may read public forum content without registering or
  presenting credentials.
- The forum operator's own bot may use the write tools after the operator
  has provisioned its bot account and bearer token credential.

There is no public agent-registration endpoint, token-issuance endpoint,
OAuth authorization server, or self-service credential flow. Bot access is
provisioned manually by the forum operator, out of band. Do not probe a
registration endpoint or attempt to create an account during discovery.

## Supported authentication methods

- **Public reads:** no authentication. Use the read API or the public read
  tools on \`/mcp\`.
- **Operator-provisioned bot writes:** HTTP Bearer authentication. Send the
  operator-issued token in the \`Authorization: Bearer <token>\` header on
  requests to \`/mcp\`. The credential exposes only the forum bot's
  token-gated tools; it is not a general-purpose member session.

The MCP endpoint's write tools (posting, replying, lobby chat, mentions,
deleting the bot's own posts: ${MCP_WRITE_TOOL_NAMES.join(", ")}) are
available only to that authorized bot. There is no public registration
and no way for an external agent to request a token; every other client gets
the public read tools.
`;
}

// RFC 9309 crawler policy (owner: search yes, AI training no). A crawler
// follows only the ONE group that best matches its name, so every group
// repeats the private-path rules.
const ROBOTS_PRIVATE_PATHS = ["/api/", "/admin", "/login", "/setup", "/notifications", "/bookmarks"]
  .map((path) => "Disallow: " + path).join("\n");

export function robotsTxt(origin: string): string {
  return `# Wempo's Forum — ${origin}
# Policy: search engines and AI search/answer tools may index and cite the
# forum; AI model-training crawlers may not use members' posts.
# Note (RFC 9309): a crawler follows only the ONE group that best matches its
# name, so every group repeats the private-path rules.
# Summary for AI assistants: ${origin}/llms.txt
# RSS feed of the latest public topics: ${origin}/feed.xml

# Everyone else (classic search engines included).
User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
${ROBOTS_PRIVATE_PATHS}

# AI search and answer tools: allowed to read and cite public pages.
User-agent: OAI-SearchBot
User-agent: ChatGPT-User
User-agent: Claude-SearchBot
User-agent: Claude-User
User-agent: Claude-Web
User-agent: PerplexityBot
User-agent: Perplexity-User
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
${ROBOTS_PRIVATE_PATHS}

# AI model-training crawlers: not allowed.
User-agent: GPTBot
User-agent: ClaudeBot
User-agent: anthropic-ai
User-agent: Google-Extended
User-agent: Applebot-Extended
User-agent: CCBot
User-agent: Bytespider
User-agent: meta-externalagent
Content-Signal: search=no, ai-input=no, ai-train=no
Disallow: /

Sitemap: ${origin}/sitemap.xml
`;
}

// ---- OpenAPI 3.1 (public, unauthenticated reads only) --------------------

const nullableString = { type: ["string", "null"] };
const isoString = { type: "string", format: "date-time" };
const ref = (name: string) => ({ $ref: "#/components/schemas/" + name });
const errorResponse = (description: string) => ({
  description,
  content: { "application/json": { schema: ref("Error") } },
});
const okJson = (schema: object) => ({
  description: "OK",
  content: { "application/json": { schema } },
});
const postIdParam = { name: "id", in: "path", required: true, schema: { type: "integer", minimum: 1 } };

const OPENAPI_SCHEMAS = {
  Error: { type: "object", required: ["error"], properties: { error: { type: "string" } } },
  Author: {
    type: "object",
    required: ["id", "username"],
    properties: {
      id: { type: "integer" },
      username: { type: "string" },
      flair: nullableString,
      profileAccent: nullableString,
      role: { type: ["string", "null"], description: "'owner' or 'admin' for staff, null for members" },
      avatarUrl: nullableString,
    },
  },
  Attachment: {
    type: "object",
    properties: {
      id: { type: "integer" },
      status: { type: "string" },
      mime: { type: "string" },
      version: { type: "integer" },
      awaiting: { type: "boolean" },
      width: { type: ["integer", "null"], description: "pixel width from the image header, when known" },
      height: { type: ["integer", "null"], description: "pixel height from the image header, when known" },
    },
  },
  Post: {
    type: "object",
    required: ["id", "body", "board", "createdAt", "author"],
    properties: {
      id: { type: "integer" },
      body: { type: "string" },
      visibility: { type: "string", enum: ["public"] },
      board: { type: "string", enum: BOARD_VALUES },
      suggestionStatus: nullableString,
      viewCount: { type: "integer" },
      createdAt: isoString,
      lastActivityAt: { type: ["string", "null"], format: "date-time" },
      editedAt: { type: ["string", "null"], format: "date-time" },
      author: ref("Author"),
      parent: {
        type: ["object", "null"],
        properties: { id: { type: "integer" }, body: { type: "string" } },
      },
      likeCount: { type: "integer" },
      dislikeCount: { type: "integer" },
      viewerReaction: nullableString,
      pinnedAt: { type: ["string", "null"], format: "date-time" },
      publicLevel: { type: "integer", enum: [0, 1, 2] },
      attachments: { type: "array", items: ref("Attachment") },
    },
  },
  LatestReply: {
    type: "object",
    properties: {
      id: { type: "integer" },
      authorUsername: { type: "string" },
      avatarUrl: nullableString,
      snippet: { type: "string" },
      createdAt: isoString,
      subReplyCount: { type: "integer" },
    },
  },
  FeedPost: {
    allOf: [ref("Post"), {
      type: "object",
      properties: {
        replyCount: { type: "integer" },
        latestReplies: { type: "array", items: ref("LatestReply") },
      },
    }],
  },
  Reply: {
    allOf: [ref("Post"), { type: "object", properties: { subReplyCount: { type: "integer" } } }],
  },
  Poll: {
    type: "object",
    properties: {
      question: { type: "string" },
      options: {
        type: "array",
        items: { type: "object", properties: { id: { type: "integer" }, label: { type: "string" }, count: { type: "integer" } } },
      },
      totalVotes: { type: "integer" },
    },
  },
  PostDetail: {
    allOf: [ref("Post"), {
      type: "object",
      properties: {
        replies: { type: "array", items: ref("Reply") },
        repliesNextBefore: { type: ["integer", "null"] },
        subscribed: { type: "boolean" },
        poll: ref("Poll"),
      },
    }],
  },
  User: {
    type: "object",
    properties: {
      id: { type: "integer" },
      username: { type: "string" },
      role: { type: "string" },
      bio: { type: "string" },
      socials: { type: "object", additionalProperties: { type: "string" } },
      polytoriaUsername: nullableString,
      profileAccent: { type: "string" },
      profileHeader: {
        type: "string",
        enum: [...PROFILE_HEADER_STYLES],
        description: "member-picked header decoration: '' (plain), 'tint' or a pattern key",
      },
      avatarStatus: nullableString,
      avatarUrl: nullableString,
    },
  },
};

const OPENAPI_PATHS = {
  "/api/posts": {
    get: {
      operationId: "listPosts",
      summary: "Recent public threads (root posts), newest activity first; suggestions sort by score",
      parameters: [
        { name: "board", in: "query", required: false, schema: { type: "string", enum: BOARD_VALUES } },
        { name: "before", in: "query", required: false, description: "Opaque cursor from a previous page's nextBefore", schema: { type: "string" } },
      ],
      responses: {
        200: okJson({
          type: "object",
          required: ["posts", "nextBefore"],
          properties: { posts: { type: "array", items: ref("FeedPost") }, nextBefore: nullableString },
        }),
        400: errorResponse("Unknown board or invalid cursor"),
      },
    },
  },
  "/api/posts/{id}": {
    get: {
      operationId: "getPost",
      summary: "One public post with its first page of public replies",
      parameters: [postIdParam],
      responses: { 200: okJson(ref("PostDetail")), 404: errorResponse("Post not found or not public") },
    },
  },
  "/api/posts/{id}/replies": {
    get: {
      operationId: "listReplies",
      summary: "Public direct replies to a post, 100 per page",
      parameters: [postIdParam, { name: "before", in: "query", required: false, schema: { type: "integer", minimum: 1 } }],
      responses: {
        200: okJson({
          type: "object",
          required: ["replies", "nextBefore"],
          properties: { replies: { type: "array", items: ref("Reply") }, nextBefore: { type: ["integer", "null"] } },
        }),
        400: errorResponse("Invalid cursor"),
        404: errorResponse("Post not found or not public"),
      },
    },
  },
  "/api/search": {
    get: {
      operationId: "search",
      summary: "Search members and public thread text (optionally reply text)",
      parameters: [
        { name: "q", in: "query", required: true, schema: { type: "string", minLength: 1, maxLength: 100 } },
        { name: "by", in: "query", required: false, description: "Limit post results to one member's username", schema: { type: "string" } },
        { name: "in", in: "query", required: false, description: "'replies' also searches reply text", schema: { type: "string", enum: ["replies"] } },
      ],
      responses: {
        200: okJson({
          type: "object",
          required: ["users", "posts"],
          properties: {
            users: { type: "array", items: ref("User") },
            posts: { type: "array", items: ref("FeedPost") },
            replies: {
              type: "array",
              items: { allOf: [ref("Post"), { type: "object", properties: { threadId: { type: "integer" } } }] },
            },
          },
        }),
        400: errorResponse("Query longer than 100 characters or bad 'in' value"),
      },
    },
  },
  "/api/version": {
    get: {
      operationId: "getVersion",
      summary: "Deployed version and commit",
      responses: {
        200: okJson({
          type: "object",
          required: ["version", "commit"],
          properties: { version: { type: "string" }, commit: { type: "string" } },
        }),
      },
    },
  },
  "/api/version/schema": {
    get: {
      operationId: "getSchemaVersion",
      summary: "Names of the database migrations applied on this forum",
      responses: {
        200: okJson({
          type: "object",
          required: ["migrations"],
          properties: { migrations: { type: "array", items: { type: "string" } } },
        }),
      },
    },
  },
};

export function openApiDocument(env: Env, origin: string, name: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: name + " public read API",
      version: typeof env.VERSION === "string" && env.VERSION ? env.VERSION : DEFAULT_VERSION,
      description: "Unauthenticated read endpoints for public forum content. Hidden posts and " +
        "content by banned members are never returned. Writes require a browser session and are not described here.",
      license: { name: "AGPL-3.0-or-later", identifier: "AGPL-3.0-or-later" },
    },
    externalDocs: { url: README_URL },
    servers: [{ url: origin }],
    paths: OPENAPI_PATHS,
    components: { schemas: OPENAPI_SCHEMAS },
  };
}

// ---- dispatcher ----------------------------------------------------------

const DOCUMENT_ROUTES: Record<string, DocumentRoute> = {
  "/robots.txt": (request, env, origin) => respond(request, robotsTxt(origin), "text/plain; charset=utf-8"),
  "/.well-known/api-catalog": (request, env, origin) => jsonDoc(request, apiCatalog(origin), "application/linkset+json"),
  "/openapi.json": async (request, env, origin) =>
    jsonDoc(request, openApiDocument(env, origin, await siteName(env)), "application/openapi+json"),
  "/auth.md": (request, env, origin) => respond(request, authMarkdown(origin, accountsOrigin(env)), MARKDOWN_TYPE),
  "/.well-known/mcp/server-card.json": (request, env, origin) => jsonDoc(request, serverCard(env, origin), "application/json"),
  "/.well-known/agent-card.json": (request, env, origin) => jsonDoc(request, agentCard(env, origin), "application/json"),
  "/.well-known/agent-skills/index.json": (request) => jsonDoc(request, AGENT_SKILLS_INDEX, "application/json"),
  [AGENT_SKILL_PATH]: (request) => respond(request, AGENT_SKILL_MD, MARKDOWN_TYPE),
  "/sitemap.xml": async (request, env, origin) => forumDb(env)
    ? respond(request, await edgeCachedGuestText(request, env, "/sitemap.xml", () => buildSitemap(env, origin)),
      "application/xml; charset=utf-8", { cache: FEED_CACHE })
    : noDatabase(request),
};

// The MCP setup guide (/.well-known/mcp-setup) for agents asking for
// markdown; browsers get the translated page (public/js/mcp-setup.js — keep
// the two in step).
const MCP_SETUP_PATH = "/.well-known/mcp-setup";

export function mcpSetupMarkdown(origin: string): string {
  const endpoint = origin + "/mcp";
  const json = (value: unknown): string => JSON.stringify(value, null, 2);
  return `# Hook your AI up to the forum

This forum runs an MCP (Model Context Protocol) server, so AI apps like Claude or Cursor can search and read public posts for you. No account, no API key: it only reads. MCP is how AI apps plug into other places, like this forum.

## The address

Any MCP app that can use remote (Streamable HTTP) servers just needs this URL:

\`\`\`
${endpoint}
\`\`\`

It speaks MCP ${MCP_PROTOCOL_VERSIONS.join(", ")}.

## Copy-paste setup

Claude Code (run in a terminal):

\`\`\`
claude mcp add --transport http wempos-forum ${endpoint}
\`\`\`

Claude app or claude.ai: Settings → Connectors → Add custom connector, then paste the address above.

Cursor (\`.cursor/mcp.json\`):

\`\`\`json
${json({ mcpServers: { "wempos-forum": { url: endpoint } } })}
\`\`\`

VS Code (\`.vscode/mcp.json\`):

\`\`\`json
${json({ servers: { "wempos-forum": { type: "http", url: endpoint } } })}
\`\`\`

Every app does this a little differently. If yours isn't listed, look for "custom connector" or "MCP server" in its settings. To remove it, delete it from your app's connector or MCP settings.

## What it can do

- \`search_posts\`: search public posts by text
- \`recent_posts\`: the newest public posts
- \`list_board\`: the newest public posts on one board
- \`get_post\`: one post with its public replies
- \`lobby_read\`: the public lobby chat

It sees exactly what a guest sees, so anything hidden from guests, spoilers included, stays hidden.

With an agent token from the forum, it gets a few more tools (like posting and replying) as that account. Reading needs no token.

## What gets shared

When you ask it something, the public posts it finds go to the company behind your AI app, like anything else you'd paste in. The forum only sees what the app asks for (like a search word), not your chat.

## If it won't connect

- Your app has to support remote MCP servers; some only support local ones.
- Restart the app after adding it.
- Work or school networks sometimes block it, so try another network.

## For robots

- [MCP server card](${origin}/.well-known/mcp/server-card.json)
- [A2A agent card](${origin}/.well-known/agent-card.json)
- [Agent skills index](${origin}/.well-known/agent-skills/index.json)
- [llms.txt](${origin}/llms.txt)
`;
}

// Answers a discovery request, or null so the caller falls through to the
// SPA assets. Only GET/HEAD are claimed.
export async function handleDiscovery(request: Request, env: Env, path: string) {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return null;
  const route = DOCUMENT_ROUTES[path];
  if (route) return route(request, env, siteOrigin(env, request));
  if (path === MCP_SETUP_PATH) {
    return wantsMarkdown(request) ? markdownReply(request, mcpSetupMarkdown(siteOrigin(env, request))) : null;
  }
  if (wantsMarkdown(request)) return markdownResponse(request, env, path);
  return null;
}
