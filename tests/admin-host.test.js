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

// The admin panel's own address: which host answers what, and the short trip
// that signs staff in there.
import assert from "node:assert/strict";
import { test } from "node:test";
import { adminOrigin, envForHost, readTicket, signTicket } from "../api/admin-host.js";
import { createSession } from "../api/core/auth.js";
import worker from "../worker.js";
import { ADMIN, ANN, NOW, OWNER, forum } from "./helpers/forum.js";

const SITE = "https://forum.test";
const PANEL = "https://admin.forum.test";
const page = { fetch: async () => new Response("<!doctype html><html><head></head></html>", { headers: { "Content-Type": "text/html" } }) };

async function twoHosts() {
  const site = await forum();
  Object.assign(site.env, { ASSETS: page, CAPTCHA: "off", SITE_ORIGIN: SITE, ADMIN_ORIGIN: PANEL, PASSWORD_PEPPER: crypto.randomUUID().repeat(2) });
  const open = async (url, { cookie = "", method = "GET", ...headers } = {}) => {
    const reply = await worker.fetch(new Request(url, { method, headers: { ...(cookie && { Cookie: cookie }), ...headers } }), site.env, { waitUntil() {} });
    const cookies = Object.fromEntries(reply.headers.getSetCookie().map((line) => line.split(";")[0].split("=")));
    return { status: reply.status, to: reply.headers.get("Location"), robots: reply.headers.get("X-Robots-Tag"), cookies, body: await reply.text() };
  };
  const signedIn = async (userId) => (await createSession(new Request(SITE), site.env, userId)).setCookie.split(";")[0];
  return { ...site, open, signedIn };
}

const jar = (cookies) => Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join("; ");

test("the panel has its own origin only when it differs from the forum's", () => {
  assert.equal(adminOrigin({ SITE_ORIGIN: SITE, ADMIN_ORIGIN: PANEL + "/" }), PANEL);
  for (const env of [{}, { ADMIN_ORIGIN: PANEL }, { SITE_ORIGIN: SITE }, { SITE_ORIGIN: SITE, ADMIN_ORIGIN: SITE }, { SITE_ORIGIN: SITE, ADMIN_ORIGIN: "x" }]) assert.equal(adminOrigin(env), "");
});

test("a forum on this machine never sends you to the real panel", () => {
  const live = { SITE_ORIGIN: SITE, ADMIN_ORIGIN: PANEL };
  for (const host of ["localhost:8787", "127.0.0.1", "[::1]:8787", "forum.localhost"]) assert.equal(adminOrigin(envForHost(live, new URL("http://" + host))), "", host);
  assert.equal(envForHost(live, new URL(SITE)), live);
  const local = { SITE_ORIGIN: "http://localhost:8787", ADMIN_ORIGIN: "http://admin.localhost:8787" };
  assert.equal(envForHost(local, new URL("http://localhost:8787")), local);
});

test("each host sends you to the other one for its pages", async () => {
  const { open } = await twoHosts();
  assert.equal((await open(SITE + "/admin/reports?x=1")).to, PANEL + "/admin/reports?x=1");
  assert.equal((await open(PANEL + "/")).to, "/admin");
  assert.equal((await open(PANEL + "/posts/1?x=1")).to, SITE + "/posts/1?x=1");
  assert.match((await open(PANEL + "/robots.txt")).body, /Disallow: \/$/m);
  const desk = await open(PANEL + "/admin");
  assert.deepEqual([desk.status, desk.robots], [200, "noindex, nofollow"]);
  assert.match(desk.body, new RegExp(`name="admin-origin" content="${PANEL}".*name="site-origin" content="${SITE}"`));
  assert.equal((await open(SITE + "/")).robots, null);
  assert.equal((await open(PANEL + "/api/version")).status, 200, "the API answers on both");
});

test("without an admin address the panel stays on the forum", async () => {
  const { env, open } = await twoHosts();
  delete env.ADMIN_ORIGIN;
  const desk = await open(SITE + "/admin");
  assert.equal(desk.status, 200);
  assert.doesNotMatch(desk.body, /admin-origin|site-origin/);
  assert.equal((await open(SITE + "/admin-handoff/start")).status, 404);
});

test("staff signed in on the forum get a session on the admin host", async () => {
  const { open, signedIn, run } = await twoHosts();
  const cookie = await signedIn(ADMIN);
  const started = await open(PANEL + "/admin-handoff/start?next=/admin/reports");
  assert.match(started.to, /^https:\/\/forum\.test\/admin-handoff\/issue\?state=[\w-]{32}&next=%2Fadmin%2Freports$/);
  const issued = await open(started.to, { cookie });
  assert.ok(issued.to.startsWith(PANEL + "/admin-handoff/redeem?t="));
  const elsewhere = await open(issued.to);
  assert.deepEqual([elsewhere.to, elsewhere.cookies["__Host-wempo_session"]], ["/admin", undefined], "a ticket is no use in another browser");
  const before = run("SELECT COUNT(*) AS n FROM sessions")[0].n;
  const redeemed = await open(issued.to, { cookie: jar(started.cookies) });
  assert.equal(redeemed.to, "/admin/reports");
  assert.equal(redeemed.cookies["__Host-wempo_admin_handoff"], "");
  assert.equal(run("SELECT COUNT(*) AS n FROM sessions")[0].n, before + 1);
  const session = await open(PANEL + "/api/session", { cookie: "__Host-wempo_session=" + redeemed.cookies["__Host-wempo_session"] });
  assert.equal(JSON.parse(session.body).user.id, ADMIN);
});

test("nobody else gets a ticket", async () => {
  const { open, signedIn } = await twoHosts();
  const issue = `${SITE}/admin-handoff/issue?state=${"s".repeat(32)}`;
  assert.equal((await open(issue)).to, "/signin");
  assert.equal((await open(issue, { cookie: await signedIn(ANN) })).to, "/");
  const cookie = await signedIn(OWNER);
  assert.equal((await open(issue, { cookie, "Sec-Fetch-Site": "cross-site" })).to, "/");
  assert.equal((await open(SITE + "/admin-handoff/issue?state=short", { cookie })).to, "/");
  assert.equal((await open(issue.replace(SITE, PANEL), { cookie })).status, 404, "a step only works on its own host");
  const odd = await open(issue + "&next=//evil.test", { cookie });
  assert.ok(odd.to.startsWith(PANEL + "/"));
});

test("the role and a ban are checked again when the ticket is used", async () => {
  const { env, open, run } = await twoHosts();
  const state = "s".repeat(32);
  const use = async (payload) => (await open(`${PANEL}/admin-handoff/redeem?t=${await signTicket(env, { s: state, e: NOW + 60, n: "/admin/x", ...payload })}`, { cookie: "__Host-wempo_admin_handoff=" + state })).cookies["__Host-wempo_session"];
  assert.ok(await use({ u: ADMIN }));
  assert.equal(await use({ u: ANN }), undefined);
  assert.equal(await use({ u: 999 }), undefined);
  assert.equal(await use({ u: ADMIN, e: NOW - 5 }), undefined);
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', ?, ?)", ADMIN, OWNER, NOW);
  assert.equal(await use({ u: ADMIN }), undefined);
});

test("a ticket that was changed, or signed with another key, is worthless", async () => {
  const env = { PASSWORD_PEPPER: crypto.randomUUID() };
  const good = { u: 1, s: "x", e: NOW + 60, n: "/admin" };
  const ticket = await signTicket(env, good);
  assert.deepEqual(await readTicket(env, ticket), good);
  const [body, signature] = ticket.split(".");
  const other = (await signTicket(env, { ...good, u: 2 })).split(".")[0];
  for (const bad of [null, "", "x", "a.b.c", `${other}.${signature}`, `${body}.`, `${body}.!!`, ticket + "a".repeat(1024)]) assert.equal(await readTicket(env, bad), null, String(bad).slice(0, 20));
  assert.equal(await readTicket({ PASSWORD_PEPPER: crypto.randomUUID() }, ticket), null);
  assert.equal(await signTicket({}, good), "");
  assert.equal(await readTicket({}, ticket), null);
  assert.equal(await readTicket(env, await signTicket(env, { ...good, u: "1" })), null);
});
