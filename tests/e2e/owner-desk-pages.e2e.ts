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

// The owner's desk: every page in the menu opens clean and shows its own
// content, the addresses older versions used still land somewhere, and the
// numbers pages (site health, visits, experiments) answer their switches.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { ADMIN_URL, closeBrowser } from "./browser.ts";
import { deskPage, ownerAtDesk } from "./owner-kit.ts";

after(closeBrowser);

// Every page an owner has with the optional features off: menu name -> what
// has to be on the page. wempo-chat needs another server (own test below).
const PAGES: readonly (readonly [slug: string, name: string, content: string])[] = [
  ["reports", "reports", ".desk-switch"],
  ["appeals", "appeals", ".desk-content > :nth-child(3)"],
  ["cases", "cases", "text=mod log"],
  ["media", "media", ".desk-part:has(h2:text-is('images'))"],
  ["css", "profile CSS", ".css-queue"],
  ["hidden", "hidden posts", ".hidden-posts-queue"],
  ["bans", "bans & members", 'form[data-form="admin-member-search"], input[name=q]'],
  ["automod", "AutoMod", ".automod-log"],
  ["tags", "tags", 'form[data-form="tag-create"]'],
  ["rules", "rules", "#rules-input"],
  ["filter", "word filter", "#filter-list"],
  ["branding", "branding", 'form[data-form="branding-save"]'],
  ["board-moves", "board moves", ".desk-content > :nth-child(3)"],
  ["import", "bring your community in", "h3:text-is('1. where\\'s your community now?')"],
  ["site-health", "site health", ".health-panel"],
  ["experiments", "experiments", ".experiments"],
  ["settings", "site settings", ".desk-setting"],
];

test("every page in the owner's menu opens clean from the menu and shows its content", async () => {
  const owner = await ownerAtDesk("owner-desk");
  await owner.run("owner-desk-pages", async () => {
    const page = owner.page;
    const rail = page.locator(".desk-nav-list");
    const offered = await rail.locator("a").evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
    const expected = ["/admin", "/admin/wempo-chat", ...PAGES.map(([slug]) => `/admin/${slug}`)];
    assert.deepEqual([...offered].sort(), [...expected].sort(), "the owner's menu holds exactly these pages");
    // The overview counts its five queues.
    assert.equal(await page.locator(".desk-tiles .desk-tile").count(), 5);

    for (const [slug, name, content] of PAGES) {
      await rail.locator(`a[href="/admin/${slug}"]`).click();
      await page.waitForURL((url) => url.pathname === `/admin/${slug}`);
      await page.locator(".desk-content h1").filter({ hasText: name }).waitFor();
      await page.locator(content).first().waitFor();
      await owner.settle();
      assert.equal(await rail.locator('a[aria-current="page"]').getAttribute("href"), `/admin/${slug}`);
      await owner.expectClean(`opening the ${name} page`);
    }
  });
});

test("old desk addresses land on the page that replaced them", async () => {
  const owner = await ownerAtDesk("owner-old-tabs");
  await owner.run("owner-old-tabs", async () => {
    for (const [old, now, heading] of [
      ["visits", "/admin/site-health", "site health"], ["images", "/admin/media", "media"],
      ["profile-reports", "/admin/reports?view=profiles", "reports"], ["modules", "/admin/settings", "site settings"],
    ] as const) {
      await owner.page.goto(`${ADMIN_URL}/admin/${old}`, { waitUntil: "domcontentloaded" });
      await owner.page.waitForURL(ADMIN_URL + now);
      await owner.page.locator(".desk-content h1").filter({ hasText: heading }).waitFor();
      await owner.settle();
      await owner.expectClean(`the old address /admin/${old}`);
    }
  });
});

test("visits, site health and experiments show their numbers", async () => {
  const owner = await ownerAtDesk("owner-numbers");
  await owner.run("owner-numbers", async () => {
    const page = owner.page;
    await deskPage(owner, "site-health", "site health");
    const visits = page.locator(".visits-panel:not(.health-panel)");
    await visits.getByText("page views in the last 7 days").waitFor();
    await visits.getByRole("button", { name: "last 30 days" }).click();
    await visits.getByText("page views in the last 30 days").waitFor();
    assert.equal(await visits.getByRole("button", { name: "last 30 days" }).getAttribute("aria-pressed"), "true");
    assert.equal(await visits.getByRole("button", { name: "last 7 days" }).getAttribute("aria-pressed"), "false");
    await owner.settle();
    await owner.expectClean("switching the visits page to 30 days");

    // No experiment ships right now, and they only run on the live site.
    await deskPage(owner, "experiments", "experiments");
    await page.getByText("experiments only run on the live site.").waitFor();
    await page.getByText("no experiments right now.").waitFor();
    await owner.expectClean("reading the experiments page");
  });
});

test("Wempo Chat's page says plainly that chat isn't hooked up here", async () => {
  // This check has no chat server (tests/e2e/server.ts), so every chat call
  // gets api/wempo-chat-mod.ts's own "not hooked up" answer.
  const owner = await ownerAtDesk("owner-wchat");
  await owner.run("owner-wempo-chat", async () => {
    const page = owner.page;
    for (const [view, path] of [["reports", ""], ["lobby", "?view=lobby"], ["accounts", "?view=accounts"]] as const) {
      // A read that gets a 503 is tried three times (request-retry.ts).
      for (let tries = 0; tries < 3; tries += 1) {
        owner.allow({ method: "GET", path: new RegExp(`^/api/admin/wempo-chat/${view}$`), status: 503 });
      }
      await page.goto(`${ADMIN_URL}/admin/wempo-chat${path}`, { waitUntil: "domcontentloaded" });
      await page.getByText("Wempo Chat isn't hooked up to this forum yet.").first().waitFor();
      // No settle(): the client never reads the body of an answer it tries
      // again (src/client/api.ts), so the browser counts it as still loading. The text only shows after the last try.
    }
    // The rest of the desk still works from there.
    await deskPage(owner, "rules", "rules");
    await owner.expectClean("the desk without a chat server");
  });
});
