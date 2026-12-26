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

// The rest of the optional desk pages, and who may not use the optional
// features' owner tools. (Switched off, those tools answer 404 to everybody,
// so owner-refused.e2e.ts can't test them.)
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { type Call, deskPage, expectRefused, openDesk, ownerAtDesk } from "./owner-kit.ts";

after(closeBrowser);

const PAGES = [
  ["assigned", "assigned"], ["watched-words", "watched words"], ["sidebar-links", "community links"], ["shared-drafts", "shared drafts"],
  ["silence", "silence members"], ["bulk-actions", "bulk hide"], ["move-reply", "move replies"],
  ["site-texts", "customize text"], ["user-fields", "profile fields"],
] as const;

test("every optional feature's desk page is in the owner's menu and opens clean", async () => {
  const owner = await ownerAtDesk("owner-extra-pages");
  await owner.run("owner-extra-desk-pages", async () => {
    const page = owner.page;
    for (const [slug, name] of PAGES) {
      await page.locator(`.desk-nav-list a[href="/admin/${slug}"]`).click();
      await page.waitForURL((url) => url.pathname === `/admin/${slug}`);
      await page.locator(".desk-content h1").filter({ hasText: name }).waitFor();
      await page.locator(".desk-content > :nth-child(3)").first().waitFor();
      await owner.settle();
      await owner.expectClean(`opening the ${name} page`);
    }
  });
});

const OWNER_ONLY: readonly Call[] = [
  ["GET", "/api/admin/user-fields"], ["POST", "/api/admin/user-fields", { label: "hijacked", kind: "text", options: [], showOnProfile: true, editable: true }],
  ["PATCH", "/api/admin/user-fields/1", { showOnProfile: false }], ["DELETE", "/api/admin/user-fields/1"],
  ["GET", "/api/admin/site-texts"], ["PUT", "/api/admin/site-texts", { locale: "en", key: "takeItDown.formTitle", value: "hijacked" }],
  ["DELETE", "/api/admin/site-texts?locale=en&key=takeItDown.formTitle"],
  ["POST", "/api/search/backfill", { after: 0 }],
];

const STAFF_ONLY: readonly Call[] = [
  ["GET", "/api/admin/watched-words"], ["PUT", "/api/admin/watched-words", { action: "block", word: "hijacked", replacement: "" }],
  ["GET", "/api/admin/permalinks"], ["POST", "/api/admin/permalinks", { from: "/old/hijacked", path: "/rules" }],
  ["GET", "/api/admin/screened-urls"], ["POST", "/api/admin/screened-urls", { url: "hijacked.example", action: "watch" }],
  ["GET", "/api/admin/canned-replies"], ["POST", "/api/admin/canned-replies", { title: "hijacked", body: "hijacked" }],
  ["GET", "/api/admin/board-templates"], ["PUT", "/api/admin/board-templates?board=help", { template: "hijacked" }],
  ["POST", "/api/sidebar-links", { scope: "community", label: "hijacked", href: "/rules" }],
  ["GET", "/api/admin/assignments"], ["GET", "/api/admin/silence"], ["GET", "/api/admin/dsa-reports"],
  ["POST", "/api/admin/bulk-hide", { ids: [1], reason: "hijacked" }], ["POST", "/api/admin/move-reply", { replyId: 1, parentId: 2 }],
];

test("the optional owner tools refuse an admin, and the staff ones refuse a member", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  await admin.run("extra-tools-admin", async () => {
    await expectRefused(admin, OWNER_ONLY);
    await openDesk(admin, "admin_c");
    for (const slug of ["site-texts", "user-fields"]) {
      assert.equal(await admin.page.locator(`.desk-nav-list a[href="/admin/${slug}"]`).count(), 0, `${slug} isn't in an admin's menu`);
      await deskPage(admin, slug, "overview");
    }
    await admin.expectClean("an admin opens the owner's optional pages by hand");
  });
  const member = await Person.open("member_a", "member_a");
  await member.run("extra-tools-member", async () => { await expectRefused(member, [...OWNER_ONLY, ...STAFF_ONLY]); });
});
