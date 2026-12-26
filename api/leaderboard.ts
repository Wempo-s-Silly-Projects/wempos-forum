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

// All-time leaderboard (v2.5 weekly → permanent, owner's call): the top ten
// contributors ever — threads started (×2), replies written, and reactions
// RECEIVED on their content; the score is transparent addition. Currently
// banned members are excluded (their content is hidden; the leaderboard
// mirrors). Zero-activity members never appear.
import { forumDb } from "./core/forum-db.ts";
import { readSession } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { EDGE_TEXT_TTL_SECONDS, edgeCachedJson } from "./core/edge-cache.ts";
import { json } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { getNumberSetting } from "./core/site-settings.ts";
import { hasBlockPairs, viewerBlockFilterSql } from "./core/blocks.ts";
import { ACTIVE_BAN_SQL, publicChainSql } from "./core/visibility.ts";

const LEADERBOARD_SIZE = 10;

// Points and leaderboards (Discourse-parity C10, module discourse-gamification).
// With the module off the board is exactly the plain all-time one (2 / 1 / 1).
// On: the owner's weights (site settings) and a ?period= of month, year or all.
// No weekly board on purpose ("this week" was removed).
export const GAMIFICATION_MODULE = "discourse-gamification";
export const LEADERBOARD_PERIODS = Object.freeze({ month: 30 * 86400, year: 365 * 86400, all: 0 } as const);
export type LeaderboardPeriod = keyof typeof LEADERBOARD_PERIODS;
export interface PointWeights { thread: number; reply: number; reaction: number }
const PLAIN_WEIGHTS: PointWeights = Object.freeze({ thread: 2, reply: 1, reaction: 1 });

export const parsePeriod = (raw: unknown): LeaderboardPeriod =>
  typeof raw === "string" && Object.hasOwn(LEADERBOARD_PERIODS, raw) ? raw as LeaderboardPeriod : "all";

async function readWeights(env: Env, request: Request): Promise<PointWeights> {
  const [thread, reply, reaction] = await Promise.all([
    getNumberSetting(env, "gamification_thread_points", request),
    getNumberSetting(env, "gamification_reply_points", request),
    getNumberSetting(env, "gamification_reaction_points", request),
  ]);
  return { thread, reply, reaction };
}

interface BoardRow { userId: number; username: unknown; threads: number; replies: number; reactionsReceived: number; score: number }

// Builds one board. `since` is a unix-seconds cutoff (0 = no cutoff, the plain
// SQL); `weights` are integers from settings, bound, never pasted in.
async function buildBoard(
  env: Env, viewer: { id: number } | null, since: number, weights: PointWeights,
): Promise<BoardRow[]> {
  // Wave 40: only what a guest could see counts: public posts, and
  // reactions on public posts by members who are not actively banned, and a
  // signed-in non-staff viewer never sees a block-paired member listed.
  // Wave 5.10: "public" means the whole chain (publicChainSql): a public
  // reply under a hidden or banned-author root counts nowhere.
  const blocks = viewerBlockFilterSql(viewer, "u.id");
  const cut = (column: string): string => (since ? " AND " + column + " >= ?" : "");
  const result = await forumDb(env).prepare(
    "SELECT id, username, threads, replies, reactions_received FROM (" +
    "SELECT u.id, u.username, u.username_key, " +
    "(SELECT COUNT(*) FROM posts WHERE author_id = u.id AND parent_id IS NULL AND visibility = 'public'" + cut("created_at") + ") AS threads, " +
    "(SELECT COUNT(*) FROM posts lr WHERE lr.author_id = u.id AND lr.parent_id IS NOT NULL AND " +
    publicChainSql("lr") + cut("lr.created_at") + ") AS replies, " +
    "(SELECT COUNT(*) FROM reactions rr JOIN posts p ON p.id = rr.post_id " +
    "WHERE p.author_id = u.id AND " + publicChainSql("p") + " AND NOT " + ACTIVE_BAN_SQL("rr.user_id") + cut("rr.created_at") +
    ") AS reactions_received " +
    "FROM users u WHERE u.role IN ('member', 'moderator', 'admin') " +
    "AND NOT " + ACTIVE_BAN_SQL("u.id") + blocks +
    ") WHERE threads + replies + reactions_received > 0 " +
    "ORDER BY ? * threads + ? * replies + ? * reactions_received DESC, username_key ASC LIMIT " + LEADERBOARD_SIZE,
  ).bind(
    ...(since ? [since, since, since] : []),
    ...(blocks && viewer ? [viewer.id, viewer.id] : []),
    weights.thread, weights.reply, weights.reaction,
  ).all();
  return (result.results || []).map((row) => {
    const threads = Number(row.threads);
    const replies = Number(row.replies);
    const reactionsReceived = Number(row.reactions_received);
    return {
      userId: Number(row.id), username: row.username, threads, replies, reactionsReceived,
      score: weights.thread * threads + weights.reply * replies + weights.reaction * reactionsReceived,
    };
  });
}

export async function handleLeaderboardRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== "/api/leaderboard" || method !== "GET") return null;
  const session = await readSession(request, env);
  const viewer = session && session.user ? session.user : null;
  // A board reads every post and reaction, so everyone who would see the
  // guests' board shares one copy: only a member with a block pair gets their
  // own, built live. Moderation bumps the generation, so it shows at once.
  const shared = !(await hasBlockPairs(env, viewer));
  // The shared copy is built as a guest: a block made since that check must
  // not end up in it.
  const boardViewer = shared ? null : viewer;
  const share = <T>(key: string, build: () => Promise<T>): Promise<T> =>
    shared ? edgeCachedJson(request, env, "/leaderboard/" + key, build, EDGE_TEXT_TTL_SECONDS) : build();
  // Module off: the plain all-time board, unchanged (period and weights ignored).
  if (!(await isModuleOn(env, GAMIFICATION_MODULE, request))) {
    return json({ allTime: { leaderboard: await share("plain", () => buildBoard(env, boardViewer, 0, PLAIN_WEIGHTS)) } });
  }
  const period = parsePeriod(url.searchParams.get("period"));
  const weights = await readWeights(env, request);
  const build = async () => {
    const since = LEADERBOARD_PERIODS[period] ? nowSeconds() - LEADERBOARD_PERIODS[period] : 0;
    return { period, weights, board: { leaderboard: await buildBoard(env, boardViewer, since, weights) } };
  };
  // The key carries the weights, so an owner change shows at once.
  const body = await share(`${period}/${weights.thread}-${weights.reply}-${weights.reaction}`, build);
  return json(body);
}
