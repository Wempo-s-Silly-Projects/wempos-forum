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

// Moderation cases, as an admin works them on the desk and as the member they
// are about lives through them: warnings, removals, bans by case, the notes,
// amending, overturning, finding a case again, and case appeals both ways.
// (Confirming needs a case AutoMod opened, which the check can't have.)
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { deskGo, openAdminDesk, openDesk, say, seeNotification, seeStatus, signInBanned } from "./admin-kit.js";
import { card, freshMember, openMissingPost, postAs, refused, saves, unique } from "./kit.js";
import { OWNER, signIn } from "./people.js";

after(closeBrowser);

const CASES = /^\/api\/admin\/cases$/;
const deskStep = (action) => new RegExp(`^/api/admin/cases/[A-Z0-9-]+/${action}$`);
const memberStep = (action) => new RegExp(`^/api/me/cases/[A-Z0-9-]+/${action}$`);
const caseCard = (admin, id) => admin.page.locator(`.case-card[data-case-id="${id}"]`);
const notice = (member, id) => member.page.locator(`#mod-notices .mod-notice[data-case-id="${id}"]`);

async function fillCase(admin, wanted) {
  await deskGo(admin, "/admin/cases");
  const form = admin.page.locator('form[data-form="case-open"]');
  await form.locator("[name=username]").fill(wanted.username);
  await form.locator("[name=outcome]").selectOption(wanted.outcome);
  await form.locator("[name=infReason]").first().selectOption("spam");
  await form.locator("[name=infSeverity]").first().selectOption("light");
  if (wanted.postId) await form.locator("[name=infContent]").first().fill(`post:${wanted.postId}`);
  if (wanted.memberNote) await form.locator("[name=moderatorNote]").fill(wanted.memberNote);
  if (wanted.staffNote) await form.locator("[name=staffNote]").fill(wanted.staffNote);
  if (wanted.remove) await form.locator("[name=removeContent]").check();
  return form;
}

async function openCase(admin, wanted) {
  const form = await fillCase(admin, wanted);
  const made = await saves(admin, `opening a ${wanted.outcome} case`, "POST", CASES, () => form.locator('button[type="submit"]').click());
  const id = String((made.json()).case.id);
  await admin.page.locator(".desk-cases-open .desk-cases-status", { hasText: say("desk.cases.opened", { id }) }).waitFor();
  await caseCard(admin, id).waitFor();
  return id;
}

async function findCase(admin, id) {
  await deskGo(admin, "/admin/cases");
  await admin.page.locator('form[data-form="case-find"] [name=caseId]').fill(id);
  await admin.page.click('form[data-form="case-find"] button[type="submit"]');
  await caseCard(admin, id).waitFor();
  await admin.expectClean("finding a case by its id");
  return caseCard(admin, id);
}

test("a warning stops the member until they've read it, and overturning a case ban lets them back", async () => {
  const { person: member, username } = await freshMember("warn");
  const admin = await openAdminDesk();
  try {
    const postId = await postAs(member, unique("warned body"));
    await admin.run("admin-case-warning", async () => {
      const note = unique("please slow down");
      const id = await openCase(admin, { username, outcome: "warning", postId, memberNote: note });

      await member.goto(`/posts/${postId}`);
      await notice(member, id).getByText(say("modnotice.note", { note })).waitFor();
      await notice(member, id).getByText(say("modnotice.warningTitle")).waitFor();
      await refused(member, "posting before reading a warning", "POST", "/api/posts", { body: "hi" }, 403);
      await member.goto(`/posts/${postId}`);
      await saves(member, "reading a warning", "POST", memberStep("acknowledge"), () =>
        notice(member, id).getByRole("button", { name: say("modnotice.understand") }).click());
      await notice(member, id).waitFor({ state: "detached" });
      await postAs(member, unique("posting again"));

      // Notes: one the member reads, one only staff do.
      const [seen, hidden] = [unique("seen note"), unique("staff only")];
      let item = await findCase(admin, id);
      const notes = item.locator('form[data-form="case-notes"]');
      await notes.locator("[name=moderatorNote]").fill(seen);
      await notes.locator("[name=staffNote]").fill(hidden);
      await saves(admin, "saving case notes", "PATCH", deskStep("notes"), () => notes.locator('button[type="submit"]').click());
      item = await findCase(admin, id);
      await item.getByText(say("desk.cases.staffNoteLine", { note: hidden })).waitFor();
      await member.goto("/?settings=moderation");
      const history = member.page.locator(".mod-history");
      await history.getByText(say("modnotice.note", { note: seen })).waitFor();
      assert.equal(await member.page.getByText(hidden).count(), 0, "the staff-only note stays with staff");
      await member.expectClean("reading the moderation history");

      // Amended to a ban, the case locks the member out ...
      const amend = item.locator('form[data-form="case-amend"]');
      const why = unique("kept going");
      await amend.locator("[name=outcome]").selectOption("ban");
      await amend.locator("[name=hours]").fill("24");
      await amend.locator("[name=reason]").fill(why);
      await saves(admin, "amending a case to a ban", "POST", deskStep("amend"), () => amend.locator('button[type="submit"]').click());
      item = await findCase(admin, id);
      await item.locator("h3", { hasText: say("modnotice.outcome.ban") }).waitFor();
      await item.locator(".case-events", { hasText: why }).waitFor();
      await signInBanned(member, username);

      // ... and overturned, it lets them back in. That takes somebody else
      // than the admin who made it.
      assert.equal(await item.locator('form[data-form="case-overturn"]').count(), 0, "no overturn form on their own case");
      await refused(admin, "overturning their own case", "POST", `/api/admin/cases/${id}/overturn`, { reason: "our mistake" }, 403);
      const owner = await Person.open("owner-overturns", "owner");
      await owner.run("owner-overturns", async () => {
        await openDesk(owner, OWNER);
        const overturn = (await findCase(owner, id)).locator('form[data-form="case-overturn"]');
        await overturn.locator("[name=reason]").fill("our mistake");
        await saves(owner, "overturning a case", "POST", deskStep("overturn"), () => overturn.locator('button[type="submit"]').click());
        await owner.expectClean("overturning a case");
      });
      item = await findCase(admin, id);
      await item.locator("h3", { hasText: say("modnotice.status.overturned") }).waitFor();
      assert.equal(await item.locator('form[data-form="case-overturn"]').count(), 0, "an overturned case is closed");
      await signIn(member, username);
      await seeNotification(member, "case was overturned");

      // The mod log and the member lookup both know about it.
      await admin.page.locator(".desk-cases-log li", { hasText: id }).first().waitFor();
      await admin.page.locator('form[data-form="case-member"] [name=username]').fill(username);
      await admin.page.click('form[data-form="case-member"] button[type="submit"]');
      const lookup = admin.page.locator(".member-moderation");
      await lookup.getByText(say("desk.cases.points", { username, points: 0 })).waitFor();
      await lookup.locator(`.case-card[data-case-id="${id}"]`).waitFor();
      await admin.expectClean("looking a member up");
    });
  } finally {
    await admin.close();
    await member.close();
  }
});

for (const decision of ["deny", "approve"]) {
  test(`a removed post: the member appeals from the notice and the admin ${decision === "deny" ? "denies" : "approves"} it`, async () => {
    const { person: member, username } = await freshMember("gone");
    const reader = await Person.open("member_b", "member_b");
    const admin = await openAdminDesk();
    const body = unique("removed body");
    const readerSees = async (postId, visible) => {
      if (visible) {
        await reader.goto(`/posts/${postId}`);
        await card(reader, postId).getByText(body).first().waitFor();
      } else {
        await openMissingPost(reader, postId);
        assert.equal(await reader.page.getByText(body).count(), 0, "a removed post is out of sight");
      }
      await reader.expectClean("looking for the post in the case");
    };
    try {
      const postId = await postAs(member, body);
      await admin.run(`admin-case-${decision}`, async () => {
        const id = await openCase(admin, { username, outcome: "removal", postId, remove: true, staffNote: "just the post" });
        await readerSees(postId, false);

        await member.goto("/");
        await notice(member, id).getByText(say("modnotice.removalTitle")).waitFor();
        await notice(member, id).locator(".mod-case-snapshot", { hasText: body }).waitFor();
        const words = unique("it was a joke");
        await notice(member, id).locator('form[data-form="case-appeal"] textarea').fill(words);
        await saves(member, "appealing a case", "POST", memberStep("appeal"), () =>
          notice(member, id).locator('form[data-form="case-appeal"] button[type="submit"]').click());
        await notice(member, id).getByText(say("modnotice.appealPending")).waitFor();
        await saves(member, "closing a removal notice", "POST", memberStep("seen"), () =>
          notice(member, id).getByRole("button", { name: say("modnotice.gotIt") }).click());
        await notice(member, id).waitFor({ state: "detached" });
        await member.goto("/");
        assert.equal(await notice(member, id).count(), 0, "a closed notice stays closed");

        await deskGo(admin, "/admin/appeals");
        const appeal = admin.page.locator(".appeal-card", { hasText: words });
        await appeal.getByText(say("desk.appeals.kindCase", { id, outcome: say("modnotice.outcome.removal") })).waitFor();
        await saves(admin, `case appeal: ${decision}`, "POST", new RegExp(`^/api/admin/appeals/\\d+/${decision}$`), () =>
          appeal.locator(`form[data-decision="${decision}"] button`).click());
        await seeStatus(admin, decision === "deny" ? "appeals.denied" : "appeals.approved");
        await readerSees(postId, decision === "approve");
        await seeNotification(member, decision === "deny" ? "reviewed and denied" : "overturned");
        const item = await findCase(admin, id);
        await item.locator("h3", { hasText: say(decision === "deny" ? "modnotice.status.active" : "modnotice.status.overturned") }).waitFor();
      });
    } finally {
      for (const person of [admin, reader, member]) await person.close();
    }
  });
}

test("a case off the suggested path needs a staff note, takes several reasons, and is never for a member to open", async () => {
  const { person: target, username } = await freshMember("offpath");
  const member = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk();
  try {
    await admin.run("admin-case-rules", async () => {
      const form = await fillCase(admin, { username, outcome: "permanent_ban" });
      assert.equal(await form.locator("[name=ipBan]").count(), 0, "the IP ban is the owner's alone");
      await form.getByRole("button", { name: say("desk.cases.addReason") }).click();
      const second = form.locator(".case-infraction").nth(1);
      await second.locator("[name=infReason]").selectOption("other");
      await second.locator("[name=infDetails]").fill("made a mess");
      admin.allow({ method: "POST", path: CASES, status: 400 });
      const no = await admin.write("POST", CASES, () => form.locator('button[type="submit"]').click());
      assert.equal(no.status, 400, `skipping the suggestion without a note: ${no.text}`);
      await admin.page.locator(".desk-cases-open .desk-cases-status", { hasText: "add an admin note" }).waitFor();
      await admin.expectClean("being asked for a staff note");
      await form.locator("[name=staffNote]").fill("repeat offender");
      const made = await saves(admin, "opening a permanent ban case", "POST", CASES, () => form.locator('button[type="submit"]').click());
      const id = String((made.json()).case.id);
      const item = await findCase(admin, id);
      await item.getByText(say("modnotice.reasons", { list: `${say("modnotice.reason.spam")}, ${say("modnotice.reason.other")}` })).waitFor();
      await item.locator("h3", { hasText: say("modnotice.outcome.permanentBan") }).waitFor();

      await member.goto("/about");
      for (const [method, path, body] of [
        ["GET", "/api/admin/cases", {}],
        ["POST", "/api/admin/cases", { username, outcome: "warning", infractions: [{ reason: "spam", severity: "light" }] }],
        ["GET", `/api/admin/cases/${id}`, {}],
        ["POST", `/api/admin/cases/${id}/overturn`, { reason: "no" }],
        ["POST", `/api/admin/cases/${id}/amend`, { outcome: "warning", reason: "no" }],
        ["PATCH", `/api/admin/cases/${id}/notes`, { staffNote: "no" }],
        ["GET", `/api/admin/moderation/member?username=${username}`, {}],
      ]) await refused(member, `a member: ${method} ${path}`, method, path, body, 403);

      await deskGo(admin, "/admin/cases");
      const against = await fillCase(admin, { username: "wempo_owner", outcome: "warning" });
      admin.allow({ method: "POST", path: CASES, status: 403 });
      const owner = await admin.write("POST", CASES, () => against.locator('button[type="submit"]').click());
      assert.equal(owner.status, 403, `a case against the owner: ${owner.text}`);
      await admin.expectClean("trying a case against the owner");
    });
  } finally {
    for (const person of [admin, member, target]) await person.close();
  }
});
