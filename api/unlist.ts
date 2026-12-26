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

// Unlist / relist (Discourse-parity A2): staff only, roots only. See
// api/core/unlisted.ts for what "unlisted" hides and the advisories
// (GHSA-qf99-xpx6-hgxp: only staff may unlist).
import { postStatements, reverseStatements } from "./core/statements.ts";
import { optionalStatementReason } from "./statements.ts";
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, requireMutationApplied } from "./core/http.ts";
import { nowSeconds } from "./core/crypto.ts";
import { UNLISTED_PREFIX } from "./core/unlisted.ts";

export const UNLIST_ROUTE = /^\/api\/admin\/threads\/(\d+)\/unlist$/;

async function guardedRoot(request: Request, env: Env, postId: number): Promise<number> {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "unlist:" + session.user.id);
  const row = await forumDb(env).prepare("SELECT id, parent_id FROM posts WHERE id = ? LIMIT 1").bind(postId).first();
  if (!row) throw new HttpError(404, ERROR_CODES.thread_not_found);
  if (row.parent_id !== null) throw new HttpError(400, "only a post can be unlisted, not a reply.");
  return Number(session.user.id);
}

async function unlist(request: Request, env: Env, postId: number): Promise<Response> {
  const me = await guardedRoot(request, env, postId);
  const told = await optionalStatementReason(request, env);
  const db = forumDb(env);
  const now = nowSeconds();
  const [result] = await db.batch([
    db.prepare(
      "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    ).bind(UNLISTED_PREFIX + postId, String(now), now),
    ...postStatements(db, "unlist", [postId], { ...told, decidedBy: me, now }, "chained"),
  ]);
  requireMutationApplied(result);
  return json({ ok: true, postId, unlisted: true });
}

async function relist(request: Request, env: Env, postId: number): Promise<Response> {
  await guardedRoot(request, env, postId);
  const db = forumDb(env);
  await db.batch([
    db.prepare("DELETE FROM site_settings WHERE key = ?").bind(UNLISTED_PREFIX + postId),
    reverseStatements(db, ["unlist"], "post", postId, "restored", nowSeconds()),
  ]);
  return json({ ok: true, postId, unlisted: false });
}

export async function handleUnlistRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  const match = path.match(UNLIST_ROUTE);
  if (!match) return null;
  const postId = Number(match[1]);
  if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, ERROR_CODES.thread_not_found);
  if (method === "PUT") return unlist(request, env, postId);
  if (method === "DELETE") return relist(request, env, postId);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
