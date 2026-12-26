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

// Little notices on posts (the "post-notices" module, off by default):
//   - somebody's first post, or their first in a long while. Written when the
//     post is made; other signed-in members see it while the post is young.
//   - a short note staff put on a post. Everyone sees it, always.
//       PUT, DELETE /api/admin/post-notices/:id   { text }
//
// Kept as site_settings rows, "post_notice.<post>" = { type, text?,
// lastPostedAt?, at }.
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { db, nowSeconds, rows, scalar } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson, requireRowChanged } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { getSetting } from "./core/settings.js";
import { publicChainSql } from "./core/visibility.js";

const POST_NOTICES_MODULE = "post-notices";
const PREFIX = "post_notice.";
const MAX_TEXT = 400;
const DAY = 86400;

const dateOrNull = (seconds) => (seconds ? new Date(Number(seconds) * 1000).toISOString() : null);

// What each kind of notice tells the page.
const SHOWN_AS = Object.freeze({
  custom: ({ text }) => ({ type: "custom", text: String(text ?? "") }),
  new_user: () => ({ type: "new_user" }),
  returning_user: ({ lastPostedAt }) => ({ type: "returning_user", lastPostedAt: dateOrNull(lastPostedAt) }),
});

const isKind = (type) => typeof type === "string" && Object.hasOwn(SHOWN_AS, type);

// A row that doesn't hold a notice we know is no notice.
function readNotice(stored) {
  try {
    const data = JSON.parse(stored);
    return isKind(data?.type) ? data : null;
  } catch {
    return null;
  }
}

function noticeFor(stored, post, viewer, youngDays) {
  const data = readNotice(stored);
  if (!data) return null;
  if (data.type !== "custom") {
    if (!viewer || viewer.id === post.author.id) return null;
    if (nowSeconds() - Date.parse(post.createdAt) / 1000 > youngDays * DAY) return null;
  }
  return SHOWN_AS[data.type](data);
}

/** Adds `notice` to each post that has one this viewer should see. */
export async function withPostNotices(env, viewer, posts) {
  if (!posts.length || !(await isModuleOn(env, POST_NOTICES_MODULE))) return posts;
  const found = await rows(db(env).prepare("SELECT key, value FROM site_settings WHERE key IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(posts.map(({ id }) => PREFIX + id))));
  if (!found.length) return posts;
  const stored = new Map(found.map(({ key, value }) => [key, value]));
  const youngDays = await getSetting(env, "old_post_notice_days");
  return posts.map((post) => {
    const value = stored.get(PREFIX + post.id);
    const notice = value === undefined ? null : noticeFor(value, post, viewer, youngDays);
    return notice ? { ...post, notice } : post;
  });
}

/**
 * For a post that was just made: notes a first post, or a first one in a long
 * while. Never replaces a notice. Returns the kind it noted, or null.
 */
export async function noteNewOrReturning(env, { postId, authorId }) {
  if (!(await isModuleOn(env, POST_NOTICES_MODULE))) return null;
  // Only posts anyone can read: the date is shown to other members, and must
  // not give away a hidden post.
  const last = await scalar(db(env).prepare(
    `SELECT MAX(p.created_at) AS last FROM posts p WHERE p.author_id = ? AND p.id <> ? AND ${publicChainSql("p")}`,
  ).bind(authorId, postId));
  const at = nowSeconds();
  const awayDays = Number(await getSetting(env, "returning_users_days"));
  const wasAway = last !== null && awayDays > 0 && at - Number(last) > awayDays * DAY;
  if (last !== null && !wasAway) return null;
  const notice = last === null ? { type: "new_user", at } : { type: "returning_user", lastPostedAt: Number(last), at };
  await db(env).prepare("INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)")
    .bind(PREFIX + postId, JSON.stringify(notice), at).run();
  return notice.type;
}

// One line of plain text: control characters and runs of space become a space.
function noticeText(raw) {
  const text = typeof raw === "string" ? raw.replace(/[\p{Cc}\s]+/gu, " ").trim() : "";
  if (!text) throw new HttpError(400, "write something for the notice.");
  if (text.length > MAX_TEXT) throw new HttpError(400, `keep the notice under ${MAX_TEXT} characters.`);
  return text;
}

async function changeNotice(request, env, postId, remove) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", `post-notices:${user.id}`);
  if (!(await db(env).prepare("SELECT 1 FROM posts WHERE id = ?").bind(postId).first())) fail(404, "post_not_found");
  if (remove) {
    await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(PREFIX + postId).run();
    return json({ ok: true });
  }
  const text = noticeText((await readJson(request)).text);
  const at = nowSeconds();
  requireRowChanged(await db(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(PREFIX + postId, JSON.stringify({ type: "custom", text, at }), at).run());
  return json({ ok: true, notice: { type: "custom", text } });
}

export function handlePostNoticeRoutes(request, env, url, path, method) {
  const match = /^\/api\/admin\/post-notices\/([0-9]{1,15})$/.exec(path);
  if (!match) return null;
  if (method !== "PUT" && method !== "DELETE") fail(405, "method_not_supported");
  return changeNotice(request, env, Number(match[1]), method === "DELETE");
}
