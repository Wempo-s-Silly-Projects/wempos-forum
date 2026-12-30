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

// What staff read and leave behind at the desk, up close: how long a ban
// lasts, who put a hold on something, what slow mode is set to, and the
// owner hearing about a removal request.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { deskGo, openAdminDesk, say, staffControl } from "./admin-kit.js";
import { Person, closeBrowser } from "./browser.js";
import { DAY, asks, bells, isTold, look, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { postAs, saves } from "./kit.js";
import { OWNER } from "./people.js";

after(closeBrowser);

test("the desk says which ban runs out and which is for good, and the member search lifts one", async () => {
  const [short, long, admin] = [await newMember("banshort"), await newMember("banlong"), await openAdminDesk()];
  await withPeople("ban-lengths", [admin, short.person, long.person], async () => {
    const page = admin.page;
    const [forDays, forGood] = [unique("three days"), unique("for good")];
    await postAs(short.person, unique("short"));
    await postAs(long.person, unique("long"));
    const until = now() + 3 * DAY;
    // The desk is another host; the forum's own page makes the calls.
    const staff = await openAdmin();
    try {
      await asks(staff, "POST", `/api/admin/users/${short.id}/bans`, { reason: forDays, expiresAt: until }, 201);
      await asks(staff, "POST", `/api/admin/users/${long.id}/bans`, { reason: forGood }, 201);
    } finally {
      await staff.close();
    }
    await deskGo(admin, "/admin/hidden");
    const line = (reason) => page.locator(".hidden-post-head", { hasText: reason });
    await line(forDays).first().waitFor();
    assert.equal(await line(forGood).innerText(), say("admin.hiddenBanPermanent", { author: long.username, reason: forGood }));
    const [before, after] = say("admin.hiddenBanUntil", { author: short.username, reason: forDays, when: "|" }).split("|");
    const timed = await line(forDays).innerText();
    assert.ok(timed.startsWith(before) && timed.endsWith(after) && timed.length > before.length + after.length + 5, `a ban of three days says "${timed}"`);

    await deskGo(admin, "/admin/bans");
    const search = async (username) => {
      await page.fill("#member-search-q", username);
      await page.locator('form[data-form="admin-member-search"] button[type="submit"]').click();
      const row = page.locator(".member-search-row", { hasText: username });
      await row.waitFor();
      return row;
    };
    const found = await search(long.username);
    assert.equal(await found.locator(".member-search-ban-info").innerText(), say("desk.bans.bannedInfoPermanent", { reason: forGood }));
    const other = await search(short.username);
    assert.ok((await other.locator(".member-search-ban-info").innerText()).startsWith(say("desk.bans.bannedInfoExpires", { reason: forDays, when: "" })));
    const form = other.locator("form", { has: page.getByRole("button", { name: say("desk.bans.unbanMember") }) });
    await form.locator("input[name=reason]").fill("back early");
    await saves(admin, "lifting a ban from the member search", "DELETE", new RegExp(`^/api/admin/users/${short.id}/bans$`), () => form.locator("button").click());
    await deskGo(admin, "/admin/bans");
    await (await search(short.username)).getByText(say("desk.bans.notBanned")).waitFor();
    await (await search(long.username)).locator(".member-search-ban-info").waitFor();
  });
});

test("the slow mode box starts at what's set, and at off once it's off", async () => {
  const [author, admin] = [await newMember("slowbox"), await openAdmin()];
  await withPeople("slow-box", [admin, author.person], async () => {
    const post = await postAs(author.person, unique("take it slow"));
    const box = async () => {
      await admin.goto(`/posts/${post}`);
      return staffControl(admin, post, `#slow-mode-${post}`);
    };
    const path = `/api/admin/threads/${post}/slowmode`;
    assert.equal(await (await box()).inputValue(), "0");
    for (const seconds of [300, 900]) {
      await asks(admin, "PUT", path, { seconds });
      assert.equal(await (await box()).inputValue(), String(seconds), "what the box says is what's set");
    }
    await asks(admin, "DELETE", path);
    assert.equal(await (await box()).inputValue(), "0");
  });
});

test("the owner hears about a removal request, and a hold says who placed it and whose it is", async () => {
  const [member, owner] = [await newMember("kept"), await openOwner()];
  const visitor = await Person.open("visitor");
  await withPeople("holds-and-requests", [owner, visitor, member.person], async () => {
    const post = await postAs(member.person, unique("keep this one"));
    const [{ id: ownerId }] = await look("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
    const told = await bells(ownerId, "takeitdown:new");
    const { id } = await asks(visitor, "POST", "/api/take-it-down",
      { locations: `/posts/${post}`, actingFor: "behalf", goodFaith: true, signature: "Sam Signer", contact: "someone@example.com" }, 201);
    assert.ok(await bells(ownerId, "takeitdown:new") > told, "the clock runs and the owner doesn't know");
    await asks(owner, "POST", `/api/admin/take-it-down/${id}/decline`);

    const holds = "/api/admin/legal-holds";
    await asks(owner, "POST", holds, { kind: "user", target: member.username }, 201);
    await asks(owner, "POST", holds, { kind: "post", target: post }, 201);
    const mine = (await asks(owner, "GET", holds)).holds.filter(({ username }) => username === member.username);
    assert.deepEqual(mine.map(({ kind, madeBy, username }) => [kind, madeBy, username]).sort(),
      [["post", OWNER, member.username], ["user", OWNER, member.username]], "who placed it");
    for (const { id: held } of mine) await asks(owner, "DELETE", `${holds}/${held}`);
    await isTold(owner, 404, "couldn't find that hold", "DELETE", `${holds}/${mine[0].id}`);
  });
});
