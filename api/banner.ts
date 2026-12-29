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

// Banner (Discourse-parity A3, owner ask 2026-12-16): Discourse's "make
// banner" for a topic, rebuilt for this forum (no Discourse code). Staff
// pick one root post; everyone who can see that post gets a dismissible bar
// under the header with a short excerpt and a link to it. Off by default
// (the "banner" module). Built against Discourse's advisories:
//   - GHSA-8v26-9f7h-jc8x: members turned their own topic into a banner by
//     mass assignment. Here only PUT /api/admin/banner (staff, CSRF, ban
//     guard) can set it; nothing on the post edit path knows it exists.
//   - GHSA-5f4f-35fx-gqhq: banner data reached guests on login-required
//     sites. /api/banner is not on the guest allow-list
//     (api/core/login-required.ts), so guests get 403 there.
//   - GHSA-5mm6-j5vq-6884: banner text is sent as plain text and painted
//     with textContent only.
// The banner post goes through canViewPost for every viewer, so a hidden
// post, a banned author or a block hides the bar again.
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireStaff } from "./core/auth.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson, requireMutationApplied } from "./core/http.ts";
import { nowSeconds } from "./core/crypto.ts";
import { maskedExcerpt } from "./core/spoilers.ts";
import { canViewPost } from "./core/visibility.ts";

export const BANNER_KEY = "banner.post_id";
export const BANNER_EXCERPT_CHARS = 280;

const POST_SQL =
  "SELECT p.id, p.author_id, p.parent_id, p.visibility, p.body, u.username " +
  "FROM posts p LEFT JOIN users u ON u.id = p.author_id WHERE p.id = ? LIMIT 1";

async function storedBannerId(env: Env) {
  const row = await forumDb(env).prepare("SELECT value FROM site_settings WHERE key = ? LIMIT 1")
    .bind(BANNER_KEY).first();
  const id = Number(row?.value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function readBanner(request: Request, env: Env) {
  await rateLimit(request, env, "read");
  const id = await storedBannerId(env);
  const row = id ? await forumDb(env).prepare(POST_SQL).bind(id).first() : null;
  // A broken session read is a guest view of the banner, never an error.
  const viewer = await readSession(request, env).then((session) => session?.user ?? null, () => null);
  const visible = row && row.parent_id === null && await canViewPost(env, row, viewer);
  const banner = visible
    ? { postId: Number(row.id), author: row.username ?? null, excerpt: maskedExcerpt(String(row.body ?? ""), BANNER_EXCERPT_CHARS) }
    : null;
  return json({ banner }, 200, { "Cache-Control": "no-store" });
}

function parsePostId(body: unknown): number {
  const id: unknown = body && typeof body === "object" && !Array.isArray(body) ? Reflect.get(body, "postId") : undefined;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) throw new HttpError(400, "send the post's id as a number.");
  return id;
}

async function setBanner(request: Request, env: Env) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "banner:" + session.user.id);
  const id = parsePostId(await readJson(request));
  const row = await forumDb(env).prepare(POST_SQL).bind(id).first();
  if (!row) throw new HttpError(404, ERROR_CODES.thread_not_found);
  if (row.parent_id !== null) throw new HttpError(400, "only a post can be the banner, not a reply.");
  // Public to everyone, or it isn't a banner: canViewPost as a guest.
  if (!(await canViewPost(env, row, null))) {
    throw new HttpError(400, "that post is hidden, so it can't be the banner.");
  }
  const result = await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(BANNER_KEY, String(id), nowSeconds()).run();
  requireMutationApplied(result);
  return json({ ok: true, postId: id });
}

async function clearBanner(request: Request, env: Env) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "banner:" + session.user.id);
  await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(BANNER_KEY).run();
  return json({ ok: true, postId: null });
}

export async function handleBannerRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === "/api/banner") {
    if (method !== "GET") throw new HttpError(405, ERROR_CODES.method_not_supported);
    return readBanner(request, env);
  }
  if (path !== "/api/admin/banner") return null;
  if (method === "PUT") return setBanner(request, env);
  if (method === "DELETE") return clearBanner(request, env);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
