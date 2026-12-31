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

// POST /api/posts/still-visible { threads: [{ id, replies: [ids] }] }
//
// A member's browser keeps the posts they opened, for reading without a line
// (public/js/core/offline-store.js). With a line it asks here which of them
// this member may still read, and drops the rest: hidden, deleted, by somebody
// banned, or blocked either way.
//
// Staff are checked like any member, so no copy ever holds a hidden post. A
// reply only counts while it's right under that post.
//
// `later` in the answer lists threads of an old forum (api/packed/) that this
// request didn't get to: ask again for those.
import { requireUser } from "./core/auth.js";
import { db, rows } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { canViewPosts } from "./core/visibility.js";
import { packedStillOpen } from "./packed/saved.js";

const PATH = "/api/posts/still-visible";
// public/js/core/offline-store.js keeps no more than this.
export const MOST_THREADS = 50;
export const MOST_REPLIES = 200;
const MAX_BYTES = 192 * 1024;

const isId = (value) => Number.isSafeInteger(value) && value > 0;

function readThreads({ threads }) {
  if (!Array.isArray(threads) || threads.length > MOST_THREADS) throw new HttpError(400, `send up to ${MOST_THREADS} threads to check.`);
  return threads.map((thread) => {
    const { id, replies } = thread ?? {};
    if (!isId(id) || !Array.isArray(replies) || replies.length > MOST_REPLIES) throw new HttpError(400, "each thread needs an id and a list of reply ids.");
    if (!replies.every(isId)) throw new HttpError(400, "reply ids are positive whole numbers.");
    return { id, replies: [...new Set(replies)] };
  });
}

export async function handleOfflineVisibilityRoutes(request, env, url, path, method) {
  if (path !== PATH || method !== "POST") return null;
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "read", String(user.id));
  const threads = readThreads(await readJson(request, MAX_BYTES));
  const ids = [...new Set(threads.flatMap(({ id, replies }) => [id, ...replies]))];
  const found = ids.length ? await rows(db(env).prepare(
    "SELECT id, author_id, visibility, parent_id FROM posts WHERE id IN (SELECT value FROM json_each(?))",
  ).bind(JSON.stringify(ids))) : [];
  const asMember = { id: user.id, role: "member" };
  const mayRead = await canViewPosts(env, found, asMember);
  const parents = new Map(found.filter((_, index) => mayRead[index]).map((row) => [Number(row.id), Number(row.parent_id)]));
  const { open: packed, later } = await packedStillOpen(env, asMember, threads, new Set(found.map(({ id }) => Number(id))));
  return json({
    threads: threads.filter(({ id }) => !later.has(id)).map(({ id, replies }) => {
      const visible = parents.has(id) || packed.has(id);
      return { id, visible, replies: visible ? replies.filter((reply) => parents.get(reply) === id || packed.has(reply)) : [] };
    }),
    ...(later.size ? { later: [...later] } : {}),
  });
}
