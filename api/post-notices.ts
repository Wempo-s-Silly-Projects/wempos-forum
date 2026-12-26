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

// Post notices (Discourse-parity A9), rebuilt for this forum (no Discourse
// code). Off by default (the "post-notices" module).
//   - Automatic: a member's very first post gets a "new_user" notice; a post
//     from someone whose previous post is older than returning_users_days
//     gets a "returning_user" one. Written detached after the post exists,
//     so it can never fail a write. Shown only to signed-in members who
//     aren't the author, and only while the post is younger than
//     old_post_notice_days (Discourse's rule).
//   - Custom: admins write a short plain-text notice on any post; always shown.
// Discourse's new_user_notice_tl / returning_user_notice_tl have no
// equivalent (no trust levels here). Rows are "post_notice.<postId>" in
// site_settings holding JSON { type, text?, lastPostedAt?, at } (no table).
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson, requireMutationApplied } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { getSetting } from "./core/site-settings.ts";
import { viewablePostSql } from "./core/visibility.ts";
import { executionContextFor } from "./search-index.ts";

export const POST_NOTICES_MODULE = "post-notices";
export const POST_NOTICE_PREFIX = "post_notice.";
export const POST_NOTICE_TYPES = Object.freeze(["new_user", "returning_user", "custom"]);
export const MAX_NOTICE_TEXT = 400;
const ADMIN_ROUTE = /^\/api\/admin\/post-notices\/([0-9]{1,15})$/;
const DAY = 86400;

// What a notice row's JSON holds, and the shaped post it is attached to.
interface NoticeData { type: string; text?: unknown; lastPostedAt?: unknown; at?: number }
interface NoticePost { id?: unknown; createdAt?: unknown; author?: { readonly id?: unknown } | null; notice?: unknown }

const decode = (value: unknown): NoticeData | null => {
  try {
    const data = JSON.parse(String(value));
    return data && (POST_NOTICE_TYPES as readonly unknown[]).includes(data.type) ? data : null;
  } catch {
    return null;
  }
};

// noticeFor(data, post, viewer, now, oldDays) -> the payload a viewer sees,
// or null. Custom notices always show; automatic ones only to signed-in
// non-authors, and only while the post is at most oldDays old.
export function noticeFor(
  data: NoticeData | null | undefined, post: NoticePost | null | undefined,
  viewer: { readonly id?: unknown } | null | undefined, now: number, oldDays: unknown,
) {
  if (!data) return null;
  if (data.type === "custom") return { type: "custom", text: String(data.text ?? "") };
  if (!viewer || Number(viewer.id) === Number(post?.author?.id)) return null;
  const created = Date.parse(String(post?.createdAt ?? "")) / 1000;
  if (!Number.isFinite(created) || now - created > Number(oldDays) * DAY) return null;
  if (data.type === "returning_user") {
    return { type: "returning_user", lastPostedAt: data.lastPostedAt ? new Date(Number(data.lastPostedAt) * 1000).toISOString() : null };
  }
  return { type: "new_user" };
}

// attachPostNotices(env, viewer, posts): adds `notice` to each post that has
// one for this viewer. One bounded read; a no-op while the module is off.
export async function attachPostNotices<T extends NoticePost>(
  env: Env, viewer: { readonly id?: unknown } | null | undefined, posts: T[] | null | undefined,
): Promise<T[] | null | undefined> {
  const list = (posts || []).filter((post) => Number.isSafeInteger(Number(post?.id)));
  if (!list.length || !(await isModuleOn(env, POST_NOTICES_MODULE))) return posts;
  const keys = list.map((post) => POST_NOTICE_PREFIX + Number(post.id));
  const { results = [] } = await forumDb(env).prepare(
    "SELECT key, value FROM site_settings WHERE key IN (SELECT value FROM json_each(?)) LIMIT ?",
  ).bind(JSON.stringify(keys), keys.length).all<Record<string, unknown>>();
  if (!results.length) return posts;
  const byKey = new Map(results.map((row) => [String(row.key), decode(row.value)]));
  const oldDays = await getSetting(env, "old_post_notice_days");
  const now = nowSeconds();
  for (const post of list) {
    const notice = noticeFor(byKey.get(POST_NOTICE_PREFIX + Number(post.id)), post, viewer, now, oldDays);
    if (notice) post.notice = notice;
  }
  return posts;
}

// recordAutoNotice(env, { postId, authorId }): new_user or returning_user,
// from the author's previous post (if any). Never overwrites a notice.
export async function recordAutoNotice(
  env: Env, { postId, authorId }: { postId: unknown; authorId: unknown },
): Promise<string | null> {
  if (!(await isModuleOn(env, POST_NOTICES_MODULE))) return null;
  const db = forumDb(env);
  const previous = await db.prepare(
    // Only posts anyone may see: the time is shown to other members, so a
    // hidden, deleted or private post must not leak through it.
    "SELECT MAX(p.created_at) AS last FROM posts p WHERE p.author_id = ? AND p.id <> ? AND " +
      viewablePostSql("p.id"),
  ).bind(authorId, postId).first();
  const last = previous?.last === null || previous?.last === undefined ? null : Number(previous.last);
  let data: NoticeData | null = null;
  if (last === null) {
    data = { type: "new_user", at: nowSeconds() };
  } else {
    const days = Number(await getSetting(env, "returning_users_days"));
    if (days > 0 && nowSeconds() - last > days * DAY) data = { type: "returning_user", lastPostedAt: last, at: nowSeconds() };
  }
  if (!data) return null;
  await db.prepare("INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)")
    .bind(POST_NOTICE_PREFIX + String(postId), JSON.stringify(data), data.at).run();
  return data.type;
}

// scheduleAutoNotice: detached and best-effort; never fails the write.
// Schedules nothing at all while the module is off (the switch read is
// cached per request).
export async function scheduleAutoNotice(
  env: Env, request: Request | null, source: { postId: unknown; authorId: unknown },
): Promise<Promise<string | null> | null> {
  try {
    if (!(await isModuleOn(env, POST_NOTICES_MODULE, request))) return null;
    const task = recordAutoNotice(env, source).catch((error) => {
      console.error("post notice failed", source?.postId, error instanceof Error ? error.message : error);
      return null;
    });
    executionContextFor(request)?.waitUntil?.(task);
    return task;
  } catch (error) {
    console.error("post notice could not be scheduled", error instanceof Error ? error.message : error);
    return null;
  }
}

// cleanNoticeText(raw) -> trimmed single-paragraph text, or throws 400.
export function cleanNoticeText(raw: unknown): string {
  // eslint-disable-next-line no-control-regex -- refusing control characters is the point
  const text = typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim() : "";
  if (!text) throw new HttpError(400, "write something for the notice.");
  if (text.length > MAX_NOTICE_TEXT) throw new HttpError(400, `keep the notice under ${MAX_NOTICE_TEXT} characters.`);
  return text;
}

export async function handlePostNoticeRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  const match = path.match(ADMIN_ROUTE);
  if (!match) return null;
  if (method !== "PUT" && method !== "DELETE") throw new HttpError(405, ERROR_CODES.method_not_supported);
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "post-notices:" + session.user.id);
  const postId = Number(match[1]);
  const post = await forumDb(env).prepare("SELECT id FROM posts WHERE id = ? LIMIT 1").bind(postId).first();
  if (!post) throw new HttpError(404, "couldn't find that post.");
  const key = POST_NOTICE_PREFIX + postId;
  if (method === "DELETE") {
    await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(key).run();
    return json({ ok: true });
  }
  const body = await readJson(request);
  const data = { type: "custom", text: cleanNoticeText(body?.text), at: nowSeconds() };
  const result = await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(key, JSON.stringify(data), data.at).run();
  requireMutationApplied(result);
  return json({ ok: true, notice: { type: "custom", text: data.text } });
}
