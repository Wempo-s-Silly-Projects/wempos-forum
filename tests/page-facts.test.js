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

// What a page knows about its own forum from the metas in its head.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { MODULES } from "../api/core/modules.js";
import { guestMustSignIn, pageModuleOn } from "../public/js/core/site.js";
import { MODULE_PAGES, OPT_IN_PAGE_MODULES } from "../public/js/shared/routes.js";

function page(metas, origin = "https://forum.test") {
  globalThis.document = { querySelector: (selector) => ({ content: metas[/name="([^"]+)"/.exec(selector)[1]] ?? "" }) };
  globalThis.location = { origin };
}

afterEach(() => {
  delete globalThis.document;
  delete globalThis.location;
});

test("a page of an opt-in feature is there only once the owner switched it on", () => {
  page({ "site-modules-off": "search", "site-modules-on": "top-lists" });
  assert.deepEqual(["search", "about", "top-lists", "user-directory"].map(pageModuleOn), [false, true, true, false]);
});

test("the search page is there on a forum with ready pages, whatever the module says", () => {
  page({ "site-modules-off": "search,about", "ready-pages": "1" });
  assert.deepEqual(["search", "about"].map(pageModuleOn), [true, false]);
});

test("the list of opt-in pages says what the server's list says", () => {
  const optIn = Object.values(MODULE_PAGES).filter((id) => MODULES.find((module) => module.id === id).optIn);
  assert.deepEqual([...OPT_IN_PAGE_MODULES].sort(), optIn.sort());
});

test("on a members-only forum a guest may open the admin panel's door on its own host, nowhere else", () => {
  const metas = { "site-settings": '{"login_required":true}', "admin-origin": "https://admin.forum.test" };
  page(metas, "https://admin.forum.test");
  assert.deepEqual([guestMustSignIn("admin", null), guestMustSignIn("home", null)], [false, true]);
  page(metas);
  assert.deepEqual([guestMustSignIn("admin", null), guestMustSignIn("signin", null), guestMustSignIn("home", { id: 1 })], [true, false, false]);
});
