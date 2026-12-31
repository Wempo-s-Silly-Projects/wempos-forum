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

// Bugs that only show with a setting for the whole forum, so they can't come
// back: who's on the leaderboard, a hidden profile that turned up in the search,
// a key that wrote in somebody else's wiki post, and staff's own reminders.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser } from "./browser.js";
import { putPosts } from "./deep-read-kit.js";
import { firstAnswer } from "./deep-server1-kit.js";
import { outside } from "./deep-server2-kit.js";
import { DAY, asks, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { changeRows } from "./rows.js";
import { kidAccount, withSettings } from "./visitor-kit.js";

after(closeBrowser);

test("the leaderboard leaves out banned members, kids and hidden profiles; you see yourself and staff see hidden ones", async () => {
  const [shy, plain, bad, admin] = [await newMember("pastshy"), await newMember("pastplain"), await newMember("pastbad"), await openAdmin()];
  const kid = await kidAccount("pastkid");
  const bio = unique("my secret hobby");
  const everybody = [shy, plain, bad, kid].map(({ id }) => id);
  await withPeople("past-leaderboard", [shy.person, plain.person, bad.person, admin], () =>
    withSettings({ allow_users_to_hide_profile: true, gamification_thread_points: 100 }, async () => {
      try {
        await putPosts(everybody.flatMap((by) => Array.from({ length: 30 }, () => ({ by, body: unique("points") }))));
        await changeRows(
          ["UPDATE users SET bio = ? WHERE id = ?", bio, shy.id],
          ["INSERT INTO site_settings (key, value, updated_at) VALUES (?, '1', ?)", `hide_profile.${shy.id}`, now()],
        );
        const board = async (person) => (await asks(person, "GET", "/api/leaderboard?period=year")).board.leaderboard
          .map(({ userId }) => userId).filter((id) => everybody.includes(id)).sort((one, other) => one - other);
        assert.deepEqual(await board(plain.person), [plain.id, bad.id]);
        await changeRows(["INSERT INTO bans (user_id, reason, created_at, expires_at) VALUES (?, 'for a test', ?, ?)", bad.id, now(), now() + DAY]);
        assert.deepEqual(await board(plain.person), [plain.id], "banned a moment ago");
        assert.deepEqual(await board(shy.person), [shy.id, plain.id], "you see yourself");
        assert.deepEqual(await board(admin), [shy.id, plain.id], "staff see hidden profiles");
        await asks(shy.person, "POST", `/api/users/${plain.id}/block`);
        assert.deepEqual(await board(shy.person), [shy.id], "somebody you blocked");
        await asks(shy.person, "DELETE", `/api/users/${plain.id}/block`);
        // A big forum counts once in a while. Who's banned since then goes at once.
        const count = [plain.id, bad.id].map((id) => [id, 30, 0, 0, 0, 0]);
        const add = (key, value) => ["INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)", `member_counts.${key}`, JSON.stringify(value), now()];
        try {
          await changeRows(add("at", { at: now(), lastId: 1e9 }), add("top.year", count));
          assert.deepEqual(await board(plain.person), [plain.id], "banned since the last count");
        } finally {
          await changeRows(["DELETE FROM site_settings WHERE key IN ('member_counts.at', 'member_counts.top.year')"]);
        }
        // What only a hidden profile says finds nobody.
        const found = async (person) => (await asks(person, "GET", `/api/search?q=${encodeURIComponent(bio)}`)).users.map(({ id }) => id);
        assert.deepEqual(await found(plain.person), [], "found by words nobody else may read");
      } finally {
        await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE author_id IN (SELECT value FROM json_each(?))", JSON.stringify(everybody)]);
      }
    }));
});

test("a wiki post is open to members in the browser, not to their keys", async () => {
  const [author, me] = [await newMember("pastwiki"), await newMember("pastkey")];
  await withPeople("past-wiki-key", [author.person, me.person], () =>
    withSettings({ edit_wiki_post_allowed_groups: "members" }, async () => {
      const [wiki] = await putPosts([{ by: author.id, body: "helo everybody" }]);
      await changeRows(["INSERT INTO site_settings (key, value, updated_at) VALUES (?, json_object('author', ?, 'by', ?, 'at', ?), ?)", `wiki.${wiki}`, author.id, author.id, now(), now()]);
      const { token } = await asks(me.person, "POST", "/api/api-keys", { name: "bot", scopes: ["post"] }, 201);
      const { status, text } = await outside(`/api/posts/${wiki}`, {
        method: "PATCH", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ body: "from a key" }),
      });
      assert.deepEqual([status, JSON.parse(text).code], [403, "only_author_edit"]);
      await asks(me.person, "PATCH", `/api/posts/${wiki}`, { body: "hello everybody" });
      assert.equal((await asks(author.person, "GET", `/api/posts/${wiki}`)).body, "hello everybody");
    }));
});

test("a due reminder reaches staff about a hidden post too, and nobody else", async () => {
  const [author, me, admin] = [await newMember("pastdueauthor"), await newMember("pastdue"), await openAdmin()];
  await withPeople("past-due-reminder", [author.person, me.person, admin], async () => {
    const [open, hidden] = await putPosts([{ by: author.id, body: unique("open") }, { by: author.id, body: unique("soon hidden") }]);
    for (const person of [me.person, admin]) {
      for (const id of [open, hidden]) {
        await asks(person, "PUT", `/api/posts/${id}/bookmark`);
        await asks(person, "PUT", `/api/bookmark-reminders?post=${id}`, { at: now() + DAY });
      }
    }
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", hidden], ["UPDATE bookmark_reminders SET remind_at = 1 WHERE post_id IN (?, ?)", open, hidden]);
    await firstAnswer(`${BASE_URL}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`);
    const reminded = async (person) => (await asks(person, "GET", "/api/me/notifications")).notifications
      .filter(({ label }) => label === "bookmark:reminder").map(({ replyId }) => replyId).sort((one, other) => one - other);
    assert.deepEqual(await reminded(me.person), [open]);
    assert.deepEqual((await reminded(admin)).filter((id) => [open, hidden].includes(id)), [open, hidden]);
    for (const id of [open, hidden]) await asks(admin, "DELETE", `/api/posts/${id}/bookmark`);
  });
});

test("a feature the owner switches reaches visitors at once, and putting one back that's already back is fine", async () => {
  const [me, owner] = [await newMember("pastswitch"), await openOwner()];
  await withPeople("past-switch", [me.person, owner], async () => {
    const SETTINGS = "/api/admin/settings";
    const key = "discourse-solved";
    const { settings } = await asks(owner, "GET", SETTINGS);
    const before = settings.find((row) => row.key === key).value;
    const [open] = await putPosts([{ by: me.id, body: unique("not solved") }]);
    const solved = async () => JSON.parse((await firstAnswer(`${BASE_URL}/api/list-filter?q=${encodeURIComponent(`by:${me.username} solved:yes`)}`)).text).rows.map(({ id }) => id);
    try {
      await asks(owner, "PUT", SETTINGS, { key, value: true });
      assert.deepEqual(await solved(), []);
      await asks(owner, "PUT", SETTINGS, { key, value: false });
      assert.deepEqual(await solved(), [open], "a visitor still gets the copy from before");
      // The same when the owner's choice goes away altogether, or is a new one.
      await asks(owner, "PUT", SETTINGS, { key, reset: true });
      const usual = await solved();
      await asks(owner, "PUT", SETTINGS, { key, value: true });
      assert.deepEqual(await solved(), [], "switched on for the first time");
      await asks(owner, "PUT", SETTINGS, { key, reset: true });
      assert.deepEqual(await solved(), usual, "back to how it comes");
      assert.deepEqual(usual, [open]);
      for (const again of [key, key, "crawler_share_percent"]) await asks(owner, "PUT", SETTINGS, { key: again, reset: true });
    } finally {
      await asks(owner, "PUT", SETTINGS, { key, value: before });
    }
  });
});
