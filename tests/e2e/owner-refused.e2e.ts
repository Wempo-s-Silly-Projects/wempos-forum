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

// Who may not: every owner-only action refused for an admin and for a
// member, by the page and by the server, and every staff tool the owner uses
// refused for a member. The tools of optional features are in
// extras-owner-refused.e2e.ts (switched off, they answer 404 to everybody).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { ADMIN_URL, closeBrowser, Person } from "./browser.ts";
import { type Call, deskPage, expectRefused, openDesk, userId } from "./owner-kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

const OWNER_ONLY: readonly Call[] = [
  ["GET", "/api/admin/settings"], ["PUT", "/api/admin/settings", { key: "global_notice", value: "hijacked" }],
  ["PUT", "/api/admin/settings", { key: "polls", value: false }],
  ["GET", "/api/admin/modules"], ["PUT", "/api/admin/modules", { id: "wall", enabled: false }],
  ["GET", "/api/admin/experiments"],
  ["GET", "/api/admin/saturday-fools"], ["POST", "/api/admin/saturday-fools", { forcedOff: true }],
  ["GET", "/api/admin/maintenance"], ["PUT", "/api/admin/maintenance", { enabled: true }],
  ["GET", "/api/admin/kid-requests"], ["POST", "/api/admin/kid-requests/1/approve", { code: "X" }],
];

// Desk tools any admin has; a member must not.
const STAFF_ONLY: readonly Call[] = [
  ["GET", "/api/admin/filter"], ["PUT", "/api/admin/filter", { words: "hijacked" }],
  ["POST", "/api/admin/filter/entries", { entries: "hijacked" }],
  ["POST", "/api/rules", { rules: "hijacked" }],
  ["POST", "/api/admin/branding", { name: "hijacked", tagline: "", footer: "" }],
  ["GET", "/api/admin/invite-codes"], ["POST", "/api/admin/invite-codes", { uses: 1, days: 1 }],
  ["GET", "/api/admin/site-health"], ["GET", "/api/admin/analytics?days=7"], ["GET", "/api/admin/case-events"],
  ["GET", "/api/admin/cases"], ["GET", "/api/admin/automod"], ["GET", "/api/admin/bans"],
  ["GET", "/api/admin/hidden"], ["GET", "/api/admin/move-board"], ["GET", "/api/admin/wempo-chat/reports"],
  ["POST", "/api/admin/wempo-chat/accounts", { username: "someone", disabled: true }],
];

test("the owner's tools refuse an admin and a member, and nothing changes", async () => {
  const owner = await Person.open("owner-refused", "owner");
  try {
    await owner.goto("/about");
    const targets = await Promise.all([userId(owner, "member_b"), userId(owner, "admin_c")]);
    const roles: Call[] = [
      ["POST", `/api/admin/users/${targets[0]}/promote`], ["POST", `/api/admin/users/${targets[1]}/demote`],
      ["POST", `/api/admin/users/${targets[0]}/erase`, { confirm: "member_b" }],
      ["POST", `/api/admin/users/${targets[0]}/age-hold`, { ageGroup: "18+" }],
    ];
    const read = async (path: string) => JSON.stringify((await callAs(owner, "GET", path)).data);
    const state = async () => [await read("/api/admin/settings"), await read("/api/admin/saturday-fools"), await read("/api/admin/maintenance"),
      await read("/api/rules"), await read("/api/branding")];
    const before = await state();
    const admin = await Person.open("admin_c", "admin_c");
    await admin.run("owner-tools-admin", async () => { await expectRefused(admin, [...OWNER_ONLY, ...roles]); });
    const member = await Person.open("member_a", "member_a");
    await member.run("owner-tools-member", async () => { await expectRefused(member, [...OWNER_ONLY, ...roles, ...STAFF_ONLY]); });
    assert.equal((await state()).join("\n").includes("hijacked"), false, "nothing they sent was saved");
    assert.equal((await state())[2], before[2], "maintenance is as it was");
    assert.equal((await state())[1], before[1], "the Saturday Fools switch is as it was");
    for (const [name, role] of [["member_b", "member"], ["admin_c", "admin"]] as const) {
      const found = (await callAs(owner, "GET", `/api/users/${name}`)).data as { user?: { role?: string }; role?: string };
      assert.equal(found.user?.role ?? found.role, role, `${name} still is ${role}`);
    }
    await owner.expectClean("reading everything back");
  } finally {
    await owner.close();
  }
});

test("an admin gets neither the owner's desk pages nor the Saturday Fools switch", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  await admin.run("owner-pages-admin", async () => {
    const page = admin.page;
    await openDesk(admin, "admin_c");
    await deskPage(admin, "branding", "branding");
    await page.locator('form[data-form="branding-save"]').waitFor();
    assert.equal(await page.locator('form[data-form="saturday-fools-save"]').count(), 0, "the switch is the owner's");
    for (const slug of ["settings", "experiments", "site-texts", "user-fields"]) {
      assert.equal(await page.locator(`.desk-nav-list a[href="/admin/${slug}"]`).count(), 0, `${slug} isn't in an admin's menu`);
      // Typed in by hand it's just the overview.
      await deskPage(admin, slug, "overview");
      await page.locator(".desk-tiles").waitFor();
    }
    await admin.expectClean("an admin opens the owner's pages by hand");
  });
});

test("a member and a visitor get no desk at all", async () => {
  for (const [label, who] of [["member_a", "member_a"], ["desk-visitor", undefined]] as const) {
    const person = await Person.open(label, who);
    await person.run("owner-pages-nobody", async () => {
      await person.goto("/");
      assert.equal(await person.page.locator(`a[href="${ADMIN_URL}/admin"]`).count(), 0, "no desk link");
      for (const slug of ["", "/settings", "/filter", "/rules"]) {
        await person.page.goto(`${ADMIN_URL}/admin${slug}`, { waitUntil: "domcontentloaded" });
        await person.page.getByText("only admins can use the desk, sorry!").waitFor();
        await person.settle();
        assert.equal(await person.page.locator(".desk-nav, .desk-content").count(), 0);
        await person.expectClean(`${label} opens /admin${slug}`);
      }
    });
  }
});

test("the kid-account review page is the owner's: it opens for them and refuses others", async () => {
  const owner = await Person.open("owner-kids", "owner");
  await owner.run("owner-kids-review", async () => {
    await owner.goto("/kids/review");
    await owner.page.getByText("kid account requests").first().waitFor();
    await owner.page.getByText("kid accounts are off.").waitFor();
    await owner.page.getByText("no requests right now.").waitFor();
    await owner.expectClean("opening the review page");
  });
  const admin = await Person.open("admin_c", "admin_c");
  await admin.run("admin-kids-review", async () => {
    admin.allow({ method: "GET", path: /^\/api\/admin\/kid-requests$/, status: 403 });
    await admin.goto("/kids/review");
    assert.equal(await admin.page.getByText("no requests right now.").count(), 0);
    await admin.goto("/about");
    await admin.expectClean("an admin opens the review page");
  });
});
