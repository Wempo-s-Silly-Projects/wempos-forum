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

// Search inside one private conversation, for the people in it.
//   GET /api/dm/threads/:id/search?q=
//   GET /api/dm/groups/:id/search?q=
// Anyone else gets the 404 of a conversation that isn't there. The search
// words are never logged or kept.
import { requireSignedInRead } from "./core/auth.js";
import { READABLE_SQL, requireGroup, requireThread } from "./core/conversations.js";
import { db, isoTime, rows } from "./core/db.js";
import { HttpError, json, rateLimit } from "./core/http.js";
import { routesFrom } from "./core/routes.js";
import { maskSpoilers, maskedExcerpt } from "./core/spoilers.js";

const MAX_HITS = 50;
const EXCERPT_CHARS = 120;
const CHARS_BEFORE_MATCH = 40;

const isSecondHalf = (code) => code >= 0xdc00 && code <= 0xdfff;

/**
 * The part of a message around the match, at most `max` characters and an
 * ellipsis at each cut. Spoilers are masked first, so a match inside one
 * shows the start of the message instead. Never cuts an emoji in half.
 */
export function matchExcerpt(body, query, max = EXCERPT_CHARS) {
  const text = maskSpoilers(String(body ?? ""));
  if (text.length <= max) return text;
  const lower = text.toLowerCase();
  const match = lower.length === text.length ? lower.indexOf(query.toLowerCase()) : -1;
  if (match < 0) return maskedExcerpt(text, max);
  let end = Math.min(text.length, Math.max(0, match - CHARS_BEFORE_MATCH) + max);
  let start = Math.max(0, end - max);
  if (start > 0 && isSecondHalf(text.charCodeAt(start))) start += 1;
  if (end < text.length && isSecondHalf(text.charCodeAt(end))) end -= 1;
  return (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
}

/** `find` answers with the conversation, or refuses. */
const search = (table, column, find) => async (request, env, ctx, id) => {
  const { user } = await requireSignedInRead(request, env);
  // Each one reads the whole conversation.
  await rateLimit(request, env, "read", `conversation-search:${user.id}`);
  const query = (new URL(request.url).searchParams.get("q") || "").trim();
  if (query.length < 2 || query.length > 100) throw new HttpError(400, "search must be 2–100 characters long.");
  // Not LIKE: D1 takes only short patterns there.
  const conversation = await find(env, id, user.id);
  const found = await rows(db(env).prepare(
    `SELECT m.id, m.body, m.created_at, u.username FROM ${table} m JOIN users u ON u.id = m.user_id
     WHERE m.${column} = ?2 AND ${READABLE_SQL} AND instr(lower(m.body), lower(?3)) > 0 ORDER BY m.id DESC LIMIT ${MAX_HITS}`,
  ).bind(user.id, conversation.id, query));
  return json({
    results: found.map((row) => ({
      id: Number(row.id), authorUsername: row.username, createdAt: isoTime(row.created_at), maskedExcerpt: matchExcerpt(row.body, query),
    })),
  });
};

export const handleDmSearchRoutes = routesFrom([
  { path: /^\/api\/dm\/threads\/([0-9]{1,15})\/search$/, GET: search("dm_messages", "thread_id", requireThread) },
  { path: /^\/api\/dm\/groups\/([0-9]{1,15})\/search$/, GET: search("dm_group_messages", "group_id", requireGroup) },
]);
