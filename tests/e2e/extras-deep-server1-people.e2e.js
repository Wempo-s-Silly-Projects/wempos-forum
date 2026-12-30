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

// Between members, from the server's side: who hears of a new post, who stops
// hearing after a block, and who a mention reaches.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { asks, now, saysNo } from "./deep-read-kit.js";
import { together } from "./deep-server1-kit.js";
import { postAs, unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const bell = async ({ person }) => (await asks(person, "GET", "/api/me/notifications")).notifications.map(({ label }) => label).filter((label) => label !== "welcome:");
const isAwayUntilNow = (who) => changeRows(["INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'test', 1, ?)", who.id, now()]);

test("a new post rings for who follows the writer or watches the board, and not for who muted that kind", () => together(["snews", "sfollow", "sfirst", "squiet"], "deep-server1-news", async (writer, follower, watcher, quiet) => {
  for (const { person } of [follower, quiet]) await asks(person, "POST", `/api/users/${writer.username}/follow`);
  await asks(watcher.person, "PUT", "/api/board-watch", { board: "suggestions", level: "first" });
  await asks(quiet.person, "PUT", "/api/board-watch", { board: "suggestions", level: "watch" });
  await asks(quiet.person, "PUT", "/api/me/notification-prefs", { muted: ["follow_thread", "subscription"] });
  await postAs(writer.person, unique("breaking news"), "suggestions");
  assert.deepEqual(await bell(follower), [`New thread from ${writer.username}`]);
  assert.ok((await bell(watcher)).includes("boardwatch:suggestions"), "only new posts is enough to hear of a new post");
  assert.deepEqual(await bell(quiet), [], "muted is muted");
  await asks(watcher.person, "PUT", "/api/board-watch", { board: "suggestions", level: "normal" });
  await asks(quiet.person, "PUT", "/api/board-watch", { board: "suggestions", level: "normal" });
}));

test("a block ends the following on both sides and names who blocked whom; nobody can follow somebody who is banned", () => together(["sblock", "sother", "sthird"], "deep-server1-blocks", async (me, other, third) => {
  await asks(me.person, "POST", `/api/users/${other.username}/follow`);
  await asks(other.person, "POST", `/api/users/${me.username}/follow`);
  await asks(me.person, "POST", `/api/users/${other.id}/block`);
  await asks(third.person, "POST", `/api/users/${me.id}/block`);
  await changeRows(["UPDATE blocks SET created_at = created_at - 100 WHERE blocker_id = ?", me.id]);
  const { blocks } = await asks(me.person, "GET", "/api/me/blocks");
  assert.deepEqual(blocks.map(({ id, ownDirection }) => [id, ownDirection]), [[other.id, true], [third.id, false]], "the oldest first, and whose block it is");
  await asks(me.person, "DELETE", `/api/users/${other.id}/block`);
  for (const { person } of [me, other]) assert.deepEqual((await asks(person, "GET", "/api/me/following")).following, [], "the following doesn't come back");
  await isAwayUntilNow(other);
  await saysNo(me.person, "POST", `/api/users/${other.username}/follow`, {}, 404, /couldn't find that member/);
}));

test("a mention reaches everybody in it however their names are written, and nobody apart", () => together(["smention", "scalled", "scalled2", "sapart"], "deep-server1-mentions", async (writer, one, two, apart) => {
  await asks(apart.person, "POST", `/api/users/${writer.id}/block`);
  const names = [apart.username, one.username, two.username.toUpperCase()];
  await postAs(writer.person, `hey ${names.map((name) => `@${name}`).join(" ")} ${unique("look")}`);
  for (const who of [one, two]) assert.equal((await bell(who)).length, 1, `${who.username} is called once`);
  assert.deepEqual(await bell(apart), [], "somebody apart isn't called");
  await asks(apart.person, "DELETE", `/api/users/${writer.id}/block`);
  assert.deepEqual(await bell(apart), [], "and nothing was kept back for after the block");
}));
