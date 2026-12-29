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

// Gentle hints while somebody writes a reply (module composer-messages). The
// composer asks once per post:
//
//   GET /api/composer-messages?postId=1   { message: { id } | null }
//
//   dont_feed_the_trolls   the post has open reports, from this member or a few others
//   dominating_topic       a big part of a long post's replies are theirs
//
// The last one shows once per post, never on your own post and only to people
// who have posted before. A post the member can't see gets "no message", like
// one with nothing to say, and replies they can't see never count.
import { requireSignedInRead } from "./core/auth.js";
import { db, saveSettingRow, scalar } from "./core/db.js";
import { fail, json, rateLimit } from "./core/http.js";
import { isReply, sentPostId, viewablePost } from "./core/post-access.js";
import { getNumberSetting } from "./core/settings.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";

const SEEN_PREFIX = "composer_nudge.dominating_topic.";

// Under a post the member can see. Binds the member as ?1.
const SEEN = (alias) => `${alias}.visibility = 'public' AND NOT ${ACTIVE_BAN_SQL(alias + ".author_id")} AND NOT EXISTS (SELECT 1 FROM blocks bk ` +
  `WHERE (bk.blocker_id = ?1 AND bk.blocked_id = ${alias}.author_id) OR (bk.blocked_id = ?1 AND bk.blocker_id = ${alias}.author_id))`;

async function isReported(env, postId, userId) {
  const reports = await db(env).prepare(
    "SELECT COUNT(DISTINCT reporter_id) AS people, MAX(reporter_id = ?) AS mine FROM reports WHERE post_id = ? AND status = 'open'",
  ).bind(userId, postId).first();
  return Number(reports.mine) === 1 || Number(reports.people) >= await getNumberSetting(env, "dont_feed_the_trolls_threshold");
}

async function writesMostOfIt(env, postId, userId) {
  const replies = await db(env).prepare(`SELECT COUNT(*) AS total, SUM(p.author_id = ?1) AS mine FROM posts p WHERE p.parent_id = ?2 AND ${SEEN("p")}`)
    .bind(userId, postId).first();
  const total = Number(replies.total) + 1;
  if (total < await getNumberSetting(env, "summary_posts_required")) return false;
  return Number(replies.mine ?? 0) * 100 / total >= await getNumberSetting(env, "dominating_topic_minimum_percent");
}

async function hintFor(env, user, postId) {
  const post = await viewablePost(env, postId, user);
  if (!post || isReply(post) || Number(post.author_id) === user.id) return null;
  if (await isReported(env, postId, user.id)) return { id: "dont_feed_the_trolls" };
  const written = await scalar(db(env).prepare("SELECT COUNT(*) FROM posts WHERE author_id = ?").bind(user.id));
  if (Number(written) < await getNumberSetting(env, "educate_until_posts")) return null;
  const seenKey = `${SEEN_PREFIX}${postId}.${user.id}`;
  if (await db(env).prepare("SELECT 1 FROM site_settings WHERE key = ?").bind(seenKey).first()) return null;
  if (!(await writesMostOfIt(env, postId, user.id))) return null;
  await saveSettingRow(db(env), seenKey, "1").run();
  return { id: "dominating_topic" };
}

export async function handleComposerHintRoutes(request, env, url, path, method) {
  if (path !== "/api/composer-messages") return null;
  if (method !== "GET") fail(405, "method_not_supported");
  const { user } = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read", "composer-messages:" + user.id);
  const postId = sentPostId(url.searchParams.get("postId"), "send the post's id as a number.");
  return json({ message: await hintFor(env, user, postId) });
}
