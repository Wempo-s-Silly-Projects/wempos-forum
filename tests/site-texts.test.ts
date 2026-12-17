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

// Customise text (Discourse-parity G2, module site-texts): off by default;
// owner-only writes; plain text only, keeps the original's {placeholders} on
// the desk; capped at MAX_SITE_TEXTS rows inside the insert; the public GET
// hands pages the overrides plus the English ones as a fallback.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { MAX_SITE_TEXTS, SITE_TEXTS_MODULE, parseLocale, parseTextKey, parseTextValue, siteTextKey } from "../api/site-texts.ts";
import { mergeSiteTexts } from "../src/client/i18n.ts";
import { placeholderDiff, placeholders, readOverrides, samePlaceholders, searchTexts } from "../src/client/desk/site-texts.ts";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const username = "st" + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username, role });
  return { id, username, session: forgeSession(env.__sqlite, id) };
}
const ADMIN = "/api/admin/site-texts";
const save = (env: TestEnv, who: { session: ForgedSession }, body: unknown) => call(env, ADMIN, { method: "PUT", session: who.session, body });
const reset = (env: TestEnv, who: { session: ForgedSession }, locale: string, key: string) => call(env, ADMIN + "?locale=" + locale + "&key=" + encodeURIComponent(key), { method: "DELETE", session: who.session });

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const admin = await person(env, "moderator");
  const member = await person(env);
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: SITE_TEXTS_MODULE, value: true } });
    assert.equal(res.status, 200);
  }
  return { env, owner, admin, member };
}

test("off by default: both site-texts routes are a 404", async () => {
  const { env, owner } = await setup({ on: false });
  assert.equal((await call(env, "/api/site-texts?locale=en")).status, 404);
  assert.equal((await save(env, owner, { locale: "en", key: "nav.home", value: "hi" })).status, 404);
});

test("only the owner can list or change the site's text", async () => {
  const { env, admin, member } = await setup();
  for (const who of [admin, member]) {
    assert.equal((await save(env, who, { locale: "en", key: "nav.home", value: "hi" })).status, 403);
    assert.equal((await call(env, ADMIN, { session: who.session })).status, 403);
    assert.equal((await reset(env, who, "en", "nav.home")).status, 403);
  }
});

test("save, read back publicly with the english fallback, then reset", async () => {
  const { env, owner } = await setup();
  assert.equal((await save(env, owner, { locale: "en", key: "nav.home", value: "  front porch  " })).status, 200);
  assert.equal((await save(env, owner, { locale: "es", key: "nav.home", value: "el porche" })).status, 200);
  assert.equal((await save(env, owner, { locale: "en", key: "nav.home", value: "the porch" })).status, 200);
  const es = await call(env, "/api/site-texts?locale=es");
  assert.equal(es.status, 200);
  assert.match(es.headers.get("cache-control") ?? "", /max-age=300/);
  assert.deepEqual(await es.json(), { locale: "es", texts: { "nav.home": "el porche" }, fallback: { "nav.home": "the porch" } });
  const en = await (await call(env, "/api/site-texts?locale=en")).json();
  assert.deepEqual(en, { locale: "en", texts: { "nav.home": "the porch" }, fallback: { "nav.home": "the porch" } });
  const junk = (await (await call(env, "/api/site-texts?locale=<script>")).json()) as { locale: string };
  assert.equal(junk.locale, "en");
  const list = (await (await call(env, ADMIN, { session: owner.session })).json()) as { texts: unknown };
  assert.deepEqual(list.texts, [{ locale: "en", key: "nav.home", value: "the porch" }, { locale: "es", key: "nav.home", value: "el porche" }]);
  assert.equal((await reset(env, owner, "es", "nav.home")).status, 200);
  assert.equal((await reset(env, owner, "es", "nav.home")).status, 404);
  assert.deepEqual(((await (await call(env, "/api/site-texts?locale=es")).json()) as { texts: unknown }).texts, {});
});

test("bad languages, names and values are refused", async () => {
  const { env, owner } = await setup();
  const bad = [
    { locale: "english!", key: "nav.home", value: "x" },
    { locale: "en", key: "../etc", value: "x" },
    { locale: "en", key: "nav.home", value: "" },
    { locale: "en", key: "nav.home", value: "a\u0000b" },
    { locale: "en", key: "nav.home", value: "x".repeat(1001) },
    { locale: "en", key: "nav.home", value: 5 },
  ];
  for (const body of bad) assert.equal((await save(env, owner, body)).status, 400, JSON.stringify(body).slice(0, 60));
  assert.equal(parseLocale("zh-Hant"), "zh-Hant");
  assert.equal(parseLocale("sr-Latn"), "sr-Latn");
  assert.equal(parseTextKey("siteTexts.original"), "siteTexts.original");
  assert.equal(parseTextKey("1abc"), null);
  assert.equal(parseTextValue("two\nlines\tok"), "two\nlines\tok");
  // HTML is kept as literal text: pages paint it with textContent.
  assert.equal(parseTextValue("<b>hi</b>"), "<b>hi</b>");
});

test("the cap is enforced inside the insert; editing an existing one still works", async () => {
  const { env, owner } = await setup();
  const insert = env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 0)");
  for (let i = 0; i < MAX_SITE_TEXTS; i += 1) insert.run(siteTextKey("en", "k" + i), "v");
  const full = await save(env, owner, { locale: "en", key: "nav.home", value: "one too many" });
  assert.equal(full.status, 409);
  assert.match(((await full.json()) as { error: string }).error, /500/);
  assert.equal((await save(env, owner, { locale: "en", key: "k7", value: "still editable" })).status, 200);
  assert.equal(env.__sqlite.prepare("SELECT value FROM site_settings WHERE key = ?").get(siteTextKey("en", "k7"))?.value, "still editable");
});

test("client: overrides lay over the built-in strings without touching them", () => {
  const base = Object.freeze({ "nav.home": "home", "nav.boards": "boards" });
  const merged = mergeSiteTexts(base, { "nav.home": "porch" });
  assert.deepEqual(merged, { "nav.home": "porch", "nav.boards": "boards" });
  assert.equal(base["nav.home"], "home");
});

test("client: the desk editor's placeholder guard, search and list reader", () => {
  assert.deepEqual(placeholders("hi {name}, {count} new {name}"), ["count", "name"]);
  assert.equal(samePlaceholders("by {author}", "written by {author}"), true);
  assert.equal(samePlaceholders("by {author}", "by somebody"), false);
  assert.equal(samePlaceholders("by {author}", "by {author} {extra}"), false);
  assert.deepEqual(placeholderDiff("{a} and {b}", "{a} and {c}"), ["b", "c"]);
  const table = { "nav.home": "home", "nav.boards": "boards", "post.reply": "reply" };
  assert.deepEqual(searchTexts(table, {}, "BOARD"), ["nav.boards"]);
  assert.deepEqual(searchTexts(table, { "post.reply": "answer back" }, "answer"), ["post.reply"]);
  assert.deepEqual(searchTexts(table, {}, "   "), []);
  assert.deepEqual(searchTexts(table, {}, "nav", 1), ["nav.home"]);
  assert.deepEqual(readOverrides({ texts: [{ locale: "en", key: "a", value: "b" }, { locale: "en", key: 3 }, null] }), [{ locale: "en", key: "a", value: "b" }]);
  assert.deepEqual(readOverrides(null), []);
});
