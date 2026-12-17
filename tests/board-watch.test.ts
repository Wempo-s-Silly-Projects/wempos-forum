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

// Watch or mute whole boards (Discourse-parity A18, module
// category-notification-levels): off by default and inert while off (even
// with rows stored); 'first' and 'watch' ping on new posts in the board,
// only 'watch' pings on replies; 'mute' drops follower "new thread" pings
// from that board; block pairs and the author never get a ping; the rows
// ride the export.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedUser } from "./helpers/seed.ts";
import type { ForgedSession } from "./helpers/seed.ts";
import { BOARD_WATCH_MODULE, boardWatchLabel, parseBoard, parseLevel } from "../api/board-watch.ts";
import { buildExport } from "../api/export.ts";
import { boardFromLabel, levelFor } from "#client/board-watch.js";
import { notificationItemView } from "#client/notifications.js";

interface Person { id: number; name: string; session: ForgedSession }
let counter = 0;
async function person(env: TestEnv, role = "member"): Promise<Person> {
  counter += 1;
  const name = "bw" + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username: name, role });
  return { id, name, session: forgeSession(env.__sqlite, id) };
}
const setLevel = (env: TestEnv, who: Person, board: string, level: string) =>
  call(env, "/api/board-watch", { method: "PUT", session: who.session, body: { board, level } });
const newPost = async (env: TestEnv, who: Person, board: string): Promise<number> => {
  const res = await call(env, "/api/posts", { method: "POST", session: who.session, body: { body: "hi from " + who.name, board } });
  assert.equal(res.status, 201);
  return Number(((await res.json()) as { id: unknown }).id);
};
const reply = async (env: TestEnv, who: Person, postId: number): Promise<number> => {
  const res = await call(env, "/api/posts/" + postId + "/replies", { method: "POST", session: who.session, body: { body: "reply from " + who.name } });
  assert.ok(res.status === 201 || res.status === 200, String(res.status));
  return Number(((await res.json()) as { id: unknown }).id);
};
const pings = (env: TestEnv, userId: number, replyId: number): number =>
  Number(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND reply_id = ?").get(userId, replyId)?.n);
const storeLevel = (env: TestEnv, who: Person, board: string, level: string): void => {
  env.__sqlite.prepare("INSERT INTO board_watches (user_id, board, level, updated_at) VALUES (?, ?, ?, ?)").run(who.id, board, level, now());
};

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const ann = await person(env);
  const bob = await person(env);
  const cat = await person(env);
  const dee = await person(env);
  if (on) assert.equal((await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: BOARD_WATCH_MODULE, value: true } })).status, 200);
  return { env, owner, ann, bob, cat, dee };
}

test("parsers take known boards and levels only", () => {
  assert.equal(parseBoard("help"), "help");
  assert.throws(() => parseBoard("nope"));
  assert.equal(parseLevel("normal"), null);
  assert.equal(parseLevel("mute"), "mute");
  assert.throws(() => parseLevel("loud"));
});

test("off by default: the route 404s and stored rows ping nobody", async () => {
  const { env, ann, bob } = await setup({ on: false });
  assert.equal((await call(env, "/api/board-watch", { session: ann.session })).status, 404);
  storeLevel(env, ann, "help", "watch");
  const post = await newPost(env, bob, "help");
  assert.equal(pings(env, ann.id, post), 0);
  assert.equal(pings(env, ann.id, await reply(env, bob, post)), 0);
});

test("members save and read their own levels; bad input is refused", async () => {
  const { env, ann } = await setup();
  const anon = await call(env, "/api/board-watch");
  assert.deepEqual(await anon.json(), { signedIn: false, levels: {} });
  assert.equal((await setLevel(env, ann, "help", "watch")).status, 200);
  assert.equal((await setLevel(env, ann, "general", "mute")).status, 200);
  const res = await call(env, "/api/board-watch", { session: ann.session });
  assert.deepEqual(((await res.json()) as { levels: unknown }).levels, { general: "mute", help: "watch" });
  assert.equal((await setLevel(env, ann, "help", "normal")).status, 200);
  const after = await call(env, "/api/board-watch", { session: ann.session });
  assert.deepEqual(((await after.json()) as { levels: unknown }).levels, { general: "mute" });
  assert.equal((await setLevel(env, ann, "nope", "watch")).status, 400);
  assert.equal((await setLevel(env, ann, "help", "loud")).status, 400);
  const signedOut = await call(env, "/api/board-watch", { method: "PUT", body: { board: "help", level: "watch" } });
  assert.ok(signedOut.status === 401 || signedOut.status === 403, String(signedOut.status));
});

test("new posts ping 'first' and 'watch' members; replies ping 'watch' only", async () => {
  const { env, ann, bob, cat, dee } = await setup();
  assert.equal((await setLevel(env, ann, "help", "watch")).status, 200);
  assert.equal((await setLevel(env, cat, "help", "first")).status, 200);
  assert.equal((await setLevel(env, bob, "help", "watch")).status, 200);
  const post = await newPost(env, bob, "help");
  assert.equal(pings(env, ann.id, post), 1);
  assert.equal(pings(env, cat.id, post), 1);
  assert.equal(pings(env, bob.id, post), 0, "never about your own post");
  assert.equal(pings(env, dee.id, post), 0);
  const label = env.__sqlite.prepare("SELECT label FROM notifications WHERE user_id = ? AND reply_id = ?").get(ann.id, post)?.label;
  assert.equal(label, boardWatchLabel("help"));
  const other = await newPost(env, dee, "general");
  assert.equal(pings(env, ann.id, other), 0, "other boards stay quiet");
  const answer = await reply(env, dee, post);
  assert.equal(pings(env, ann.id, answer), 1);
  assert.equal(pings(env, cat.id, answer), 0);
});

test("a block pair never pings, either way", async () => {
  const { env, ann, bob } = await setup();
  assert.equal((await setLevel(env, ann, "help", "watch")).status, 200);
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(ann.id, bob.id, now());
  const post = await newPost(env, bob, "help");
  assert.equal(pings(env, ann.id, post), 0);
});

test("a muted board drops follower pings while the module is on", async () => {
  const { env, owner, ann, bob } = await setup();
  env.__sqlite.prepare("INSERT INTO user_follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)").run(ann.id, bob.id, now());
  assert.equal((await setLevel(env, ann, "help", "mute")).status, 200);
  assert.equal(pings(env, ann.id, await newPost(env, bob, "help")), 0);
  assert.equal(pings(env, ann.id, await newPost(env, bob, "general")), 1, "other boards still ping followers");
  assert.equal((await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: BOARD_WATCH_MODULE, value: false } })).status, 200);
  assert.equal(pings(env, ann.id, await newPost(env, bob, "help")), 1, "module off: the mute is inert");
});

test("levels ride the export; client helpers read labels and levels", async () => {
  const { env, ann } = await setup();
  assert.equal((await setLevel(env, ann, "help", "first")).status, 200);
  const data = (await buildExport(env, ann.id)) as unknown as { boardWatches: { board: string; level: string }[] };
  assert.deepEqual(data.boardWatches.map((row) => [row.board, row.level]), [["help", "first"]]);
  assert.equal(boardFromLabel("boardwatch:help"), "help");
  assert.equal(boardFromLabel("boardwatch:<b>"), null);
  assert.equal(boardFromLabel("New thread from x"), null);
  assert.equal(levelFor({ levels: { help: "mute" } }, "help"), "mute");
  assert.equal(levelFor({ levels: { help: "loud" } }, "help"), "normal");
  assert.equal(levelFor(null, "help"), "normal");
  const view = notificationItemView({ id: 1, targetPostId: 5, replyId: 5, read: false, label: "boardwatch:help", postPreview: "" } as unknown as Parameters<typeof notificationItemView>[0]);
  assert.ok(!String(view.label).includes("boardwatch:"));
});
