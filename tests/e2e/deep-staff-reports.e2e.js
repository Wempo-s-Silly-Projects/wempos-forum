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

// The reports page up close: its three views, claims that don't touch each
// other, the same post reported twice, a look at somebody's posts, and what
// AutoMod did. Deciding on a report is in admin-desk.e2e.js.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { deskGo, openDesk, say } from "./admin-kit.js";
import { asks, inOrder, isTold, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { closeBrowser } from "./browser.js";
import { answering, postAs, saves } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const QUEUE = "/api/admin/reports";
const claimOf = (id) => `${QUEUE}/${id}/claim`;

async function report(person, postId, reason, staff) {
  await asks(person, "POST", `/api/posts/${postId}/reports`, { reason }, 201);
  return (await asks(staff, "GET", QUEUE)).reports.find((found) => found.reason === reason).id;
}

test("reports: oldest first, one claim lets go of one, and the same post twice says so", async () => {
  const [author, one, two] = [await newMember("repauthor"), await newMember("repone"), await newMember("reptwo")];
  const [admin, owner] = [await openAdmin(), await openOwner()];
  await withPeople("reports", [admin, owner, author.person, one.person, two.person], async () => {
    const [body, other] = [unique("reported twice"), unique("reported once")];
    const twice = await postAs(author.person, body);
    const once = await postAs(author.person, other);
    await isTold(author.person, 400, "", "POST", `/api/posts/${twice}/reports`, { reason: "it's mine" });
    const first = await report(one.person, twice, unique("first"), admin);
    const second = await report(two.person, twice, unique("second"), admin);
    const third = await report(one.person, once, unique("third"), admin);
    await isTold(one.person, 409, "", "POST", `/api/posts/${twice}/reports`, { reason: "once more" });
    await changeRows(["UPDATE reports SET created_at = created_at - 50 WHERE id = ?", second],
      ["UPDATE reports SET created_at = created_at - 100 WHERE id = ?", first], ["UPDATE posts SET visibility = 'hidden' WHERE id = ?", once]);
    const queue = async () => (await asks(admin, "GET", QUEUE)).reports;
    const reports = await queue();
    inOrder(reports.map(({ id }) => id), [first, second, third], "reports, oldest first");
    const hidden = (id) => reports.find((found) => found.id === id).post.hidden;
    assert.deepEqual([hidden(first), hidden(third)], [false, true], "which of the posts are hidden");

    for (const id of [first, second, third]) await asks(admin, "POST", claimOf(id));
    await asks(admin, "POST", claimOf(first));
    await isTold(owner, 409, "another admin already claimed", "POST", claimOf(second));
    await asks(owner, "DELETE", claimOf(first));
    await isTold(owner, 409, "isn't claimed", "DELETE", claimOf(first));
    const claims = Object.fromEntries((await queue()).map(({ id, claim }) => [id, claim?.username ?? null]));
    assert.deepEqual([claims[first], claims[second], claims[third]], [null, "admin_c", "admin_c"], "who works on what");

    // On the page: the count for the post with two, none for the other.
    await openDesk(admin, "admin_c", "/admin/reports");
    const page = admin.page;
    const cardOf = (id) => page.locator(`.report-card[data-report-id="${id}"]`);
    assert.equal(await cardOf(first).locator(".report-repeat").innerText(), say("desk.reports.repeat", { count: 2 }));
    assert.equal(await cardOf(third).locator(".report-repeat").count(), 0, "one report counts as a repeat");
    await cardOf(first).locator('[data-action="report-claim"]').waitFor();
    assert.equal(await cardOf(second).locator(".report-claimed-by").innerText(), say("desk.claim.claimedBy", { username: "admin_c" }));

    // A look at their posts: which one is hidden, and how many aren't.
    await cardOf(second).locator('[data-action="member-peek"]').click();
    const peek = cardOf(second).locator(".member-peek");
    await peek.waitFor();
    assert.deepEqual(await peek.locator(".member-peek-item", { has: page.locator(".member-peek-hidden") }).locator(".member-peek-body").allInnerTexts(), [other]);
    assert.ok((await peek.innerText()).includes("1 public"), await peek.innerText());

    // Saying no to the question hides nothing.
    const hide = cardOf(second).locator('form[data-form="admin-hide-recent"]');
    let asked = 0;
    page.on("request", (request) => { if (request.url().endsWith("/hide-recent")) asked += 1; });
    await answering(admin, [false], () => hide.locator("[type=submit]").click());
    await admin.settle();
    assert.equal(asked, 0, "hidden after a no");
    await answering(admin, [true], () => saves(admin, "hiding their posts", "POST", /\/hide-recent$/, () => hide.locator("[type=submit]").click()));
    assert.equal(asked, 1);
    await cardOf(second).waitFor({ state: "detached" });
    assert.deepEqual((await queue()).map(({ id }) => id).filter((id) => [first, second].includes(id)), [], "reports about a hidden post still wait");
    await asks(admin, "POST", `${QUEUE}/${third}/resolve`, { action: "dismiss" });
    await isTold(admin, 404, "open report", "POST", `${QUEUE}/${third}/resolve`, { action: "dismiss" });
  });
});

test("the reports page says which view is open, and shows only that part", async () => {
  const admin = await openAdmin();
  await withPeople("report-views", [admin], async () => {
    await openDesk(admin, "admin_c", "/admin/reports");
    const { page } = admin;
    const [posts, profiles] = [say("admin.section.reports"), say("admin.section.profileReports")];
    for (const [path, current, parts] of [
      ["/admin/reports", say("desk.reports.all"), [posts, profiles]],
      ["/admin/reports?view=posts", posts, [posts]],
      ["/admin/reports?view=profiles", profiles, [profiles]],
      ["/admin/reports?view=nonsense", say("desk.reports.all"), [posts, profiles]],
    ]) {
      await deskGo(admin, path);
      await page.locator(".desk-switch").waitFor();
      assert.deepEqual(await page.locator('.desk-switch a[aria-current="page"]').allInnerTexts(), [current], path);
      assert.equal(await page.locator(".desk-switch a").count(), 3);
      assert.deepEqual(await page.locator(".desk-part > h2").allInnerTexts(), parts, path);
    }
  });
});

test("the AutoMod page brings back only what it hid and what is still hidden", async () => {
  const [author, admin] = [await newMember("automodlog"), await openAdmin()];
  await withPeople("automod-log", [admin, author.person], async () => {
    const [gone, back] = [await postAs(author.person, unique("still hidden")), await postAs(author.person, unique("back again"))];
    const names = { gone: unique("hid this"), back: unique("hid that"), banned: unique("banned them") };
    const did = (action, id, reason, hours = null) => ["INSERT INTO automod_actions (actor, action, target_type, target_id, target_user_id, reason, ban_hours, created_at) " +
      "VALUES ('AutoMod', ?, 'post', ?, ?, ?, ?, ?)", action, id, author.id, reason, hours, now()];
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", gone],
      did("hide", gone, names.gone), did("hide", back, names.back), did("ban", gone, names.banned, 24));
    await openDesk(admin, "admin_c", "/admin/automod");
    const entry = (reason) => admin.page.locator(".automod-entry", { hasText: reason });
    const restore = (reason) => entry(reason).locator('[data-action="post-restore"]');
    await restore(names.gone).waitFor();
    assert.equal(await restore(names.back).count(), 0, "a post that's back can be brought back");
    assert.equal(await restore(names.banned).count(), 0, "a ban has a restore button");
    await entry(names.banned).getByText(say("admin.automodBanned", { user: author.username, hours: 24 })).waitFor();
    await entry(names.gone).getByText(say("admin.automodHid", { user: author.username })).waitFor();
    await saves(admin, "bringing it back", "POST", /^\/api\/admin\/posts\/unhide$/, () => restore(names.gone).click());
    await restore(names.gone).waitFor({ state: "detached" });
    await asks(author.person, "GET", `/api/posts/${gone}`);
  });
});
