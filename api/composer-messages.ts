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

// Composer nudges (Discourse-parity A25): Discourse's composer messages,
// rebuilt for this forum (no Discourse code). When a member starts typing a
// reply under a post, the client asks once whether a gentle hint fits:
//   - dont_feed_the_trolls: the post has open reports from the replier, or
//     from at least dont_feed_the_trolls_threshold members. Shown every time.
//   - get_a_room: the replier's last get_a_room_threshold replies each came
//     right after a reply by the same one member, in a post with at least 5
//     people in it. Suggests a DM instead. Once per post.
//   - dominating_topic: the post has summary_posts_required posts or more
//     and the replier wrote dominating_topic_minimum_percent of them. Once
//     per post.
// The once-per-post hints only reach members with educate_until_posts posts
// or more, never on their own post. Replies here are flat under the root
// post, so "replying to the same person" means "right after them".
// Built against Discourse's advisories:
//   - GHSA-4fx9-5m29-83p4: composer_messages leaked restricted titles. Here
//     the post must pass canViewPost for the replier or the answer is just
//     "no message", the same as a post with nothing to say; no titles or
//     bodies are ever returned.
//   - GHSA-c5h6-6gg5-84fh: a composer message as an XSS vector. The answer
//     is an id plus at most a username, painted with textContent.
//   - get_a_room never names a member who is banned or blocked either way.
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { requireSignedInRead, type SessionUser } from "./core/auth.ts";
import { blockPairExists } from "./core/blocks.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit } from "./core/http.ts";
import { getNumberSetting } from "./core/site-settings.ts";
import { ACTIVE_BAN_SQL, canViewPost } from "./core/visibility.ts";

export const COMPOSER_MESSAGES_MODULE = "composer-messages";
export const NUDGE_PREFIX = "composer_nudge.";
export const GET_A_ROOM_MIN_PEOPLE = 5;
const PATH = "/api/composer-messages";

type Row = Record<string, unknown>;
const first = (db: ForumDb, sql: string, ...binds: unknown[]): Promise<Row | null> =>
  db.prepare(sql).bind(...binds).first<Row>();

// Open reports on the post: is the replier one of the reporters, and how
// many members reported it.
async function trollsNudge(env: Env, post: Row, userId: number, threshold: number): Promise<boolean> {
  const row = await first(forumDb(env),
    "SELECT COUNT(DISTINCT reporter_id) AS n, MAX(reporter_id = ?) AS mine FROM reports WHERE post_id = ? AND status = 'open'",
    userId, post.id);
  return Number(row?.mine) === 1 || Number(row?.n ?? 0) >= threshold;
}

// The member the replier keeps answering, or null.
export async function getARoomPartner(env: Env, post: Row, userId: number, threshold: number): Promise<string | null> {
  const people = await first(forumDb(env),
    "SELECT COUNT(DISTINCT author_id) AS n FROM posts WHERE id = ? OR parent_id = ?", post.id, post.id);
  if (Number(people?.n ?? 0) < GET_A_ROOM_MIN_PEOPLE) return null;
  const { results = [] } = await forumDb(env).prepare(
    "SELECT (SELECT p2.author_id FROM posts p2 WHERE p2.parent_id = r.parent_id AND p2.id < r.id ORDER BY p2.id DESC LIMIT 1) AS before_id " +
    "FROM posts r WHERE r.parent_id = ? AND r.author_id = ? ORDER BY r.id DESC LIMIT ?",
  ).bind(post.id, userId, threshold).all<{ before_id: unknown }>();
  if (results.length < threshold) return null;
  const partner = results[0]?.before_id;
  if (partner === null || partner === undefined || Number(partner) === userId) return null;
  if (!results.every((row) => row.before_id === partner)) return null;
  const user = await first(forumDb(env),
    "SELECT u.id, u.username FROM users u WHERE u.id = ? AND NOT " + ACTIVE_BAN_SQL("u.id"), partner);
  if (!user || (await blockPairExists(env, userId, Number(user.id)))) return null;
  return String(user.username);
}

async function dominatingNudge(env: Env, post: Row, userId: number, minPosts: number, percent: number): Promise<boolean> {
  const row = await first(forumDb(env),
    "SELECT COUNT(*) AS total, SUM(author_id = ?) AS mine FROM posts WHERE parent_id = ?", userId, post.id);
  const total = Number(row?.total ?? 0) + 1;
  if (total < minPosts) return false;
  return (Number(row?.mine ?? 0) * 100) / total >= percent;
}

const nudgeKey = (kind: string, postId: unknown, userId: number): string => NUDGE_PREFIX + kind + "." + postId + "." + userId;
async function alreadyNudged(env: Env, kind: string, postId: unknown, userId: number): Promise<boolean> {
  return Boolean(await first(forumDb(env), "SELECT 1 AS hit FROM site_settings WHERE key = ? LIMIT 1", nudgeKey(kind, postId, userId)));
}
async function markNudged(env: Env, kind: string, postId: unknown, userId: number): Promise<void> {
  await forumDb(env).prepare("INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, '1', ?)")
    .bind(nudgeKey(kind, postId, userId), nowSeconds()).run();
}

// findComposerMessage(env, viewer, postId, request) -> { id, username? } or null.
export interface ComposerMessage { id: string; username?: string }

export async function findComposerMessage(
  env: Env, viewer: SessionUser, postId: number, request: Request | null = null,
): Promise<ComposerMessage | null> {
  const post = await first(forumDb(env),
    "SELECT id, author_id, parent_id, visibility FROM posts WHERE id = ? LIMIT 1", postId);
  if (!post || post.parent_id !== null || !(await canViewPost(env, post, viewer))) return null;
  const userId = Number(viewer.id);
  const setting = (key: string) => getNumberSetting(env, key, request);
  if (Number(post.author_id) === userId) return null;
  if (await trollsNudge(env, post, userId, await setting("dont_feed_the_trolls_threshold"))) return { id: "dont_feed_the_trolls" };
  const posted = await first(forumDb(env), "SELECT COUNT(*) AS n FROM posts WHERE author_id = ?", userId);
  if (Number(posted?.n ?? 0) < (await setting("educate_until_posts"))) return null;
  if (!(await alreadyNudged(env, "get_a_room", post.id, userId))) {
    const username = await getARoomPartner(env, post, userId, await setting("get_a_room_threshold"));
    if (username) {
      await markNudged(env, "get_a_room", post.id, userId);
      return { id: "get_a_room", username };
    }
  }
  if (!(await alreadyNudged(env, "dominating_topic", post.id, userId)) &&
    (await dominatingNudge(env, post, userId, await setting("summary_posts_required"), await setting("dominating_topic_minimum_percent")))) {
    await markNudged(env, "dominating_topic", post.id, userId);
    return { id: "dominating_topic" };
  }
  return null;
}

export async function handleComposerMessageRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== PATH) return null;
  if (method !== "GET") throw new HttpError(405, ERROR_CODES.method_not_supported);
  const session = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read", "composer-messages:" + session.user.id);
  const postId = Number(url.searchParams.get("postId"));
  if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(400, "send the post's id as a number.");
  return json({ message: await findComposerMessage(env, session.user, postId, request) });
}
