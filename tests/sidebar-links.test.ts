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


// Custom menu links (Discourse-parity G4, module custom-sidebar-sections):
// off by default (404), community links are staff-only, "my links" are
// private to each member, both lists are capped inside the INSERT, hrefs are
// only forum paths or https URLs, nobody removes another member's links, the
// rows ride the export, and the menus draw them as plain text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import type { ForgedSession } from "./helpers/seed.ts";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";
import { MAX_MY_LINKS, SIDEBAR_LINKS_MODULE, parseLinkHref, parseLinkLabel } from "../api/sidebar-links.ts";
import { buildExport } from "../api/export.ts";
import { createMenuLinkGroups, readMenuLinks, safeMenuHref } from "#client/sidebar-links.js";

interface Person { id: number; name: string; session: ForgedSession }
interface LinksBody { community: { id: number; label: string; href: string }[]; mine: { id: number }[] | null; canManageCommunity: boolean }
let counter = 0;
async function person(env: TestEnv, role = "member"): Promise<Person> {
  counter += 1;
  const name = "sl" + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username: name, role });
  return { id, name, session: forgeSession(env.__sqlite, id) };
}
const add = (env: TestEnv, who: Person, scope: string, label: string, href: string) =>
  call(env, "/api/sidebar-links", { method: "POST", session: who.session, body: { scope, label, href } });
const remove = (env: TestEnv, who: Person, id: number) =>
  call(env, "/api/sidebar-links/" + id, { method: "DELETE", session: who.session });
const read = async (env: TestEnv, who: Person | null): Promise<LinksBody> => {
  const res = await call(env, "/api/sidebar-links", who ? { session: who.session } : {});
  assert.equal(res.status, 200);
  return (await res.json()) as LinksBody;
};

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const mod = await person(env, "moderator");
  const ann = await person(env);
  const bob = await person(env);
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: SIDEBAR_LINKS_MODULE, value: true } });
    assert.equal(res.status, 200, await res.clone().text());
  }
  return { env, owner, mod, ann, bob };
}

test("menu links: off by default, every route answers 404", async () => {
  const { env, ann } = await setup({ on: false });
  assert.equal((await call(env, "/api/sidebar-links", { session: ann.session })).status, 404);
  assert.equal((await add(env, ann, "mine", "x", "/c/general")).status, 404);
  assert.equal((await remove(env, ann, 1)).status, 404);
});

test("menu links: href and label parsing keeps only forum paths and clean https URLs", () => {
  for (const bad of ["//evil.example", "javascript:alert(1)", "http://plain.example", "/\\evil", "/a b", "https://u:p@x.example/",
    "data:text/html,hi", "", " ", "/x\"y", "/x<y", "https://", 42, null]) {
    assert.equal(parseLinkHref(bad), null, String(bad));
  }
  assert.equal(parseLinkHref("/c/general?x=1#y"), "/c/general?x=1#y");
  assert.equal(parseLinkHref(" https://example.com/docs "), "https://example.com/docs");
  assert.equal(parseLinkHref("/" + "a".repeat(400)), null);
  assert.equal(parseLinkLabel("  game   dev "), "game dev");
  assert.equal(parseLinkLabel("x".repeat(41)), null);
  assert.equal(parseLinkLabel("a\u0007b"), null);
  assert.equal(parseLinkLabel(""), null);
});

test("menu links: members keep their own private list, capped", async () => {
  const { env, ann, bob } = await setup();
  const res = await add(env, ann, "mine", "my drafts", "/c/drafts");
  assert.equal(res.status, 201);
  const mine = await read(env, ann);
  assert.deepEqual(mine.mine?.length, 1);
  assert.equal(mine.canManageCommunity, false);
  assert.deepEqual((await read(env, bob)).mine, [], "bob never sees ann's links");
  for (let i = 1; i < MAX_MY_LINKS; i += 1) assert.equal((await add(env, ann, "mine", "l" + i, "/c/l" + i)).status, 201);
  assert.equal((await add(env, ann, "mine", "one more", "/c/more")).status, 409, "the cap holds");
  assert.equal((await add(env, ann, "mine", "bad", "javascript:alert(1)")).status, 400);
  assert.equal((await add(env, ann, "nowhere", "bad", "/c/x")).status, 400);
});

test("menu links: community links are staff-only, and nobody removes someone else's link", async () => {
  const { env, mod, ann, bob } = await setup();
  assert.equal((await add(env, ann, "community", "rules", "/rules")).status, 403);
  const made = await add(env, mod, "community", "rules", "/rules");
  assert.equal(made.status, 201);
  const communityId = Number(((await made.json()) as { id: number }).id);
  const guest = await read(env, null);
  assert.deepEqual(guest.community.map((link) => link.label), ["rules"]);
  assert.equal(guest.mine, null, "guests have no personal list");
  assert.equal((await read(env, mod)).canManageCommunity, true);

  assert.equal((await remove(env, ann, communityId)).status, 404, "members can't remove community links");
  const annLink = Number(((await (await add(env, ann, "mine", "mine", "/c/mine")).json()) as { id: number }).id);
  assert.equal((await remove(env, mod, annLink)).status, 404, "staff can't touch a member's private links");
  assert.equal((await remove(env, bob, annLink)).status, 404);
  assert.equal((await remove(env, ann, annLink)).status, 200);
  assert.equal((await remove(env, mod, communityId)).status, 200);
  assert.deepEqual((await read(env, null)).community, []);
});

test("menu links: personal links ride the export", async () => {
  const { env, ann } = await setup();
  assert.equal((await add(env, ann, "mine", "docs", "https://example.com/docs")).status, 201);
  const exported = (await buildExport(env, ann.id)) as unknown as { menuLinks: { label: string; href: string }[] };
  assert.deepEqual(exported.menuLinks.map((row) => [row.label, row.href]), [["docs", "https://example.com/docs"]]);
});

test("menu links client: unsafe hrefs dropped, community before mine, labels as text, external links marked", () => {
  assert.equal(safeMenuHref("//evil"), null);
  assert.equal(safeMenuHref("javascript:x"), null);
  assert.equal(safeMenuHref("http://x"), null);
  assert.equal(safeMenuHref("/c/x"), "/c/x");
  const links = readMenuLinks({
    community: [{ id: 1, label: "<img src=x onerror=alert(1)>", href: "https://example.com" }, { id: 2, label: "bad", href: "//evil" }],
    mine: [{ id: 3, label: "drafts", href: "/c/drafts" }],
    canManageCommunity: false, max: { community: 20, mine: 10 },
  });
  assert.equal(links.community.length, 1, "the unsafe row is dropped");
  const doc = makeFakeDocument() as unknown as Parameters<typeof createMenuLinkGroups>[0];
  const groups = createMenuLinkGroups(doc, "header", links) as unknown as FakeNode[];
  assert.deepEqual(groups.map((group) => group.className), [
    "nav-group nav-group-links nav-group-links-community", "nav-group nav-group-links nav-group-links-mine"]);
  const anchors: FakeNode[] = [];
  const walk = (node: FakeNode): void => {
    if (node.tagName === "A") anchors.push(node);
    assert.notEqual(node.tagName, "IMG", "no element parsed out of a label");
    for (const child of node.children) walk(child);
  };
  groups.forEach(walk);
  assert.equal(anchors.length, 2);
  assert.equal(anchors[0]?.rel, "noopener noreferrer nofollow");
  assert.equal(anchors[0]?.getAttribute("data-app-link"), null);
  assert.equal(anchors[1]?.getAttribute("data-app-link"), "");
  assert.ok(String(anchors[0]?.textContent).includes("<img src=x onerror=alert(1)>"));
  assert.deepEqual(createMenuLinkGroups(doc, "header", null), []);
});
