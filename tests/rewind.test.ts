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

// Year in review (Discourse-parity C11, module discourse-rewind): off by
// default (404), signed in only, own data only, one calendar year at a time,
// public-face counts (hidden posts never count), and the client card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedPost, seedUser } from "./helpers/seed.ts";
import type { ForgedSession } from "./helpers/seed.ts";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";
import { REWIND_MODULE, parseRewindYear, rewindYears } from "../api/rewind.ts";
import type { Rewind } from "../api/rewind.ts";
import { createRewind, monthName, rewindPath } from "#client/rewind.js";

const DAY = 86400;
const year = new Date().getUTCFullYear();
const at = (y: number, month: number, day = 10): number => Date.UTC(y, month - 1, day, 12) / 1000;

async function setup(on: boolean) {
  const env = makeEnv({ CAPTCHA: "off" });
  const ownerId = await seedUser(env.__sqlite, { username: "rwowner", role: "admin" });
  const owner = forgeSession(env.__sqlite, ownerId);
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: owner, body: { key: REWIND_MODULE, value: true } });
    assert.equal(res.status, 200);
  }
  const ann = await seedUser(env.__sqlite, { username: "rwann" });
  // joined two years ago so last year and the year before are on offer
  env.__sqlite.prepare("UPDATE users SET created_at = ? WHERE id = ?").run(now() - 800 * DAY, ann);
  return { env, ann, session: forgeSession(env.__sqlite, ann) };
}
const stamp = (env: TestEnv, postId: number, seconds: number) =>
  env.__sqlite.prepare("UPDATE posts SET created_at = ? WHERE id = ?").run(seconds, postId);
const like = (env: TestEnv, postId: number, userId: number, seconds: number) =>
  env.__sqlite.prepare("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', ?)").run(postId, userId, seconds);
const rewind = async (env: TestEnv, session: ForgedSession | undefined, query = ""): Promise<Response> =>
  call(env, "/api/me/rewind" + query, session ? { session } : {});

test("module off: the route 404s", async () => {
  const { env, session } = await setup(false);
  assert.equal((await rewind(env, session)).status, 404);
});

test("signed out is refused, and a bad year is a 400", async () => {
  const { env, session } = await setup(true);
  assert.equal((await rewind(env, undefined)).status, 401);
  assert.equal((await rewind(env, session, "?year=1999")).status, 400);
  assert.equal((await rewind(env, session, "?year=abc")).status, 400);
  assert.equal((await rewind(env, session, "?year=" + (year + 1))).status, 400);
});

test("counts one year of your own public posts, likes, busiest month, board and top post", async () => {
  const { env, ann, session } = await setup(true);
  const fan = await seedUser(env.__sqlite, { username: "rwfan" });
  const lastYear = year - 1;
  const root = seedPost(env.__sqlite, { authorId: ann, body: "my best one", board: "showcase" });
  stamp(env, root, at(lastYear, 3, 4));
  const reply = seedPost(env.__sqlite, { authorId: ann, body: "a reply", parentId: root });
  stamp(env, reply, at(lastYear, 3, 5));
  const other = seedPost(env.__sqlite, { authorId: ann, body: "later", board: "showcase" });
  stamp(env, other, at(lastYear, 7, 1));
  const hidden = seedPost(env.__sqlite, { authorId: ann, body: "hidden", visibility: "hidden" });
  stamp(env, hidden, at(lastYear, 3, 6));
  const thisYear = seedPost(env.__sqlite, { authorId: ann, body: "this year" });
  stamp(env, thisYear, now() - 60);
  like(env, root, fan, at(lastYear, 4, 1));
  like(env, root, ann, at(lastYear, 4, 2)); // a self-like never counts
  const given = seedPost(env.__sqlite, { authorId: fan, body: "fan post" });
  stamp(env, given, at(lastYear, 5, 1));
  like(env, given, ann, at(lastYear, 5, 2));
  const res = await rewind(env, session, "?year=" + lastYear);
  assert.equal(res.status, 200);
  const body = (await res.json()) as Rewind;
  assert.equal(body.year, lastYear);
  assert.deepEqual(body.stats, { posts: 2, replies: 1, likesReceived: 1, likesGiven: 1, activeDays: 3 });
  assert.equal(body.busiestMonth, 3);
  assert.equal(body.topBoard, "showcase");
  assert.equal(body.topPost?.id, root);
  assert.equal(body.topPost?.likes, 1);
  assert.ok(body.years.includes(lastYear) && body.years.includes(year));
  const current = (await (await rewind(env, session)).json()) as Rewind;
  assert.equal(current.year, year);
  assert.equal(current.stats.posts, 1);
});

test("an empty year is all zeros with nothing to brag about", async () => {
  const { env, session } = await setup(true);
  const body = (await (await rewind(env, session, "?year=" + (year - 1))).json()) as Rewind;
  assert.deepEqual(body.stats, { posts: 0, replies: 0, likesReceived: 0, likesGiven: 0, activeDays: 0 });
  assert.equal(body.busiestMonth, null);
  assert.equal(body.topBoard, null);
  assert.equal(body.topPost, null);
});

test("year helpers: years run from the join year to now, parse rejects the rest", () => {
  const stampNow = at(2026, 12, 17);
  assert.deepEqual(rewindYears(at(2024, 6), stampNow), [2026, 2025, 2024]);
  assert.deepEqual(rewindYears(at(2026, 1), stampNow), [2026]);
  assert.equal(parseRewindYear(null, [2026, 2025]), 2026);
  assert.equal(parseRewindYear("2025", [2026, 2025]), 2025);
  assert.throws(() => parseRewindYear("2024", [2026, 2025]));
});

test("client card: a button per year with the shown one pressed, picks report, month names localise", () => {
  const document = makeFakeDocument() as unknown as Parameters<typeof createRewind>[0];
  const picked: number[] = [];
  const data = {
    year: 2026, years: [2026, 2025],
    stats: { posts: 2, replies: 1, likesReceived: 3, likesGiven: 0, activeDays: 2 },
    busiestMonth: 3, topBoard: "general", topPost: { id: 5, rootId: 5, body: "hello there", likes: 3 },
  };
  const card = createRewind(document, data, (y) => picked.push(y), "en") as unknown as FakeNode;
  const buttons: FakeNode[] = [];
  const walk = (node: FakeNode): void => { for (const child of node.children) { if (child.tagName === "BUTTON") buttons.push(child); walk(child); } };
  walk(card);
  assert.equal(buttons.length, 2);
  assert.equal(buttons[0]?.attributes["aria-pressed"], "true");
  assert.equal(buttons[1]?.attributes["aria-pressed"], "false");
  for (const fn of buttons[1]?.listeners["click"] ?? []) fn({} as never);
  assert.deepEqual(picked, [2025]);
  assert.equal(monthName(3, "en"), "March");
  assert.equal(rewindPath(2025), "/api/me/rewind?year=2025");
  assert.equal(rewindPath(), "/api/me/rewind");
});
