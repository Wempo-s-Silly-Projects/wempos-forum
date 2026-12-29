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

// The banner (module banner): staff pick one post, and everyone who can see it
// gets a bar at the top with a bit of its text.
//
//   GET    /api/banner         { banner: { postId, author, excerpt } | null }
//   PUT    /api/admin/banner   { postId }
//   DELETE /api/admin/banner
//
// The post is checked for every reader, so hiding it, a ban or a block takes
// the bar away again. On a members-only forum guests can't read this at all
// (api/core/login-required.js).
import { readSession } from "./core/auth.js";
import { db, saveSettingRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { isReply } from "./core/post-access.js";
import { maskedExcerpt } from "./core/spoilers.js";
import { publicChainSql, viewableBySql } from "./core/visibility.js";
import { startStaffWrite } from "./core/writers.js";

const KEY = "banner.post_id";
const EXCERPT_CHARS = 280;

async function readBanner(request, env) {
  await rateLimit(request, env, "read");
  const viewable = viewableBySql("p", (await readSession(request, env))?.user ?? null);
  const post = await db(env).prepare(
    "SELECT p.id, p.body, u.username FROM site_settings s JOIN posts p ON p.id = CAST(s.value AS INTEGER) " +
      `LEFT JOIN users u ON u.id = p.author_id WHERE s.key = ? AND p.parent_id IS NULL AND ${viewable.sql}`,
  ).bind(KEY, ...viewable.binds).first();
  if (!post) return json({ banner: null });
  return json({ banner: { postId: Number(post.id), author: post.username, excerpt: maskedExcerpt(String(post.body ?? ""), EXCERPT_CHARS) } });
}

async function setBanner(request, env) {
  await startStaffWrite(request, env, "banner:");
  const { postId } = await readJson(request);
  if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(400, "send the post's id as a number.");
  const post = await db(env).prepare(`SELECT p.parent_id, ${publicChainSql("p")} AS open FROM posts p WHERE p.id = ?`).bind(postId).first()
    ?? fail(404, "thread_not_found");
  if (isReply(post)) throw new HttpError(400, "only a post can be the banner, not a reply.");
  if (Number(post.open) !== 1) throw new HttpError(400, "that post is hidden, so it can't be the banner.");
  await saveSettingRow(db(env), KEY, String(postId)).run();
  return json({ ok: true, postId });
}

async function clearBanner(request, env) {
  await startStaffWrite(request, env, "banner:");
  await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(KEY).run();
  return json({ ok: true, postId: null });
}

const ROUTES = Object.freeze({
  "/api/banner": { GET: readBanner },
  "/api/admin/banner": { PUT: setBanner, DELETE: clearBanner },
});

export function handleBannerRoutes(request, env, url, path, method) {
  if (!Object.hasOwn(ROUTES, path)) return null;
  return (ROUTES[path][method] ?? fail(405, "method_not_supported"))(request, env);
}
