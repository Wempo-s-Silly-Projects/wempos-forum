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

// What changes for one member when the owner has a module off: a key that
// only does what's left on, and a leaderboard without points that still leaves
// out who you blocked. Alone, because the modules are for the whole forum.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { putPosts } from "./deep-read-kit.js";
import { outside } from "./deep-server2-kit.js";
import { asks, newMember, now, openOwner, withPeople } from "./deep-staff-kit.js";
import { cleanUp } from "./owner-kit.js";
import { callAs } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const MODULES = "/api/admin/modules";

/** Runs a check with these modules on or off, and puts them back. */
async function withModules(owner, wanted, body) {
  const { modules } = await asks(owner, "GET", MODULES);
  const before = Object.keys(wanted).map((id) => ({ id, enabled: modules.find((one) => one.id === id).enabled }));
  try {
    for (const [id, enabled] of Object.entries(wanted)) await asks(owner, "PUT", MODULES, { id, enabled });
    await body();
  } finally {
    await cleanUp(async (cleaner) => {
      for (const one of before.toReversed()) assert.equal((await callAs(cleaner, "PUT", MODULES, one)).status, 200, `putting ${one.id} back`);
    });
  }
}

test("a key stops reading posts when the owner switches that off, and says why", async () => {
  const [owner, me] = [await openOwner(), await newMember("morekey")];
  await withPeople("more-key", [owner, me.person], () => withModules(owner, { "user-api-keys": true, "member-api": true }, async () => {
    const { token } = await asks(me.person, "POST", "/api/api-keys", { name: "my script", scopes: ["whoami", "read"] }, 201);
    const reads = () => outside("/api/posts", { headers: { Authorization: `Bearer ${token}` } });
    assert.equal((await reads()).status, 200);
    await asks(owner, "PUT", MODULES, { id: "member-api", enabled: false });
    const no = await reads();
    assert.equal(no.status, 403);
    assert.match(no.text, /has that part of the API switched off/);
  }));
});

test("the leaderboard without points leaves out somebody you blocked, and only for you", async () => {
  const [owner, me, busy, other] = [await openOwner(), await newMember("moreboard"), await newMember("morebusy"), await newMember("moreelse")];
  await withPeople("more-board", [owner, me.person, busy.person, other.person], () => withModules(owner, { "discourse-gamification": false }, async () => {
    const posts = await putPosts(Array.from({ length: 150 }, (_, at) => ({ by: busy.id, body: `busy ${at}` })));
    const boardOf = async ({ person }) => (await asks(person, "GET", "/api/leaderboard")).allTime.leaderboard.map(({ userId }) => userId);
    // The numbers are shared for five minutes, so whoever leads may be from another test. Who you blocked is asked every time.
    const leader = (await boardOf(other)).find((id) => id !== me.id);
    assert.ok(leader, "somebody is on the board");
    const isThere = async (who) => (await boardOf(who)).includes(leader);
    assert.equal(await isThere(me), true, "on your board too, until you block them");
    await changeRows(["INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)", me.id, leader, now()]);
    try {
      assert.deepEqual([await isThere(other), await isThere(me)], [true, false]);
    } finally {
      await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE author_id = ? AND id >= ?", busy.id, posts[0]]);
    }
  }));
});
