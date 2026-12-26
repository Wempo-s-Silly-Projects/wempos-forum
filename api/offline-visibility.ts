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

// Offline threads (perf wave, 2026-12): POST /api/posts/still-visible
// {threads: [{id, replies: [ids]}]} answers, for THIS signed-in member, which
// saved threads and replies they may still read. The client keeps copies of
// threads a member opened for reading with no signal; whenever it is online
// it asks here and drops everything that comes back invisible (hidden,
// deleted, banned author, blocked either way, hidden ancestor).
//
// Stricter than the normal read on purpose: staff are checked as plain
// members, so a saved copy never holds a hidden post even for an admin. A
// reply only counts when it still sits directly under that thread.
import { forumDb } from "./core/forum-db.ts";
import { requireUser } from "./core/auth.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { canViewPosts } from "./core/visibility.ts";

export const STILL_VISIBLE_PATH = "/api/posts/still-visible";
// Mirrors OFFLINE_MAX_THREADS / OFFLINE_MAX_REPLIES in src/client/offline-store.ts.
export const STILL_VISIBLE_MAX_THREADS = 50;
export const STILL_VISIBLE_MAX_REPLIES = 200;
// 50 threads x 200 ids of up to 15 digits fits; the usual JSON cap doesn't.
const STILL_VISIBLE_MAX_BYTES = 192 * 1024;

interface AskedThread { readonly id: number; readonly replies: readonly number[] }
interface PostRow { readonly id: number; readonly author_id: unknown; readonly visibility: unknown; readonly parent_id: unknown }


const postId = (value: unknown): number | null => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export function parseStillVisibleBody(body: Record<string, unknown>): AskedThread[] {
  const threads = body.threads;
  if (!Array.isArray(threads) || threads.length > STILL_VISIBLE_MAX_THREADS) {
    throw new HttpError(400, `send up to ${STILL_VISIBLE_MAX_THREADS} threads to check.`);
  }
  return threads.map((thread: unknown) => {
    const id = postId(typeof thread === "object" && thread !== null ? Reflect.get(thread, "id") : null);
    const replies = typeof thread === "object" && thread !== null ? Reflect.get(thread, "replies") : null;
    if (id === null || !Array.isArray(replies) || replies.length > STILL_VISIBLE_MAX_REPLIES) {
      throw new HttpError(400, "each thread needs an id and a list of reply ids.");
    }
    const replyIds = replies.map(postId);
    if (replyIds.some((reply) => reply === null)) throw new HttpError(400, "reply ids are positive whole numbers.");
    return { id, replies: [...new Set(replyIds as number[])] };
  });
}

async function readRows(env: Env, ids: readonly number[]): Promise<Map<number, PostRow>> {
  const rows = new Map<number, PostRow>();
  if (ids.length === 0) return rows;
  // One bind whatever the list length (json_each), so no D1 bind cap.
  const result = await forumDb(env).prepare(
    "SELECT id, author_id, visibility, parent_id FROM posts WHERE id IN (SELECT value FROM json_each(?))",
  ).bind(JSON.stringify(ids)).all<PostRow>();
  for (const row of result.results || []) rows.set(Number(row.id), row);
  return rows;
}

export async function handleStillVisibleRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== STILL_VISIBLE_PATH || method !== "POST") return null;
  const session = await requireUser(request, env);
  await rateLimit(request, env, "read", String(session.user.id));
  const asked = parseStillVisibleBody(await readJson(request, STILL_VISIBLE_MAX_BYTES));
  const ids = [...new Set(asked.flatMap((thread) => [thread.id, ...thread.replies]))];
  const rows = await readRows(env, ids);
  const ordered = ids.map((id) => rows.get(id) ?? null);
  // A plain-member viewer: no staff bypass for saved copies.
  const verdicts = await canViewPosts(env, ordered, { id: session.user.id, role: "member" });
  const visible = new Set(ids.filter((id, index) => verdicts[index] === true));
  const threads = asked.map((thread) => {
    const rootOk = visible.has(thread.id);
    return {
      id: thread.id,
      visible: rootOk,
      replies: rootOk
        ? thread.replies.filter((reply) => visible.has(reply) && postId(rows.get(reply)?.parent_id) === thread.id)
        : [],
    };
  });
  return json({ threads });
}
