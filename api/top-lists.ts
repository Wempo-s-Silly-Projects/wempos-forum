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

// Top lists (Discourse-parity A16; Discourse's /top), rebuilt for this forum
// with no Discourse code:
//   GET /api/top-lists?period=day|month|year|all&page=0
// The most liked ROOT posts of a period. There is no weekly period on purpose
// ("this week" was removed from this forum). Bounded on purpose, because the
// 12-17 D1 read-limit outage taught us what an open-ended likes scan costs:
// only the newest TOP_CANDIDATES root posts inside the window are looked at,
// likes are counted per candidate through idx_reactions_post_value, and a
// post with no likes from anyone else never makes the list. Same public face
// as the profile summary and /filter (whole public chain, nothing unlisted,
// no banned authors, block pairs hidden from a signed-in non-staff viewer).
// Guests share an edge-cached copy per period and page. Off by default (the
// "top-lists" module 404s the API and the /top page).
import { forumDb } from "./core/forum-db.ts";
import { readSession } from "./core/auth.ts";
import { viewerBlockFilterSql } from "./core/blocks.ts";
import { edgeCachedJson, EDGE_TEXT_TTL_SECONDS } from "./core/edge-cache.ts";
import { HttpError, json, rateLimit } from "./core/http.ts";
import { maskedExcerpt } from "./core/spoilers.ts";
import { likesOfSql, publicFaceSql } from "./user-summary.ts";

export const TOP_LISTS_MODULE = "top-lists";
export const TOP_LISTS_PATH = "/api/top-lists";
export const TOP_PAGE_SIZE = 20;
export const TOP_CANDIDATES = 300;
export const TOP_MAX_PAGE = Math.ceil(TOP_CANDIDATES / TOP_PAGE_SIZE) - 1;
const EXCERPT_CHARS = 200;
const DAY_SECONDS = 86400;

export const TOP_PERIODS = Object.freeze(["day", "month", "year", "all"] as const);
export type TopPeriod = (typeof TOP_PERIODS)[number];

// "all" has no lower bound; every other period is a rolling window.
const WINDOW_SECONDS: Readonly<Record<TopPeriod, number>> = Object.freeze({
  day: DAY_SECONDS, month: 30 * DAY_SECONDS, year: 365 * DAY_SECONDS, all: 0,
});

export function parseTopPeriod(raw: unknown): TopPeriod | null {
  if (raw === null || raw === undefined || raw === "") return "month";
  return (TOP_PERIODS as readonly unknown[]).includes(raw) ? (raw as TopPeriod) : null;
}

export interface TopRow {
  id: number; board: string; author: string; excerpt: string; createdAt: string; replies: number; likes: number;
}
export interface TopReply { rows: TopRow[]; hasMore: boolean; period: TopPeriod; page: number }

type Viewer = { id: number; role: string } | null;
type DbRow = { id: number; board: string | null; username: string; body: string; created_at: number; replies: number; likes: number };

export async function runTopLists(env: Env, period: TopPeriod, page: number, viewer: Viewer, nowSeconds: number): Promise<TopReply> {
  const since = WINDOW_SECONDS[period] ? nowSeconds - WINDOW_SECONDS[period] : 0;
  const blocks = viewerBlockFilterSql(viewer, "p.author_id");
  const blockBinds = blocks && viewer ? [viewer.id, viewer.id] : [];
  const { results = [] } = await forumDb(env).prepare(
    "SELECT * FROM (SELECT c.id, c.board, c.username, c.body, c.created_at, " + likesOfSql("c") + " AS likes, " +
    "(SELECT COUNT(*) FROM posts r WHERE r.parent_id = c.id) AS replies FROM (" +
    "SELECT p.id, p.board, p.author_id, u.username, p.body, p.created_at FROM posts p JOIN users u ON u.id = p.author_id " +
    "WHERE p.parent_id IS NULL AND " + publicFaceSql("p") + " AND p.created_at >= ?" + blocks +
    " ORDER BY p.id DESC LIMIT " + TOP_CANDIDATES + ") c) WHERE likes > 0 ORDER BY likes DESC, id DESC " +
    "LIMIT " + (TOP_PAGE_SIZE + 1) + " OFFSET " + page * TOP_PAGE_SIZE,
  ).bind(since, ...blockBinds).all<DbRow>();
  return {
    rows: results.slice(0, TOP_PAGE_SIZE).map((row) => ({
      id: Number(row.id), board: row.board || "general", author: String(row.username),
      excerpt: maskedExcerpt(String(row.body ?? ""), EXCERPT_CHARS),
      createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
      replies: Number(row.replies), likes: Number(row.likes),
    })),
    hasMore: results.length > TOP_PAGE_SIZE, period, page,
  };
}

export async function handleTopListsRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname !== TOP_LISTS_PATH) return null;
  if (request.method !== "GET") throw new HttpError(405, "that doesn't work here.");
  await rateLimit(request, env, "read");
  const period = parseTopPeriod(url.searchParams.get("period"));
  if (!period) throw new HttpError(400, "that period doesn't exist.");
  const rawPage = url.searchParams.get("page") ?? "";
  if (rawPage && !/^[0-9]{1,2}$/.test(rawPage)) throw new HttpError(400, "that page doesn't exist.");
  const page = rawPage ? Number(rawPage) : 0;
  if (page > TOP_MAX_PAGE) throw new HttpError(400, "that page doesn't exist.");
  const session = await readSession(request, env).catch(() => null);
  const viewer: Viewer = session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
  const nowSeconds = Math.floor(Date.now() / 1000);
  const body = viewer
    ? await runTopLists(env, period, page, viewer, nowSeconds)
    : await edgeCachedJson(request, env, "/top-lists/" + period + "/" + page,
      () => runTopLists(env, period, page, null, nowSeconds), EDGE_TEXT_TTL_SECONDS);
  return json(body, 200, viewer ? { "Cache-Control": "no-store" } : undefined);
}
