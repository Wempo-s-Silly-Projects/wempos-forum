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

// A member's own things: pictures that wait for a look, the download of
// everything, what an offline copy may keep, and phone alerts.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { seenBy, userId } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { allFine, does, nowSeconds, reads, turnedDown } from "./deep-members-kit.js";
import { freshMember, postAs, replyAs, uniquePicture } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

// Sends a picture with a form, the way the page does.
const sends = (person, path, field, fields = {}) => person.page.evaluate(async ({ path, field, fields, bytes }) => {
  const { csrfToken } = await (await fetch("/api/session")).json();
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append(field, new Blob([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], { type: "image/png" }), "mine.png");
  const answer = await fetch(path, { method: "POST", headers: { "x-csrf-token": csrfToken }, body: form });
  return { status: answer.status, data: await answer.json() };
}, { path, field, fields, bytes: uniquePicture().buffer.toString("base64") });

const statusOf = (person, path) => person.page.evaluate(async (url) => (await fetch(url, { cache: "no-store" })).status, path);

test("a picture waiting for review is only for its member and staff, and five emoji may wait at once", async () => {
  const { person, username } = await freshMember("waits");
  await person.run("waiting-pictures", async () => {
    const id = await userId(person, username);
    const tag = username.slice(-8);
    const avatar = await sends(person, "/api/me/avatar", "avatar");
    assert.deepEqual([avatar.status, avatar.data.avatarStatus], [200, "pending"], JSON.stringify(avatar));
    const emoji = [];
    for (let i = 1; i <= 5; i += 1) {
      const made = await sends(person, "/api/emoji", "image", { name: `w${i}_${tag}` });
      assert.equal(made.status, 201, JSON.stringify(made));
      emoji.push(made.data);
    }
    person.allow({ method: "POST", path: /^\/api\/emoji$/, status: 429 });
    assert.equal((await sends(person, "/api/emoji", "image", { name: `w6_${tag}` })).status, 429, "a sixth emoji waits");

    const pictures = [avatar.data.avatarUrl, emoji[0].url];
    for (const path of pictures) assert.equal(await statusOf(person, path), 200, "the member's own waiting picture");
    for (const who of ["member_a", null]) {
      await seenBy(who, "waiting-pictures-other", async (other) => {
        await other.goto("/about");
        for (const path of pictures) {
          other.allow({ method: "GET", path: /^\/api\/(avatars|emoji)\//, status: 404 });
          assert.equal(await statusOf(other, path), 404, `${other.name} sees a picture nobody looked at: ${path}`);
        }
        const profile = await reads(other, `/api/users/${username}`);
        assert.equal(profile.avatarUrl, null);
        await allFine(other, "pictures nobody looked at");
      });
    }
    await seenBy("admin_c", "waiting-pictures-staff", async (admin) => {
      await admin.goto("/about");
      for (const path of pictures) assert.equal(await statusOf(admin, path), 200, "staff can't see what they're to approve");
      await does(admin, "POST", `/api/admin/emoji/${emoji[0].id}/approve`);
      await does(admin, "POST", `/api/admin/avatars/${id}/reject`);
    });
    await turnedDown(person, "taking back an emoji that's live", "DELETE", `/api/emoji/${emoji[0].id}`, {}, 404);
    for (const { id: waiting } of emoji.slice(1)) await does(person, "DELETE", `/api/emoji/${waiting}`);
    const mine = (await reads(person, "/api/emoji/mine")).emoji;
    assert.deepEqual(mine.map(({ name, status }) => [name, status]), [[emoji[0].name, "approved"]]);
    await seenBy("admin_c", "waiting-pictures-cleanup", async (admin) => { await does(admin, "DELETE", `/api/emoji/${emoji[0].id}`); });
    await allFine(person, "pictures that wait");
  });
});

test("the download has a member's own words, not what others wrote or whom others blocked", async () => {
  const { person, username } = await freshMember("export");
  const friend = await freshMember("exfriend");
  await person.run("export", async () => {
    try {
      const [me, them] = [await userId(person, username), await userId(friend.person, friend.username)];
      await does(friend.person, "POST", `/api/users/${me}/wall`, { body: "written by a friend" }, 201);
      await does(person, "POST", `/api/users/${them}/wall`, { body: "written by me" }, 201);
      await does(person, "POST", `/api/users/${me}/wall`, { body: "my own wall" }, 201);
      await does(friend.person, "POST", `/api/users/${me}/block`);
      const mine = await reads(person, "/api/me/export");
      assert.deepEqual(mine.wallPosts.map(({ body, wallOwner }) => [body, wallOwner]), [["my own wall", username], ["written by me", friend.username]]);
      assert.deepEqual(mine.blocks, [], "a member learns who blocked them");
      assert.deepEqual((await reads(friend.person, "/api/me/export")).blocks.map((row) => row.username), [username]);
      await allFine(person, "downloading everything");
    } finally {
      await friend.person.close();
    }
  });
});

test("an offline copy keeps only what may still be read", async () => {
  const { person, username } = await freshMember("copies");
  await person.run("copies", async () => {
    const post = await postAs(person, `keep a copy of ${username}`);
    const [first, second] = [await replyAs(person, post, "one"), await replyAs(person, post, "two")];
    const hidden = await postAs(person, `soon hidden ${username}`);
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id IN (?, ?)", hidden, second]);
    await seenBy("member_a", "offline-copies", async (other) => {
      const asked = [{ id: post, replies: [first, second, 999_999_999] }, { id: hidden, replies: [first] }, { id: 999_999_999, replies: [] }, { id: first, replies: [] }];
      const { threads } = await does(other, "POST", "/api/posts/still-visible", { threads: asked });
      assert.deepEqual(threads.slice(0, 3), [
        { id: post, visible: true, replies: [first] }, { id: hidden, visible: false, replies: [] }, { id: 999_999_999, visible: false, replies: [] },
      ]);
      const many = (n) => ({ threads: Array.from({ length: n }, () => ({ id: post, replies: [] })) });
      assert.equal((await does(other, "POST", "/api/posts/still-visible", many(50))).threads.length, 50);
      await turnedDown(other, "51 threads at once", "POST", "/api/posts/still-visible", many(51), 400, "send up to 50 threads to check.");
      const replies = (n) => ({ threads: [{ id: post, replies: Array(n).fill(first) }] });
      await does(other, "POST", "/api/posts/still-visible", replies(200));
      await turnedDown(other, "201 replies at once", "POST", "/api/posts/still-visible", replies(201), 400);
      await allFine(other, "asking what may be kept");
    });
    await allFine(person, "offline copies");
  });
});

test("phone alerts: each switch on its own, only your own devices, and taps are counted", async () => {
  const { person, username } = await freshMember("phone");
  const other = await freshMember("phone2");
  await person.run("phone-alerts", async () => {
    try {
      const me = await userId(person, username);
      const mine = async () => await reads(person, "/api/me/push");
      for (const prefs of [{ reply: false, mention: true }, { reply: true, mention: false }]) {
        await does(person, "PUT", "/api/me/push/prefs", prefs);
        assert.deepEqual((await mine()).prefs, prefs);
      }
      // Nobody writes to this member while the device is here, so nothing is sent to it.
      await changeRows(["INSERT INTO push_subscriptions (user_id, session_hash, endpoint, p256dh, auth, label, created_at) SELECT user_id, token_hash, ?, 'x', 'x', 'old phone', ? FROM sessions WHERE user_id = ? LIMIT 1",
        `https://fcm.googleapis.com/fcm/send/${username}`, nowSeconds(), me]);
      const [device] = (await mine()).devices;
      assert.equal(device.label, "old phone");
      assert.deepEqual((await does(other.person, "DELETE", `/api/me/push/subscriptions/${device.id}`)).devices, []);
      assert.equal((await mine()).devices.length, 1, "somebody else took my phone off");
      assert.deepEqual((await does(person, "DELETE", `/api/me/push/subscriptions/${device.id}`)).devices, []);

      const at = nowSeconds();
      const day = new Date(at * 1000).toISOString().slice(0, 10);
      const counted = async () => (await changeRows(["SELECT sent, opened FROM push_daily WHERE day = ? AND kind = 'thread'", day]))[0].rows[0];
      await changeRows(["INSERT INTO push_daily (day, kind, sent) VALUES (?, 'thread', 1) ON CONFLICT(day, kind) DO UPDATE SET sent = MAX(sent, opened + 1)", day]);
      const before = await counted();
      const tap = { type: "thread", at };
      await does(person, "POST", "/api/me/push/opened", tap);
      assert.equal((await counted()).opened, before.opened + 1, "a tap isn't counted");
      for (let i = before.opened + 1; i <= before.sent; i += 1) await does(person, "POST", "/api/me/push/opened", tap);
      assert.deepEqual(await counted(), { sent: before.sent, opened: before.sent }, "more taps than alerts");
      for (const [what, body] of [["from tomorrow", { type: "thread", at: at + 3600 }], ["from hours ago", { type: "thread", at: at - 3700 }], ["of no kind", { type: "dm", at }]]) {
        await turnedDown(person, `a tap ${what}`, "POST", "/api/me/push/opened", body, 400, "from the last hour.");
      }
      await allFine(person, "phone alerts");
    } finally {
      await other.person.close();
    }
  });
});
