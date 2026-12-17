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

// About page (Discourse-parity D12): off by default (API and page 404), the
// staff list hides banned staff and carries only name and role
// (GHSA-c4ch-cx6c-7rf7), the numbers count only what a guest could read
// (public chain, no banned authors, nothing unlisted), and login_required
// still refuses guests (GHSA-v3h7-c287-pfg9, GHSA-rrpc-6h6v-cq9h).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.ts";
import { makeAssets, makeEnv, type TestEnv } from "./helpers/d1.ts";
import { ORIGIN, call, forgeSession, type ForgedSession, now, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { routeForPath, routeModuleId } from "#client/router.js";
import { ROUTE_OWNERS } from "#client/route-modules.js";

const shellAssets = () => makeAssets(async () => new Response(
  "<!doctype html><html><head><title>t</title></head><body>shell</body></html>",
  { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
));

let counter = 0;
interface Person { id: number; session: ForgedSession }
interface StaffRow { id: number; role: string; username: string }
interface AboutBody { staff: StaffRow[]; stats: unknown; code?: string; description?: string }
async function person(env: TestEnv, role = "member"): Promise<Person> {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "ab" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}

const save = async (env: TestEnv, owner: Person, key: string, value: unknown) => {
  const saved = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
  assert.equal(saved.status, 200, key);
};

async function setup({ on = true } = {}) {
  const env = makeEnv({ ASSETS: shellAssets(), CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const admin = await person(env, "moderator");
  const member = await person(env);
  if (on) await save(env, owner, "about", true);
  return { env, owner, admin, member };
}

const about = async (env: TestEnv, who?: Person) => call(env, "/api/about", { session: who?.session ?? null });
const aboutJson = async (res: Response) => (await res.json()) as AboutBody;

test("off by default: /api/about and the /about page are honest 404s", async () => {
  const { env, member } = await setup({ on: false });
  assert.equal((await about(env, member)).status, 404);
  const page = await worker.fetch(new Request(ORIGIN + "/about"), env, {} as unknown as ExecutionContext);
  assert.equal(page.status, 404);
  assert.match(await page.text(), /<meta name="site-modules-off" content="[^"]*\babout\b[^"]*">/);
});

test("on: the page is a 200 shell and the API answers members and guests", async () => {
  const { env, member } = await setup();
  const page = await worker.fetch(new Request(ORIGIN + "/about"), env, {} as unknown as ExecutionContext);
  assert.equal(page.status, 200);
  assert.equal((await about(env, member)).status, 200);
  assert.equal((await about(env)).status, 200);
});

test("staff list: owner first, then admins; banned staff and members never show; rows are only id, name, role", async () => {
  const { env, owner, admin, member } = await setup();
  const banned = await person(env, "moderator");
  seedBan(env.__sqlite, banned.id);
  const expired = await person(env, "moderator");
  seedBan(env.__sqlite, expired.id, -60);
  const data = await aboutJson(await about(env, member));
  const ids = data.staff.map((row) => row.id);
  assert.equal(ids[0], owner.id);
  assert.ok(ids.includes(admin.id));
  assert.ok(ids.includes(expired.id), "an expired ban doesn't hide anyone");
  assert.ok(!ids.includes(banned.id), "an actively banned admin is hidden");
  assert.ok(!ids.includes(member.id));
  assert.deepEqual(data.staff.find((row) => row.id === owner.id)?.role, "owner");
  assert.deepEqual(data.staff.find((row) => row.id === admin.id)?.role, "admin");
  for (const row of data.staff) assert.deepEqual(Object.keys(row).sort(), ["id", "role", "username"]);
});

test("stats count only what a guest could read: no hidden, no banned authors, nothing unlisted", async () => {
  const { env, owner, member } = await setup();
  await save(env, owner, "unlist", true);
  const bannedAuthor = await person(env);
  const shown = seedPost(env.__sqlite, { authorId: member.id, body: "shown" });
  seedPost(env.__sqlite, { authorId: member.id, body: "reply", parentId: shown });
  const hidden = seedPost(env.__sqlite, { authorId: member.id, body: "hidden", visibility: "hidden" });
  seedPost(env.__sqlite, { authorId: member.id, body: "under hidden", parentId: hidden });
  const fromBanned = seedPost(env.__sqlite, { authorId: bannedAuthor.id, body: "banned" });
  seedPost(env.__sqlite, { authorId: member.id, body: "under banned", parentId: fromBanned });
  seedBan(env.__sqlite, bannedAuthor.id);
  const unlisted = seedPost(env.__sqlite, { authorId: member.id, body: "unlisted" });
  const unlistedReply = seedPost(env.__sqlite, { authorId: member.id, body: "under unlisted", parentId: unlisted });
  seedPost(env.__sqlite, { authorId: member.id, body: "nested under unlisted", parentId: unlistedReply });
  assert.equal((await call(env, "/api/admin/threads/" + unlisted + "/unlist", { method: "PUT", session: owner.session })).status, 200);
  const old = seedPost(env.__sqlite, { authorId: member.id, body: "old" });
  env.__sqlite.prepare("UPDATE posts SET created_at = ? WHERE id = ?").run(now() - 30 * 24 * 60 * 60, old);

  const forMember = (await aboutJson(await about(env, member))).stats;
  // members: owner, admin, member (the banned author is left out).
  assert.deepEqual(forMember, { topics: 2, topicsWeek: 1, replies: 1, repliesWeek: 1, members: 3 });
  // Staff get the same numbers (no staff-only peek through the stats).
  assert.deepEqual((await aboutJson(await about(env, owner))).stats, forMember);
});

test("login_required on: guests get the sign-in 403, members still read it", async () => {
  const { env, owner, member } = await setup();
  await save(env, owner, "login_required", true);
  const guest = await about(env);
  assert.equal(guest.status, 403);
  assert.equal(((await guest.json()) as AboutBody).code, "sign_in_required");
  assert.equal((await about(env, member)).status, 200);
});

test("site_description: shown on the about API, kept out of the public settings", async () => {
  const { env, owner, member } = await setup();
  assert.equal((await aboutJson(await about(env, member))).description, "");
  await save(env, owner, "site_description", "  a cozy little place  ");
  assert.equal((await aboutJson(await about(env, member))).description, "a cozy little place");
  const site = (await (await call(env, "/api/site")).json()) as { settings: object };
  assert.ok(!Object.hasOwn(site.settings, "site_description"));
  const tooLong = await call(env, "/api/admin/settings", {
    method: "PUT", session: owner.session, body: { key: "site_description", value: "x".repeat(501) },
  });
  assert.equal(tooLong.status, 400);
  const member2 = await call(env, "/api/admin/settings", {
    method: "PUT", session: member.session, body: { key: "site_description", value: "mine now" },
  });
  assert.equal(member2.status, 403);
});

test("router: /about is the about route, owned by the about module, painted by pages.js", () => {
  assert.deepEqual(routeForPath("/about", ""), { name: "about" });
  assert.equal(routeModuleId("about"), "about");
  assert.equal(ROUTE_OWNERS.about, "pages");
});

test("painter: text only, staff link to profiles, empty states", async () => {
  const { makeFakeDocument } = await import("./helpers/fake-dom.ts");
  const { createAboutPage } = await import("#client/about.js");
  const document = makeFakeDocument();
  const page = createAboutPage(document, {
    name: "<b>forum</b>",
    description: "<img src=x onerror=alert(1)>",
    staff: [{ id: 1, username: "<i>boss</i>", role: "owner" }, { id: 2, username: "helper", role: "admin" }],
    stats: { topics: 3, topicsWeek: 1, replies: 5, repliesWeek: 2, members: 7 },
  });
  const description = page.querySelector(".about-description");
  assert.equal(description.textContent, "<img src=x onerror=alert(1)>");
  assert.equal(description.children.length, 0);
  const names = page.querySelectorAll(".about-staff-name");
  assert.equal(names.length, 2);
  assert.equal(names[0].textContent, "<i>boss</i>");
  assert.equal(names[0].children.length, 0);
  assert.equal(names[0].getAttribute("href"), "/users/%3Ci%3Eboss%3C%2Fi%3E");
  assert.equal(page.querySelector(".about-stats").children.length, 3);
  const empty = createAboutPage(document, { name: "x", staff: [], stats: {} });
  assert.equal(empty.querySelector(".about-description"), null);
  assert.ok(empty.querySelector(".empty-state"));
});
