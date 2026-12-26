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

// v5.92 desk consolidation (owner plan items 7-10): fewer desk tabs, same
// /api routes. Visits lives inside Site health; Chat log + DM log are one
// "Chat & DM log" tab with a Lobby / DMs switch; post, profile and DM reports
// are one "Reports" tab with a type filter; images, avatars and GIFs are one
// "Media" tab. Old desk URLs redirect client-side. DOM-pure over fake-dom.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { asFake, countByClass, findByClass, makeFakeDocument } from "./helpers/fake-dom.ts";
import { GROWTH_FACTOR, LINEAR_GROWTH_CEILING, growthRatio } from "./helpers/timing.ts";
import {
  CHAT_VIEWS,
  LEGACY_DESK_PATHS,
  REPORT_VIEWS,
  buildChatLog,
  buildMedia,
  buildReports,
  buildSiteHealth,
  deskRedirectPath,
  loadChatLog,
  loadMedia,
  loadReports,
  loadSiteHealth,
} from "#client/desk/merged-sections.js";
import { createProfileReportQueue } from "#client/desk/reports.js";
import { routeForPath } from "#client/router.js";

const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const LOCALE_DIR = new URL("../public/locales/", import.meta.url);
const locales = () => readdirSync(LOCALE_DIR).filter((name) => name.endsWith(".json"));
const readLocale = (name: string) => JSON.parse(readFileSync(new URL(name, LOCALE_DIR), "utf8"));

// A fake api(): records every URL and answers with the payload shape the real
// route returns (shapes unchanged by this wave).
const PAYLOADS = {
  "/api/admin/reports": { reports: [] },
  "/api/admin/profile-reports": { profileReports: [{ id: 4, profileUserId: 9, profileUsername: "pat", reporter: "rae", reason: "<i>rude</i>" }] },
  "/api/admin/illegal-reports": { illegalReports: [] },
  "/api/admin/dm-reports": { dmReports: [{ id: 5, reporter: "a", other: "b", reason: "spam" }] },
  "/api/admin/wempo-chat/reports": { reports: [{ id: 3, reporter: "a", between: ["a", "b"], reason: "secret", createdAt: "2026-11-23T00:00:00Z" }] },
  "/api/admin/wempo-chat/lobby": { messages: [{ id: 1, author: { username: "lou", role: "member" }, body: "hi", createdAt: "2026-11-23T00:00:00Z" }] },
  "/api/admin/wempo-chat/accounts": { accounts: [{ username: "lou", displayName: "Lou", role: "member", disabled: false, forumUsername: null }] },
  "/api/admin/attachments": { attachments: [] },
  "/api/admin/avatars": { avatars: [] },
  "/api/admin/gifs": { gifs: [] },
  "/api/admin/emoji": { emoji: [] },
  "/api/admin/site-health": { rows: [], retentionDays: 90 },
  "/api/admin/push-stats?days=30": { configured: true, days: 30, membersOn: 2, membersSignedIn: 9, daily: [{ day: "2026-12-26", sent: 5, failed: 1, opened: 3 }] },
  "/api/admin/analytics?days=7": { enabled: true, days: 7, totals: [], routes: [], referrers: [], retentionDays: 90 },
};
const fakeApi = () => {
  const calls: string[] = [];
  const fetcher = (async (url: string) => {
    calls.push(url);
    if (!Object.hasOwn(PAYLOADS, url)) throw new Error("unexpected url " + url);
    return structuredClone((PAYLOADS as Readonly<Record<string, unknown>>)[url]);
  }) as <T = unknown>(url: string) => Promise<T>;
  return { calls, fetcher };
};

const deskSlugs = () => [...(read("public/js/routes/admin.js")
  .match(/const DESK_SECTIONS\s*= \[([\s\S]*?)\n\];/)?.[1] ?? "")
  .matchAll(/\{ slug: "([\w-]+)"/g)].map((match) => match[1]);

const switchLinks = (nodes: readonly unknown[]) => {
  const nav = nodes.find((node) => node && String(asFake(node).className).includes("desk-switch"));
  assert.ok(nav, "the view switch renders");
  return [...asFake(nav).querySelectorAll("a")];
};

// ------------------------------------------------------------------ the nav

test("desk nav shows the merged tabs and none of the old ones", () => {
  assert.deepEqual(deskSlugs(), [
    "dashboard", "reports", "appeals", "approvals", "held-posts", "assigned", "cases", "media", "css", "hidden", "bans", "wempo-chat",
    "automod", "tags", "rules", "filter", "watched-words", "branding", "sidebar-links", "shared-drafts", "silence", "bulk-actions", "move-reply", "board-moves", "site-texts", "user-fields", "site-health", "experiments", "import", "settings",
  ]);
  const admin = read("public/js/routes/admin.js");
  assert.match(admin, /\{ slug: "reports", labelKey: "admin\.section\.allReports" \}/);
  assert.match(admin, /\{ slug: "media", labelKey: "admin\.section\.media" \}/);
  assert.match(admin, /\{ slug: "wempo-chat", labelKey: "admin\.section\.wempoChat" \}/);
  assert.match(admin, /\{ slug: "site-health", labelKey: "admin\.section\.siteHealth" \}/);
  assert.match(admin, /\{ slug: "settings", labelKey: "admin\.section\.siteSettings", ownerOnly: true \}/);
  for (const gone of ["visits", "dm-log", "chat-log", "profile-reports", "dm-reports", "images", "avatars", "gifs"]) {
    assert.doesNotMatch(admin, new RegExp(`slug: "${gone}"`), gone);
    assert.doesNotMatch(admin, new RegExp(`^  "${gone}": \\{`, "m"), gone + " builder removed");
  }
});

test("the overview tiles count the merged queues together", () => {
  const admin = read("public/js/routes/admin.js");
  assert.match(admin, /"reports": reports\.reports\.length \+ profileReports\.profileReports\.length \+ dmReports\.dmReports\.length/);
  assert.match(admin, /"media": attachments\.attachments\.length \+ avatars\.avatars\.length \+ gifs\.gifs\.length/);
  assert.match(admin, /api\("\/api\/admin\/dm-reports"\)/);
});

// ------------------------------------------------------------- redirects

test("old desk paths redirect to their merged home", () => {
  assert.deepEqual({ ...LEGACY_DESK_PATHS }, {
    "visits": "/admin/site-health",
    "dm-log": "/admin/wempo-chat",
    "chat-log": "/admin/wempo-chat",
    "profile-reports": "/admin/reports?view=profiles",
    "dm-reports": "/admin/reports?view=dms",
    "images": "/admin/media",
    "avatars": "/admin/media",
    "gifs": "/admin/media",
    "modules": "/admin/settings",
  });
  assert.equal(deskRedirectPath("visits"), "/admin/site-health");
  assert.equal(deskRedirectPath("reports"), null);
  assert.equal(deskRedirectPath("dashboard"), null);
  assert.equal(deskRedirectPath("constructor"), null, "own keys only");
  assert.equal(deskRedirectPath("__proto__"), null, "own keys only");
  assert.ok(Object.isFrozen(LEGACY_DESK_PATHS));
  const admin = read("public/js/routes/admin.js");
  assert.match(admin, /const redirect = deskRedirectPath\(route\.section\);\n\s+if \(redirect\) \{\n\s+state\.router(?:\?)?\.navigate\(redirect, \{ replace: true \}\);\n\s+return;/);
});

test("router: /admin/<slug>?view=<v> carries a bounded view, junk is dropped", () => {
  assert.deepEqual(routeForPath("/admin/wempo-chat", "?view=lobby"), { name: "admin", section: "wempo-chat", view: "lobby" });
  assert.deepEqual(routeForPath("/admin/reports", "?view=profiles"), { name: "admin", section: "reports", view: "profiles" });
  assert.deepEqual(routeForPath("/admin/reports"), { name: "admin", section: "reports" });
  assert.deepEqual(routeForPath("/admin", "?view=x"), { name: "admin", section: "dashboard", view: "x" });
  assert.deepEqual(routeForPath("/admin/reports", "?view=" + "a".repeat(40)), { name: "admin", section: "reports" });
  assert.deepEqual(routeForPath("/admin/reports", "?view=%3Cb%3E"), { name: "admin", section: "reports" });
});

// ------------------------------------------------------- Reports (merged)

test("Reports: All loads illegal-content, post, profile and DM reports; a type loads only its own", async () => {
  const all = fakeApi();
  const data = await loadReports(undefined, all.fetcher);
  assert.deepEqual(all.calls, ["/api/admin/illegal-reports", "/api/admin/reports", "/api/admin/profile-reports", "/api/admin/dm-reports"]);
  assert.equal(data.view, "all");
  for (const [view, url] of [["illegal", "/api/admin/illegal-reports"], ["posts", "/api/admin/reports"], ["profiles", "/api/admin/profile-reports"], ["dms", "/api/admin/dm-reports"]]) {
    const one = fakeApi();
    assert.equal((await loadReports(view, one.fetcher)).view, view);
    assert.deepEqual(one.calls, [url], view);
  }
  const junk = fakeApi();
  assert.equal((await loadReports("nope", junk.fetcher)).view, "all");
  assert.equal(junk.calls.length, 4);
  assert.deepEqual(REPORT_VIEWS.map((v) => v.view), ["all", "illegal", "posts", "profiles", "dms"]);
});

test("Reports: the type filter is links (aria-current on the active one) above one part per type", async () => {
  const doc = makeFakeDocument();
  const { fetcher } = fakeApi();
  const owner = { id: 1, role: "owner" };
  const nodes = buildReports(await loadReports("all", fetcher), doc, owner);
  const links = switchLinks(nodes);
  assert.deepEqual(links.map((a) => a.href), ["/admin/reports", "/admin/reports?view=illegal", "/admin/reports?view=posts", "/admin/reports?view=profiles", "/admin/reports?view=dms"]);
  assert.deepEqual(links.map((a) => a.getAttribute("aria-current")), ["page", null, null, null, null]);
  assert.ok(links.every((a) => a.hasAttribute("data-app-link")));
  const nav = nodes.find((node) => String(node?.className).includes("desk-switch"));
  assert.equal(nav.tagName, "NAV");
  assert.ok(nav.getAttribute("aria-label"));
  const parts = nodes.filter((node) => String(node?.className).includes("desk-part"));
  assert.equal(parts.length, 4);
  assert.ok(parts.every((part) => part.querySelector("h2")));
  const host = doc.createElement("div");
  host.append(...nodes);
  assert.equal(countByClass(host, "report-queue-item"), 2, "profile + DM report");
  assert.equal(findByClass(host, "profile-report-queue")?.querySelector("p.report-queue-reason")?.textContent, "<i>rude</i>");
  const dmsOnly = buildReports(await loadReports("dms", fakeApi().fetcher), doc, null);
  assert.equal(dmsOnly.filter((node) => String(node?.className).includes("desk-part")).length, 1);
  assert.equal(switchLinks(dmsOnly)[4]?.getAttribute("aria-current"), "page");
});

test("profile report queue moved to desk/reports.js unchanged: resolve, visit, ban form; textContent only", () => {
  const doc = makeFakeDocument();
  const empty = createProfileReportQueue([], doc);
  assert.equal(findByClass(empty, "empty-state").className, "empty-state");
  const queue = createProfileReportQueue(PAYLOADS["/api/admin/profile-reports"].profileReports, doc);
  const resolve = queue.querySelector("button");
  assert.equal(resolve.dataset.action, "resolve-profile-report");
  assert.equal(resolve.dataset.reportId, "4");
  assert.equal(queue.querySelector("a").href, "/users/pat");
  assert.ok(queue.querySelector("form"), "ban form");
  assert.doesNotMatch(read("public/js/desk/reports.js"), /innerHTML/);
  assert.doesNotMatch(read("public/js/routes/admin.js"), /function createProfileReportQueue/);
});

// ------------------------------------------ Wempo Chat (moved out, 2026-12-19)

test("Wempo Chat: Reports by default; each view fetches only its own list", async () => {
  const reports = fakeApi();
  const data = await loadChatLog(undefined, reports.fetcher);
  assert.deepEqual(reports.calls, ["/api/admin/wempo-chat/reports"]);
  assert.equal(data.view, "reports");
  for (const view of ["lobby", "accounts"]) {
    const one = fakeApi();
    assert.equal((await loadChatLog(view, one.fetcher)).view, view);
    assert.deepEqual(one.calls, [`/api/admin/wempo-chat/${view}`]);
  }
  const junk = fakeApi();
  await loadChatLog("dms", junk.fetcher);
  assert.deepEqual(junk.calls, ["/api/admin/wempo-chat/reports"]);
  assert.deepEqual(CHAT_VIEWS.map((v) => v.view), ["reports", "lobby", "accounts"]);
});

test("Wempo Chat: the switch links the three views and each paints its own buttons", async () => {
  const doc = makeFakeDocument();
  const reportNodes = buildChatLog(await loadChatLog(undefined, fakeApi().fetcher), doc);
  const links = switchLinks(reportNodes);
  assert.deepEqual(links.map((a) => a.href), ["/admin/wempo-chat", "/admin/wempo-chat?view=lobby", "/admin/wempo-chat?view=accounts"]);
  assert.deepEqual(links.map((a) => a.getAttribute("aria-current")), ["page", null, null]);
  const host = doc.createElement("div");
  host.append(...reportNodes);
  assert.deepEqual([...host.querySelectorAll("button")].map((b) => b.dataset.action).filter((a) => a?.startsWith("wchat")), ["wchat-read", "wchat-resolve"]);
  const lobbyNodes = buildChatLog(await loadChatLog("lobby", fakeApi().fetcher), doc);
  const lobbyHost = doc.createElement("div");
  lobbyHost.append(...lobbyNodes);
  assert.ok([...lobbyHost.querySelectorAll("button")].some((b) => b.dataset.action === "wchat-remove"));
  assert.ok(!lobbyHost.textContent.includes("secret"), "report text stays on the reports view");
  const accountNodes = buildChatLog(await loadChatLog("accounts", fakeApi().fetcher), doc);
  const accountHost = doc.createElement("div");
  accountHost.append(...accountNodes);
  const actions = [...accountHost.querySelectorAll("button")].map((b) => b.dataset.action);
  assert.ok(actions.includes("wchat-find") && actions.includes("wchat-toggle"), String(actions));
});

// ---------------------------------------------------------- Media (merged)

test("Media: loads attachments, avatars, GIFs and community emoji, one part each", async () => {
  const api = fakeApi();
  const data = await loadMedia(api.fetcher);
  assert.deepEqual(api.calls, ["/api/admin/attachments", "/api/admin/avatars", "/api/admin/gifs", "/api/admin/emoji"]);
  const doc = makeFakeDocument();
  const nodes = buildMedia(data, doc);
  assert.equal(nodes.length, 4);
  assert.ok(nodes.every((node) => String(node.className).includes("desk-part") && node.querySelector("h2")));
  const host = doc.createElement("div");
  host.append(...nodes);
  assert.equal(countByClass(host, "empty-state"), 4);
});

// ------------------------------------------- Site health with its Visits part

test("Site health: loads web vitals and the 7-day visits, Visits is a part of the page", async () => {
  const api = fakeApi();
  const data = await loadSiteHealth(api.fetcher);
  assert.deepEqual(api.calls, ["/api/admin/site-health", "/api/admin/analytics?days=7", "/api/admin/push-stats?days=30"]);
  const doc = makeFakeDocument();
  const nodes = buildSiteHealth(data, doc);
  const host = doc.createElement("div");
  host.append(...nodes);
  assert.ok(findByClass(host, "health-panel"));
  const visits = findByClass(host, "desk-part");
  assert.ok(visits);
  assert.ok(findByClass(visits, "visits-window"), "the 7 / 30 day switch still works there");
});

test("merged views build in linear time: 4x the reports stays under the growth ceiling", () => {
  const doc = makeFakeDocument();
  const reports = (n: number) => ({
    view: "all",
    parts: [{ view: "profiles", labelKey: "admin.section.profileReports", ledeKey: "admin.lede.profileReports",
      items: Array.from({ length: n }, (_, i) => ({ id: i, profileUserId: i, profileUsername: "u" + i, reporter: "r", reason: "x" })) }],
  });
  const { ratio } = growthRatio((data) => buildReports(data as Parameters<typeof buildReports>[0], doc, null), reports(25), reports(25 * GROWTH_FACTOR));
  assert.ok(ratio < LINEAR_GROWTH_CEILING, `growth ${ratio}`);
});

// ------------------------------------------------------------- strings

const NEW_KEYS = ["admin.section.allReports", "admin.lede.allReports",
  "admin.section.media", "admin.lede.media", "desk.reports.all", "desk.switch.label"];
const REMOVED_KEYS = ["admin.section.chatLog", "admin.section.dmLog", "admin.section.chatDmLog", "admin.lede.chatDmLog"];

test("strings: new desk labels in every locale, translated; retired labels gone everywhere", () => {
  const en = readLocale("en.json");
  for (const key of NEW_KEYS) assert.ok(en[key], key);
  let sameAsEnglish = 0;
  for (const name of locales()) {
    const table = readLocale(name);
    for (const key of NEW_KEYS) {
      assert.equal(typeof table[key], "string", `${name} ${key}`);
      assert.ok(table[key].trim(), `${name} ${key}`);
      if (name !== "en.json" && table[key] === en[key]) sameAsEnglish += 1;
    }
    for (const key of REMOVED_KEYS) assert.ok(!(key in table), `${name} still has ${key}`);
  }
  assert.ok(sameAsEnglish <= locales().length, `too many untranslated copies: ${sameAsEnglish}`);
  const merged = read("public/js/desk/merged-sections.js");
  assert.match(merged, /"chat\.tabLobby"/);
  assert.doesNotMatch(merged, /innerHTML|localStorage|sessionStorage/);
});
