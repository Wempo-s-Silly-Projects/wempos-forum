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

// Bans up close: what the form on the desk really sends, how long a ban may
// be, who shows up in the list and the search and when, and in what order
// appeals wait. The way round for the member is in admin-bans.e2e.js.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openDesk, deskGo, reportPost, say } from "./admin-kit.js";
import { DAY, HOUR, asks, inOrder, isTold, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { ADMIN_URL, PASSWORD, closeBrowser } from "./browser.js";
import { eventually, postAs } from "./kit.js";
import { OWNER, callAs } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const bansOf = (id) => `/api/admin/users/${id}/bans`;
const search = async (staff, words) => (await asks(staff, "GET", `/api/admin/users/search?q=${words}`)).members;
const APPEAL = "/api/appeals";

test("the ban form sends the length, and the network only when it's ticked", async () => {
  const [author, reporter, owner] = [await newMember("banform"), await newMember("banrep"), await openOwner()];
  await withPeople("ban-form", [owner, reporter.person, author.person], async () => {
    const reason = unique("why");
    await reportPost(reporter.person, await postAs(author.person, unique("to report")), reason);
    await openDesk(owner, OWNER, "/admin/reports");
    // Answered here: a real network ban would keep every other spec's people out.
    const sent = [];
    await owner.page.route(/\/api\/admin\/users\/\d+\/bans$/, (route) => {
      sent.push({ path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
      return route.fulfill({ status: 201, json: { ok: true } });
    });
    const send = async (hours, network, message) => {
      const form = owner.page.locator(".report-card", { hasText: reason }).locator('form[data-form="admin-ban"]');
      await form.locator("[name=reason]").fill("because");
      await form.locator("[name=duration]").selectOption(String(hours));
      await form.locator("[name=ipBan]").setChecked(network);
      const before = now();
      await form.locator("[type=submit]").click();
      await owner.page.locator("#status-message", { hasText: say(message) }).waitFor();
      await owner.settle();
      const { path, body } = sent.pop();
      assert.equal(path, bansOf(author.id));
      assert.equal(body.reason, "because");
      return { body, lasts: body.expiresAt === undefined ? null : body.expiresAt - before };
    };
    const timed = await send(72, true, "admin.msg.bannedTimed");
    assert.equal(timed.body.ipBan, true, "the ticked network box is sent");
    assert.ok(Math.abs(timed.lasts - 72 * HOUR) < 60, `three days: ${timed.lasts} seconds`);
    const forGood = await send(0, false, "admin.msg.banned");
    assert.ok(!forGood.body.ipBan, "a box that isn't ticked isn't sent");
    assert.equal(forGood.lasts, null, "a ban for good has no end");
  });
});

test("a ban lasts a minute to a year, ends by itself, and signs the member out for good", async () => {
  const [first, second, admin] = [await newMember("banone"), await newMember("bantwo"), await openAdmin()];
  await withPeople("ban-rules", [admin, first.person, second.person], async () => {
    const reason = unique("rules");
    const tooOdd = "between a minute and a year";
    for (const expiresAt of [now() - DAY, now() + 60, now() + 367 * DAY, "tomorrow"]) {
      await isTold(admin, 400, tooOdd, "POST", bansOf(first.id), { reason, expiresAt });
    }
    // Without a known network even a broken check can't lock out the other specs.
    await changeRows(["DELETE FROM known_ips WHERE user_id = ?", first.id]);
    await isTold(admin, 403, "only the owner", "POST", bansOf(first.id), { reason, ipBan: true });
    await isTold(admin, 404, "doesn't have an active ban", "DELETE", bansOf(first.id), { reason });
    const until = now() + 365 * DAY;
    assert.equal((await asks(admin, "POST", bansOf(first.id), { reason, expiresAt: until }, 201)).expiresAt, until);
    await isTold(admin, 409, "already banned", "POST", bansOf(first.id), { reason });

    // The search finds a name by its middle, and says until when.
    const middle = first.username.slice(3, -2);
    const [found] = await search(admin, middle.toUpperCase());
    assert.equal(found?.username, first.username, `searching for ${middle}`);
    assert.deepEqual([found.banned, found.banReason, found.banExpiresAt], [true, reason, until]);
    await openDesk(admin, "admin_c", "/admin/bans");
    await admin.page.fill("#member-search-q", middle);
    await admin.page.click('form[data-form="admin-member-search"] [type=submit]');
    const info = admin.page.locator(".member-search-row", { hasText: first.username }).locator(".member-search-ban-info");
    await info.waitFor();
    assert.ok((await info.innerText()).includes(String(new Date(until * 1000).getUTCFullYear())), `the end is a year off: ${await info.innerText()}`);
    await admin.goto("/about");

    // Newest first, and one that ran out is nobody's ban any more.
    await changeRows(["UPDATE bans SET created_at = created_at - 100 WHERE user_id = ?", first.id]);
    await asks(admin, "POST", bansOf(second.id), { reason }, 201);
    const listed = async () => (await asks(admin, "GET", "/api/admin/bans")).bans.map(({ user }) => user.username);
    inOrder(await listed(), [second.username, first.username], "bans, newest first");
    await changeRows(["UPDATE bans SET expires_at = ? WHERE user_id = ?", now() - 10, first.id]);
    assert.ok(!(await listed()).includes(first.username), "a ban that ran out is still in the list");
    assert.equal((await search(admin, first.username))[0].banned, false, "a ban that ran out still counts in the search");
    await asks(admin, "POST", bansOf(first.id), { reason }, 201);

    // Their old sign-in doesn't come back to life with the unban.
    await asks(admin, "DELETE", bansOf(first.id), { reason });
    assert.equal((await asks(first.person, "GET", "/api/session")).user ?? null, null, "still signed in after a ban");
    await isTold(admin, 404, "doesn't have an active ban", "DELETE", bansOf(first.id), { reason });
  });
});

test("appeals: waiting ones first, one per ban, and only those have buttons", async () => {
  const [older, newer, admin] = [await newMember("appold"), await newMember("appnew"), await openAdmin()];
  await withPeople("appeals", [admin, older.person, newer.person], async () => {
    const words = unique("sorry");
    const mine = ({ username }, body) => ({ username, password: PASSWORD, body });
    for (const { id } of [older, newer]) await asks(admin, "POST", bansOf(id), { reason: words }, 201);
    await asks(older.person, "POST", APPEAL, mine(older, words.padEnd(1001, "x")), 400);
    const { appeal: first } = await asks(older.person, "POST", APPEAL, mine(older, words.padEnd(1000, "x")), 201);
    await changeRows(["UPDATE appeals SET created_at = created_at - 100 WHERE id = ?", first.id]);
    await isTold(older.person, 409, "already waiting for review", "POST", APPEAL, mine(older, words));
    const { appeal: second } = await asks(newer.person, "POST", APPEAL, mine(newer, words), 201);
    const queue = async () => (await asks(admin, "GET", "/api/admin/appeals")).appeals.map(({ id }) => id);
    inOrder(await queue(), [first.id, second.id], "both wait, oldest first");
    await asks(admin, "POST", `/api/admin/appeals/${first.id}/deny`);
    inOrder(await queue(), [second.id, first.id], "the waiting one first");
    await isTold(admin, 409, "already decided", "POST", `/api/admin/appeals/${first.id}/approve`);
    await isTold(older.person, 409, "already appealed and reviewed", "POST", APPEAL, mine(older, words));

    await openDesk(admin, "admin_c", "/admin/appeals");
    const buttons = ({ username }) => admin.page.locator(".appeal-card", { hasText: username }).locator('form[data-form="admin-appeal"]');
    await buttons(newer).first().waitFor();
    assert.equal(await buttons(newer).count(), 2, "approve and deny");
    assert.equal(await buttons(older).count(), 0, "a decided appeal can be decided again");
    // The overview counts the waiting ones only. Other specs appeal too, so look until both agree.
    let seen = "";
    await eventually(() => `the overview's appeals: ${seen}`, async () => {
      await deskGo(admin, "/admin");
      const tile = Number(await admin.page.locator(`.desk-tile[href="/admin/appeals"] .desk-tile-count`).innerText());
      const { data } = await callAs(admin, "GET", "/api/admin/appeals");
      const waiting = data.appeals.filter(({ status }) => status === "pending").length;
      seen = `${tile} on the tile, ${waiting} waiting`;
      return tile === waiting;
    });
    assert.ok(admin.page.url().startsWith(ADMIN_URL));
  });
});
