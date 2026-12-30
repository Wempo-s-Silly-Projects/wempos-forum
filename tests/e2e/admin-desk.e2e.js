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

// Admins (stored "moderator", shown "admin"; world user admin_c) at the desk:
// getting in, the report queue (claim, release, peek, notes, dismiss, hide,
// restore, hide recent), other people's holds, tags, and who is kept out.
// Setup goes through the API; every step a check is about uses the buttons.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { ADMIN_URL, closeBrowser, Person } from "./browser.js";
import { deskGo, memberId, openAdminDesk, openDesk, reportPost, say, seeStatus } from "./admin-kit.js";
import {
  card, cardControl, freshMember, openMissingPost, postAs, refused, saves, unique,
} from "./kit.js";
import { OWNER, callAs } from "./people.js";

after(closeBrowser);

const RESOLVE = /^\/api\/admin\/reports\/\d+\/resolve$/;
const UNHIDE = /^\/api\/admin\/posts\/unhide$/;

const reportCard = (admin, reason) =>
  admin.page.locator("article.report-card", { hasText: reason });
const hiddenItem = (admin, body) =>
  admin.page.locator(".hidden-post-item", { hasText: body });
const answerReport = (admin, step, reason, action) =>
  saves(admin, step, "POST", RESOLVE, () => reportCard(admin, reason).locator(`form[data-action="${action}"] button`).click());

// What anybody else gets at a post's address: the post, or nothing.
async function seesPost(person, postId, body, visible) {
  if (visible) {
    await person.goto(`/posts/${postId}`);
    await card(person, postId).getByText(body).first().waitFor();
  } else {
    await openMissingPost(person, postId);
    assert.equal(await person.page.getByText(body).count(), 0, "a hidden post's words are gone for a member");
  }
}

test("an admin reaches the desk from the forum and the handoff signs them in", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  await admin.run("admin-handoff", async () => {
    const page = admin.page;
    await admin.goto("/");
    const link = page.locator(`a[href="${ADMIN_URL}/admin"]`).first();
    await link.waitFor({ state: "attached" });
    if (!(await link.isVisible())) {
      const panelId = await link.evaluate((node) => node.closest("[id]")?.id ?? "");
      await page.locator(`[aria-controls="${panelId}"]`).first().click();
    }
    await link.click();
    await page.waitForURL(`${ADMIN_URL}/admin`);
    await page.locator('a[href^="/admin-handoff/start"]').click();
    await page.locator(".desk-signin", { hasText: say("admin.signedInAs", { username: "admin_c" }) }).waitFor();
    assert.equal(new URL(page.url()).origin, ADMIN_URL, "the desk is on the admin host");
    await admin.expectClean("opening the desk through the sign-in handoff");
    await page.locator(".desk-tiles").waitFor();
    for (const ownerOnly of ["/admin/settings", "/admin/experiments"]) {
      assert.equal(await page.locator(`.desk-nav a[href="${ownerOnly}"]`).count(), 0, `${ownerOnly} is not offered to an admin`);
    }
    // An owner-only page typed in by hand falls back to the overview.
    await deskGo(admin, "/admin/settings");
    await page.locator(".desk-tiles").waitFor();
    await admin.expectClean("opening an owner-only desk page");
  });
});

test("a report: claim, release, peek, notes, dismiss; then hide a post and restore it", async () => {
  const { person: author } = await freshMember("rpt");
  const reporter = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk();
  try {
    const [keepReason, hideReason, keepBody, hideBody] = ["keep", "hide", "keep body", "hide body"].map((name) => unique(name));
    const keepId = await postAs(author, keepBody);
    const hideId = await postAs(author, hideBody);
    await reportPost(reporter, keepId, keepReason);
    await reportPost(reporter, hideId, hideReason);
    // The dialog can also be closed without sending anything.
    await (await cardControl(reporter, hideId, '[data-action="report"]')).click();
    await reporter.page.click('#report-dialog [data-action="close-report"]');
    await reporter.page.locator("#report-dialog").waitFor({ state: "hidden" });
    await reporter.expectClean("closing the report dialog");
    // Off the post before it goes: an open thread refreshes itself and would meet the 404.
    await reporter.goto("/");

    await admin.run("admin-reports", async () => {
      const page = admin.page;
      await page.click('.desk-nav a[href="/admin/reports"]');
      const keep = reportCard(admin, keepReason);
      await keep.getByText(keepBody).waitFor();
      await admin.expectClean("opening the report queue");

      const claim = /^\/api\/admin\/reports\/\d+\/claim$/;
      await saves(admin, "claiming a report", "POST", claim, () => keep.locator('[data-action="report-claim"]').click());
      await seeStatus(admin, "desk.claim.claimed");
      await deskGo(admin, "/admin/reports");
      await keep.getByText(say("desk.claim.claimedBy", { username: "admin_c" })).waitFor();
      await saves(admin, "releasing a claim", "DELETE", claim, () => keep.locator('[data-action="report-release"]').click());
      await seeStatus(admin, "desk.claim.released");
      await keep.locator('[data-action="report-claim"]').waitFor();

      await keep.locator('[data-action="member-peek"]').click();
      await keep.locator(".member-peek").getByText(hideBody).waitFor();
      await admin.expectClean("peeking at the member");
      const note = unique("staff note");
      await keep.locator(".member-notes textarea[name=body]").fill(note);
      await saves(admin, "adding a staff note", "POST", /^\/api\/admin\/members\/\d+\/notes$/, () =>
        keep.locator('.member-notes button[type="submit"]').click());
      await seeStatus(admin, "desk.notes.added");
      await deskGo(admin, "/admin/reports");
      await keep.locator('[data-action="member-peek"]').click();
      const noteRow = keep.locator(".member-note", { hasText: note });
      await noteRow.waitFor();
      await saves(admin, "deleting a staff note", "DELETE", /^\/api\/admin\/members\/\d+\/notes\/\d+$/, () =>
        noteRow.locator('[data-action="member-note-delete"]').click());
      await noteRow.waitFor({ state: "detached" });
      await seeStatus(admin, "desk.notes.deleted");

      await answerReport(admin, "dismissing a report", keepReason, "dismiss");
      await seeStatus(admin, "admin.msg.reportUpdated");
      await deskGo(admin, "/admin/reports");
      await reportCard(admin, hideReason).waitFor();
      assert.equal(await keep.count(), 0, "a dismissed report has left the queue");
      await seesPost(reporter, keepId, keepBody, true);

      await answerReport(admin, "hiding a post from its report", hideReason, "hide_post");
      await deskGo(admin, "/admin/reports");
      assert.equal(await reportCard(admin, hideReason).count(), 0, "a handled report has left the queue");
      await seesPost(reporter, hideId, hideBody, false);
      await reporter.expectClean("looking for a hidden post");

      await deskGo(admin, "/admin/hidden");
      await saves(admin, "restoring a hidden post", "POST", UNHIDE, () =>
        hiddenItem(admin, hideBody).locator('[data-action="post-restore"]').click());
      await seeStatus(admin, "admin.msg.restored.one", { count: 1 });
      await deskGo(admin, "/admin/hidden");
      assert.equal(await hiddenItem(admin, hideBody).count(), 0, "a restored post has left the hidden page");
      await seesPost(reporter, hideId, hideBody, true);
      await reporter.expectClean("reading the restored post");
    });
  } finally {
    await admin.close();
    await reporter.close();
    await author.close();
  }
});

test("after handling one report the admin is still looking at the report queue", async () => {
  const { person: author } = await freshMember("stay");
  const reporter = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk();
  try {
    const reason = unique("stay here");
    await reportPost(reporter, await postAs(author, unique("stay body")), reason);
    await admin.run("admin-stay", async () => {
      await deskGo(admin, "/admin/reports");
      const heading = await admin.page.locator(".desk-content h1").innerText();
      await answerReport(admin, "dismissing a report", reason, "dismiss");
      await seeStatus(admin, "admin.msg.reportUpdated");
      assert.equal(new URL(admin.page.url()).pathname, "/admin/reports", "the address still says reports");
      assert.equal(await admin.page.locator(".desk-content h1").innerText(), heading, "the page under that address is still the reports page");
    });
  } finally {
    await admin.close();
    await reporter.close();
    await author.close();
  }
});

test("hide recent: a member's spam run goes in one step, and comes back post by post", async () => {
  const { person: author, username } = await freshMember("spam");
  const reporter = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk();
  try {
    const bodies = [unique("spam one"), unique("spam two")];
    const ids = [await postAs(author, bodies[0]), await postAs(author, bodies[1])];
    const reason = unique("spam run");
    await reportPost(reporter, ids[1], reason);
    // Off the post before it goes: an open thread refreshes itself and would meet the 404.
    await reporter.goto("/");
    await admin.run("admin-hide-recent", async () => {
      await deskGo(admin, "/admin/reports");
      const form = reportCard(admin, reason).locator('form[data-form="admin-hide-recent"]');
      await form.getByText(say("desk.hideRecent.label", { username })).waitFor();
      await form.locator("input[name=count]").fill("2");
      await saves(admin, "hiding a member's recent posts", "POST", /^\/api\/admin\/users\/\d+\/hide-recent$/, () =>
        form.locator('button[type="submit"]').click());
      await seeStatus(admin, "admin.msg.hidRecent.other", { count: 2 });
      // Hiding a reported post settles its report too.
      await deskGo(admin, "/admin/reports");
      assert.equal(await reportCard(admin, reason).count(), 0, "the spam report is settled");
      await seesPost(reporter, ids[0], bodies[0], false);
      await deskGo(admin, "/admin/hidden");
      for (const body of bodies) {
        await saves(admin, `restoring "${body}"`, "POST", UNHIDE, () => hiddenItem(admin, body).locator('[data-action="post-restore"]').click());
        await hiddenItem(admin, body).waitFor({ state: "detached" });
      }
      await seesPost(reporter, ids[0], bodies[0], true);
      await seesPost(reporter, ids[1], bodies[1], true);
      await reporter.expectClean("reading the restored posts");
    });
  } finally {
    await admin.close();
    await reporter.close();
    await author.close();
  }
});

// One admin or the owner hides a member's newest post; `other` tries to bring it back.
async function triesToRestore(hider, other, body, username) {
  const hid = await callAs(hider, "POST", `/api/admin/users/${await memberId(hider, username)}/hide-recent`, { count: 1 });
  assert.equal(hid.status, 200, `setup hide: ${JSON.stringify(hid)}`);
  await deskGo(other, "/admin/hidden");
  const item = hiddenItem(other, body);
  other.allow({ method: "POST", path: UNHIDE, status: 409 });
  const held = await other.write("POST", UNHIDE, () => item.locator('[data-action="post-restore"]').click());
  assert.equal(held.status, 409, `someone else's hold: ${held.text}`);
  return item;
}

test("a post an admin hid: the owner lets go of the admin's hold with a reason, and it's back", async () => {
  const { person: author, username } = await freshMember("held");
  const reader = await Person.open("member_b", "member_b");
  const admin = await Person.open("admin-hold", "admin_c");
  const owner = await Person.open("owner-restores", "owner");
  try {
    const body = unique("held body");
    const id = await postAs(author, body);
    await owner.run("owner-holds", async () => {
      await openDesk(owner, OWNER);
      const item = await triesToRestore(admin, owner, body, username);
      const release = item.locator('form[data-form="release-holds"]');
      await release.waitFor();
      assert.notEqual(await owner.errorLine(), "", "the owner is told why it wasn't restored");
      await release.locator("input[type=checkbox]").check();
      await release.locator("input[name=reason]").fill("it was fine after all");
      await saves(owner, "releasing the admin's hold", "POST", UNHIDE, () => release.locator('button[type="submit"]').click());
      await seeStatus(owner, "admin.msg.restored.one", { count: 1 });
      await item.waitFor({ state: "detached" });
      await seesPost(reader, id, body, true);
      await reader.expectClean("reading the released post");
    });
  } finally {
    for (const person of [admin, owner, reader, author]) await person.close();
  }
});

test("a post the owner hid: an admin is told only the owner can bring it back, and gets no form that can't work", async () => {
  const { person: author, username } = await freshMember("ownheld");
  const owner = await Person.open("owner-hold", "owner");
  const admin = await openAdminDesk();
  try {
    const body = unique("owner held body");
    await postAs(author, body);
    await admin.run("admin-owners-hold", async () => {
      const item = await triesToRestore(owner, admin, body, username);
      await admin.page.locator("#error-message", { hasText: "only the owner can" }).waitFor();
      assert.equal(await item.locator('form[data-form="release-holds"]').count(), 0, "no form for a hold that isn't theirs to let go");
    });
  } finally {
    for (const person of [admin, owner, author]) await person.close();
  }
});

test("an admin makes a tag, members can pick it, and deleting it takes it away", async () => {
  const member = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk("/admin/tags");
  const slug = `t-${unique("x").slice(2)}`;
  const label = `tag ${slug}`;
  const offered = async () => JSON.stringify((await callAs(member, "GET", "/api/tags")).data).includes(slug);
  try {
    await admin.run("admin-tags", async () => {
      const page = admin.page;
      const form = page.locator('form[data-form="tag-create"]');
      await form.locator("input[name=slug]").fill(slug);
      await form.locator("input[name=label]").fill(label);
      await saves(admin, "creating a tag", "POST", /^\/api\/admin\/tags$/, () => form.locator('button[type="submit"]').click());
      await seeStatus(admin, "tags.created");
      await deskGo(admin, "/admin/tags");
      const row = page.locator(".tag-manager-item", { hasText: label });
      await row.waitFor();
      await member.goto(`/tag/${slug}`);
      await member.page.getByRole("heading", { name: say("tags.pageTitle", { label }) }).first().waitFor();
      assert.ok(await offered(), "members are offered the new tag");
      await member.expectClean("opening the new tag's page");
      await saves(admin, "deleting a tag", "DELETE", /^\/api\/admin\/tags\/\d+$/, () => row.locator('[data-action="tag-delete"]').click());
      await seeStatus(admin, "tags.deleted");
      await deskGo(admin, "/admin/tags");
      assert.equal(await row.count(), 0, "a deleted tag has left the list");
      assert.equal(await offered(), false, "members aren't offered a deleted tag");
    });
  } finally {
    await admin.close();
    await member.close();
  }
});

test("owner-only actions: an admin gets no button for them and the server says no", async () => {
  const { person: target, username } = await freshMember("target");
  const admin = await Person.open("admin_c", "admin_c");
  await admin.run("admin-owner-only", async () => {
    await admin.goto(`/users/${username}`);
    await admin.page.getByRole("heading", { name: username }).first().waitFor();
    for (const form of ["admin-promote", "admin-demote", "admin-erase", "admin-age-hold"]) {
      assert.equal(await admin.page.locator(`form[data-form="${form}"]`).count(), 0, `${form} is not offered to an admin`);
    }
    const id = await memberId(admin, username);
    await refused(admin, "promoting", "POST", `/api/admin/users/${id}/promote`, {}, 403);
    await refused(admin, "demoting", "POST", `/api/admin/users/${id}/demote`, {}, 403);
    await refused(admin, "erasing", "POST", `/api/admin/users/${id}/erase`, { confirm: username }, 403);
    await refused(admin, "clearing an age check", "POST", `/api/admin/users/${id}/age-hold`, { ageGroup: "adult" }, 403);
    await refused(admin, "switching a feature", "PUT", "/api/admin/modules", { id: "banner", enabled: true }, 403);
    await refused(admin, "changing a setting", "PUT", "/api/admin/settings", { key: "approve_post_count", value: 1 }, 403);
    // The member is untouched and still signed in.
    await target.goto(`/users/${username}`);
    await target.page.getByRole("heading", { name: username }).first().waitFor();
    await target.expectClean("the member after the refusals");
  }).finally(() => target.close());
});

test("a plain member gets no desk, and every report, hide, tag and note call is refused", async () => {
  const { person: author, username } = await freshMember("plain");
  const member = await Person.open("member_b", "member_b");
  await member.run("admin-member-refused", async () => {
    const postId = await postAs(author, unique("leave me be"));
    const id = await memberId(member, username);
    await member.goto("/");
    assert.equal(await member.page.locator(`a[href="${ADMIN_URL}/admin"]`).count(), 0, "no desk link for a member");
    await member.goto(`/posts/${postId}`);
    assert.equal(await member.page.locator(`#thread-staff-${postId}`).count(), 0, "no admin menu for a member");
    const calls = [
      ["GET", "/api/admin/reports"],
      ["POST", "/api/admin/reports/1/claim"],
      ["DELETE", "/api/admin/reports/1/claim"],
      ["POST", "/api/admin/reports/1/resolve", { action: "dismiss" }],
      ["POST", `/api/admin/users/${id}/hide-recent`, { count: 1 }],
      ["GET", `/api/admin/users/${id}/recent-posts`],
      ["POST", "/api/admin/posts/unhide", { ids: [postId] }],
      ["POST", `/api/admin/members/${id}/notes`, { body: "hi" }],
      ["GET", `/api/admin/members/${id}/notes`],
      ["POST", "/api/admin/tags", { slug: "nope", label: "nope" }],
      ["DELETE", "/api/admin/tags/1"],
    ];
    for (const [method, path, body] of calls) await refused(member, `${method} ${path}`, method, path, body ?? {}, 403);
  }).finally(() => author.close());
});
