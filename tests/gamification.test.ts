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

// Points and leaderboards (Discourse-parity C10, module discourse-gamification):
// off by default (the plain 2/1/1 all-time board, old reply shape), on gives
// owner-set weights and month/year/all periods, hidden and banned content
// never counts, and the client helpers read both reply shapes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import type { ForgedSession } from "./helpers/seed.ts";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";
import { GAMIFICATION_MODULE, parsePeriod } from "../api/leaderboard.ts";
import { createPeriodTabs, createPointsLine, leaderboardApiPath, readLeaderboardReply } from "#client/leaderboard-table.js";

interface Row { username: string; score: number; threads: number; replies: number; reactionsReceived: number }
interface PlainBody { allTime: { leaderboard: Row[] } }
interface GameBody { period: string; weights: { thread: number; reply: number; reaction: number }; board: { leaderboard: Row[] } }
const DAY = 86400;

async function setup(on: boolean) {
  const env = makeEnv({ CAPTCHA: "off" });
  const ownerId = await seedUser(env.__sqlite, { username: "gamowner", role: "admin" });
  const owner = forgeSession(env.__sqlite, ownerId);
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: owner, body: { key: GAMIFICATION_MODULE, value: true } });
    assert.equal(res.status, 200);
  }
  return { env, owner };
}
const setWeight = async (env: TestEnv, owner: ForgedSession, key: string, value: number) => {
  const res = await call(env, "/api/admin/settings", { method: "PUT", session: owner, body: { key, value } });
  assert.equal(res.status, 200);
};
const board = async <T>(env: TestEnv, query = "", session?: ForgedSession): Promise<T> => {
  const res = await call(env, "/api/leaderboard" + query, session ? { session } : {});
  assert.equal(res.status, 200);
  return (await res.json()) as T;
};
const backdate = (env: TestEnv, postId: number, ageSeconds: number) =>
  env.__sqlite.prepare("UPDATE posts SET created_at = ? WHERE id = ?").run(now() - ageSeconds, postId);

test("module off keeps the plain 2/1/1 board and ignores ?period", async () => {
  const { env } = await setup(false);
  const ann = await seedUser(env.__sqlite, { username: "gamann" });
  const root = seedPost(env.__sqlite, { authorId: ann, body: "hello board" });
  seedPost(env.__sqlite, { authorId: ann, body: "a reply", parentId: root });
  backdate(env, root, 400 * DAY);
  const body = await board<PlainBody>(env, "?period=month");
  assert.equal(body.allTime.leaderboard.length, 1);
  assert.equal(body.allTime.leaderboard[0]?.score, 3);
});

test("module on returns period, weights and the board", async () => {
  const { env } = await setup(true);
  const ann = await seedUser(env.__sqlite, { username: "gamann" });
  seedPost(env.__sqlite, { authorId: ann, body: "hello board" });
  const body = await board<GameBody>(env);
  assert.equal(body.period, "all");
  assert.deepEqual(body.weights, { thread: 2, reply: 1, reaction: 1 });
  assert.equal(body.board.leaderboard[0]?.score, 2);
});

test("owner weights change the score and the order", async () => {
  const { env, owner } = await setup(true);
  const poster = await seedUser(env.__sqlite, { username: "gamposter" });
  const replier = await seedUser(env.__sqlite, { username: "gamreplier" });
  const root = seedPost(env.__sqlite, { authorId: poster, body: "one post" });
  seedPost(env.__sqlite, { authorId: replier, body: "r1", parentId: root });
  seedPost(env.__sqlite, { authorId: replier, body: "r2", parentId: root });
  seedPost(env.__sqlite, { authorId: replier, body: "r3", parentId: root });
  let body = await board<GameBody>(env);
  assert.equal(body.board.leaderboard[0]?.username, "gamreplier");
  await setWeight(env, owner, "gamification_thread_points", 10);
  await setWeight(env, owner, "gamification_reply_points", 0);
  body = await board<GameBody>(env);
  assert.deepEqual(body.weights, { thread: 10, reply: 0, reaction: 1 });
  assert.equal(body.board.leaderboard[0]?.username, "gamposter");
  assert.equal(body.board.leaderboard[0]?.score, 10);
});

test("periods filter by age and unknown periods fall back to all", async () => {
  const { env } = await setup(true);
  const ann = await seedUser(env.__sqlite, { username: "gamann" });
  const bob = await seedUser(env.__sqlite, { username: "gambob" });
  seedPost(env.__sqlite, { authorId: ann, body: "fresh" });
  backdate(env, seedPost(env.__sqlite, { authorId: bob, body: "mid" }), 100 * DAY);
  backdate(env, seedPost(env.__sqlite, { authorId: bob, body: "old" }), 400 * DAY);
  const names = async (period: string) => (await board<GameBody>(env, "?period=" + period)).board.leaderboard.map((r) => r.username + ":" + r.threads);
  assert.deepEqual(await names("month"), ["gamann:1"]);
  assert.equal((await board<GameBody>(env, "?period=year")).board.leaderboard.length, 2);
  assert.equal((await board<GameBody>(env, "?period=all")).board.leaderboard.find((r) => r.username === "gambob")?.threads, 2);
  const odd = await board<GameBody>(env, "?period=week");
  assert.equal(odd.period, "all");
  assert.equal(parsePeriod("week"), "all");
  assert.equal(parsePeriod("month"), "month");
});

test("hidden posts and banned members never count; members see the board too", async () => {
  const { env } = await setup(true);
  const ann = await seedUser(env.__sqlite, { username: "gamann" });
  const banned = await seedUser(env.__sqlite, { username: "gambanned" });
  seedPost(env.__sqlite, { authorId: ann, body: "public one" });
  seedPost(env.__sqlite, { authorId: ann, body: "hidden one", visibility: "hidden" });
  seedPost(env.__sqlite, { authorId: banned, body: "banned post" });
  seedBan(env.__sqlite, banned);
  const asGuest = await board<GameBody>(env);
  assert.deepEqual(asGuest.board.leaderboard.map((r) => r.username), ["gamann"]);
  assert.equal(asGuest.board.leaderboard[0]?.threads, 1);
  const asMember = await board<GameBody>(env, "?period=all", forgeSession(env.__sqlite, ann));
  assert.deepEqual(asMember.board.leaderboard.map((r) => r.username), ["gamann"]);
});

test("client reads both reply shapes and ignores junk", () => {
  const row = { username: "ann", score: 3, threads: 1, replies: 1, reactionsReceived: 0 };
  const plain = readLeaderboardReply({ allTime: { leaderboard: [row] } });
  assert.equal(plain.rows.length, 1);
  assert.equal(plain.weights, null);
  const game = readLeaderboardReply({ period: "month", weights: { thread: 2, reply: 1, reaction: 5 }, board: { leaderboard: [row, { score: 1 }, null] } });
  assert.equal(game.rows.length, 1);
  assert.deepEqual(game.weights, { thread: 2, reply: 1, reaction: 5 });
  assert.deepEqual(readLeaderboardReply(null), { rows: [], weights: null });
  assert.equal(leaderboardApiPath("year"), "/api/leaderboard?period=year");
});

test("period tabs mark the pressed one and report clicks; points line shows the weights", () => {
  const document = makeFakeDocument() as unknown as Parameters<typeof createPeriodTabs>[0];
  const picked: string[] = [];
  const box = createPeriodTabs(document, "month", (id) => picked.push(id)) as unknown as FakeNode;
  const buttons = [...box.children] as FakeNode[];
  assert.equal(buttons.length, 3);
  assert.equal(buttons[0]?.attributes["aria-pressed"], "true");
  assert.equal(buttons[2]?.attributes["aria-pressed"], "false");
  for (const fn of buttons[2]?.listeners["click"] ?? []) fn({} as never);
  assert.deepEqual(picked, ["all"]);
  assert.equal(buttons[2]?.attributes["aria-pressed"], "true");
  assert.equal(buttons[0]?.attributes["aria-pressed"], "false");
  const line = createPointsLine(document, { thread: 2, reply: 1, reaction: 7 }) as unknown as FakeNode;
  assert.equal(line.className, "muted leaderboard-points");
});
