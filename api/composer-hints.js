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
//   GET /api/composer-messages?postId=1   { message: { id, username? } | null }
//
//   dont_feed_the_trolls   the post has open reports, from this member or a few others
//   get_a_room             their last few replies all answered the same person
//   dominating_topic       a big part of a long post's replies are theirs
//
// The last two show once per post, never on your own post and only to people
// who have posted before. A post the member can't see gets "no message", like
// one with nothing to say, and replies they can't see never count.
import { requireSignedInRead } from "./core/auth.js";
import { blockPairExists } from "./core/blocks.js";
import { db, rows, saveSettingRow, scalar } from "./core/db.js";
import { fail, json, rateLimit } from "./core/http.js";
import { isReply, sentPostId, viewablePost } from "./core/post-access.js";
import { getNumberSetting } from "./core/settings.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";

const SEEN_PREFIX = "composer_nudge.";
const PEOPLE_IN_A_CONVERSATION = 5;

// Under a post the member can see. Binds the member as ?1.
const SEEN = (alias) => `${alias}.visibility = 'public' AND NOT ${ACTIVE_BAN_SQL(alias + ".author_id")} AND NOT EXISTS (SELECT 1 FROM blocks bk ` +
  `WHERE (bk.blocker_id = ?1 AND bk.blocked_id = ${alias}.author_id) OR (bk.blocked_id = ?1 AND bk.blocker_id = ${alias}.author_id))`;

async function isReported(env, postId, userId) {
  const reports = await db(env).prepare(
    "SELECT COUNT(DISTINCT reporter_id) AS people, MAX(reporter_id = ?) AS mine FROM reports WHERE post_id = ? AND status = 'open'",
  ).bind(userId, postId).first();
  return Number(reports.mine) === 1 || Number(reports.people) >= await getNumberSetting(env, "dont_feed_the_trolls_threshold");
}

/** The one member this person keeps answering, or null. Replies are flat, so "answering" means "right after". */
async function onlyPartner(env, postId, userId) {
  const people = await scalar(db(env).prepare(`SELECT COUNT(DISTINCT p.author_id) FROM posts p WHERE (p.id = ?2 OR p.parent_id = ?2) AND ${SEEN("p")}`).bind(userId, postId));
  if (Number(people) < PEOPLE_IN_A_CONVERSATION) return null;
  const inARow = await getNumberSetting(env, "get_a_room_threshold");
  const answered = await rows(db(env).prepare(
    `SELECT (SELECT p.author_id FROM posts p WHERE p.parent_id = r.parent_id AND p.id < r.id AND ${SEEN("p")} ORDER BY p.id DESC LIMIT 1) AS id ` +
      "FROM posts r WHERE r.parent_id = ?2 AND r.author_id = ?1 ORDER BY r.id DESC LIMIT ?3",
  ).bind(userId, postId, inARow));
  const partnerId = answered[0]?.id ?? null;
  if (answered.length < inARow || partnerId === null || partnerId === userId || answered.some(({ id }) => id !== partnerId)) return null;
  const partner = await db(env).prepare(`SELECT username FROM users u WHERE u.id = ? AND NOT ${ACTIVE_BAN_SQL("u.id")}`).bind(partnerId).first();
  return partner && !(await blockPairExists(env, userId, partnerId)) ? partner.username : null;
}

async function writesMostOfIt(env, postId, userId) {
  const replies = await db(env).prepare(`SELECT COUNT(*) AS total, SUM(p.author_id = ?1) AS mine FROM posts p WHERE p.parent_id = ?2 AND ${SEEN("p")}`)
    .bind(userId, postId).first();
  const total = Number(replies.total) + 1;
  if (total < await getNumberSetting(env, "summary_posts_required")) return false;
  return Number(replies.mine ?? 0) * 100 / total >= await getNumberSetting(env, "dominating_topic_minimum_percent");
}

const ONCE_PER_POST = Object.freeze([
  ["get_a_room", async (...about) => {
    const username = await onlyPartner(...about);
    return username && { username };
  }],
  ["dominating_topic", async (...about) => (await writesMostOfIt(...about)) && {}],
]);

async function hintFor(env, user, postId) {
  const post = await viewablePost(env, postId, user);
  if (!post || isReply(post) || Number(post.author_id) === user.id) return null;
  if (await isReported(env, postId, user.id)) return { id: "dont_feed_the_trolls" };
  const written = await scalar(db(env).prepare("SELECT COUNT(*) FROM posts WHERE author_id = ?").bind(user.id));
  if (Number(written) < await getNumberSetting(env, "educate_until_posts")) return null;
  for (const [id, check] of ONCE_PER_POST) {
    const seenKey = `${SEEN_PREFIX}${id}.${postId}.${user.id}`;
    if (await db(env).prepare("SELECT 1 FROM site_settings WHERE key = ?").bind(seenKey).first()) continue;
    const extra = await check(env, postId, user.id);
    if (!extra) continue;
    await saveSettingRow(db(env), seenKey, "1").run();
    return { id, ...extra };
  }
  return null;
}

export async function handleComposerHintRoutes(request, env, url, path, method) {
  if (path !== "/api/composer-messages") return null;
  if (method !== "GET") fail(405, "method_not_supported");
  const { user } = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read", "composer-messages:" + user.id);
  const postId = sentPostId(url.searchParams.get("postId"), "send the post's id as a number.");
  return json({ message: await hintFor(env, user, postId) });
}
