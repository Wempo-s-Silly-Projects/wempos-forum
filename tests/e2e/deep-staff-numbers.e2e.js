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

// The numbers page: visits for a week or a month, where people come from,
// how fast pages are, and the errors browsers report. The rows are made here,
// under names nothing else uses.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openDesk, say } from "./admin-kit.js";
import { asks, inOrder, newMember, openAdmin, unique, withPeople } from "./deep-staff-kit.js";
import { closeBrowser } from "./browser.js";
import { saves } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const dayAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

test("visits: seven days or thirty, the busiest site first", async () => {
  const [member, admin] = [await newMember("visits"), await openAdmin()];
  const site = (name) => `${name}.${unique("site").replace("_", "-")}.example`;
  const [busy, quiet, long] = [site("busy"), site("quiet"), site("long-ago")];
  const came = (day, host, views) => ["INSERT INTO referrer_counts (day, referrer_host, views) VALUES (?, ?, ?)", day, host, views];
  const route = unique("visited");
  await withPeople("visits", [admin, member.person], async () => {
    await changeRows(["INSERT INTO page_view_counts (day, route, views) VALUES (?, ?, 9000)", dayAgo(2), route], came(dayAgo(2), quiet, 5000), came(dayAgo(2), busy, 6000), came(dayAgo(3), busy, 3000), came(dayAgo(15), long, 7000));
    const sites = async (days) => (await asks(admin, "GET", `/api/admin/analytics?days=${days}`)).referrers;
    const week = await sites(7);
    inOrder(week.map(({ host }) => host), [busy, quiet], "sites this week, busiest first");
    assert.equal(week.find(({ host }) => host === busy).views, 9000, "both days together");
    assert.ok(!week.some(({ host }) => host === long), "fifteen days ago is in the week");
    inOrder((await sites(30)).map(({ host }) => host), [busy, long, quiet], "sites this month");
    for (const days of ["8", "0", "365"]) await asks(admin, "GET", `/api/admin/analytics?days=${days}`, {}, 400);
    await asks(member.person, "GET", "/api/admin/analytics", {}, 403);

    await openDesk(admin, "admin_c", "/admin/site-health");
    const { page } = admin;
    const button = (days) => page.locator(".visits-panel").getByRole("button", { name: say("desk.visits.lastDays", { days }) });
    const pressed = async () => [await button(7).getAttribute("aria-pressed"), await button(30).getAttribute("aria-pressed")];
    await page.getByText(busy).waitFor();
    assert.equal(await page.getByText(long).count(), 0);
    assert.deepEqual(await pressed(), ["true", "false"]);
    await saves(admin, "thirty days", "GET", /^\/api\/admin\/analytics$/, () => button(30).click());
    await page.getByText(long).waitFor();
    assert.deepEqual(await pressed(), ["false", "true"], "which button is pressed");
  }).finally(() => changeRows(["DELETE FROM referrer_counts WHERE referrer_host IN (?, ?, ?)", busy, quiet, long],
    ["DELETE FROM page_view_counts WHERE route = ?", route]));
});

test("page speed: three in four visits, and what counts as good", async () => {
  const [member, admin] = [await newMember("speed"), await openAdmin()];
  const route = unique("speedy");
  // Buckets by their upper edge in ms: b4 is 500, b15 is 4000, b16 is 5000.
  const measured = (day, metric, counts) => {
    const names = Object.keys(counts);
    return [`INSERT INTO web_vitals_daily (day, route, metric, count, ${names.join(", ")}) VALUES (?, ?, ?, ?, ${names.map(() => "?").join(", ")})`,
      day, route, metric, Object.values(counts).reduce((sum, count) => sum + count, 0), ...Object.values(counts)];
  };
  await withPeople("speed", [admin, member.person], async () => {
    await changeRows(measured(dayAgo(1), "LCP", { b4: 5, b15: 5 }), measured(dayAgo(12), "LCP", { b16: 90 }), measured(dayAgo(12), "INP", { b4: 4 }));
    const { rows } = await asks(admin, "GET", "/api/admin/site-health");
    const [inp, lcp] = ["INP", "LCP"].map((metric) => rows.find((row) => row.route === route && row.metric === metric));
    assert.deepEqual(lcp.week, { p75: 4000, band: "needs-improvement", count: 10 }, "4000 ms is the last that isn't poor");
    assert.deepEqual(lcp.month, { p75: 5000, band: "poor", count: 100 });
    assert.deepEqual(inp.week, { p75: null, band: null, count: 0 }, "nothing measured this week");
    assert.deepEqual(inp.month, { p75: 500, band: "needs-improvement", count: 4 });
    await asks(member.person, "GET", "/api/admin/site-health", {}, 403);
    await openDesk(admin, "admin_c", "/admin/site-health");
    const row = admin.page.locator(".health-table tr", { hasText: route }).filter({ hasText: "LCP" });
    await row.waitFor();
    assert.equal(await row.locator(".health-band").first().innerText(), say("desk.health.needsWork"));
    assert.equal(await row.locator(".health-band").nth(1).innerText(), say("desk.health.poor"));
  }).finally(() => changeRows(["DELETE FROM web_vitals_daily WHERE route = ?", route]));
});

test("browser errors: the last week, the most frequent first", async () => {
  const [member, admin] = [await newMember("broken"), await openAdmin()];
  const [often, once, old] = [unique("often"), unique("once"), unique("old")];
  const broke = (day, route, print, count) => ["INSERT INTO client_errors_daily (day, route, kind, fingerprint, count) VALUES (?, ?, 'window-error', ?, ?)", day, route, print, count];
  await withPeople("client-errors", [admin, member.person], async () => {
    await changeRows(broke(dayAgo(1), once, "a", 1), broke(dayAgo(1), often, "a", 4), broke(dayAgo(1), often, "b", 3), broke(dayAgo(9), old, "a", 50));
    const { rows } = await asks(admin, "GET", "/api/admin/client-errors");
    inOrder(rows.map(({ route }) => route), [often, once], "errors, most frequent first");
    const { count, fingerprints } = rows.find(({ route }) => route === often);
    assert.deepEqual([count, fingerprints], [7, 2], "two different errors, seven times");
    assert.ok(!rows.some(({ route }) => route === old), "nine days ago is in the week");
    await asks(member.person, "GET", "/api/admin/client-errors", {}, 403);
  }).finally(() => changeRows(["DELETE FROM client_errors_daily WHERE route IN (?, ?, ?)", often, once, old]));
});
