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

// The optional tools an admin gets on a post once they're switched on: pin
// options, unlisting, a notice, handing it to somebody, timers and whispers.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { deskGo, openAdminDesk, say, seeNotification, seeStatus, staffControl } from "./admin-kit.js";
import { answering, card, cardControl, freshMember, postAs, refused, saves, unique } from "./kit.js";

after(closeBrowser);

// One admin, one member and that member's own post, closed again afterwards.
async function onPost(label, body, admin) {
  const { person: author } = await freshMember("tool");
  const staff = admin ?? await Person.open("admin_c", "admin_c");
  try {
    const id = await postAs(author, unique("a post to work on"));
    await staff.run(label, async () => {
      await staff.goto(`/posts/${id}`);
      await body(staff, author, id);
    });
  } finally {
    await staff.close();
    await author.close();
  }
}

test("pin options: a bad date is refused, a good one pins, and a member can unpin it for themselves", () =>
  onPost("extras-admin-pin", async (admin, author, id) => {
    const press = async (action) => (await staffControl(admin, id, `[data-action="${action}"]`)).click();
    await answering(admin, ["next tuesday"], () => press("thread-pin"));
    await admin.page.locator("#error-message", { hasText: say("pinOptions.badDate") }).waitFor();
    await admin.goto(`/posts/${id}`);
    const path = new RegExp(`^/api/admin/threads/${id}/pin-options$`);
    await answering(admin, ["2031-01-31", false], () => saves(admin, "pinning with an end", "PUT", path, () => press("thread-pin")));
    await seeStatus(admin, "admin.msg.threadPinned");
    const reader = await Person.open("member_b", "member_b");
    try {
      await reader.goto(`/posts/${id}`);
      await card(reader, id).locator(".post-pinned").first().waitFor();
      await saves(reader, "unpinning for myself", "POST", new RegExp(`^/api/threads/${id}/pin-clear$`), async () =>
        (await cardControl(reader, id, '[data-action="pin-clear"]')).click());
      await seeStatus(reader, "pinOptions.cleared");
      await refused(reader, "a member's pin options", "PUT", `/api/admin/threads/${id}/pin-options`, { until: null, global: true }, 403);
    } finally {
      await reader.close();
    }
    await author.goto(`/posts/${id}`);
    await card(author, id).locator(".post-pinned").first().waitFor();
    await admin.goto(`/posts/${id}`);
    await saves(admin, "unpinning", "POST", new RegExp(`^/api/admin/threads/${id}/unpin$`), () => press("thread-unpin"));
    await seeStatus(admin, "admin.msg.threadUnpinned");
  }));

test("unlisting takes a post off the lists but not its link, and relisting brings it back", () =>
  onPost("extras-admin-unlist", async (admin, author, id) => {
    const path = new RegExp(`^/api/admin/threads/${id}/unlist$`);
    const reader = await Person.open("member_b", "member_b");
    // A later post in the same board shows that the list itself is there.
    const later = await postAs(author, unique("still listed"));
    const inFeed = (post) => reader.page.locator(`article.post-card[data-post-id="${post}"]`);
    const listed = async () => {
      await reader.goto("/c/general");
      await inFeed(later).first().waitFor();
      const count = await inFeed(id).count();
      await reader.expectClean("reading the board");
      return count;
    };
    try {
      assert.equal(await listed(), 1, "on the lists to begin with");
      await saves(admin, "unlisting", "PUT", path, async () => (await staffControl(admin, id, '[data-action="thread-unlist"]')).click());
      await seeStatus(admin, "unlist.unlisted");
      assert.equal(await listed(), 0, "off the lists");
      await reader.goto(`/posts/${id}`);
      await card(reader, id).waitFor();
      await refused(reader, "a member unlisting", "PUT", `/api/admin/threads/${id}/unlist`, {}, 403);
      await admin.goto(`/posts/${id}`);
      await saves(admin, "relisting", "DELETE", path, async () => (await staffControl(admin, id, '[data-action="thread-relist"]')).click());
      await seeStatus(admin, "unlist.relisted");
      assert.equal(await listed(), 1, "back on the lists");
    } finally {
      await reader.close();
    }
  }));

test("a notice on a post: written, changed and cleared, and members read it", () =>
  onPost("extras-admin-notice", async (admin, author, id) => {
    const path = new RegExp(`^/api/admin/post-notices/${id}$`);
    const press = async () => (await staffControl(admin, id, '[data-action="post-notice-edit"]')).click();
    for (const text of [unique("first notice"), unique("second notice")]) {
      await answering(admin, [text], () => saves(admin, "writing a notice", "PUT", path, press));
      await seeStatus(admin, "postNotices.saved");
      await author.goto(`/posts/${id}`);
      await author.page.locator(".post-notice-custom", { hasText: text }).first().waitFor();
      await admin.goto(`/posts/${id}`);
    }
    await answering(admin, [""], () => saves(admin, "clearing a notice", "DELETE", path, press));
    await seeStatus(admin, "postNotices.cleared");
    await author.goto(`/posts/${id}`);
    await card(author, id).waitFor();
    assert.equal(await author.page.locator(".post-notice-custom").count(), 0, "a cleared notice is gone");
    await refused(author, "a member's notice", "PUT", `/api/admin/post-notices/${id}`, { text: "hi" }, 403);
  }));

test("handing a post to an admin: they're told, it's on the desk, and it can be taken back", async () => {
  const admin = await openAdminDesk();
  await onPost("extras-admin-assign", async (staff, author, id) => {
    const page = staff.page;
    const box = page.locator(".post-assign").first();
    const path = new RegExp(`^/api/admin/assignments/post/${id}$`);
    const hand = async () => {
      await staffControl(staff, id, ".post-assign-pick").catch(() => box.waitFor());
      await box.locator(".post-assign-pick").selectOption("wempo_owner");
      await saves(staff, "handing a post over", "PUT", path, () => box.locator(".post-assign-save").click());
      await box.locator(".post-assign-current", { hasText: say("assign.current", { name: "wempo_owner" }) }).waitFor();
    };
    await hand();
    const owner = await Person.open("owner-assigned", "owner");
    await owner.run("extras-admin-assigned", () => seeNotification(owner, say("assign.notification")));
    await saves(staff, "taking a post back", "DELETE", path, () => box.locator(".post-assign-remove").click());
    await box.locator(".post-assign-current", { hasText: say("assign.none") }).waitFor();
    await hand();
    await deskGo(staff, "/admin/assigned");
    const row = page.locator(".assignment-row", { has: page.locator(`a[href="/posts/${id}"]`) }).first();
    await row.getByText(say("assign.with", { assignee: "wempo_owner" })).waitFor();
    await saves(staff, "unassigning from the desk", "DELETE", path, () => row.locator(".assignment-remove").click());
    await row.waitFor({ state: "detached" });
    await author.goto(`/posts/${id}`);
    await card(author, id).waitFor();
    assert.equal(await author.page.locator(".post-assign").count(), 0, "members don't see who's on it");
    await refused(author, "a member handing posts out", "PUT", `/api/admin/assignments/post/${id}`, { username: "wempo_owner" }, 403);
    await refused(author, "a member reading the assignments", "GET", "/api/admin/assignments", {}, 403);
  }, admin);
});

test("timers: closing and reopening are announced to everybody and can be cancelled", () =>
  onPost("extras-admin-timers", async (admin, author, id) => {
    const page = admin.page;
    const path = /^\/api\/admin\/post-timers$/;
    const panel = page.locator("details.post-timers").first();
    const status = (key) => panel.locator(".post-timers-status", { hasText: say(key) }).waitFor();
    const open = async () => {
      await admin.goto(`/posts/${id}`);
      await panel.waitFor({ state: "attached" });
      if (!(await panel.isVisible())) await staffControl(admin, id, "details.post-timers");
      await panel.locator("summary").click();
    };
    await open();
    await panel.getByRole("button", { name: say("postTimers.save") }).click();
    await status("postTimers.pickTime");
    // A slow list mustn't take the next time you pick with it.
    // Every save asks for the list again; that one is held until the next time is picked.
    const held = [];
    const slowList = async (route) => {
      if (route.request().method() === "GET") await new Promise((done) => { held.push(done); });
      await route.fallback();
    };
    const letListGo = async () => {
      while (held.length === 0) await page.waitForTimeout(20);
      held.shift()();
    };
    await page.route(/\/api\/admin\/post-timers\?/, slowList);
    for (const [index, [kind, preset]] of [["close", "postTimers.inDay"], ["open", "postTimers.inWeek"]].entries()) {
      await panel.locator(`#post-timer-kind-${id}`).selectOption(kind);
      await panel.getByRole("button", { name: say(preset) }).click();
      if (index > 0) await letListGo();
      await saves(admin, `setting a ${kind} timer`, "PUT", path, () => panel.getByRole("button", { name: say("postTimers.save") }).click());
      await status("postTimers.saved");
    }
    await letListGo();
    await page.unroute(/\/api\/admin\/post-timers\?/, slowList);
    const notes = author.page.locator(".post-timer-note");
    await author.goto(`/posts/${id}`);
    await notes.first().waitFor();
    assert.equal(await notes.count(), 2, "both timers are announced");
    await author.expectClean("reading a post with timers");
    await refused(author, "a member's timer", "PUT", `/api/admin/post-timers?post=${id}&kind=close`, { at: 0 }, 403);
    await open();
    for (let left = 2; left > 0; left -= 1) {
      const cancels = panel.getByRole("button", { name: say("postTimers.cancel") });
      await cancels.nth(left - 1).waitFor();
      await saves(admin, "cancelling a timer", "DELETE", path, () => cancels.first().click());
      await cancels.nth(left - 1).waitFor({ state: "detached" });
      await status("postTimers.cancelled");
    }
    await author.goto(`/posts/${id}`);
    await card(author, id).waitFor();
    assert.equal(await notes.count(), 0, "nothing is announced once cancelled");
  }));

test("whispers are for admins: another one reads it, the writer never does", () =>
  onPost("extras-admin-whispers", async (admin, author, id) => {
    const words = unique("between us");
    const box = admin.page.locator("section.whispers");
    await box.locator(".whisper-body").fill(words);
    await saves(admin, "whispering", "POST", /^\/api\/whispers$/, () => box.getByRole("button", { name: say("whispers.add") }).click());
    await box.locator(".whisper", { hasText: words }).waitFor();
    const owner = await Person.open("owner-whisper", "owner");
    await owner.run("extras-admin-whisper-owner", async () => {
      await owner.goto(`/posts/${id}`);
      await owner.page.locator(".whisper", { hasText: words }).waitFor();
      await owner.expectClean("reading a whisper");
    });
    await author.goto(`/posts/${id}`);
    await card(author, id).waitFor();
    assert.equal(await author.page.locator("section.whispers").count(), 0, "no whisper box for the writer");
    assert.equal(await author.page.getByText(words).count(), 0, "and no whisper");
    await refused(author, "a member reading whispers", "GET", `/api/whispers?root=${id}`, {}, 403);
    await refused(author, "a member whispering", "POST", "/api/whispers", { rootId: id, body: "me too" }, 403);
    await admin.goto(`/posts/${id}`);
    const whisper = box.locator(".whisper", { hasText: words });
    await saves(admin, "deleting a whisper", "DELETE", /^\/api\/whispers\/\d+$/, () => whisper.getByRole("button").click());
    await whisper.waitFor({ state: "detached" });
  }));
