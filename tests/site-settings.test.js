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

import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../worker.js";
import { createSession } from "../api/core/auth.js";
import { MAX_SITE_TEXTS } from "../api/site-texts.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";
const [OWNER, ADMIN] = [1, 2];
const SETTINGS = "/api/admin/settings";
const TEXTS = "/api/admin/site-texts";

async function forum(vars) {
  const env = testEnv(vars);
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  for (const [id, name, role] of [[OWNER, "Olu", "admin"], [ADMIN, "Mia", "moderator"]]) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role, totp_enabled) VALUES (?, ?, ?, 's', 'h', ?, ?, 1)",
      id, name, name.toLowerCase(), NOW, role);
  }
  const as = async (userId) => {
    const { setCookie, csrfToken } = await createSession(new Request(ORIGIN), env, userId);
    const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", Cookie: setCookie.split(";")[0], "X-CSRF-Token": csrfToken };
    return async (path, method = "GET", body = undefined) => {
      const response = await worker.fetch(new Request(ORIGIN + path, { method, headers, body: body && JSON.stringify(body) }), env, {});
      return { status: response.status, ...(await response.json()) };
    };
  };
  return { run, owner: await as(OWNER), admin: await as(ADMIN), guest: await as(null) };
}

const rowOf = (page, key) => page.settings.find((row) => row.key === key);

test("the owner changes a setting, saves it again unchanged, and resets it", async () => {
  const { owner, admin, guest } = await forum();
  const key = "allow_users_to_hide_profile";
  const before = rowOf(await owner(SETTINGS), key);
  assert.equal(before.changed, false);
  for (let i = 0; i < 2; i++) {
    const saved = await owner(SETTINGS, "PUT", { key, value: !before.default });
    assert.deepEqual([saved.status, rowOf(saved, key).value, rowOf(saved, key).changed], [200, !before.default, true]);
  }
  for (let i = 0; i < 2; i++) assert.equal(rowOf(await owner(SETTINGS, "PUT", { key, reset: true }), key).changed, false);
  for (const who of [admin, guest]) assert.ok([401, 403].includes((await who(SETTINGS, "PUT", { key, value: true })).status));
});

test("a double-clicked reset works both times", async () => {
  const { owner } = await forum();
  const [key, id] = ["allow_users_to_hide_profile", "site-texts"];
  await owner(SETTINGS, "PUT", { key, value: true });
  await owner(SETTINGS, "PUT", { key: id, value: true });
  for (const one of [key, id]) {
    const both = await Promise.all([1, 2].map(() => owner(SETTINGS, "PUT", { key: one, reset: true })));
    assert.deepEqual(both.map(({ status }) => status), [200, 200]);
  }
});

test("a module switch shows on /api/site; one set on the server is locked", async () => {
  const { owner, guest } = await forum({ MODULE_POLLS: "off" });
  assert.ok(!(await guest("/api/site")).modules.includes("site-texts"));
  assert.equal((await owner(SETTINGS, "PUT", { key: "site-texts", value: true })).status, 200);
  assert.ok((await guest("/api/site")).modules.includes("site-texts"));
  assert.equal(rowOf(await owner(SETTINGS), "polls").locked, true);
  assert.equal((await owner(SETTINGS, "PUT", { key: "polls", value: true })).status, 400);
});

test("with login required, a signed-out visitor is refused and a member still gets the settings", async () => {
  const { owner, admin, guest } = await forum();
  await owner(SETTINGS, "PUT", { key: "login_required", value: true });
  assert.equal((await guest("/api/site")).status, 403);
  assert.equal((await admin("/api/site")).settings.login_required, true);
});

test("a changed text is served with the English fallback, and only the owner writes", async () => {
  const { owner, admin, guest } = await forum();
  assert.equal((await guest("/api/site-texts")).status, 404);
  await owner(SETTINGS, "PUT", { key: "site-texts", value: true });
  await owner(TEXTS, "PUT", { locale: "en", key: "nav.home", value: " start " });
  await owner(TEXTS, "PUT", { locale: "fr", key: "nav.home", value: "<b>accueil</b>" });
  const { texts, fallback } = await guest("/api/site-texts?locale=fr");
  assert.deepEqual([texts, fallback], [{ "nav.home": "<b>accueil</b>" }, { "nav.home": "start" }]);
  assert.equal((await admin(TEXTS, "PUT", { locale: "en", key: "nav.home", value: "x" })).status, 403);
  assert.equal((await owner(TEXTS, "PUT", { locale: "en", key: "nav.home", value: "a\u0000b" })).status, 400);
  assert.equal((await owner(TEXTS + "?locale=fr&key=nav.home", "DELETE")).status, 200);
  assert.equal((await owner(TEXTS + "?locale=fr&key=nav.home", "DELETE")).status, 404);
});

test("at the text limit, a new one is refused and an old one can still change", async () => {
  const { owner, run } = await forum();
  await owner(SETTINGS, "PUT", { key: "site-texts", value: true });
  for (let i = 0; i < MAX_SITE_TEXTS; i++) run("INSERT INTO site_settings (key, value, updated_at) VALUES (?, 'x', ?)", "site_text.en.k" + i, NOW);
  assert.equal((await owner(TEXTS, "PUT", { locale: "en", key: "extra", value: "x" })).status, 409);
  assert.equal((await owner(TEXTS, "PUT", { locale: "en", key: "k3", value: "new" })).status, 200);
});
