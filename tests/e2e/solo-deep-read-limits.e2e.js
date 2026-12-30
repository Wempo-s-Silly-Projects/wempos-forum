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

// What the owner's settings change for everybody who writes: the limits for
// new members, who picks saved replies, small quick fixes, and hidden
// profiles in the search.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { DAY, asks, newMember, now, putPosts, saysNo } from "./deep-read-kit.js";
import { unique } from "./kit.js";
import { callAs } from "./people.js";
import { changeRows } from "./rows.js";
import { withSettings } from "./visitor-kit.js";

after(closeBrowser);

async function switchLimits(enabled) {
  const owner = await Person.open("owner-deep-read", "owner");
  try {
    await owner.goto("/about");
    const saved = await callAs(owner, "PUT", "/api/admin/modules", { id: "newuser-limits", enabled });
    assert.equal(saved.status, 200, `switching the limits: ${JSON.stringify(saved)}`);
  } finally {
    await owner.close();
  }
}

test("a new member: 2 links, 1 picture, 2 mentions and 3 replies under a post, in edits too; a day later there's no limit", async () => {
  const { person: me, id: myId } = await newMember("drnew");
  const { person: other, id: otherId } = await newMember("drnex");
  await other.close();
  try {
    await switchLimits(true);
    await me.run("deep-read-new-member", async () => {
      await me.goto("/about");
      const post = (body, status = 201) => asks(me, "POST", "/api/posts", { body: `${unique("new here")} ${body}`, board: "general" }, status);
      const link = (number) => `https://example.org/${number}`;
      const picture = (number) => `![a cat](https://example.org/${number}.png)`;
      const refusals = [];
      const { id } = await post(`${link(1)} ${link(2)}`);
      refusals.push((await post(`${link(1)} ${link(2)} ${link(3)}`, 400)).code);
      await post(picture(1));
      refusals.push((await post(`${picture(1)} ${picture(2)}`, 400)).code);
      await post("hi @nobody_one @nobody_two");
      refusals.push((await post("hi @nobody_one @nobody_two @nobody_three", 400)).code);
      refusals.push((await asks(me, "PATCH", `/api/posts/${id}`, { body: "now with @nobody_one @nobody_two @nobody_three" }, 400)).code);
      const [thread] = await putPosts([{ by: otherId, body: `${unique("chatty")} talk to me` }]);
      const reply = (number, status = 201) => asks(me, "POST", `/api/posts/${thread}/replies`, { body: `${unique("reply")} ${number}` }, status);
      for (const number of [1, 2, 3]) await reply(number);
      refusals.push((await reply(4, 400)).code);
      assert.deepEqual(refusals, ["newuser_too_many_links", "newuser_too_much_media", "newuser_too_many_mentions", "newuser_too_many_mentions", "newuser_reply_limit"]);
      await changeRows(["UPDATE users SET created_at = ? WHERE id = ?", now() - DAY - 60, myId]);
      await reply(4);
      await post("hi @nobody_one @nobody_two @nobody_three");
    });
  } finally {
    await switchLimits(false);
  }
});

test("settings for writers: members pick saved replies but don't manage them, a hidden profile's text isn't in the search, somebody else's fix is never quiet", async () => {
  const { person: me, id: myId } = await newMember("drset");
  const { person: shy, username: shyName, id: shyId } = await newMember("drshy");
  const secret = unique("my secret hobby");
  try {
    await me.run("deep-read-writer-settings", async () => {
      await me.goto("/about");
      await saysNo(me, "GET", "/api/canned-replies", undefined, 403, /canned replies are for admins here/);
      const [wiki] = await putPosts([{ by: shyId, body: "helo everybody" }]);
      await changeRows(
        ["UPDATE users SET bio = ? WHERE id = ?", secret, shyId],
        ["INSERT INTO site_settings (key, value, updated_at) VALUES (?, '1', ?), (?, json_object('author', ?, 'by', ?, 'at', ?), ?)",
          `hide_profile.${shyId}`, now(), `wiki.${wiki}`, shyId, shyId, now(), now()],
      );
      const bioOf = async (person) => (await asks(person, "GET", `/api/search?q=${shyName}`)).users.find(({ username }) => username === shyName)?.bio;
      assert.equal(await bioOf(me), secret, "shown while nobody may hide");
      await withSettings({ canned_replies_groups: "members", allow_users_to_hide_profile: true, editing_grace_period: 300, editing_grace_period_max_diff: 100, post_edit_time_limit: 60 }, async () => {
        const { canManage } = await asks(me, "GET", "/api/canned-replies");
        assert.equal(canManage, false, "a member may pick, not manage");
        await asks(me, "GET", "/api/admin/canned-replies", {}, 403);
        await shy.goto("/about");
        assert.equal(await bioOf(me), "", "hidden from others");
        assert.equal(await bioOf(shy), secret, "not from themselves");

        await asks(me, "PATCH", `/api/posts/${wiki}`, { body: "hello everybody" });
        const edits = async (id) => (await asks(me, "GET", `/api/posts/${id}/edits`)).edits.map(({ body }) => body);
        assert.deepEqual(await edits(wiki), ["helo everybody"], "somebody else's fix is in the history");
        const [mine] = await putPosts([{ by: myId, body: "good mornin" }]);
        await asks(me, "PATCH", `/api/posts/${mine}`, { body: "good morning" });
        assert.deepEqual(await edits(mine), [], "your own small fix right away isn't");
        const [liked, half, old] = await putPosts([{ by: myId, body: "good evenin" }, { by: myId, body: "half an hour ago", age: 1800 }, { by: myId, body: "too long ago", age: 3700 }]);
        await changeRows(["INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', ?)", liked, shyId, now()]);
        await asks(me, "PATCH", `/api/posts/${liked}`, { body: "good evening" });
        assert.deepEqual(await edits(liked), ["good evenin"], "somebody liked it as it was");
        await asks(me, "PATCH", `/api/posts/${half}`, { body: "half an hour ago, edited" });
        await saysNo(me, "PATCH", `/api/posts/${old}`, { body: "too late" }, 403, /too old to edit/);
      });
    });
  } finally {
    await shy.close();
  }
});
