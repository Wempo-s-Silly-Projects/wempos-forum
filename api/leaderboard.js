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
// It counts what a guest could find (member-counts.js), and there are no
// banned members on the board. A signed-in member also never meets someone
// they have a block with.
//
// With the "discourse-gamification" module on, the owner picks what each thing
// is worth and ?period= can be month, year or all.
import { readSession } from "./core/auth.js";
import { viewerBlockFilterSql } from "./core/blocks.js";
import { db, rows } from "./core/db.js";
import { json } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { getNumberSetting } from "./core/settings.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { askMemberCounts } from "./member-counts.js";

const BOARD_SIZE = 10;
// More than fit, because bans and blocks take some of them off again.
const CANDIDATES = 200;
const PERIODS = new Set(["month", "year", "all"]);
const PLAIN_WEIGHTS = Object.freeze({ thread: 2, reply: 1, reaction: 1 });

async function ownerWeights(env, request) {
  const [thread, reply, reaction] = await Promise.all(["thread", "reply", "reaction"].map(
    (what) => getNumberSetting(env, `gamification_${what}_points`, request),
  ));
  return { thread, reply, reaction };
}

/** Who of these may be on this viewer's board: a map from id to the member's row. */
async function membersOnBoard(env, viewer, ids) {
  const blocks = viewerBlockFilterSql(viewer, "u.id");
  const found = await rows(db(env).prepare(
    "SELECT u.id, u.username, u.username_key FROM users u WHERE u.id IN (SELECT value FROM json_each(?)) " +
      `AND u.role IN ('member', 'moderator', 'admin') AND NOT ${ACTIVE_BAN_SQL("u.id")}${blocks}`,
  ).bind(JSON.stringify(ids), ...(blocks ? [viewer.id, viewer.id] : [])));
  return new Map(found.map((row) => [Number(row.id), row]));
}

const byScore = (a, b) => b.numbers.score - a.numbers.score || (a.row.username_key < b.row.username_key ? -1 : 1);

const toEntry = ({ numbers, row }) => ({
  userId: Number(row.id), username: row.username,
  threads: Number(numbers.threads), replies: Number(numbers.replies), reactionsReceived: Number(numbers.reactions), score: Number(numbers.score),
});

async function readBoard(request, env, viewer, weights, period = "all") {
  // The weights are numbers from the settings, never text from a visitor.
  const [thread, reply, reaction] = [weights.thread, weights.reply, weights.reaction].map(Number);
  const candidates = await askMemberCounts(request, env, {
    period,
    // Somebody with enough points for the board is among the top 500 in threads, replies or reactions.
    top: true,
    key: `leaderboard/${thread}/${reply}/${reaction}`,
    sql: (counts) => `SELECT uid, threads, replies, reactions, ${thread} * threads + ${reply} * replies + ${reaction} * reactions AS score ` +
      `FROM (${counts}) WHERE threads + replies + reactions > 0 ORDER BY score DESC, uid LIMIT ${CANDIDATES}`,
  });
  const members = await membersOnBoard(env, viewer, candidates.map(({ uid }) => Number(uid)));
  return candidates.map((numbers) => ({ numbers, row: members.get(Number(numbers.uid)) }))
    .filter(({ row }) => row).sort(byScore).slice(0, BOARD_SIZE).map(toEntry);
}

export async function handleLeaderboardRoutes(request, env, url, path, method) {
  if (path !== "/api/leaderboard" || method !== "GET") return null;
  const viewer = (await readSession(request, env))?.user ?? null;
  if (!(await isModuleOn(env, "discourse-gamification", request))) {
    return json({ allTime: { leaderboard: await readBoard(request, env, viewer, PLAIN_WEIGHTS) } });
  }
  const asked = url.searchParams.get("period");
  const period = PERIODS.has(asked) ? asked : "all";
  const weights = await ownerWeights(env, request);
  return json({ period, weights, board: { leaderboard: await readBoard(request, env, viewer, weights, period) } });
}
