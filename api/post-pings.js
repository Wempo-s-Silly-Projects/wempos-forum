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

// Who hears about a new post or reply. A member gets one ping per post at
// most, so the order matters: a reply to you beats a mention, and a mention
// beats a post you follow. `toLists: false` leaves out the author's followers
// and the board's watchers, for what the forum's own bot writes.
import { BOARD_WATCH_MODULE, boardWatchLabel, newPostWatchers } from "./board-watch.js";
import { blockPairSql } from "./core/blocks.js";
import { db } from "./core/db.js";
import { isModuleOn } from "./core/modules.js";
import { newPostFollowers, newPostLabel } from "./follows.js";
import { mentionedMembers } from "./mentions.js";
import { fanOutStatements, mutedKindSql, notificationBatchStatements, pingMany } from "./notifications.js";

const MOST_REPLY_PINGS = 100;

/** How every mention's label starts; api/push.js knows them by it. */
export const MENTIONED_BY = "You were mentioned by ";
const mentionLabel = (username) => MENTIONED_BY + (username ?? "a member");

export async function pingAboutPost(env, request, { postId, author, board, body, now, toLists = true }) {
  const [watching, mentioned] = await Promise.all([
    toLists && isModuleOn(env, BOARD_WATCH_MODULE, request),
    mentionedMembers(env, body, author.id),
  ]);
  const database = db(env);
  const about = { targetPostId: postId, replyId: postId, now };
  await database.batch([
    ...fanOutStatements(database, mentioned, { ...about, kind: "mention", label: mentionLabel(author.username) }),
    ...(toLists ? pingMany(database, newPostFollowers(author.id, watching ? postId : null), { ...about, label: newPostLabel(author.username) }) : []),
    ...(watching ? pingMany(database, newPostWatchers(board, author.id), { ...about, label: boardWatchLabel(board) }) : []),
  ]);
}

const FOLLOWING_THIS_POST = "SELECT * FROM (SELECT user_id, 0 AS list, created_at AS since FROM thread_subscriptions " +
  `WHERE post_id = ? ORDER BY created_at LIMIT ${MOST_REPLY_PINGS})`;
const WATCHING_ITS_BOARD = "SELECT * FROM (SELECT w.user_id, 1 AS list, w.updated_at AS since FROM posts p " +
  "JOIN board_watches w ON w.board = COALESCE(p.board, 'general') AND w.level = 'watch' " +
  `WHERE p.id = ? ORDER BY w.updated_at, w.user_id LIMIT ${MOST_REPLY_PINGS})`;

function replyFollowers(rootId, authorId, watching) {
  const lists = watching ? [FOLLOWING_THIS_POST, WATCHING_ITS_BOARD] : [FOLLOWING_THIS_POST];
  return {
    sql: `SELECT s.user_id FROM (${lists.join(" UNION ALL ")}) s JOIN (SELECT ? AS id) author WHERE s.user_id <> author.id ` +
      `AND NOT ${blockPairSql("s.user_id", "author.id")} AND NOT ${mutedKindSql("s.user_id", "subscription")} ` +
      `GROUP BY s.user_id ORDER BY MIN(s.list), MIN(s.since), s.user_id LIMIT ${MOST_REPLY_PINGS}`,
    binds: [...lists.map(() => rootId), Number(authorId)],
  };
}

/** `target` is the post or reply that was answered, `rootId` the post it all hangs under. */
export async function pingAboutReply(env, request, { replyId, author, target, rootId, body, now, toLists = true }) {
  const [watching, mentioned] = await Promise.all([
    toLists && isModuleOn(env, BOARD_WATCH_MODULE, request),
    mentionedMembers(env, body, author.id),
  ]);
  const database = db(env);
  const about = { targetPostId: Number(target.id), replyId, now };
  await database.batch([
    ...notificationBatchStatements(database, target.author_id, author.id, about.targetPostId, replyId, now),
    // They got the reply's own ping, or muted those on purpose.
    ...fanOutStatements(database, mentioned.filter((id) => id !== Number(target.author_id)),
      { ...about, kind: "mention", label: mentionLabel(author.username) }),
    ...pingMany(database, replyFollowers(rootId, author.id, watching), { ...about, except: target.author_id }),
  ]);
}
