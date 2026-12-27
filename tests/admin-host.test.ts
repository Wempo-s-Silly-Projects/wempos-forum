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

// The admin panel on its own host (owner, 2026-12-17): redirects between the
// forum and admin.<forum>, the sign-in handoff, and the client link helpers.
import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import worker from "../worker.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { toDom } from "./helpers/fake-dom.ts";
import { forgeSession, now, seedBan, seedUser } from "./helpers/seed.ts";
import { signTicket } from "../api/admin-host.ts";
import { deskHref, handoffStartHref, isServerOnlyPath, onAdminHost, otherHostUrl } from "#client/admin-host.js";

const FORUM = "https://wempos-forum.com";
const ADMIN = "https://admin.wempos-forum.com";
const env = () => makeEnv({ SITE_ORIGIN: FORUM, ADMIN_ORIGIN: ADMIN });
const fetchAt = (e: TestEnv, url: string, init?: RequestInit) =>
  worker.fetch(new Request(url, init), e, { waitUntil() {} } as unknown as ExecutionContext);
const cookieOf = (response: Response, name: string) => response.headers.getSetCookie()
  .map((line) => line.split(";")[0]).find((pair) => pair?.startsWith(name + "="));

test("the forum sends /admin pages to the admin host, keeping the path", async () => {
  const response = await fetchAt(env(), FORUM + "/admin/reports?x=1");
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("Location"), ADMIN + "/admin/reports?x=1");
  assert.equal((await fetchAt(env(), FORUM + "/administrator")).headers.get("Location"), null, "only /admin and /admin/<section> move");
});

test("the admin host serves the desk and sends other pages back to the forum", async () => {
  const e = env();
  assert.equal((await fetchAt(e, ADMIN + "/")).headers.get("Location"), "/admin");
  assert.equal((await fetchAt(e, ADMIN + "/p/5?a=b")).headers.get("Location"), FORUM + "/p/5?a=b");
  const robots = await fetchAt(e, ADMIN + "/robots.txt");
  assert.match(await robots.text(), /Disallow: \//);
  const desk = await fetchAt(e, ADMIN + "/admin", { headers: { Accept: "text/html" } });
  assert.equal(desk.status, 200);
  assert.equal(desk.headers.get("X-Robots-Tag"), "noindex, nofollow");
  const html = await desk.text();
  assert.match(html, /<meta name="admin-origin" content="https:\/\/admin\.wempos-forum\.com">/);
  assert.match(html, /<meta name="site-origin" content="https:\/\/wempos-forum\.com">/);
});

test("a forum opened on this machine never redirects to the live admin host", async () => {
  for (const local of ["http://localhost:8787", "http://127.0.0.1:8787", "http://forum.localhost:8787"]) {
    const desk = await fetchAt(env(), local + "/admin", { headers: { Accept: "text/html" } });
    assert.equal(desk.status, 200, local);
    assert.equal(desk.headers.get("Location"), null);
    assert.doesNotMatch(await desk.text(), /name="admin-origin"/, "the client's links stay local too");
  }
  const localAdmin = makeEnv({ SITE_ORIGIN: "http://forum.localhost:8787", ADMIN_ORIGIN: "http://admin.forum.localhost:8787" });
  assert.equal((await fetchAt(localAdmin, "http://forum.localhost:8787/admin")).headers.get("Location"), "http://admin.forum.localhost:8787/admin");
});

test("without ADMIN_ORIGIN the desk stays at /admin and no handoff exists", async () => {
  const e = makeEnv({ SITE_ORIGIN: FORUM });
  const desk = await fetchAt(e, FORUM + "/admin", { headers: { Accept: "text/html" } });
  assert.equal(desk.status, 200);
  assert.doesNotMatch(await desk.text(), /name="admin-origin"/);
  assert.equal((await fetchAt(e, FORUM + "/admin-handoff/issue?state=" + "a".repeat(32))).headers.get("Location"), null);
});

async function handoff(e: TestEnv, role: string, { fetchSite }: { fetchSite?: string } = {}) {
  const start = await fetchAt(e, ADMIN + "/admin-handoff/start?next=%2Fadmin%2Freports");
  const state = cookieOf(start, "__Host-wempo_admin_handoff");
  assert.ok(state, "start sets the state cookie");
  const issueUrl = new URL(start.headers.get("Location") ?? assert.fail("start has no Location"));
  assert.equal(issueUrl.origin, FORUM);
  const id = await seedUser(e.__sqlite, { username: "Desk" + role, role });
  const session = forgeSession(e.__sqlite, id);
  const headers: Record<string, string> = { Cookie: session.cookie };
  if (fetchSite) headers["Sec-Fetch-Site"] = fetchSite;
  const issue = await fetchAt(e, issueUrl.href, { headers });
  return { state, issue, id };
}

test("an admin goes through the handoff and gets an admin-host session", async () => {
  const e = env();
  const { state, issue } = await handoff(e, "moderator", { fetchSite: "same-site" });
  const redeemUrl = issue.headers.get("Location") ?? assert.fail("issue has no Location");
  assert.ok(redeemUrl.startsWith(ADMIN + "/admin-handoff/redeem?t="), redeemUrl);
  const redeem = await fetchAt(e, redeemUrl, { headers: { Cookie: state } });
  assert.equal(redeem.headers.get("Location"), "/admin/reports");
  const sessionCookie = cookieOf(redeem, "__Host-wempo_session");
  assert.ok(sessionCookie, "the admin host gets its own session");
  assert.equal(cookieOf(redeem, "__Host-wempo_admin_handoff"), "__Host-wempo_admin_handoff=", "the state is cleared");
  const me = await (await fetchAt(e, ADMIN + "/api/session", { headers: { Cookie: sessionCookie } })).json<{ user: { username: string; role: string } }>();
  assert.equal(me.user.username, "Deskmoderator");
  assert.equal(me.user.role, "admin");
});

test("a sign-in-required forum still shows the admin host's door, and nothing else", async () => {
  const e = env();
  const owner = forgeSession(e.__sqlite, await seedUser(e.__sqlite, { username: "Doorowner", role: "admin" }));
  const saved = await fetchAt(e, ADMIN + "/api/admin/settings", {
    method: "PUT", body: JSON.stringify({ key: "login_required", value: true }),
    headers: { Cookie: owner.cookie, "X-CSRF-Token": owner.csrf, "Content-Type": "application/json", Origin: ADMIN },
  });
  assert.equal(saved.status, 200);
  const html = { headers: { Accept: "text/html" } };
  const door = await fetchAt(e, ADMIN + "/admin", html);
  assert.equal(door.status, 200, "an owner whose admin session ran out can start the sign-in trip");
  assert.match(await door.text(), /login_required/);
  assert.equal((await fetchAt(e, ADMIN + "/api/admin/settings")).status, 403);
  assert.equal((await fetchAt(e, FORUM + "/leaderboard", html)).headers.get("Location"), "/signin");
});

test("members, guests and cross-site trips never get a ticket", async () => {
  const member = await handoff(env(), "member");
  assert.equal(member.issue.headers.get("Location"), "/");
  const crossSite = await handoff(env(), "admin", { fetchSite: "cross-site" });
  assert.equal(crossSite.issue.headers.get("Location"), "/");
  const guest = await fetchAt(env(), FORUM + "/admin-handoff/issue?state=" + "a".repeat(32));
  assert.equal(guest.headers.get("Location"), "/signin");
});

test("a ticket only works with its own state cookie, unexpired and unforged", async () => {
  const e = env();
  const { issue } = await handoff(e, "admin");
  const redeemUrl = issue.headers.get("Location") ?? assert.fail("issue has no Location");
  const wrong = await fetchAt(e, redeemUrl, { headers: { Cookie: "__Host-wempo_admin_handoff=" + "b".repeat(32) } });
  assert.equal(cookieOf(wrong, "__Host-wempo_session"), undefined);
  const none = await fetchAt(e, redeemUrl);
  assert.equal(cookieOf(none, "__Host-wempo_session"), undefined);

  const id = await seedUser(e.__sqlite, { username: "Old", role: "moderator" });
  const state = "c".repeat(32);
  const cookie = { Cookie: "__Host-wempo_admin_handoff=" + state };
  const expired = await signTicket(e, { u: id, s: state, e: now() - 1, n: "/admin" });
  const late = await fetchAt(e, ADMIN + "/admin-handoff/redeem?t=" + encodeURIComponent(expired), { headers: cookie });
  assert.equal(cookieOf(late, "__Host-wempo_session"), undefined);
  const otherPepper = { PASSWORD_PEPPER: "someone-else" } as unknown as Parameters<typeof signTicket>[0];
  const forged = await signTicket(otherPepper, { u: id, s: state, e: now() + 60, n: "/admin" });
  const fake = await fetchAt(e, ADMIN + "/admin-handoff/redeem?t=" + encodeURIComponent(forged), { headers: cookie });
  assert.equal(cookieOf(fake, "__Host-wempo_session"), undefined);
  const good = await signTicket(e, { u: id, s: state, e: now() + 60, n: "https://evil.example/" });
  const ok = await fetchAt(e, ADMIN + "/admin-handoff/redeem?t=" + encodeURIComponent(good), { headers: cookie });
  assert.ok(cookieOf(ok, "__Host-wempo_session"));
  assert.equal(ok.headers.get("Location"), "/admin", "the landing path is always a desk path");
});

test("a banned admin or a demoted member is refused at redeem", async () => {
  const e = env();
  const state = "d".repeat(32);
  const cookie = { Cookie: "__Host-wempo_admin_handoff=" + state };
  const banned = await seedUser(e.__sqlite, { username: "Banned", role: "moderator" });
  seedBan(e.__sqlite, banned);
  const member = await seedUser(e.__sqlite, { username: "Plain" });
  for (const u of [banned, member]) {
    const ticket = await signTicket(e, { u, s: state, e: now() + 60, n: "/admin" });
    const response = await fetchAt(e, ADMIN + "/admin-handoff/redeem?t=" + encodeURIComponent(ticket), { headers: cookie });
    assert.equal(cookieOf(response, "__Host-wempo_session"), undefined);
  }
});

function fakeDoc(metas: Record<string, string>) {
  return toDom({ querySelector: (selector: string) => {
    const name = selector.match(/name="([^"]+)"/)?.[1] ?? "";
    return name in metas ? { content: metas[name] } : null;
  } });
}

test("client: the desk link points at the admin host; routes bounce to their host", () => {
  const doc = fakeDoc({ "admin-origin": ADMIN, "site-origin": FORUM });
  const onForum = new URL(FORUM + "/p/1");
  const onAdmin = new URL(ADMIN + "/admin/bans");
  assert.equal(deskHref("/admin", onForum, doc), ADMIN + "/admin");
  assert.equal(deskHref("/admin", onAdmin, doc), "/admin");
  assert.equal(onAdminHost(onAdmin, doc), true);
  assert.equal(otherHostUrl("admin", new URL(FORUM + "/admin/bans"), doc), ADMIN + "/admin/bans");
  assert.equal(otherHostUrl("post", onAdmin, doc), FORUM + "/admin/bans");
  assert.equal(otherHostUrl("admin", onAdmin, doc), "");
  assert.equal(otherHostUrl("post", onForum, doc), "");
  assert.equal(handoffStartHref(onAdmin), "/admin-handoff/start?next=%2Fadmin%2Fbans");
  const none = fakeDoc({});
  assert.equal(deskHref("/admin", onForum, none), "/admin");
  assert.equal(otherHostUrl("admin", onForum, none), "");
});

test("the sign-in handoff link is a real page load, not a router navigation", () => {
  // The router used to take /admin-handoff/start as a forum page and bounce
  // it from the admin host to the forum host, where it was a 404.
  assert.equal(isServerOnlyPath(new URL(handoffStartHref({ pathname: "/admin/branding" }), "https://x").pathname), true);
  assert.equal(isServerOnlyPath("/admin-handoff/redeem"), true);
  assert.equal(isServerOnlyPath("/site-lock"), true);
  assert.equal(isServerOnlyPath("/admin"), false);
  assert.equal(isServerOnlyPath("/admin-handoffs"), false);
  const app = readFileSync(new URL("../src/client/app.ts", import.meta.url), "utf8");
  assert.match(app, /isServerOnlyPath\(anchor\.pathname\)\) return false;/);
});
