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

// Year in review (Discourse-parity C11, module discourse-rewind; Discourse's
// rewind plugin), rebuilt for this forum with no Discourse code:
//   GET /api/me/rewind?year=YYYY
// A member's OWN recap of one calendar year (UTC): posts, replies, likes
// received and given, active days, busiest month, top board and most-liked
// post. Signed in only, never anyone else's, so no profile gate is needed.
// Counts use the same public face as the profile summary (the whole public
// chain, nothing unlisted, no banned authors), so a number can't hint at a
// hidden post. Who liked what is never sent, only counts. Computed live from
// author-indexed reads with a created_at window: no migration, no counters.
// Off by default (the module 404s the route).
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireSignedInRead } from "./core/auth.ts";
import { HttpError, json, rateLimit } from "./core/http.ts";
import { nowSeconds } from "./core/crypto.ts";
import { likesOfSql, publicFaceSql, rootIdSql } from "./user-summary.ts";

export const REWIND_MODULE = "discourse-rewind";
const PATH = "/api/me/rewind";
const NO_STORE = { "Cache-Control": "no-store" };
const FIRST_YEAR = 2020;

export interface Rewind {
  year: number;
  years: number[];
  stats: { posts: number; replies: number; likesReceived: number; likesGiven: number; activeDays: number };
  busiestMonth: number | null;
  topBoard: string | null;
  topPost: { id: number; rootId: number; body: string; likes: number } | null;
}

const utcYear = (seconds: number): number => new Date(seconds * 1000).getUTCFullYear();

/** The years a member can look back on: from the year they joined to now. */
export function rewindYears(joinedAt: number, now: number): number[] {
  const last = utcYear(now);
  const first = Math.min(last, Math.max(FIRST_YEAR, utcYear(joinedAt)));
  return Array.from({ length: last - first + 1 }, (_, index) => last - index);
}

/** ?year= as a whole year inside the member's years, else the current one. */
export function parseRewindYear(raw: string | null, years: readonly number[]): number {
  if (raw === null || raw === "") return years[0] ?? utcYear(nowSeconds());
  const year = Number(raw);
  if (!/^\d{4}$/.test(raw) || !years.includes(year)) throw new HttpError(400, "pick a year you were around for.");
  return year;
}

export async function readRewind(env: Env, userId: number, joinedAt: number, rawYear: string | null): Promise<Rewind> {
  const now = nowSeconds();
  const years = rewindYears(joinedAt, now);
  const year = parseRewindYear(rawYear, years);
  const from = Date.UTC(year, 0, 1) / 1000;
  const to = Date.UTC(year + 1, 0, 1) / 1000;
  const own = "p.author_id = ? AND p.created_at >= ? AND p.created_at < ? AND " + publicFaceSql("p");
  const db = forumDb(env);
  const [counts, month, board, top] = await Promise.all([
    db.prepare(
      "SELECT " +
      "(SELECT COUNT(*) FROM posts p WHERE p.parent_id IS NULL AND " + own + ") AS posts, " +
      "(SELECT COUNT(*) FROM posts p WHERE p.parent_id IS NOT NULL AND " + own + ") AS replies, " +
      "(SELECT COUNT(DISTINCT date(p.created_at, 'unixepoch')) FROM posts p WHERE " + own + ") AS active_days, " +
      "(SELECT COUNT(*) FROM reactions r JOIN posts p ON p.id = r.post_id WHERE r.value = 'like' AND r.user_id <> p.author_id " +
      "AND r.created_at >= ? AND r.created_at < ? AND p.author_id = ? AND " + publicFaceSql("p") + ") AS likes_received, " +
      "(SELECT COUNT(*) FROM reactions r JOIN posts p ON p.id = r.post_id WHERE r.value = 'like' AND r.user_id = ? " +
      "AND p.author_id <> r.user_id AND r.created_at >= ? AND r.created_at < ? AND " + publicFaceSql("p") + ") AS likes_given",
    ).bind(userId, from, to, userId, from, to, userId, from, to, from, to, userId, userId, from, to)
      .first<{ posts: number; replies: number; active_days: number; likes_received: number; likes_given: number }>(),
    db.prepare(
      "SELECT strftime('%m', p.created_at, 'unixepoch') AS m, COUNT(*) AS n FROM posts p WHERE " + own +
      " GROUP BY m ORDER BY n DESC, m ASC LIMIT 1",
    ).bind(userId, from, to).first<{ m: string }>(),
    db.prepare(
      "SELECT COALESCE(p.board, 'general') AS board, COUNT(*) AS n FROM posts p WHERE " + own +
      " GROUP BY COALESCE(p.board, 'general') ORDER BY n DESC, board ASC LIMIT 1",
    ).bind(userId, from, to).first<{ board: string }>(),
    db.prepare(
      "SELECT * FROM (SELECT p.id, " + rootIdSql("p") + " AS root_id, p.body, " + likesOfSql("p") + " AS likes " +
      "FROM posts p WHERE " + own + ") WHERE likes > 0 ORDER BY likes DESC, id DESC LIMIT 1",
    ).bind(userId, from, to).first<{ id: number; root_id: number; body: string; likes: number }>(),
  ]);
  return {
    year, years,
    stats: {
      posts: Number(counts?.posts ?? 0), replies: Number(counts?.replies ?? 0),
      likesReceived: Number(counts?.likes_received ?? 0), likesGiven: Number(counts?.likes_given ?? 0),
      activeDays: Number(counts?.active_days ?? 0),
    },
    busiestMonth: month ? Number(month.m) : null,
    topBoard: board ? String(board.board) : null,
    topPost: top ? { id: Number(top.id), rootId: Number(top.root_id), body: String(top.body ?? ""), likes: Number(top.likes) } : null,
  };
}

export async function handleRewindRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname !== PATH) return null;
  if (request.method !== "GET") throw new HttpError(405, "that doesn't work here.");
  const session = await requireSignedInRead(request, env);
  const userId = Number(session.user.id);
  await assertNotBanned(env, userId);
  await rateLimit(request, env, "read", "rewind:" + userId);
  const row = await forumDb(env).prepare("SELECT created_at FROM users WHERE id = ?").bind(userId).first<{ created_at: number }>();
  return json(await readRewind(env, userId, Number(row?.created_at ?? nowSeconds()), url.searchParams.get("year")), 200, NO_STORE);
}
