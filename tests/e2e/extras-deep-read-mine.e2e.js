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

// The optional things that are only yours: reminders, drafts on every device,
// menu links and the look back at a year. Plus what staff share: drafts and
// saved replies.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { DAY, asks, newMember, now, putPosts, saysNo } from "./deep-read-kit.js";
import { unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("reminders need a saved post and a time within a year; a draft is yours alone and an emptied one is gone", async () => {
  const { person: me, id: myId } = await newMember("drrem");
  const { person: other } = await newMember("drreo");
  try {
    await me.run("deep-read-reminders", async () => {
      await me.goto("/about");
      await other.goto("/about");
      const [post] = await putPosts([{ by: myId, body: `${unique("later")} read me later` }]);
      const route = `/api/bookmark-reminders?post=${post}`;
      await saysNo(me, "PUT", route, { at: now() + DAY }, 409, /save the post first, then set a reminder/);
      await changeRows(["INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, ?)", myId, post, now()]);
      await saysNo(me, "PUT", route, { at: now() + 367 * DAY }, 400, /within the next year/);
      await saysNo(me, "PUT", route, { at: now() + 20 }, 400, /at least a minute from now/);
      const at = now() + 365 * DAY;
      await asks(me, "PUT", route, { at });
      const list = `/api/bookmark-reminders?posts=${post}`;
      assert.equal(Date.parse((await asks(me, "GET", list)).reminders[post]) / 1000, at, "the time that was picked");
      assert.deepEqual((await asks(other, "GET", list)).reminders, {}, "somebody else's reminders aren't shown");

      const draft = "/api/drafts/post:new:general";
      const text = unique("half a thought");
      await asks(me, "PUT", draft, { body: text });
      assert.equal((await asks(me, "GET", draft)).draft.body, text, "the draft is kept");
      assert.equal((await asks(other, "GET", draft)).draft, null, "nobody else gets it");
      await asks(other, "PUT", draft, { body: "my own" });
      await asks(other, "DELETE", draft);
      assert.equal((await asks(me, "GET", draft)).draft.body, text, "and nobody else can throw it away");
      await asks(me, "PUT", draft, { body: "   " });
      assert.equal((await asks(me, "GET", draft)).draft, null, "emptied is gone");
    });
  } finally {
    await other.close();
  }
});

test("menu links: ten of your own, nobody else's, and the community's only by staff", async () => {
  const { person: me } = await newMember("drlin");
  const { person: other } = await newMember("drlio");
  const admin = await Person.open("admin_c", "admin_c");
  const visitor = await Person.open("drlin-visitor");
  const route = "/api/sidebar-links";
  const added = [];
  try {
    await me.run("deep-read-menu-links", async () => {
      for (const person of [me, other, admin, visitor]) await person.goto("/about");
      const label = unique("shared");
      await saysNo(me, "POST", route, { scope: "community", label, href: "/tags" }, 403, /only admins can change the community links/);
      added.push((await asks(admin, "POST", route, { scope: "community", label, href: "/tags" }, 201)).id);
      const [shared] = added;
      await saysNo(me, "DELETE", `${route}/${shared}`, {}, 404, /couldn't find that link/);
      const guest = await asks(visitor, "GET", route);
      assert.deepEqual([guest.mine, guest.canManageCommunity, guest.community.some(({ id }) => id === shared)], [null, false, true], "what a visitor gets");

      for (const href of ["//evil.example", "/\\evil.example", "http://example.org", "javascript:alert(1)", "https://a:b@example.org"]) {
        await saysNo(me, "POST", route, { scope: "mine", label: "x", href }, 400, /forum path like \/c\/general or an https:/);
      }
      await saysNo(me, "POST", route, { scope: "mine", label: "x".repeat(41), href: "/tags" }, 400, /up to 40 characters/);
      const mine = [];
      for (let number = 1; number <= 10; number += 1) {
        const name = number === 1 ? "x".repeat(40) : `link ${number}`;
        mine.push((await asks(me, "POST", route, { scope: "mine", label: name, href: `/posts/${number}` }, 201)).id);
      }
      await saysNo(me, "POST", route, { scope: "mine", label: "one more", href: "/tags" }, 409, /that list is full \(10 links\)/);
      assert.deepEqual((await asks(me, "GET", route)).mine.map(({ id }) => id), mine, "in the order they were added");
      assert.deepEqual((await asks(other, "GET", route)).mine, [], "only mine");
      for (const person of [other, admin]) await saysNo(person, "DELETE", `${route}/${mine[0]}`, {}, 404, /couldn't find that link/);
      await asks(me, "DELETE", `${route}/${mine[0]}`);
      assert.equal((await asks(me, "GET", route)).mine.length, 9, "I can");
    });
  } finally {
    for (const id of added) await asks(admin, "DELETE", `${route}/${id}`);
    for (const person of [other, admin, visitor]) await person.close();
  }
});

test("staff: a shared draft is published by one at a time, and the saved replies used most come first", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  await admin.run("deep-read-staff-drafts", async () => {
    await admin.goto("/about");
    const body = unique("written together");
    const { id } = await asks(admin, "POST", "/api/shared-drafts", { body, board: "general" }, 201);
    const claim = `/api/shared-drafts/${id}/claim`;
    try {
      assert.equal((await asks(admin, "POST", claim)).body, body, "the first one gets it");
      // Seconds, not the same moment: a claim holds for two minutes.
      await changeRows(["UPDATE shared_drafts SET claimed_at = claimed_at - 60 WHERE id = ?", id]);
      await saysNo(admin, "POST", claim, {}, 409, /someone else is publishing that draft right now/);
      await changeRows(["UPDATE shared_drafts SET claimed_at = claimed_at - 90 WHERE id = ?", id]);
      await asks(admin, "POST", claim);
    } finally {
      await asks(admin, "DELETE", `/api/shared-drafts/${id}`);
    }
    await asks(admin, "POST", claim, {}, 404);

    const manage = "/api/admin/canned-replies";
    const word = unique("saved");
    const made = [];
    try {
      for (const name of ["b", "a", "c"]) made.push((await asks(admin, "POST", manage, { title: `${word} ${name}`, body: "hello" }, 201)).reply.id);
      const titles = async () => (await asks(admin, "GET", "/api/canned-replies")).replies
        .filter(({ title }) => title.startsWith(word)).map(({ title }) => title.slice(word.length + 1));
      assert.deepEqual(await titles(), ["a", "b", "c"], "by name while nobody used one");
      await asks(admin, "POST", `/api/canned-replies/${made[2]}/use`);
      assert.deepEqual(await titles(), ["c", "a", "b"], "the one that was used first");
    } finally {
      for (const reply of made) await asks(admin, "DELETE", `${manage}?id=${reply}`);
    }
  });
});

test("your year in review: another year by its button, with that year's own numbers", async () => {
  const { person: me, username, id: myId } = await newMember("drrew");
  await me.run("deep-read-rewind", async () => {
    await me.goto("/about");
    const [thisYear] = (await asks(me, "GET", "/api/me/rewind")).years;
    const last = thisYear - 1;
    const day = (month, date) => Date.UTC(last, month, date, 12) / 1000;
    const [one, two, three, reply] = await putPosts([
      { by: myId, body: "the first of last year" }, { by: myId, body: "the same day" }, { by: myId, body: "a month later" },
      { by: myId, body: "and somebody else's" },
    ]);
    const [liker] = (await changeRows([
      "SELECT id FROM users WHERE id <> ? AND id NOT IN (SELECT user_id FROM bans) ORDER BY id LIMIT 1", myId]))[0].rows;
    await changeRows(
      ["UPDATE users SET created_at = ? WHERE id = ?", day(1, 1), myId],
      ["UPDATE posts SET created_at = ? WHERE id IN (?, ?)", day(5, 10), one, two],
      ["UPDATE posts SET created_at = ? WHERE id = ?", day(6, 10), three],
      ["UPDATE posts SET created_at = ?, parent_id = ? WHERE id = ?", day(6, 10), three, reply],
      ["INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', ?), (?, ?, 'like', ?)",
        one, liker.id, day(5, 11), one, myId, day(5, 11)],
    );
    await me.goto(`/users/${username}`);
    const rewind = me.page.locator(".rewind");
    await rewind.getByText(`your ${thisYear} in review`).waitFor();
    const buttons = rewind.locator(".leaderboard-period");
    assert.deepEqual(await buttons.allTextContents(), [String(thisYear), String(last)], "the years since joining, newest first");
    await buttons.nth(1).click();
    await rewind.getByText(`your ${last} in review`).waitFor();
    assert.equal(await buttons.nth(1).getAttribute("aria-pressed"), "true", "that year is pressed");
    assert.deepEqual(await rewind.locator(".user-summary-stat-value").allTextContents(), ["3", "1", "1", "0", "2"],
      "posts, replies, likes received and given (never your own), active days");
    await rewind.getByText("June").waitFor();
    await rewind.locator(`a[href="/posts/${one}"]`).waitFor();
    await saysNo(me, "GET", `/api/me/rewind?year=${last - 1}`, undefined, 400, /pick a year you were around for/);
    await me.expectClean("a year in review");
  });
});
