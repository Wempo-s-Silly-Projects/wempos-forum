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

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedPost, seedUser } from "./helpers/seed.ts";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";
import { TOP_LISTS_MODULE, TOP_MAX_PAGE, parseTopPeriod } from "../api/top-lists.ts";
import type { TopReply } from "../api/top-lists.ts";
import { cleanTopPeriod, createTopPage, topApiPath, topPagePath } from "#client/top-lists.js";

const DAY = 86400;

async function setup(on: boolean) {
  const env = makeEnv({ CAPTCHA: "off" });
  const ownerId = await seedUser(env.__sqlite, { username: "tlowner", role: "admin" });
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: forgeSession(env.__sqlite, ownerId), body: { key: TOP_LISTS_MODULE, value: true } });
    assert.equal(res.status, 200);
  }
  const ann = await seedUser(env.__sqlite, { username: "tlann" });
  const bob = await seedUser(env.__sqlite, { username: "tlbob" });
  const fan = await seedUser(env.__sqlite, { username: "tlfan" });
  return { env, ann, bob, fan };
}
const like = (env: TestEnv, postId: number, userId: number): void => {
  env.__sqlite.prepare("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', ?)").run(postId, userId, now());
};
const age = (env: TestEnv, postId: number, days: number): void => {
  env.__sqlite.prepare("UPDATE posts SET created_at = ? WHERE id = ?").run(now() - days * DAY, postId);
};
const top = async (env: TestEnv, query = ""): Promise<Response> => call(env, "/api/top-lists" + query);
const read = async (env: TestEnv, query = ""): Promise<TopReply> => (await (await top(env, query)).json()) as TopReply;

test("module off: the route 404s", async () => {
  const { env } = await setup(false);
  assert.equal((await top(env)).status, 404);
});

test("period parsing: month by default, the four tabs, nothing weekly", () => {
  assert.equal(parseTopPeriod(null), "month");
  assert.equal(parseTopPeriod(""), "month");
  assert.equal(parseTopPeriod("day"), "day");
  assert.equal(parseTopPeriod("all"), "all");
  assert.equal(parseTopPeriod("week"), null);
  assert.equal(parseTopPeriod("weekly"), null);
});

test("bad period or page is a 400, and a page past the candidate window is too", async () => {
  const { env } = await setup(true);
  assert.equal((await top(env, "?period=week")).status, 400);
  assert.equal((await top(env, "?page=abc")).status, 400);
  assert.equal((await top(env, "?page=" + (TOP_MAX_PAGE + 1))).status, 400);
  assert.equal((await top(env, "?page=" + TOP_MAX_PAGE)).status, 200);
});

test("ranks by likes from other members; self-likes, unliked, hidden and reply posts stay out", async () => {
  const { env, ann, bob, fan } = await setup(true);
  const loved = seedPost(env.__sqlite, { authorId: ann, body: "loved", board: "showcase" });
  const liked = seedPost(env.__sqlite, { authorId: bob, body: "liked" });
  const selfOnly = seedPost(env.__sqlite, { authorId: ann, body: "self liked only" });
  const nobody = seedPost(env.__sqlite, { authorId: bob, body: "no likes" });
  const hidden = seedPost(env.__sqlite, { authorId: ann, body: "hidden", visibility: "hidden" });
  const reply = seedPost(env.__sqlite, { authorId: bob, body: "a reply", parentId: loved });
  like(env, loved, bob); like(env, loved, fan);
  like(env, liked, fan);
  like(env, selfOnly, ann);
  like(env, hidden, fan);
  like(env, reply, fan);
  assert.ok(nobody > 0);
  const reply1 = await read(env);
  assert.deepEqual(reply1.rows.map((r) => r.id), [loved, liked]);
  assert.deepEqual(reply1.rows.map((r) => r.likes), [2, 1]);
  assert.equal(reply1.rows[0]?.board, "showcase");
  assert.equal(reply1.period, "month");
  assert.equal(reply1.hasMore, false);
});

test("the period is a rolling window: an old post is in year and all, not in day or month", async () => {
  const { env, ann, fan } = await setup(true);
  const old = seedPost(env.__sqlite, { authorId: ann, body: "old favourite" });
  age(env, old, 100);
  const fresh = seedPost(env.__sqlite, { authorId: ann, body: "fresh" });
  like(env, old, fan); like(env, fresh, fan);
  assert.deepEqual((await read(env, "?period=day")).rows.map((r) => r.id), [fresh]);
  assert.deepEqual((await read(env, "?period=month")).rows.map((r) => r.id), [fresh]);
  assert.deepEqual((await read(env, "?period=year")).rows.map((r) => r.id).sort(), [old, fresh].sort());
  assert.deepEqual((await read(env, "?period=all")).rows.map((r) => r.id).sort(), [old, fresh].sort());
});

test("client: tabs, paths and the likes in each row", () => {
  assert.equal(cleanTopPeriod("week"), "month");
  assert.equal(cleanTopPeriod("day"), "day");
  assert.equal(topPagePath({ period: "month", page: 0 }), "/top");
  assert.equal(topPagePath({ period: "year", page: 2 }), "/top?period=year&page=2");
  assert.equal(topApiPath({ period: "day", page: 0 }), "/api/top-lists?period=day");
  const document = makeFakeDocument() as unknown as Parameters<typeof createTopPage>[0];
  const data = {
    rows: [{ id: 3, board: "general", author: "ann", excerpt: "hello", createdAt: "2026-01-02T00:00:00.000Z", replies: 1, likes: 4 }],
    hasMore: true, period: "month", page: 0,
  };
  const page = createTopPage(document, { period: "month", page: 0 }, data, "en") as unknown as FakeNode;
  const links: FakeNode[] = [];
  const walk = (node: FakeNode): void => { for (const child of node.children) { if (child.tagName === "A") links.push(child); walk(child); } };
  walk(page);
  const tabs = links.filter((l) => l.className === "leaderboard-period");
  assert.equal(tabs.length, 4);
  assert.equal(tabs.filter((l) => l.attributes["aria-current"] === "page").length, 1);
  assert.equal(tabs[0]?.attributes["href"], "/top?period=day");
  assert.ok(links.some((l) => l.className === "user-directory-next"));
});
