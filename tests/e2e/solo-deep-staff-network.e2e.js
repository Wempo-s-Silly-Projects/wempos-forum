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

// A ban with its network: nobody new gets in from there until it's lifted.
// Everybody in these checks comes from one network, so this one runs alone.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { DAY, asks, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { PASSWORD, Person, closeBrowser } from "./browser.js";
import { callAs, signIn } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("the owner bans a member's network too, and lifting the ban opens it again", async () => {
  const [member, admin, owner] = [await newMember("network"), await openAdmin(), await openOwner()];
  const visitor = await Person.open("visitor");
  const bans = `/api/admin/users/${member.id}/bans`;
  const join = (username) => ["POST", "/api/auth/register", {
    username, password: PASSWORD, age: { birthYear: 1990, birthMonth: 5 }, consent: { country: "CA", agree: true },
  }];
  await withPeople("network-ban", [owner, admin, visitor, member.person], async () => {
    try {
      await asks(owner, "POST", bans, { reason: "all of them", ipBan: true }, 201);
      await asks(visitor, ...join(unique("newcomer")), 403);
      // Whoever was signed in already stays.
      assert.equal((await asks(admin, "GET", "/api/session")).user.username, "admin_c");
    } finally {
      await callAs(owner, "DELETE", bans, { reason: "over" });
    }
    await asks(visitor, ...join(unique("newcomer")), 201);
    await signIn(member.person, member.username);

    // A ban for a day closes the network for that day, and not a minute longer.
    const isOver = () => changeRows(["UPDATE bans SET expires_at = ? WHERE user_id = ? AND expires_at IS NOT NULL", now() - 60, member.id]);
    const next = await Person.open("visitor-later");
    try {
      await next.goto("/about");
      await asks(owner, "POST", bans, { reason: "for a day", ipBan: true, expiresAt: now() + DAY }, 201);
      await asks(next, ...join(unique("newcomer")), 403);
      await isOver();
      await asks(next, ...join(unique("newcomer")), 201);
    } finally {
      await isOver();
      await next.close();
    }
  });
});
