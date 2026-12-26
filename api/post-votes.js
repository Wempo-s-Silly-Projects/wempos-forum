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

// Voting on questions and answers (module discourse-post-voting): on the help
// board, members vote a question and its direct replies up or down.
//
//   GET    /api/post-votes?posts=1,2     { scores, mine, votable, own, canVote }
//   PUT    /api/post-votes?post=1        { direction: "up" | "down" }
//   DELETE /api/post-votes?post=1        take the vote back
//
// A vote can be changed for post_voting_undo_vote_action_window minutes (0:
// never). No answer ever names a voter, votes on posts the viewer can't see
// are 404, and banned voters don't count.
import { readSession } from "./core/auth.js";
import { db, nowSeconds, rows, scalar } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { sentPostId } from "./core/post-access.js";
import { getSetting } from "./core/settings.js";
import { ACTIVE_BAN_SQL, viewableBySql } from "./core/visibility.js";
import { startMemberWrite } from "./core/writers.js";

const BOARD = "help";
const MAX_POSTS = 50;
const DIRECTIONS = Object.freeze({ up: 1, down: -1 });

const scoreSql = (postId) =>
  `(SELECT COALESCE(SUM(v.direction), 0) FROM post_votes v WHERE v.post_id = ${postId} AND NOT ${ACTIVE_BAN_SQL("v.user_id")})`;
// A post on the help board, or a direct reply to one.
const VOTABLE_SQL = `((p.parent_id IS NULL AND p.board = '${BOARD}') OR EXISTS (` +
  `SELECT 1 FROM posts q WHERE q.id = p.parent_id AND q.parent_id IS NULL AND q.board = '${BOARD}'))`;

async function readVotes(request, env, url) {
  await rateLimit(request, env, "read");
  const viewer = (await readSession(request, env))?.user ?? null;
  const asked = [...new Set((url.searchParams.get("posts") ?? "").split(",").filter(Boolean))];
  if (asked.length > MAX_POSTS) throw new HttpError(400, "that's too many posts at once.");
  const ids = asked.map((id) => sentPostId(id, "send post ids as numbers."));
  const viewable = viewableBySql("p", viewer);
  const viewerId = viewer?.id ?? 0;
  const posts = ids.length === 0 ? [] : await rows(db(env).prepare(
    `SELECT p.id, p.author_id = ? AS own, ${scoreSql("p.id")} AS score, ` +
      "(SELECT m.direction FROM post_votes m WHERE m.post_id = p.id AND m.user_id = ?) AS mine " +
      `FROM posts p WHERE p.id IN (SELECT value FROM json_each(?)) AND ${VOTABLE_SQL} AND ${viewable.sql}`,
  ).bind(viewerId, viewerId, JSON.stringify(ids), ...viewable.binds));
  return json({
    scores: Object.fromEntries(posts.map(({ id, score }) => [id, Number(score)])),
    mine: Object.fromEntries(posts.filter(({ mine }) => mine !== null).map(({ id, mine }) => [id, Number(mine)])),
    votable: posts.map(({ id }) => Number(id)),
    own: posts.filter(({ own }) => Number(own) === 1).map(({ id }) => Number(id)),
    canVote: viewer !== null,
  });
}

const answer = async (env, postId, mine) =>
  json({ ok: true, score: Number(await scalar(db(env).prepare(`SELECT ${scoreSql("?")} AS score`).bind(postId), "score")), mine });

/** Who votes on what, and the vote they already have there ({ direction: null } when none). */
async function readBallot(request, env, url) {
  const postId = url.searchParams.get("post");
  const user = await startMemberWrite(request, env, "pvote:");
  const id = sentPostId(postId);
  const viewable = viewableBySql("p", user);
  const post = await db(env).prepare(
    `SELECT p.author_id, ${VOTABLE_SQL} AS votable, m.direction, m.created_at FROM posts p ` +
      `LEFT JOIN post_votes m ON m.post_id = p.id AND m.user_id = ? WHERE p.id = ? AND ${viewable.sql}`,
  ).bind(user.id, id, ...viewable.binds).first();
  if (!post) fail(404, "post_not_found");
  if (Number(post.votable) !== 1) throw new HttpError(404, "voting isn't on for that post.");
  if (Number(post.author_id) === user.id) throw new HttpError(403, "you can't vote on your own post.");
  return { userId: user.id, postId: id, direction: post.direction, castAt: post.created_at };
}

async function assertChangeable(env, { direction, castAt }) {
  if (direction === null) return;
  const minutes = Number(await getSetting(env, "post_voting_undo_vote_action_window"));
  if (minutes <= 0 || nowSeconds() - Number(castAt) > minutes * 60) throw new HttpError(409, "it's too late to change that vote.");
}

async function vote(request, env, url) {
  const ballot = await readBallot(request, env, url);
  const { direction: name } = await readJson(request);
  if (typeof name !== "string" || !Object.hasOwn(DIRECTIONS, name)) throw new HttpError(400, "vote up or down.");
  const direction = DIRECTIONS[name];
  if (ballot.direction !== direction) {
    await assertChangeable(env, ballot);
    // A flipped vote keeps its first time. (Taking it back and voting again,
    // while that is still allowed, starts over.)
    await db(env).prepare(
      "INSERT INTO post_votes (post_id, user_id, direction, created_at) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(post_id, user_id) DO UPDATE SET direction = excluded.direction",
    ).bind(ballot.postId, ballot.userId, direction, nowSeconds()).run();
  }
  return answer(env, ballot.postId, direction);
}

async function takeBack(request, env, url) {
  const ballot = await readBallot(request, env, url);
  await assertChangeable(env, ballot);
  await db(env).prepare("DELETE FROM post_votes WHERE post_id = ? AND user_id = ?").bind(ballot.postId, ballot.userId).run();
  return answer(env, ballot.postId, 0);
}

const METHODS = Object.freeze({ GET: readVotes, PUT: vote, DELETE: takeBack });

export function handlePostVoteRoutes(request, env, url, path, method) {
  if (path !== "/api/post-votes") return null;
  return (METHODS[method] ?? fail(405, "method_not_supported"))(request, env, url);
}
