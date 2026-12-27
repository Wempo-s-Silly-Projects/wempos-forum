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

// What an admin does with switches that change the forum for everybody, so
// these run alone and put everything back: the site banner, new members and
// first posts that wait for a yes, and reports that must be claimed first.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, PASSWORD, Person } from "./browser.ts";
import { deskGo, openAdminDesk, reportPost, say, seeNotification, seeStatus, staffControl } from "./admin-kit.ts";
import { card, freshMember, postAs, refused, saves, unique } from "./kit.ts";
import { cleanUp } from "./owner-kit.ts";
import { callAs, signIn } from "./people.ts";

after(closeBrowser);

const COMPOSER = "form:has(#post-create-new-body)";

// Only the owner can flip these; that part has its own checks.
const ownerSets = (path: string, body: Record<string, unknown>): Promise<void> => cleanUp(async (owner) => {
  const saved = await callAs(owner, "PUT", path, body);
  assert.equal(saved.status, 200, `setup ${JSON.stringify(body)}: ${JSON.stringify(saved)}`);
});
const feature = (id: string, enabled: boolean): Promise<void> => ownerSets("/api/admin/modules", { id, enabled });

test("an admin makes a post the site banner, members can dismiss it, and it comes down again", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  const member = await Person.open("member_b", "member_b");
  const guest = await Person.open("guest");
  const words = unique("banner news");
  const path = /^\/api\/admin\/banner$/;
  try {
    const id = await postAs(admin, words);
    await admin.run("solo-admin-banner", async () => {
      const bar = (person: Person) => person.page.locator(".site-banner", { hasText: words });
      const press = async (action: string) => (await staffControl(admin, id, `[data-action="${action}"]`)).click();
      await refused(member, "a member's banner", "PUT", "/api/admin/banner", { postId: id }, 403);
      await admin.goto(`/posts/${id}`);
      await saves(admin, "making a banner", "PUT", path, () => press("banner-set"));
      await seeStatus(admin, "banner.made");
      await bar(admin).waitFor();
      for (const person of [member, guest]) {
        await person.goto("/");
        await bar(person).waitFor();
        await person.expectClean("seeing the banner");
      }
      await bar(guest).locator(".site-banner-link").click();
      await card(guest, id).waitFor();
      await bar(member).locator(".site-banner-dismiss").click();
      await member.goto("/");
      await member.page.locator(COMPOSER).waitFor();
      assert.equal(await bar(member).count(), 0, "a dismissed banner stays away");

      await admin.goto(`/posts/${id}`);
      await saves(admin, "taking the banner down", "DELETE", path, () => press("banner-clear"));
      await seeStatus(admin, "banner.removed");
      await guest.goto("/");
      await guest.page.locator("main h1, article.post-card").first().waitFor();
      assert.equal(await bar(guest).count(), 0, "the banner is down for everybody");
      await guest.expectClean("a forum without its banner");
    });
  } finally {
    for (const person of [admin, member, guest]) await person.close();
    await cleanUp((owner) => callAs(owner, "DELETE", "/api/admin/banner"));
  }
});

async function askToJoin(person: Person, username: string): Promise<void> {
  const page = person.page;
  await person.goto("/signin");
  await page.fill("#signup-username", username);
  await page.fill("#signup-password", PASSWORD);
  await page.selectOption("#signup-birth-month", { index: 1 });
  await page.selectOption("#signup-birth-year", "1990");
  await page.selectOption("#signup-consent-country", { label: "Canada" });
  for (const box of await page.locator("form:has(#signup-username) input[type=checkbox]:visible").all()) await box.check();
  const answer = await person.write("POST", /^\/api\/auth\/register$/, () => page.click('form:has(#signup-username) button:has-text("sign up")'));
  assert.equal(answer.status, 202, `signing up while admins approve members: ${answer.text}`);
  await seeStatus(person, "auth.pendingApproval");
  await person.expectClean("signing up while admins approve members");
}

async function turnedAway(person: Person, username: string, why: string): Promise<void> {
  const page = person.page;
  await person.goto("/signin");
  await page.fill("#signin-username", username);
  await page.fill("#signin-password", PASSWORD);
  person.allow({ method: "POST", path: /^\/api\/auth\/login$/, status: 403 });
  const answer = await person.write("POST", /^\/api\/auth\/login$/, () => page.click('form:has(#signin-username) button[type=submit]'));
  assert.equal(answer.status, 403, answer.text);
  await page.locator("#error-message", { hasText: why }).waitFor();
  await person.goto("/");
  await person.expectClean("being turned away at sign-in");
}

test("new members wait for an admin: approved ones get in, rejected ones don't until they're approved", async () => {
  const [yes, no] = [unique("join"), unique("nope")];
  const joiner = await Person.open(yes);
  const other = await Person.open(no);
  const member = await Person.open("member_b", "member_b");
  try {
    await feature("must-approve-users", true);
    await askToJoin(joiner, yes);
    await askToJoin(other, no);
    await turnedAway(joiner, yes, say("errors.accountPendingApproval"));
    await refused(member, "a member reading who waits", "GET", "/api/admin/member-approvals", {}, 403);
    const admin = await openAdminDesk("/admin/approvals");
    await admin.run("solo-admin-members", async () => {
      const row = (list: string, name: string) => admin.page.locator(`.member-approvals-${list} .member-approvals-row`, { hasText: name });
      const decide = async (list: string, name: string, decision: "approve" | "reject"): Promise<void> => {
        await saves(admin, `${decision} a new member`, "POST", new RegExp(`^/api/admin/member-approvals/\\d+/${decision}$`), () =>
          row(list, name).getByRole("button", { name: say(`memberApprovals.${decision}`) }).click());
        await admin.page.locator(".member-approvals-status", {
          hasText: say(decision === "approve" ? "memberApprovals.approved" : "memberApprovals.rejected", { username: name }),
        }).waitFor();
        await row(list, name).waitFor({ state: "detached" });
      };
      await decide("pending", yes, "approve");
      await decide("pending", no, "reject");
      await signIn(joiner, yes);
      await turnedAway(other, no, say("errors.accountNotApproved"));
      await deskGo(admin, "/admin/approvals");
      await decide("rejected", no, "approve");
      await signIn(other, no);
    });
  } finally {
    for (const person of [joiner, other, member]) await person.close();
    await feature("must-approve-users", false);
  }
});

test("a new member's first post waits for an admin, who lets it up or turns it away", async () => {
  const { person: author } = await freshMember("first");
  const reader = await Person.open("member_b", "member_b");
  try {
    await feature("approve-post-count", true);
    await ownerSets("/api/admin/settings", { key: "approve_post_count", value: 1 });
    const send = async (words: string): Promise<number> => {
      await author.goto("/");
      await author.page.fill("#post-create-new-body", words);
      const sent = await saves(author, "sending a first post", "POST", /^\/api\/posts$/, () => author.page.click(`${COMPOSER} button:has-text("post message")`));
      assert.equal(sent.status, 202, `a first post waits: ${sent.text}`);
      return Number((sent.json() as { id: number }).id);
    };
    const [yes, no] = [unique("first post"), unique("bad first post")];
    const noId = await send(no);
    const yesId = await send(yes);
    await refused(reader, "a waiting post", "GET", `/api/posts/${yesId}`, {}, 404);
    await refused(reader, "a member approving a post", "POST", `/api/admin/post-approvals/${yesId}/approve`, {}, 403);
    const admin = await openAdminDesk("/admin/held-posts");
    await admin.run("solo-admin-posts", async () => {
      for (const [words, id, decision] of [[no, noId, "reject"], [yes, yesId, "approve"]] as const) {
        const row = admin.page.locator(".post-approvals-pending .post-approvals-row", { hasText: words });
        await saves(admin, `${decision} a first post`, "POST", new RegExp(`^/api/admin/post-approvals/${id}/${decision}$`), () =>
          row.getByRole("button", { name: say(`postApprovals.${decision}`) }).click());
        await row.waitFor({ state: "detached" });
      }
      await reader.goto(`/posts/${yesId}`);
      await card(reader, yesId).getByText(yes).first().waitFor();
      await refused(reader, "a post that was turned away", "GET", `/api/posts/${noId}`, {}, 404);
      await seeNotification(author, "an admin approved your post");
    });
  } finally {
    await author.close();
    await reader.close();
    await cleanUp((owner) => callAs(owner, "PUT", "/api/admin/settings", { key: "approve_post_count", reset: true }));
    await feature("approve-post-count", false);
  }
});

test("when reports must be claimed first, the desk says so and a claimed one can be handled", async () => {
  const { person: author } = await freshMember("claim");
  const reader = await Person.open("member_b", "member_b");
  try {
    const reason = unique("claim first");
    await reportPost(reader, await postAs(author, unique("claim body")), reason);
    await ownerSets("/api/admin/settings", { key: "reviewable_claiming", value: "required" });
    const admin = await openAdminDesk("/admin/reports");
    await admin.run("solo-admin-claiming", async () => {
      const report = admin.page.locator("article.report-card", { hasText: reason });
      const resolve = /^\/api\/admin\/reports\/\d+\/resolve$/;
      const dismiss = () => report.locator('form[data-action="dismiss"] button').click();
      await report.locator(".report-claim-hint").waitFor();
      admin.allow({ method: "POST", path: resolve, status: 409 });
      const no = await admin.write("POST", resolve, dismiss);
      assert.equal(no.status, 409, `handling an unclaimed report: ${no.text}`);
      await deskGo(admin, "/admin/reports");
      await admin.expectClean("being told to claim first");
      await saves(admin, "claiming", "POST", /^\/api\/admin\/reports\/\d+\/claim$/, () => report.locator('[data-action="report-claim"]').click());
      await report.locator('[data-action="report-release"]').waitFor();
      await saves(admin, "dismissing a claimed report", "POST", resolve, dismiss);
      await deskGo(admin, "/admin/reports");
      assert.equal(await report.count(), 0, "the report is handled");
    });
  } finally {
    await author.close();
    await reader.close();
    await cleanUp((owner) => callAs(owner, "PUT", "/api/admin/settings", { key: "reviewable_claiming", reset: true }));
  }
});
