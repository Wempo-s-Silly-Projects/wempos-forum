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

// The forum's own chat room, and who's online.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANN, BANNED, BLOCKED, BOB, OWNER, forum } from "./helpers/forum.js";

async function room() {
  const place = await forum();
  place.env.LEGACY_FORUM_CHAT = "on";
  place.run("DELETE FROM presence");
  return place;
}
const say = (asker, body) => asker("chat", "POST", { body });
const texts = ({ body }) => body.messages.map((message) => message.body);
const names = (members) => members.map(({ username }) => username);
const secondsAgo = (seconds) => Math.floor(Date.now() / 1000) - seconds;

test("the chat is a 404 while it's off, and who's online still works", async () => {
  const { ann, guest } = await forum();
  assert.equal((await ann("chat")).status, 404);
  assert.equal((await guest("presence")).status, 200);
});

test("messages come oldest first, and a cursor asks for the newer ones only", async () => {
  const { ann, bob, guest } = await room();
  assert.equal((await say(guest, "hi")).status, 401);
  const first = (await say(ann, "  hello  ")).body.message;
  assert.deepEqual([first.body, first.author.id, first.author.username], ["hello", ANN, "Ann"]);
  await say(bob, "hey");
  const seen = await guest("chat");
  assert.deepEqual(texts(seen), ["hello", "hey"]);
  assert.deepEqual([seen.body.dmUnread, seen.body.bellUnread], [0, 0]);
  const newer = await ann(`chat?after=${first.id}`);
  assert.deepEqual(texts(newer), ["hey"]);
  const nothing = await ann(`chat?after=${newer.body.lastId}`);
  assert.deepEqual([texts(nothing), nothing.body.lastId], [[], newer.body.lastId]);
  assert.equal((await ann("chat?after=soon")).status, 400);
});

test("fifty messages at a time: the newest without a cursor, the next with one", async () => {
  const { ann, run } = await room();
  for (let n = 1; n <= 60; n += 1) run("INSERT INTO chat_messages (id, user_id, body, created_at) VALUES (?, ?, ?, 1)", n, BOB, `m${n}`);
  const ids = async (path) => (await ann(path)).body.messages.map(({ id }) => id);
  const newest = await ids("chat");
  assert.deepEqual([newest.length, newest[0], newest.at(-1)], [50, 11, 60]);
  const next = await ids("chat?after=2");
  assert.deepEqual([next.length, next[0], next.at(-1)], [50, 3, 52]);
});

test("empty and too long messages", async () => {
  const { ann } = await room();
  const empty = await say(ann, "   ");
  assert.deepEqual([empty.status, empty.body.code], [400, "write_message"]);
  assert.equal((await say(ann, "a".repeat(600))).body.message.body.length, 500);
});

test("people in a block don't see each other's messages or names, and a banned member is gone", async () => {
  const { ann, bob, admin, blocked, run } = await room();
  await say(ann, "from ann");
  await say(blocked, "from blo");
  run("INSERT INTO chat_messages (user_id, body, created_at) VALUES (?, 'from ban', 1)", BANNED);
  for (const id of [ANN, BLOCKED, BANNED]) run("INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, ?, 0)", id, secondsAgo(1));
  const [annSees, bobSees, adminSees] = await Promise.all([ann("chat"), bob("chat"), admin("chat")]);
  assert.deepEqual([texts(annSees), names(annSees.body.onlineMembers), annSees.body.online], [["from ann"], ["Ann"], 2]);
  for (const all of [bobSees, adminSees]) {
    assert.deepEqual([texts(all), names(all.body.onlineMembers)], [["from ann", "from blo"], ["Ann", "Blo"]]);
  }
  assert.deepEqual(names((await ann("presence")).body.online), ["Ann"]);
  assert.deepEqual(names((await bob("presence")).body.online), ["Ann", "Blo"]);
});

test("a mention rings the bell once, but not across a block", async () => {
  const { ann, bob, run } = await room();
  run("DELETE FROM notifications");
  await say(ann, "hey @bob and @bob, not @blo or @ann");
  const rung = run("SELECT user_id, target_post_id, label FROM notifications").map((row) => ({ ...row }));
  assert.equal(rung.length, 1);
  assert.deepEqual([rung[0].user_id, rung[0].target_post_id], [BOB, null]);
  assert.match(rung[0].label, /Ann/);
  assert.equal((await bob("chat")).body.bellUnread, 1);
});

test("a banned member can't write, and only admins delete", async () => {
  const { ann, admin, run } = await room();
  const { id } = (await say(ann, "oops")).body.message;
  assert.equal((await ann(`chat/${id}`, "DELETE")).status, 403);
  const presses = await Promise.all([admin(`chat/${id}`, "DELETE"), admin(`chat/${id}`, "DELETE")]);
  assert.deepEqual(presses.map(({ status, body }) => [status, body.ok]), [[200, true], [200, true]]);
  assert.deepEqual(texts(await ann("chat")), []);
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'spam', ?, 1)", ANN, OWNER);
  assert.equal((await say(ann, "still here")).status, 403);
});

test("a heartbeat puts you online, and invisible keeps you off the list", async () => {
  const { ann, bob, guest, run } = await room();
  assert.equal((await guest("presence", "POST", {})).status, 401);
  assert.deepEqual((await ann("presence", "POST", {})).body, { ok: true, invisible: 0 });
  assert.deepEqual(names((await guest("presence")).body.online), ["Ann"]);
  assert.equal((await ann("presence", "POST", { invisible: "yes" })).status, 400);
  assert.deepEqual((await ann("presence", "POST", { invisible: true })).body, { ok: true, invisible: 1 });
  assert.equal((await ann("presence", "POST", {})).body.invisible, 1, "a plain heartbeat keeps the choice");
  const { body } = await bob("presence", "POST", { roster: true });
  assert.deepEqual([names(body.online), typeof body.now], [[], "number"]);
  assert.equal((await ann("presence", "POST", { invisible: 0 })).body.invisible, 0);
  assert.deepEqual(names((await bob("presence")).body.online), ["Ann", "Bob"]);
  run("UPDATE presence SET last_seen = ? WHERE user_id = ?", secondsAgo(200), ANN);
  assert.deepEqual(names((await bob("chat")).body.onlineMembers), ["Bob"], "in the chat for three minutes");
  assert.deepEqual(names((await bob("presence")).body.online), ["Ann", "Bob"], "online for five");
});

test("a forum that hides new members starts them invisible, and a banned one gets no row", async () => {
  const { ann, admin, run, setting } = await room();
  await setting("setting.default_hide_presence", true);
  assert.equal((await ann("presence", "POST", {})).body.invisible, 1);
  assert.equal((await admin("presence", "POST", { invisible: false })).body.invisible, 0);
  run("DELETE FROM presence");
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'spam', ?, 1)", ANN, OWNER);
  await ann("presence", "POST", { invisible: true });
  assert.equal(run("SELECT COUNT(*) AS n FROM presence")[0].n, 0);
});
