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

// Bans the whole way round, by an admin at the desk: from a post report and
// from a profile report, what the banned member and everybody else see, the
// appeal both ways, and unbanning from the list and from the member search.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, PASSWORD, Person } from "./browser.js";
import { deskGo, memberId, openAdminDesk, openDesk, reportPost, reportProfile, say, seeNotification, seeStatus, signInBanned } from "./admin-kit.js";
import { card, freshMember, openMissingPost, postAs, refused, saves, unique } from "./kit.js";
import { callAs, signIn } from "./people.js";

after(closeBrowser);

const BANS = /^\/api\/admin\/users\/\d+\/bans$/;
const PROFILE_REPORTS = "/admin/reports?view=profiles";

// Setup: the admin bans a member through the API (the forms have their own test).
async function banned(admin, username, reason) {
  const id = await memberId(admin, username);
  const made = await callAs(admin, "POST", `/api/admin/users/${id}/bans`, { reason });
  assert.ok(made.status < 300, `setup ban: ${JSON.stringify(made)}`);
}

// The admin finds one appeal on the desk, with the ban it is about.
async function deskAppeal(admin, words, reason) {
  await openDesk(admin, "admin_c", "/admin/appeals");
  const appeal = admin.page.locator(".appeal-card", { hasText: words });
  await appeal.getByText(say("desk.appeals.banReason", { reason })).waitFor();
  return appeal;
}

test("a banned member who signs in gets the ban screen: why, until when, and a way to appeal", async () => {
  const { person: member, username } = await freshMember("screen");
  const admin = await Person.open("admin_c", "admin_c");
  try {
    const reason = unique("screen reason");
    await banned(admin, username, reason);
    await member.run("admin-ban-screen", async () => {
      const page = member.page;
      await signInBanned(member, username, reason);
      await page.locator(".banned-screen h1", { hasText: say("banned.heading") }).waitFor();
      await page.locator(".banned-reason", { hasText: reason }).waitFor();
      await page.getByText(say("banned.noReactivation")).waitFor();
      const words = unique("i read the rules now");
      await page.fill("#ban-appeal-username", username);
      await page.fill("#ban-appeal-password", PASSWORD);
      await page.fill("#ban-appeal-body", words);
      await saves(member, "appealing a ban", "POST", /^\/api\/appeals$/, () =>
        page.click('form[data-form="ban-appeal"] button[type="submit"]'));
      await page.getByText(say("appeals.received")).first().waitFor();
      await deskAppeal(admin, words, reason);
    });
  } finally {
    await admin.close();
    await member.close();
  }
});

test("a timed ban from a post report locks the member out, and unbanning from the list lets them back", async () => {
  const { person: member, username } = await freshMember("ban");
  const other = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk();
  try {
    const body = unique("banned body");
    const postId = await postAs(member, body);
    const why = unique("rude post");
    await reportPost(other, postId, why);
    // Off the post before it goes: an open thread refreshes itself and would meet the 404.
    await other.goto("/");
    await admin.run("admin-ban-list", async () => {
      const page = admin.page;
      await deskGo(admin, "/admin/reports");
      const report = page.locator("article.report-card", { hasText: why });
      const form = report.locator('form[data-form="admin-ban"]');
      const reason = unique("be nicer");
      await form.locator("input[name=reason]").fill(reason);
      await form.locator("select[name=duration]").selectOption("24");
      await saves(admin, "banning for a day", "POST", BANS, () => form.locator('button[type="submit"]').click());
      await seeStatus(admin, "admin.msg.bannedTimed");

      // The member: signed out, shown the ban and its end when they try.
      await member.goto("/");
      const session = await callAs(member, "GET", "/api/session");
      assert.equal(session.data.user ?? null, null, "a ban signs the member out");
      await signInBanned(member, username, reason);
      await member.page.locator(".banned-countdown", { hasText: /\d/ }).waitFor();
      await member.goto("/");
      await member.expectClean("browsing as a guest while banned");

      // Everybody else: the profile says so and the post is gone.
      // A banned member's wall is hidden from everyone but staff and the member
      // (owner decision 2026-12-31), so a non-staff viewer's wall fetch 403s.
      other.allow({ method: "GET", path: /\/wall$/, status: 403, maybe: true });
      await other.goto(`/users/${username}`);
      await other.page.locator(".profile-banned-banner").waitFor();
      await openMissingPost(other, postId);
      assert.equal(await other.page.getByText(body).count(), 0, "a banned member's post is out of sight");
      await other.expectClean("looking for a banned member's post");

      await deskGo(admin, "/admin/bans");
      const ban = page.locator(".ban-card", { hasText: username });
      await ban.getByText(say("desk.bans.reason", { reason })).waitFor();
      await ban.locator('form[data-form="admin-unban"] input[name=reason]').fill("said sorry");
      await saves(admin, "unbanning from the list", "DELETE", BANS, () => ban.locator('button[type="submit"]').click());
      await seeStatus(admin, "admin.msg.unbanned");
      await deskGo(admin, "/admin/bans");
      assert.equal(await ban.count(), 0, "the ban has left the list");

      await signIn(member, username);
      await member.goto(`/posts/${postId}`);
      await member.page.fill(`#reply-${postId}-body`, "i'm back");
      await saves(member, "replying after the ban", "POST", new RegExp(`^/api/posts/${postId}/replies$`), () =>
        member.page.click(`form[data-form="reply"][data-post-id="${postId}"] button[type=submit]`));
      await other.goto(`/posts/${postId}`);
      await card(other, postId).getByText(body).first().waitFor();
      await other.goto(`/users/${username}`);
      assert.equal(await other.page.locator(".profile-banned-banner").count(), 0, "the profile no longer says banned");
      await other.expectClean("reading an unbanned member");
    });
  } finally {
    for (const person of [admin, other, member]) await person.close();
  }
});

test("a profile report can be resolved, or end in a ban that the member search lifts", async () => {
  const { person: member, username } = await freshMember("prof");
  const other = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk();
  try {
    const fine = unique("odd profile");
    await reportProfile(other, username, fine);
    await admin.run("admin-ban-profile", async () => {
      const page = admin.page;
      await deskGo(admin, PROFILE_REPORTS);
      const item = page.locator(".report-queue-item", { hasText: fine });
      await item.getByText(say("admin.profileReportHead", { profile: username, reporter: "member_b" })).waitFor();
      await saves(admin, "resolving a profile report", "POST", /^\/api\/admin\/[a-z-]*reports\/\d+\/resolve$/, () =>
        item.locator('[data-action="resolve-profile-report"]').click());
      await seeStatus(admin, "admin.msg.reportResolved");
      await deskGo(admin, PROFILE_REPORTS);
      assert.equal(await item.count(), 0, "a resolved profile report has left the queue");

      const bad = unique("bad profile");
      await reportProfile(other, username, bad);
      await deskGo(admin, PROFILE_REPORTS);
      const form = page.locator(".report-queue-item", { hasText: bad }).locator('form[data-form="admin-ban"]');
      const reason = unique("not ok");
      await form.locator("input[name=reason]").fill(reason);
      await saves(admin, "banning for good", "POST", BANS, () => form.locator('button[type="submit"]').click());
      await seeStatus(admin, "admin.msg.banned");
      await signInBanned(member, username, reason);

      const search = async () => {
        await deskGo(admin, "/admin/bans");
        await page.fill("#member-search-q", username);
        const found = await admin.write("GET", /^\/api\/admin\/users\/search$/, () =>
          page.click('form[data-form="admin-member-search"] button[type="submit"]'));
        assert.equal(found.status, 200, `member search: ${found.text}`);
        const row = page.locator(".member-search-row", { hasText: username });
        await row.waitFor();
        return row;
      };
      const row = await search();
      await row.getByText(say("desk.bans.bannedInfoPermanent", { reason })).waitFor();
      await row.locator('form[data-form="admin-unban"] input[name=reason]').fill("second chance");
      await saves(admin, "unbanning from the search", "DELETE", BANS, () => row.locator('button[type="submit"]').click());
      await (await search()).getByText(say("desk.bans.notBanned")).waitFor();
      await admin.expectClean("searching a member who isn't banned");
      await signIn(member, username);
    });
  } finally {
    for (const person of [admin, other, member]) await person.close();
  }
});

for (const decision of ["deny", "approve"]) {
  test(`a ban appeal the admin ${decision === "deny" ? "denies keeps the member out" : "approves ends the ban"}`, async () => {
    const { person: member, username } = await freshMember("appeal");
    const admin = await Person.open("admin_c", "admin_c");
    try {
      const reason = unique("because");
      await banned(admin, username, reason);
      await signInBanned(member, username, reason);
      await member.goto("/about");
      // Setup: the appeal form has its own test, above.
      const words = unique("please let me back");
      const sent = await callAs(member, "POST", "/api/appeals", { username, password: PASSWORD, body: words });
      assert.ok(sent.status < 300, `setup appeal: ${JSON.stringify(sent)}`);
      await admin.run(`admin-appeal-${decision}`, async () => {
        const appeal = await deskAppeal(admin, words, reason);
        await saves(admin, `appeal: ${decision}`, "POST", new RegExp(`^/api/admin/appeals/\\d+/${decision}$`), () =>
          appeal.locator(`form[data-decision="${decision}"] button`).click());
        await seeStatus(admin, decision === "deny" ? "appeals.denied" : "appeals.approved");
        await deskGo(admin, "/admin/appeals");
        assert.equal(await appeal.locator('form[data-form="admin-appeal"]').count(), 0, "a decided appeal can't be decided again");
        await admin.expectClean("reading a decided appeal");
        if (decision === "deny") {
          await signInBanned(member, username, reason);
        } else {
          await signIn(member, username);
          await seeNotification(member, "appeal was approved");
        }
      });
    } finally {
      await admin.close();
      await member.close();
    }
  });
}

test("banning is for staff, never against staff, and an IP ban is the owner's alone", async () => {
  const { person: target, username } = await freshMember("safe");
  const member = await Person.open("member_b", "member_b");
  const admin = await Person.open("admin_c", "admin_c");
  try {
    const why = unique("ip box");
    await reportPost(member, await postAs(target, unique("ip body")), why);
    // Off the post before it goes: an open thread refreshes itself and would meet the 404.
    await member.goto("/");
    const id = await memberId(member, username);
    for (const [method, path, body] of [
      ["POST", `/api/admin/users/${id}/bans`, { reason: "no" }],
      ["DELETE", `/api/admin/users/${id}/bans`, { reason: "no" }],
      ["GET", "/api/admin/users/search?q=a", {}],
      ["GET", "/api/admin/appeals", {}],
      ["POST", "/api/admin/appeals/1/approve", {}],
      ["POST", "/api/admin/appeals/1/deny", {}],
    ]) await refused(member, `a member: ${method} ${path}`, method, path, body, 403);
    await admin.run("admin-ban-limits", async () => {
      await admin.goto("/about");
      const ownerId = await memberId(admin, "wempo_owner");
      await refused(admin, "banning the owner", "POST", `/api/admin/users/${ownerId}/bans`, { reason: "no" }, 403);
      await refused(admin, "an admin's IP ban", "POST", `/api/admin/users/${id}/bans`, { reason: "no", ipBan: true }, 403);
      await openDesk(admin, "admin_c", "/admin/reports");
      const form = admin.page.locator("article.report-card", { hasText: why }).locator('form[data-form="admin-ban"]');
      await form.waitFor();
      assert.equal(await form.locator("input[name=ipBan]").count(), 0, "an admin isn't offered the IP ban the server always refuses them");
    });
  } finally {
    for (const person of [admin, member, target]) await person.close();
  }
});
