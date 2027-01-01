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
// Settings of the owner that quietly change what the forum does: reserved
// names typed in capitals, what a post is worth on the leaderboard, the text
// size people start with, and pins that stay after reading. All in one go,
// because every one of them is for the whole forum.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, PASSWORD, Person } from "./browser.js";
import { putPosts } from "./deep-read-kit.js";
import { asks, isTold, look, newMember, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { eventually } from "./kit.js";
import { withSettings } from "./visitor-kit.js";

after(closeBrowser);

const savesSoFar = async () => (await look("SELECT gen FROM guest_cache_gen WHERE id = 1"))[0].gen;

test("reserved names in capitals, points of the owner's own, the biggest letters, and pins that stay", async () => {
  const [owner, admin, reader, visitor] = [await openOwner(), await openAdmin(), await newMember("settled"), await Person.open("settled-visitor")];
  await withPeople("pick-settings", [owner, admin, reader.person, visitor], async () => {
    const modules = ["discourse-gamification", "pin-options"];
    const turn = async (enabled) => { for (const id of modules) await asks(owner, "PUT", "/api/admin/modules", { id, enabled }); };
    const name = unique("Chief");
    const before = await savesSoFar();
    try {
      await turn(true);
      await withSettings({ reserved_usernames: name.toUpperCase(), gamification_thread_points: 7, default_text_size: "largest", automatically_unpin_topics: false }, async () => {
        assert.ok(await savesSoFar() >= before + 6, "every save makes the copies guests get old");
        await visitor.goto("/about");
        const join = { username: name, password: PASSWORD, region: "", age: { birthYear: 1990, birthMonth: 5 }, consent: { country: "CA", agree: true } };
        await isTold(visitor, 400, "isn't allowed", "POST", "/api/auth/register", join);
        assert.equal((await asks(visitor, "GET", "/api/site")).settings.default_text_size, "largest");
        const { weights } = await asks(reader.person, "GET", "/api/leaderboard?period=month");
        assert.deepEqual(weights, { thread: 7, reply: 1, reaction: 1 });

        const [kept, leaves] = await putPosts([{ by: reader.id, body: unique("a pin that stays"), board: "help" }, { by: reader.id, body: unique("a pin that goes"), board: "help" }]);
        const putAway = async (post) => (await look("SELECT key FROM site_settings WHERE key = ?", `pin_cleared.${post}.${reader.id}`)).length;
        for (const post of [kept, leaves]) await asks(admin, "PUT", `/api/admin/threads/${post}/pin-options`, { until: null, global: false });
        await asks(reader.person, "GET", `/api/posts/${kept}`);
        await asks(owner, "PUT", "/api/admin/settings", { key: "automatically_unpin_topics", value: true });
        await eventually("reading puts a pin away again once that's on", async () => {
          await asks(reader.person, "GET", `/api/posts/${leaves}`);
          return await putAway(leaves) === 1;
        });
        assert.equal(await putAway(kept), 0, "the one read while it was off stays");
      });
    } finally {
      await turn(false);
    }
  });
});
