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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Top menu (Discourse-parity G5): top_menu orders the feed chips and
// default_homepage picks what a bare "/" opens on. Off by default, client
// only; Discourse's names and defaults.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { cleanTopMenu, homepageView, topMenuItems } from "../public/js/top-menu.js";
import { createFeedViews, effectiveFeedView, topMenuFor } from "../public/js/feed-views.js";

const DISCOURSE_DEFAULT = "latest|new|unread|hot|categories";

// A fake page: modulesOn rides meta site-modules-on, settings meta site-settings.
function page(modulesOn, settings = {}) {
  const doc = makeFakeDocument();
  doc.querySelector = (selector) => {
    if (selector === 'meta[name="site-modules-on"]') return modulesOn === null ? null : { getAttribute: () => modulesOn, content: modulesOn };
    if (selector.includes("site-settings")) return { getAttribute: () => JSON.stringify(settings) };
    return null;
  };
  return doc;
}
const chips = (nav) => Array.from(nav.querySelectorAll("a")).map((a) => ({ href: a.href, current: a.getAttribute("aria-current") === "page" }));

test("cleanTopMenu keeps Discourse names in order, drops junk and repeats", () => {
  assert.equal(cleanTopMenu(DISCOURSE_DEFAULT), DISCOURSE_DEFAULT);
  assert.equal(cleanTopMenu(" Latest | NEW |new|<b>|bookmarks||posted "), "latest|new|bookmarks|posted");
  assert.equal(cleanTopMenu("javascript:alert(1)|top"), "top");
  assert.equal(cleanTopMenu(null), "");
  assert.equal(cleanTopMenu(Array.from({ length: 30 }, (_, i) => "item_" + "abcdefghijklmnopqrstuvwxyzabcd"[i]).join("|")).split("|").length, 20);
});

test("topMenuItems shows what this forum has; members-only items hide from guests", () => {
  assert.deepEqual(topMenuItems(DISCOURSE_DEFAULT, true), ["latest", "new"]);
  assert.deepEqual(topMenuItems("new|bookmarks|latest|posted", true), ["new", "bookmarks", "latest", "posted"]);
  assert.deepEqual(topMenuItems("new|bookmarks|latest|posted", false), ["new", "latest"]);
  assert.deepEqual(topMenuItems("bookmarks|hot", true), ["latest", "new", "bookmarks"], "never without a feed chip");
  assert.deepEqual(topMenuItems("", false), ["latest", "new"]);
});

test("homepageView: default_homepage wins, else the first feed view in top_menu", () => {
  assert.equal(homepageView(DISCOURSE_DEFAULT, ""), "latest");
  assert.equal(homepageView("hot|new|latest", ""), "new");
  assert.equal(homepageView("new|latest", "latest"), "latest");
  assert.equal(homepageView("latest", "new"), "new");
  assert.equal(homepageView("bookmarks|categories", ""), "latest", "members-only or missing pages never become home");
  assert.equal(homepageView("latest", "bookmarks"), "latest");
});

test("server: settings keep Discourse's defaults and clean what's saved", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const id = await seedUser(env.__sqlite, { username: "tmowner", role: "admin" });
  const session = forgeSession(env.__sqlite, id);
  const put = (key, value) => call(env, "/api/admin/settings", { method: "PUT", session, body: { key, value } });
  const list = await (await call(env, "/api/admin/settings", { session })).json();
  const rows = JSON.stringify(list);
  assert.ok(rows.includes(DISCOURSE_DEFAULT));
  assert.equal((await put("top_menu", " Latest | NEW |<b>|bookmarks")).status, 200);
  const stored = env.__sqlite.prepare("SELECT value FROM site_settings WHERE key = 'setting.top_menu'").get();
  assert.equal(stored.value, "latest|new|bookmarks");
  assert.equal((await put("default_homepage", "new")).status, 200);
  assert.equal((await put("default_homepage", "hot")).status, 400);
  assert.equal((await put("default_homepage", "")).status, 200);
  assert.equal((await put("top-menu", true)).status, 200, "the module switch");
});

test("module off: the chips stay exactly Active + Newest", () => {
  const doc = page(null, { top_menu: "new|bookmarks", default_homepage: "new" });
  assert.equal(topMenuFor(doc, true, true), null);
  assert.deepEqual(chips(createFeedViews(doc, "/", undefined, null)), [{ href: "/", current: true }, { href: "/?view=new", current: false }]);
  assert.equal(effectiveFeedView(undefined, null), undefined);
});

test("module on: order, members-only chips, and Newest as the home page", () => {
  const settings = { top_menu: "new|bookmarks|latest|posted|hot", default_homepage: "" };
  const member = topMenuFor(page("top-menu", settings), true, true);
  assert.deepEqual(member, { items: ["new", "bookmarks", "latest", "posted"], home: "new" });
  assert.deepEqual(chips(createFeedViews(page("top-menu", settings), "/", undefined, member)), [
    { href: "/?view=new", current: true }, { href: "/bookmarks", current: false },
    { href: "/?view=latest", current: false }, { href: "/mine", current: false },
  ]);
  assert.equal(effectiveFeedView(undefined, member), "new");
  assert.equal(effectiveFeedView("latest", member), undefined, "?view=latest fetches the default order");
  assert.deepEqual(chips(createFeedViews(page("top-menu", settings), "/", "latest", member)).map((c) => c.current), [false, false, true, false]);
  const guest = topMenuFor(page("top-menu", settings), false, true);
  assert.deepEqual(guest.items, ["new", "latest"]);
});

test("module on, category feeds: only Active and Newest, always opening on Active", () => {
  const menu = topMenuFor(page("top-menu", { top_menu: "new|bookmarks|latest", default_homepage: "new" }), true, false);
  assert.deepEqual(menu, { items: ["new", "latest"], home: "latest" });
  assert.deepEqual(chips(createFeedViews(makeFakeDocument(), "/c/help", undefined, menu)), [
    { href: "/c/help?view=new", current: false }, { href: "/c/help", current: true },
  ]);
});
