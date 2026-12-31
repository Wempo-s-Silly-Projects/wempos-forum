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

// Who's online, and the chat and private messages that are gone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANN, BANNED, BLOCKED, OWNER, forum } from "./helpers/forum.js";

async function room() {
  const place = await forum();
  place.run("DELETE FROM presence");
  return place;
}
const names = (members) => members.map(({ username }) => username);
const secondsAgo = (seconds) => Math.floor(Date.now() / 1000) - seconds;

test("the chat, private messages and the way to Wempo Chat are gone for everyone", async () => {
  const { ann, admin, guest, env } = await room();
  // The old switches don't bring them back.
  Object.assign(env, { LEGACY_FORUM_CHAT: "on", MODULE_CHAT: "on", CHAT_ORIGIN: "https://chat.test", CHAT_LINK_TOKEN: "x".repeat(32) });
  for (const path of ["chat", "dm/threads", "dm/threads/1", "dm/groups/1", "chat-link/start?state=x", "admin/chat", "admin/dms", "admin/dm-reports", "admin/wempo-chat/reports"]) {
    for (const asker of [guest, ann, admin]) assert.equal((await asker(path)).status, 404, path);
  }
  for (const path of ["chat", "dm/threads", "chat-link/redeem"]) assert.equal((await ann(path, "POST", { body: "hi", userId: 1 })).status, 404, path);
});

test("people in a block don't see each other online, and a banned member is on nobody's list", async () => {
  const { ann, bob, guest, run } = await room();
  for (const id of [ANN, BLOCKED, BANNED]) run("INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, ?, 0)", id, secondsAgo(1));
  assert.deepEqual(names((await ann("presence")).body.online), ["Ann"]);
  for (const asker of [bob, guest]) assert.deepEqual(names((await asker("presence")).body.online), ["Ann", "Blo"]);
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
  assert.deepEqual(names((await bob("presence")).body.online), ["Ann", "Bob"], "online for five minutes");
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

test("the list that comes with a heartbeat is the one a plain read gives", async () => {
  const { ann, bob, run } = await room();
  await bob("presence", "POST", {});
  const { body: read } = await ann("presence");
  const { body: beat } = await ann("presence", "POST", { roster: true });
  // Ann's own heartbeat is stored after the list is read, so she isn't on it yet.
  assert.deepEqual([names(read.online), beat.online], [["Bob"], read.online]);
  assert.deepEqual(names((await ann("presence", "POST", { roster: true })).body.online), ["Ann", "Bob"]);
  assert.deepEqual((await ann("presence", "POST", { roster: "yes" })).body, { ok: true, invisible: 0 }, "only a real true asks for it");

  run("DELETE FROM presence WHERE user_id = ?", ANN);
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'spam', ?, 1)", ANN, OWNER);
  assert.deepEqual(names((await ann("presence", "POST", { roster: true })).body.online), ["Bob"], "a banned member may still look");
  assert.equal(run("SELECT COUNT(*) AS n FROM presence WHERE user_id = ?", ANN)[0].n, 0);
});

test("visitors share one list for a while, and going invisible or a ban ends it early", async (t) => {
  const copies = new Map();
  globalThis.caches = {
    default: {
      match: async ({ url }) => (copies.has(url) ? new Response(copies.get(url)) : undefined),
      put: async ({ url }, response) => void copies.set(url, await response.text()),
    },
  };
  t.after(() => { delete globalThis.caches; });
  const { ann, bob, guest, blocked, run } = await room();
  const online = async (asker) => names((await asker("presence", "POST", { roster: true })).body.online ?? (await asker("presence")).body.online);
  for (const asker of [ann, bob, blocked]) await asker("presence", "POST", {});
  assert.deepEqual(await online(bob), ["Ann", "Bob", "Blo"]);
  run("DELETE FROM presence WHERE user_id = ?", BLOCKED);
  assert.deepEqual(await online(bob), ["Ann", "Bob", "Blo"], "the shared copy");
  assert.deepEqual(await online(ann), ["Ann", "Bob"], "without the one Ann has a block with");
  await bob("presence", "POST", { invisible: true });
  assert.deepEqual(names((await guest("presence")).body.online), ["Ann"]);
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', ?, 1)", ANN, OWNER);
  assert.deepEqual(names((await guest("presence")).body.online), []);
});
