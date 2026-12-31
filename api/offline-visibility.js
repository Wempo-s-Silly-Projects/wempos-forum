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
// What a member's browser keeps for when there's no signal.
//
//   POST /api/posts/still-visible   { threads }   which saved posts may stay
//   GET  /api/me/line-key           { key, userId }
//
// Writing that waits to be sent is locked with that key (AES-256-GCM,
// public/js/core/outbox.js), so the next person on the same device can't read
// it. The key is worked out from PASSWORD_PEPPER and the member's number, so
// it's the same after signing in again, and it's stored nowhere here.
//
// A member's browser keeps the posts they opened, for reading without a line
// (public/js/core/offline-store.js). With a line it asks here which of them
// this member may still read, and drops the rest: hidden, deleted, by somebody
// banned, or blocked either way.
//
// Staff are checked like any member, so no copy ever holds a hidden post. A
// reply only counts while it's right under that post.
import { requireSignedInRead, requireUser } from "./core/auth.js";
import { db, rows } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { isValidPasswordPepper } from "./core/passwords.js";
import { canViewPosts } from "./core/visibility.js";

const PATH = "/api/posts/still-visible";
const KEY_PATH = "/api/me/line-key";
const KEY_LABEL = "wempos-forum waiting-line v1:";
const KEY_BITS = 256;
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

async function lineKey(request, env) {
  const { user } = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read", String(user.id));
  if (!isValidPasswordPepper(env.PASSWORD_PEPPER)) throw new HttpError(503, "this site has no password pepper set, so nothing can wait for a signal here.");
  const encoder = new TextEncoder();
  const secret = await crypto.subtle.importKey("raw", encoder.encode(env.PASSWORD_PEPPER), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_LABEL + user.id) }, secret, KEY_BITS);
  return json({ key: btoa(String.fromCharCode(...new Uint8Array(bits))), userId: user.id });
}

export async function handleOfflineVisibilityRoutes(request, env, url, path, method) {
  if (path === KEY_PATH && method === "GET") return lineKey(request, env);
  if (path !== PATH || method !== "POST") return null;
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "read", String(user.id));
  const threads = readThreads(await readJson(request, MAX_BYTES));
  const ids = [...new Set(threads.flatMap(({ id, replies }) => [id, ...replies]))];
  const found = ids.length ? await rows(db(env).prepare(
    "SELECT id, author_id, visibility, parent_id FROM posts WHERE id IN (SELECT value FROM json_each(?))",
  ).bind(JSON.stringify(ids))) : [];
  const mayRead = await canViewPosts(env, found, { id: user.id, role: "member" });
  const parents = new Map(found.filter((_, index) => mayRead[index]).map((row) => [Number(row.id), Number(row.parent_id)]));
  return json({
    threads: threads.map(({ id, replies }) => ({
      id, visible: parents.has(id), replies: parents.has(id) ? replies.filter((reply) => parents.get(reply) === id) : [],
    })),
  });
}
