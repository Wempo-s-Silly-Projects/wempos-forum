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

// What an admin sets on a post (slow mode, a suggestion's status) as members
// feel it, and who can see you online.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { card, cardControl, expectStatus, freshMember, postAs, postInBrowser, refused, replyInThread, saves, unique } from "./kit.js";
import { callAs } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("slow mode: an admin sets it, a member's second reply waits, turning it off lets them talk", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  const author = await Person.open("member_a", "member_a");
  const threadId = await postAs(author, `${unique("slow")} slow down here`);
  await author.close();
  const { person: me } = await freshMember("slowpoke");
  try {
    await admin.run("member-posts-slow-admin", async () => {
      const page = admin.page;
      const set = async (seconds, method, done) => {
        await admin.goto(`/posts/${threadId}`);
        await (await cardControl(admin, threadId, ".thread-staff-toggle")).click();
        await page.selectOption(`#slow-mode-${threadId}`, seconds);
        await saves(admin, `slow mode ${seconds}`, method, new RegExp(`^/api/admin/threads/${threadId}/slowmode$`), () =>
          page.locator('form[data-form="thread-slowmode"] button[type=submit]').click());
        await expectStatus(admin, done);
      };
      await set("900", "PUT", "slow mode updated.");
      await me.run("member-posts-slow-member", async () => {
        const note = me.page.locator(".slow-mode-note");
        await me.goto(`/posts/${threadId}`);
        assert.equal(await note.textContent(), "slow mode: one reply every 15 minutes");
        assert.equal(await me.page.locator('form[data-form="thread-slowmode"]').count(), 0, "members can't set slow mode");
        await refused(me, "a member sets slow mode", "PUT", `/api/admin/threads/${threadId}/slowmode`, { seconds: 30 }, 403);
        await replyInThread(me, threadId, `${unique("one")} my first reply`);
        await me.expectClean("the first reply in slow mode");
        const second = `${unique("two")} my second reply`;
        const reply = () => me.page.locator(`form[data-form="reply"][data-post-id="${threadId}"] button[type=submit]`).click();
        await me.page.fill(`#reply-${threadId}-body`, second);
        me.allow({ method: "POST", path: /\/replies$/, status: 429 });
        const refusal = await me.write("POST", new RegExp(`^/api/posts/${threadId}/replies$`), reply);
        assert.equal(refusal.status, 429, "a second reply right away waits");
        assert.match(await me.errorLine(), /slow mode/i, "and says why");
        assert.equal(await me.page.locator(`#reply-${threadId}-body`).inputValue(), second, "the text is kept");

        await set("0", "DELETE", "slow mode is off.");
        await me.goto(`/posts/${threadId}`);
        assert.equal(await note.count(), 0);
        assert.equal(await me.page.locator(".replies-list article", { hasText: second }).count(), 0, "the refused reply was not posted");
        await replyInThread(me, threadId, second);
        await me.page.locator(".replies-list article", { hasText: second }).waitFor();
        await me.expectClean("replying with slow mode off");
      });
    });
  } finally {
    await admin.close();
    await me.close();
  }
});

test("a suggestion: an admin resolves, reopens and declines it, and its writer sees which", async () => {
  const me = await Person.open("member_a", "member_a");
  const admin = await Person.open("admin_c", "admin_c");
  try {
    await me.run("member-posts-suggestion", async () => {
      const id = await postInBrowser(me, `${unique("idea")} more frogs`, "suggestions");
      await me.expectClean("posting a suggestion");
      assert.equal(await me.page.locator('[data-action="suggestion-status"]').count(), 0, "a member can't decide a suggestion");
      await refused(me, "a member decides a suggestion", "POST", `/api/posts/${id}/suggestion-status`, { status: "resolved" }, 403);
      const badge = card(me, id).locator(".suggestion-badge");
      const decide = async (status, done) => {
        await admin.goto(`/posts/${id}`);
        await (await cardControl(admin, id, ".thread-staff-toggle")).click();
        await saves(admin, `suggestion ${status}`, "POST", new RegExp(`^/api/posts/${id}/suggestion-status$`), () =>
          card(admin, id).locator(`[data-action="suggestion-status"][data-status="${status}"]`).click());
        await expectStatus(admin, done);
        await me.goto(`/posts/${id}`);
        await card(me, id).waitFor();
      };
      await admin.run("member-posts-suggestion-admin", async () => {
        await decide("resolved", "suggestion marked resolved!");
        assert.equal(await badge.textContent(), "resolved");
        await decide("open", "suggestion reopened.");
        assert.equal(await badge.count(), 0, "reopened: no badge");
        await decide("declined", "suggestion marked declined.");
        assert.equal(await badge.textContent(), "declined");
        await me.expectClean("the writer sees the decision");
      });
    });
  } finally {
    await me.close();
    await admin.close();
  }
});

test("going invisible takes a member off the who's online list, going visible puts them back", async () => {
  // The box shows 12 names, admins first, and tucks the rest into "+N more".
  // Many people are around during a run, so the one who hides is an admin.
  const username = "admin_c";
  const me = await Person.open(username, username);
  const other = await Person.open("member_b", "member_b");
  const listed = async () => {
    await other.goto("/");
    await other.page.locator(".who-online-name").first().waitFor({ state: "attached" });
    return await other.page.locator(".who-online-name", { hasText: username }).count() === 1;
  };
  try {
    await me.run("member-posts-presence", async () => {
      const pick = async (value) => {
        await me.goto("/?settings=people");
        const button = me.page.locator(`[data-action="presence-invisible"][data-invisible="${value}"]`);
        await saves(me, `presence ${value}`, "POST", /^\/api\/presence$/, () => button.click());
        await me.page.locator(`[data-action="presence-invisible"][data-invisible="${value}"][aria-pressed="true"]`).waitFor();
      };
      // Visitors share one list for two minutes, and another spec may have asked
      // for it before this admin came. Start a new one.
      await changeRows(["UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1"]);
      assert.equal(await listed(), true, "a member who's here is on the list");
      await pick("1");
      assert.equal(await listed(), false, "an invisible member is not on the list");
      await me.goto("/?settings=people");
      await me.page.locator('[data-action="presence-invisible"][data-invisible="1"][aria-pressed="true"]').waitFor();
      assert.equal(await listed(), false, "still invisible after browsing on");
      await pick("0");
      assert.equal(await listed(), true, "visible again");
      await me.expectClean("presence");
      await other.expectClean("reading the who's online list");
    });
  } finally {
    await other.close();
    // Seen again whatever happened above (run() has closed the first page).
    const again = await Person.open(username, username);
    await again.goto("/");
    await callAs(again, "POST", "/api/presence", { invisible: false });
    await again.close();
  }
});
