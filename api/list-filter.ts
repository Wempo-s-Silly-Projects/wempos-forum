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

// Filter query language (Discourse-parity A28; Discourse's /filter route),
// rebuilt for this forum with no Discourse code:
//   GET /api/list-filter?q=board:general by:ann solved:yes after:2026-01-01 order:active&page=1
// One page of ROOT posts matching every token. Tokens (anything else is
// handed back as "ignored", never guessed at):
//   board:<slug>   by:<username>   solved:yes|no   replies:none|some
//   after:YYYY-MM-DD   before:YYYY-MM-DD   order:new|active
// Same public face as the profile summary and the leaderboard: the whole
// public chain, nothing unlisted, no banned authors, and block pairs hidden
// from a signed-in non-staff viewer. Bounded on purpose (PAGE_SIZE rows, a
// capped page number, a capped query, no reply-count or like-count sorts that
// would scan every post: the 12-17 D1 read-limit outage). Guests share an
// edge-cached copy per canonical query. Off by default (the "list-filter"
// module 404s the API and the /filter page).
import { forumDb } from "./core/forum-db.ts";
import { readSession } from "./core/auth.ts";
import { viewerBlockFilterSql } from "./core/blocks.ts";
import { edgeCachedJson, EDGE_TEXT_TTL_SECONDS } from "./core/edge-cache.ts";
import { HttpError, json, rateLimit } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { maskedExcerpt } from "./core/spoilers.ts";
import { SOLVED_MODULE, SOLVED_PREFIX } from "./solved.ts";
import { publicFaceSql } from "./user-summary.ts";

export const LIST_FILTER_MODULE = "list-filter";
export const LIST_FILTER_PATH = "/api/list-filter";
export const FILTER_PAGE_SIZE = 30;
export const FILTER_MAX_PAGE = 100;
export const FILTER_MAX_CHARS = 200;
export const FILTER_MAX_TOKENS = 8;
const EXCERPT_CHARS = 200;
const BOARD = /^[a-z0-9][a-z0-9-]{0,31}$/;
const NAME = /^[\p{L}\p{N}_.-]{1,32}$/u;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface ListFilter {
  board?: string; by?: string; solved?: boolean; replies?: "none" | "some";
  after?: number; before?: number; order: "new" | "active";
}
export interface ParsedFilter { filter: ListFilter; ignored: string[]; canonical: string }

// "YYYY-MM-DD" as UTC midnight seconds, or null for anything that isn't a real date.
export function parseFilterDate(raw: string): number | null {
  const match = DATE.exec(raw);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const at = Date.UTC(year, month - 1, day);
  const back = new Date(at);
  return back.getUTCFullYear() === year && back.getUTCMonth() === month - 1 && back.getUTCDate() === day ? at / 1000 : null;
}

export function parseListFilter(raw: unknown): ParsedFilter {
  const text = String(raw ?? "").slice(0, FILTER_MAX_CHARS);
  const filter: ListFilter = { order: "new" };
  const ignored: string[] = [];
  const kept: string[] = [];
  for (const token of text.split(/\s+/).filter(Boolean).slice(0, FILTER_MAX_TOKENS)) {
    const at = token.indexOf(":");
    const key = at > 0 ? token.slice(0, at).toLowerCase() : "";
    const value = at > 0 ? token.slice(at + 1) : "";
    let ok = true;
    if (key === "board" && BOARD.test(value.toLowerCase())) filter.board = value.toLowerCase();
    else if (key === "by" && NAME.test(value)) filter.by = value.toLowerCase();
    else if (key === "solved" && (value === "yes" || value === "no")) filter.solved = value === "yes";
    else if (key === "replies" && (value === "none" || value === "some")) filter.replies = value;
    else if (key === "after" && parseFilterDate(value) !== null) filter.after = parseFilterDate(value) as number;
    else if (key === "before" && parseFilterDate(value) !== null) filter.before = parseFilterDate(value) as number;
    else if (key === "order" && (value === "new" || value === "active")) filter.order = value;
    else ok = false;
    if (ok) kept.push(key + ":" + value.toLowerCase());
    else ignored.push(token.slice(0, 64));
  }
  return { filter, ignored, canonical: kept.sort().join(" ") };
}

export interface FilterRow { id: number; board: string; author: string; excerpt: string; createdAt: string; replies: number }
export interface FilterReply { rows: FilterRow[]; hasMore: boolean; ignored: string[]; page: number }

type Viewer = { id: number; role: string } | null;
type DbRow = { id: number; board: string | null; username: string; body: string; created_at: number; replies: number };

export async function runListFilter(
  env: Env, request: Request, parsed: ParsedFilter, page: number, viewer: Viewer,
): Promise<FilterReply> {
  const { filter } = parsed;
  const where: string[] = ["p.parent_id IS NULL", publicFaceSql("p")];
  const binds: (string | number)[] = [];
  if (filter.board) { where.push("COALESCE(p.board, 'general') = ?"); binds.push(filter.board); }
  if (filter.by) { where.push("u.username_key = ?"); binds.push(filter.by); }
  if (filter.after !== undefined) { where.push("p.created_at >= ?"); binds.push(filter.after); }
  if (filter.before !== undefined) { where.push("p.created_at < ?"); binds.push(filter.before); }
  if (filter.replies === "none") where.push("NOT EXISTS (SELECT 1 FROM posts r WHERE r.parent_id = p.id)");
  if (filter.replies === "some") where.push("EXISTS (SELECT 1 FROM posts r WHERE r.parent_id = p.id)");
  // solved: only meaningful while the solved module is on (stale rows otherwise).
  if (filter.solved !== undefined && await isModuleOn(env, SOLVED_MODULE, request)) {
    where.push((filter.solved ? "" : "NOT ") + "EXISTS (SELECT 1 FROM site_settings s WHERE s.key = '" + SOLVED_PREFIX + "' || p.id)");
  }
  const blocks = viewerBlockFilterSql(viewer, "p.author_id");
  const blockBinds = blocks && viewer ? [viewer.id, viewer.id] : [];
  const order = filter.order === "active" ? "p.last_activity_at DESC, p.id DESC" : "p.id DESC";
  const { results = [] } = await forumDb(env).prepare(
    "SELECT p.id, p.board, u.username, p.body, p.created_at, " +
    "(SELECT COUNT(*) FROM posts r WHERE r.parent_id = p.id) AS replies " +
    "FROM posts p JOIN users u ON u.id = p.author_id WHERE " + where.join(" AND ") + blocks +
    " ORDER BY " + order + " LIMIT " + (FILTER_PAGE_SIZE + 1) + " OFFSET " + page * FILTER_PAGE_SIZE,
  ).bind(...binds, ...blockBinds).all<DbRow>();
  return {
    rows: results.slice(0, FILTER_PAGE_SIZE).map((row) => ({
      id: Number(row.id), board: row.board || "general", author: String(row.username),
      excerpt: maskedExcerpt(String(row.body ?? ""), EXCERPT_CHARS),
      createdAt: new Date(Number(row.created_at) * 1000).toISOString(), replies: Number(row.replies),
    })),
    hasMore: results.length > FILTER_PAGE_SIZE, ignored: parsed.ignored, page,
  };
}

export async function handleListFilterRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname !== LIST_FILTER_PATH) return null;
  if (request.method !== "GET") throw new HttpError(405, "that doesn't work here.");
  await rateLimit(request, env, "read");
  const rawPage = url.searchParams.get("page") ?? "";
  if (rawPage && !/^[0-9]{1,3}$/.test(rawPage)) throw new HttpError(400, "that page doesn't exist.");
  const page = rawPage ? Number(rawPage) : 0;
  if (page > FILTER_MAX_PAGE) throw new HttpError(400, "that page doesn't exist.");
  const parsed = parseListFilter(url.searchParams.get("q"));
  const session = await readSession(request, env).catch(() => null);
  const viewer: Viewer = session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
  const body = viewer
    ? await runListFilter(env, request, parsed, page, viewer)
    : await edgeCachedJson(request, env, "/list-filter/" + page + "/" + encodeURIComponent(parsed.canonical + "|" + parsed.ignored.join(",")),
      () => runListFilter(env, request, parsed, page, null), EDGE_TEXT_TTL_SECONDS);
  return json(body, 200, viewer ? { "Cache-Control": "no-store" } : undefined);
}
