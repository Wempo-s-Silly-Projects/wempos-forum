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

// The forum's own counters: page views, page speed and browser errors. Totals
// per day, nothing about a person, and never in the way of a page.
import assert from "node:assert/strict";
import { test } from "node:test";
import { RETENTION_DAYS, pruneDailyCounts, utcDay } from "../api/core/daily-counts.js";
import { flushCounts } from "../api/core/write-behind.js";
import { percentileOf } from "../api/vitals.js";
import worker from "../worker.js";
import { forum } from "./helpers/forum.js";

const BROWSER = "Mozilla/5.0 (X11; Linux) Firefox/140";
const page = { fetch: async () => new Response("<!doctype html><html><head></head></html>", { headers: { "Content-Type": "text/html" } }) };

async function countedForum(extra = {}) {
  const site = await forum();
  Object.assign(site.env, { ASSETS: page, CAPTCHA: "off", ANALYTICS_ENABLED: "true", ...extra });
  const open = async (path, headers = {}, method = "GET") => {
    const work = [];
    await worker.fetch(new Request("https://forum.test" + path, { method, headers: { "User-Agent": BROWSER, ...headers } }), site.env, { waitUntil: (task) => work.push(task) });
    await Promise.all(work);
    await flushCounts(site.env);
  };
  const views = () => Object.fromEntries(site.run("SELECT route, views FROM page_view_counts").map((row) => [row.route, row.views]));
  return { ...site, open, views };
}

test("a visit adds one to today's total for that kind of page, and its site", async () => {
  const { admin, open, views } = await countedForum();
  await open("/", { Referer: "https://a.test/secret?who=me" });
  await open("/");
  await open("/posts/1", { Referer: "https://forum.test/" });
  assert.deepEqual(views(), { home: 2, post: 1 });
  const { body } = await admin("admin/analytics?days=30");
  assert.deepEqual(body, {
    days: 30, enabled: true, retentionDays: 90, totals: [{ day: utcDay(), views: 3 }],
    routes: [{ route: "home", views: 2 }, { route: "post", views: 1 }], referrers: [{ host: "a.test", views: 1 }],
  });
});

test("robots, prefetches, lost pages and people who say no aren't counted", async () => {
  const { open, views } = await countedForum();
  await open("/", { DNT: "1" });
  await open("/", { "Sec-GPC": "1" });
  await open("/", { "Sec-Purpose": "prefetch" });
  await open("/", { "User-Agent": "Googlebot/2.1" });
  await open("/nope");
  await open("/", {}, "HEAD");
  assert.deepEqual(views(), {});
  const off = await countedForum({ ANALYTICS_ENABLED: "" });
  await off.open("/");
  assert.deepEqual(off.views(), {});
});

test("made-up sites can't fill the table", async () => {
  const { open, run } = await countedForum();
  for (let index = 0; index < 200; index += 1) run("INSERT INTO referrer_counts (day, referrer_host, views) VALUES (?, ?, 1)", utcDay(), `s${index}.test`);
  await open("/", { Referer: "https://one-more.test/" });
  await open("/", { Referer: "https://s1.test/" });
  assert.equal(run("SELECT COUNT(*) AS n FROM referrer_counts")[0].n, 200);
  assert.equal(run("SELECT views FROM referrer_counts WHERE referrer_host = 's1.test'")[0].views, 2);
});

test("only staff read the numbers", async () => {
  const { guest, ann, admin } = await countedForum();
  for (const path of ["admin/analytics", "admin/site-health", "admin/client-errors"]) {
    assert.deepEqual([(await guest(path)).status, (await ann(path)).status, (await admin(path)).status], [401, 403, 200], path);
  }
  assert.equal((await admin("admin/analytics?days=8")).status, 400);
});

test("page speed: whole reports only, shown as the 75th percentile", async () => {
  const { env, guest, admin, run } = await forum();
  const send = (body, extra) => guest("vitals", "POST", body, extra);
  for (const LCP of [900, 1000, 4500, 4600]) assert.equal((await send({ route: "home", metrics: { LCP, CLS: 0.02 } })).status, 204);
  for (const bad of [
    { route: "elsewhere", metrics: { LCP: 1 } }, { route: "home", metrics: { LCP: 1, NEW: 1 } }, { route: "home", metrics: { LCP: -1 } },
    { route: "home", metrics: { LCP: "1" } }, { route: "home", metrics: {} }, { route: "home", metrics: { LCP: 1 }, userId: 1 }, [], null,
  ]) assert.equal((await send(bad)).status, 204);
  assert.equal((await send({ route: "home", metrics: { LCP: 1 } }, { "Sec-Fetch-Site": "cross-site" })).status, 204);
  assert.equal(await flushCounts(env), 3);
  assert.equal(run("SELECT SUM(count) AS n FROM web_vitals_daily")[0].n, 8);
  const { rows } = (await admin("admin/site-health")).body;
  assert.deepEqual(rows, [
    { route: "home", metric: "CLS", week: { p75: 0.02, band: "good", count: 4 }, month: { p75: 0.02, band: "good", count: 4 } },
    { route: "home", metric: "LCP", week: { p75: 5000, band: "poor", count: 4 }, month: { p75: 5000, band: "poor", count: 4 } },
  ]);
  assert.equal(percentileOf("LCP", new Array(21).fill(0)), null);
  assert.equal(percentileOf("LCP", [...new Array(20).fill(0), 1]), 60_000);
});

test("writing that waited for a signal is only added up", async () => {
  const { env, guest, admin, run } = await forum();
  const send = (metrics) => guest("vitals", "POST", { route: "post", metrics });
  await send({ WAIT_SENT: 3 });
  await send({ WAIT_SENT: 2, WAIT_DROPPED: 1 });
  for (const bad of [0, -1, 1.5, 1001, "1"]) await send({ WAIT_SENT: bad });
  await flushCounts(env);
  assert.deepEqual(run("SELECT metric, count FROM web_vitals_daily ORDER BY metric").map((row) => ({ ...row })), [{ metric: "WAIT_DROPPED", count: 1 }, { metric: "WAIT_SENT", count: 5 }]);
  const { body } = await admin("admin/site-health");
  assert.deepEqual([body.waited, body.rows], [{ sent: 5, dropped: 1 }, []]);
});

test("browser errors keep a fingerprint, never the text", async () => {
  const { guest, admin, run } = await forum();
  const error = { route: "home", kind: "window-error", message: "secret thing broke", stack: "at x", build: "1" };
  const send = (body) => guest("client-errors", "POST", body);
  await send(error);
  await send(error);
  await send({ ...error, message: "another" });
  for (const bad of [{ ...error, kind: "x" }, { ...error, message: "  " }, { ...error, stack: "x".repeat(2001) }, { ...error, extra: 1 }, "x"]) {
    assert.equal((await send(bad)).status, 204);
  }
  assert.doesNotMatch(JSON.stringify(run("SELECT * FROM client_errors_daily")), /secret/);
  assert.deepEqual((await admin("admin/client-errors")).body.rows, [{ day: utcDay(), route: "home", kind: "window-error", count: 3, fingerprints: 2 }]);
});

test("the daily job drops totals older than the retention time", async () => {
  const { env, run } = await forum();
  for (const day of [utcDay(), utcDay(RETENTION_DAYS - 1), utcDay(RETENTION_DAYS)]) {
    run("INSERT INTO page_view_counts (day, route, views) VALUES (?, 'home', 1)", day);
    run("INSERT INTO referrer_counts (day, referrer_host, views) VALUES (?, 'a.test', 1)", day);
    run("INSERT INTO web_vitals_daily (day, route, metric, count) VALUES (?, 'home', 'LCP', 1)", day);
    run("INSERT INTO client_errors_daily (day, route, kind, fingerprint, count) VALUES (?, 'home', 'window-error', 'f', 1)", day);
  }
  await pruneDailyCounts(env);
  for (const table of ["page_view_counts", "referrer_counts", "web_vitals_daily", "client_errors_daily"]) {
    assert.deepEqual(run(`SELECT day FROM ${table} ORDER BY day`).map((row) => row.day), [utcDay(RETENTION_DAYS - 1), utcDay()], table);
  }
});

test("Saturday Fools needs the deployment's yes, and the owner can say no", async () => {
  const { env, admin, owner } = await countedForum({ SATURDAY_FOOLS: "on" });
  const joking = async () => (await (await worker.fetch(new Request("https://forum.test/"), env, { waitUntil() {} })).text()).includes('<meta name="saturday-fools" content="on">');
  assert.equal(await joking(), true);
  assert.equal((await admin("admin/saturday-fools")).status, 403);
  assert.equal((await owner("admin/saturday-fools", "POST", { forcedOff: "yes" })).status, 400);
  assert.deepEqual((await owner("admin/saturday-fools", "POST", { forcedOff: true })).body, { saved: true, mode: "on", forcedOff: true, active: false });
  assert.equal(await joking(), false);
  await owner("admin/saturday-fools", "POST", { forcedOff: false });
  assert.equal(await joking(), true);
  env.SATURDAY_FOOLS = "maybe";
  assert.deepEqual((await owner("admin/saturday-fools")).body, { mode: "off", forcedOff: false, active: false });
});
