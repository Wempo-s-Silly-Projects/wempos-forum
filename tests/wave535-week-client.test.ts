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

// v5.35 client: the "New 👋" chip and the showcase gallery. (The /week page, the home "Newest members" list and the
// staff picks that shipped with them were removed 2026-12-15; the tests below
// pin that they stay gone.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routeForPath } from "#client/router.js";
import { createPostCard } from "#client/render.js";
import { createShowcaseGallery } from "#client/traditions.js";
import { asFake, countByClass, makeFakeDocument, type FakeNode } from "./helpers/fake-dom.ts";

const source = (path: string) => readFileSync(new URL("../public/js/" + path, import.meta.url), "utf8");

test("/week is gone: no route, so the worker answers an honest 404", () => {
  assert.deepEqual(routeForPath("/week"), { name: "not-found" });
  assert.deepEqual(routeForPath("/week/extra"), { name: "not-found" });
});

test("New chip: a new author's card carries it, an older author's does not", () => {
  const card = (isNew: boolean | undefined) => asFake(createPostCard({
    id: 5, body: "hi", createdAt: "2026-11-21T00:00:00Z", visibility: "public",
    author: { id: 2, username: "ann", role: null, ...(isNew === undefined ? {} : { isNew }) },
  }, makeFakeDocument(), null));
  assert.equal(countByClass(card(true), "role-badge-new"), 1);
  assert.equal(countByClass(card(false), "role-badge-new"), 0);
  assert.equal(countByClass(card(undefined), "role-badge-new"), 0);
});

test("no staff-pick control: staff on a public showcase root get no pick button", () => {
  const post = { id: 9, body: "b", createdAt: "2026-11-21T00:00:00Z", visibility: "public",
    board: "showcase", parent: null, author: { id: 2, username: "ann", role: null } };
  const actionsOf = (node: FakeNode, out: string[] = []): string[] => {
    if (node.dataset?.action) out.push(node.dataset.action);
    for (const child of node.childNodes || []) actionsOf(child as FakeNode, out);
    return out;
  };
  const staff = { id: 1, username: "boss", role: "owner" };
  assert.ok(!actionsOf(asFake(createPostCard(post, makeFakeDocument(), staff))).some((a) => a.startsWith("staff-")));
});

test("the showcase gallery shows every item once, with no staff-pick tile", () => {
  const items = [{ id: 2, body: "two", authorName: "b", image: { id: "i2", version: "v1" } },
    { id: 1, body: "one", authorName: "a", image: { id: "i1", version: "v1" } }];
  const grid = createShowcaseGallery(makeFakeDocument(), items);
  assert.equal(countByClass(grid, "gallery-tile"), 2);
  assert.equal(countByClass(grid, "staff-pick-tile"), 0);
  assert.equal(countByClass(createShowcaseGallery(makeFakeDocument(), []), "empty-state"), 1);
});

test("wiring: nothing renders or links /week or newest members, no staff-pick wiring left", () => {
  for (const path of ["app.js", "routes/pages.js", "routes/feed.js", "nav-items.js", "route-modules.js", "router.js"]) {
    assert.doesNotMatch(source(path), /renderWeekRoute|\/api\/week|"\/week"|createWeekLink|week\.js/, path);
  }
  const feed = source("routes/feed.js");
  assert.doesNotMatch(feed, /\/api\/members\/newest|newest-members|home-highlights/);
  const admin = source("routes/admin.js");
  assert.doesNotMatch(admin, /staff-pick|staffPick|StaffPick/);
});
