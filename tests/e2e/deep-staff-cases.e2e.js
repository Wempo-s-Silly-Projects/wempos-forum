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

// Moderation cases up close: what may go into one, what it suggests and when
// it stops counting, who may see and undo it, how long its ban lasts after a
// change, and the ones that wait for a second look. The way round for the
// member is in admin-cases.e2e.js.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openDesk, say } from "./admin-kit.js";
import { DAY, HOUR, asks, inOrder, isTold, look, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { closeBrowser } from "./browser.js";
import { postAs } from "./kit.js";
import { OWNER } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const CASES = "/api/admin/cases";
const light = { reason: "spam", severity: "light" };
const open = async (staff, body) => (await asks(staff, "POST", CASES, { infractions: [light], ...body }, 201));
const historyOf = (staff, username) => asks(staff, "GET", `/api/admin/moderation/member?username=${username}`);
const secondsOf = (date) => Date.parse(date) / 1000;

test("a case: up to ten reasons, a suggestion for the points, and a note to go against it", async () => {
  const [member, other, admin] = [await newMember("caserule"), await newMember("caseother"), await openAdmin()];
  await withPeople("case-rules", [admin, member.person, other.person], async () => {
    const { username } = member;
    const note = unique("only for staff");
    const warn = { username, outcome: "warning" };
    await isTold(admin, 400, "between 1 and 10", "POST", CASES, { ...warn, staffNote: note, infractions: Array(11).fill(light) });
    await isTold(admin, 400, "between 1 and 10", "POST", CASES, { ...warn, staffNote: note, infractions: [] });
    await isTold(admin, 400, "reason is Other", "POST", CASES, { ...warn, staffNote: note, infractions: [{ reason: "other", severity: "light" }] });
    // Ten points suggest a month, so a warning needs a word about why.
    await isTold(admin, 400, "other than the suggestion", "POST", CASES, { ...warn, infractions: Array(10).fill(light) });
    const { case: made, suggestion } = await open(admin, { ...warn, staffNote: note, infractions: Array(10).fill(light) });
    assert.deepEqual(suggestion, { outcome: "ban", hours: 720 }, "ten points");
    assert.deepEqual([made.points, made.staffNote, made.status], [10, note, "active"]);

    // The member sees the warning in their way until they say so, and never the staff's note.
    const own = await asks(member.person, "GET", "/api/me/cases");
    assert.equal(own.blockingWarning, made.id);
    assert.ok(!JSON.stringify(own).includes(note), "the member can read the staff's note");
    const mine = `/api/me/cases/${made.id}`;
    for (const what of ["acknowledge", "seen", "appeal"]) {
      await isTold(other.person, 404, "couldn't find that case", "POST", `${mine}/${what}`, { body: "not mine" });
    }
    await asks(member.person, "POST", `${mine}/acknowledge`);
    assert.equal((await asks(member.person, "GET", "/api/me/cases")).blockingWarning, null, "still in the way once it was read");
    await isTold(member.person, 403, "", "GET", `${CASES}/${made.id}`);

    // Points count for ninety days.
    const points = async () => (await historyOf(admin, username)).activePoints;
    const madeAgo = (days) => changeRows(["UPDATE mod_cases SET created_at = ? WHERE public_id = ?", now() - days * DAY, made.id]);
    assert.equal(await points(), 10);
    await madeAgo(91);
    assert.equal(await points(), 0, "a case from 91 days ago still counts");
    await madeAgo(89);
    assert.equal(await points(), 10, "a case from 89 days ago doesn't count any more");

    // One note at a time keeps the other.
    const { case: noted } = await asks(admin, "PATCH", `${CASES}/${made.id}/notes`, { moderatorNote: "for the member" });
    assert.deepEqual([noted.moderatorNote, noted.staffNote], ["for the member", note]);
    const later = unique("changed my mind");
    const { case: again } = await asks(admin, "PATCH", `${CASES}/${made.id}/notes`, { staffNote: later });
    assert.deepEqual([again.moderatorNote, again.staffNote], ["for the member", later], "a changed staff note");

    // Whoever made a case doesn't undo it, on the page or past it. The owner can.
    await isTold(admin, 403, "ask another admin", "POST", `${CASES}/${made.id}/overturn`, { reason: "oops" });
    await openDesk(admin, "admin_c", "/admin/cases");
    const page = admin.page;
    const find = page.locator('form[data-form="case-find"]');
    await find.locator("[name=caseId]").fill(made.id.toLowerCase());
    await find.locator("[type=submit]").click();
    await page.locator(".desk-cases-found .case-card").waitFor();
    assert.equal(await page.locator('.desk-cases-found form[data-form="case-amend"]').count(), 1);
    assert.equal(await page.locator('.desk-cases-found form[data-form="case-overturn"]').count(), 0, "undoing one's own case is offered");

    // The form holds ten reasons, and says when the content isn't one.
    const form = page.locator('form[data-form="case-open"]');
    const more = form.getByRole("button", { name: say("desk.cases.addReason") });
    for (let press = 0; press < 11; press += 1) await more.click();
    assert.equal(await form.locator(".case-infraction").count(), 10);
    await form.locator("[name=username]").fill(username);
    await form.locator("[name=infContent]").first().fill("post 42");
    await form.locator("[type=submit]").click();
    await page.locator(".desk-cases-open").getByText(say("desk.cases.contentInvalid", { example: "post:42" })).waitFor();
    assert.equal((await historyOf(admin, username)).cases.length, 1, "a form with a mistake opened a case");
  });
});

test("a case's ban counts from the day it was made, and a warning instead lifts it", async () => {
  const [member, admin, owner] = [await newMember("caseban"), await openAdmin(), await openOwner()];
  await withPeople("case-ban", [owner, admin, member.person], async () => {
    const { username } = member;
    const ban = { username, outcome: "ban", staffNote: "long one", infractions: [{ reason: "spam", severity: "moderate" }] };
    await isTold(admin, 400, "between 1 and 8784", "POST", CASES, { ...ban, hours: 8785 });
    await isTold(admin, 400, "between 1 and 8784", "POST", CASES, { ...ban, hours: 0 });
    const { case: made } = await open(admin, { ...ban, hours: 8784 });
    assert.equal(secondsOf(made.expiresAt) - secondsOf(made.createdAt), 8784 * HOUR);
    await isTold(admin, 409, "already banned", "POST", CASES, { ...ban, hours: 24 });

    const madeAt = secondsOf(made.createdAt) - 10 * HOUR;
    await changeRows(["UPDATE mod_cases SET created_at = ? WHERE public_id = ?", madeAt, made.id]);
    const change = (body) => asks(admin, "POST", `${CASES}/${made.id}/amend`, { reason: "second thoughts", ...body });
    assert.equal(secondsOf((await change({ hours: 48 })).case.expiresAt), madeAt + 48 * HOUR, "two days from when it was made");
    await isTold(admin, 400, "already be over", "POST", `${CASES}/${made.id}/amend`, { reason: "too short", hours: 9 });
    const standing = async () => (await asks(admin, "GET", `/api/admin/users/search?q=${username}`)).members[0];
    assert.equal((await standing()).banExpiresAt, madeAt + 48 * HOUR);
    const { case: softer } = await change({ outcome: "warning" });
    assert.deepEqual([softer.outcome, softer.expiresAt], ["warning", null]);
    assert.equal((await standing()).banned, false, "a warning keeps them banned");

    // A case's own ban isn't in the old history as well; one given by hand is.
    const byHand = unique("by hand");
    await asks(admin, "POST", `/api/admin/users/${member.id}/bans`, { reason: byHand }, 201);
    assert.deepEqual((await historyOf(admin, username)).archive.bans.map(({ reason }) => reason), [byHand]);

    // Overturned: no points any more, and nothing left to appeal or undo.
    await asks(owner, "DELETE", `/api/admin/users/${member.id}/bans`, { reason: "enough" });
    await asks(owner, "POST", `${CASES}/${made.id}/overturn`, { reason: "never mind" });
    assert.equal((await historyOf(admin, username)).activePoints, 0, "an overturned case still counts");
    await isTold(owner, 409, "already overturned", "POST", `${CASES}/${made.id}/overturn`, { reason: "again" });
    const events = (await asks(admin, "GET", "/api/admin/case-events")).events.filter(({ caseId }) => caseId === made.id);
    assert.deepEqual(events.map(({ action }) => action), ["overturn", "amend", "amend", "open"], "the log, newest first");
    assert.deepEqual([events[0].actor, events[0].reason, events[0].target], [OWNER, "never mind", username]);

    const { person: back } = member;
    await asks(back, "POST", "/api/auth/login", { username, password: "correct horse battery staple 42" });
    await isTold(back, 409, "only an active case", "POST", `/api/me/cases/${made.id}/appeal`, { body: "please" });
  });
});

test("a removal needs something to remove, and a case that waits gets its suggested length", async () => {
  const [member, admin] = [await newMember("casewait"), await openAdmin()];
  await withPeople("case-wait", [admin, member.person], async () => {
    const { username } = member;
    const postId = await postAs(member.person, unique("to take down"));
    const removal = { username, outcome: "removal", infractions: [{ ...light, contentKind: "post", contentId: postId }] };
    await isTold(admin, 400, "at least one piece of content", "POST", CASES, { ...removal, infractions: [light] });
    const { case: removed } = await open(admin, removal);
    assert.deepEqual(removed.effects.map(({ kind, targetId }) => [kind, targetId]), [["hide_post", postId]]);
    await isTold(admin, 409, "already removed", "POST", CASES, { ...removal, infractions: [{ ...light, contentKind: "profile", contentId: member.id, field: "bio" }] });
    await isTold(member.person, 409, "nothing to acknowledge", "POST", `/api/me/cases/${removed.id}/acknowledge`);
    assert.deepEqual((await asks(member.person, "GET", "/api/me/cases")).notices, [removed.id]);
    await asks(member.person, "POST", `/api/me/cases/${removed.id}/seen`);
    assert.deepEqual((await asks(member.person, "GET", "/api/me/cases")).notices, []);

    // Two that wait, as AutoMod leaves them: a ban for a day, with three days suggested.
    const { case: waiting } = await open(admin, { username, outcome: "ban", hours: 24, staffNote: "wait" });
    await changeRows(["UPDATE mod_cases SET status = 'pending_review', suggested_hours = 72 WHERE public_id = ?", waiting.id],
      ["UPDATE mod_cases SET status = 'pending_review', created_at = created_at - 100 WHERE public_id = ?", removed.id]);
    const pending = async () => (await asks(admin, "GET", `${CASES}?status=pending_review`)).cases.map(({ id }) => id);
    inOrder(await pending(), [waiting.id, removed.id], "waiting cases, newest first");
    await isTold(admin, 409, "confirm this case before", "POST", `${CASES}/${waiting.id}/amend`, { reason: "now", hours: 5 });
    await isTold(admin, 400, "valid case status", "GET", `${CASES}?status=lost`);

    await openDesk(admin, "admin_c", "/admin/cases");
    const row = admin.page.locator(".desk-cases-pending .case-row", { hasText: waiting.id });
    await row.getByText(say("desk.cases.suggested", { hours: 72 })).waitFor();
    await row.getByRole("button", { name: say("desk.cases.findButton") }).click();
    const confirm = row.locator('form[data-form="case-confirm"]');
    await confirm.locator("[name=reason]").fill("looks right");
    await confirm.locator("[type=submit]").click();
    await row.getByText(say("desk.cases.saved")).waitFor();
    assert.equal(await confirm.count(), 0, "a confirmed case can be confirmed again");
    const { case: confirmed } = await asks(admin, "GET", `${CASES}/${waiting.id}`);
    assert.equal(confirmed.status, "active");
    assert.equal(secondsOf(confirmed.expiresAt), secondsOf(confirmed.createdAt) + 72 * HOUR, "three days, as suggested");
    assert.ok(!(await pending()).includes(waiting.id), "still waiting after it was confirmed");
    const [{ ends }] = await look("SELECT expires_at AS ends FROM bans WHERE user_id = ? AND revoked_at IS NULL", member.id);
    assert.equal(Number(ends), secondsOf(confirmed.expiresAt), "the ban ends with its case");
    await changeRows(["UPDATE mod_cases SET status = 'active' WHERE public_id = ?", removed.id]);
  });
});
