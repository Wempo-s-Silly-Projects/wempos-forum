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

// The leaderboard: GET /api/leaderboard, the ten members with the most points.
// Points come from posts started, replies written and reactions received.
//
// It counts what a guest could see: public posts (the whole chain for a
// reply), reactions by members who aren't banned, and no banned members on the
// board. A signed-in member also never meets someone they have a block with.
//
// With the "discourse-gamification" module on, the owner picks what each thing
// is worth and ?period= can be month, year or all.
import { readSession } from "./core/auth.js";
import { hasBlockPairs, viewerBlockFilterSql } from "./core/blocks.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { EDGE_TEXT_TTL_SECONDS, edgeCachedJson } from "./core/edge-cache.js";
import { json } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { getNumberSetting } from "./core/settings.js";
import { ACTIVE_BAN_SQL, publicChainSql } from "./core/visibility.js";

const BOARD_SIZE = 10;
const DAY = 86_400;
const PERIOD_SECONDS = Object.freeze({ month: 30 * DAY, year: 365 * DAY, all: 0 });
const PLAIN_WEIGHTS = Object.freeze({ thread: 2, reply: 1, reaction: 1 });

async function ownerWeights(env, request) {
  const [thread, reply, reaction] = await Promise.all(["thread", "reply", "reaction"].map(
    (what) => getNumberSetting(env, `gamification_${what}_points`, request),
  ));
  return { thread, reply, reaction };
}

function boardSql({ since, blocks }) {
  const lately = (column) => (since ? ` AND ${column} >= ?` : "");
  return "SELECT id, username, threads, replies, reactions FROM (SELECT u.id, u.username, u.username_key, " +
    `(SELECT COUNT(*) FROM posts t WHERE t.author_id = u.id AND t.parent_id IS NULL AND t.visibility = 'public'${lately("t.created_at")}) AS threads, ` +
    `(SELECT COUNT(*) FROM posts a WHERE a.author_id = u.id AND a.parent_id IS NOT NULL AND ${publicChainSql("a")}${lately("a.created_at")}) AS replies, ` +
    `(SELECT COUNT(*) FROM reactions r JOIN posts p ON p.id = r.post_id WHERE p.author_id = u.id AND ${publicChainSql("p")} ` +
    `AND NOT ${ACTIVE_BAN_SQL("r.user_id")}${lately("r.created_at")}) AS reactions ` +
    `FROM users u WHERE u.role IN ('member', 'moderator', 'admin') AND NOT ${ACTIVE_BAN_SQL("u.id")}${blocks}) ` +
    "WHERE threads + replies + reactions > 0 " +
    `ORDER BY ? * threads + ? * replies + ? * reactions DESC, username_key ASC LIMIT ${BOARD_SIZE}`;
}

async function readBoard(env, viewer, weights, since = 0) {
  const blocks = viewerBlockFilterSql(viewer, "u.id");
  const found = await rows(db(env).prepare(boardSql({ since, blocks })).bind(
    ...(since ? [since, since, since] : []),
    ...(blocks ? [viewer.id, viewer.id] : []),
    weights.thread, weights.reply, weights.reaction,
  ));
  return found.map((row) => {
    const [threads, replies, reactionsReceived] = [row.threads, row.replies, row.reactions].map(Number);
    return {
      userId: Number(row.id), username: row.username, threads, replies, reactionsReceived,
      score: weights.thread * threads + weights.reply * replies + weights.reaction * reactionsReceived,
    };
  });
}

export async function handleLeaderboardRoutes(request, env, url, path, method) {
  if (path !== "/api/leaderboard" || method !== "GET") return null;
  const viewer = (await readSession(request, env))?.user ?? null;
  // A board reads every post and reaction, so everyone who would see the
  // guests' board shares one copy. Only a block makes yours different.
  const isOwn = await hasBlockPairs(env, viewer);
  // Built as a guest: a block made since that check must not get into the copy.
  const boardViewer = isOwn ? viewer : null;
  const share = (key, build) => (isOwn ? build() : edgeCachedJson(request, env, "/leaderboard/" + key, build, EDGE_TEXT_TTL_SECONDS));
  if (!(await isModuleOn(env, "discourse-gamification", request))) {
    return json({ allTime: { leaderboard: await share("plain", () => readBoard(env, boardViewer, PLAIN_WEIGHTS)) } });
  }
  const asked = url.searchParams.get("period");
  const period = Object.hasOwn(PERIOD_SECONDS, asked ?? "") ? asked : "all";
  const weights = await ownerWeights(env, request);
  const build = async () => {
    const length = PERIOD_SECONDS[period];
    const leaderboard = await readBoard(env, boardViewer, weights, length ? nowSeconds() - length : 0);
    return { period, weights, board: { leaderboard } };
  };
  // The weights are in the key, so a change shows at once.
  return json(await share(`${period}/${weights.thread}-${weights.reply}-${weights.reaction}`, build));
}
