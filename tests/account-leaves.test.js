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
import { applyDefaultHideProfile, handleAutoTranslateRoutes, handleHideProfileRoutes, readAutoTranslate } from "../api/core/member-prefs.js";
import { assertMaintenanceLoginAllowed, setMaintenanceCache } from "../api/core/maintenance-state.js";
import { mailConfigured, sendMail } from "../api/core/mailer.js";
import { kidAccountsActive } from "../api/core/kid-switch.js";
import { createSession } from "../api/core/auth.js";
import { profileHiddenFrom } from "../api/core/post-flags.js";
import { HttpError } from "../api/core/errors.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";

function forum(settings = {}) {
  const env = testEnv();
  env.FORUM_DB.migrate();
  for (const [key, value] of Object.entries(settings)) {
    env.FORUM_DB.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)").bind("setting." + key, typeof value === "string" ? value : JSON.stringify(value), NOW).runSync();
  }
  for (const [id, role] of [[1, "member"], [2, "admin"]]) {
    env.FORUM_DB.prepare("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, 's', 'h', ?, ?)")
      .bind(id, "u" + id, "u" + id, NOW, role).runSync();
  }
  return env;
}

async function call(env, handler, path, method, body) {
  const minted = await createSession(new Request(ORIGIN), env, 1);
  const headers = { Cookie: minted.setCookie.split(";")[0], Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "X-CSRF-Token": minted.csrfToken, "Content-Type": "application/json" };
  const request = new Request(ORIGIN + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return handler(request, env, new URL(request.url), path, method);
}

test("auto-translate switch round-trips", async () => {
  const env = forum();
  assert.equal(await readAutoTranslate(env, 1), true);
  assert.deepEqual(await (await call(env, handleAutoTranslateRoutes, "/api/me/auto-translate", "PUT", { on: false })).json(), { on: false });
  assert.equal(await readAutoTranslate(env, 1), false);
  await call(env, handleAutoTranslateRoutes, "/api/me/auto-translate", "PUT", { on: true });
  assert.equal(await readAutoTranslate(env, 1), true);
  await assert.rejects(call(env, handleAutoTranslateRoutes, "/api/me/auto-translate", "PUT", { on: "no" }), HttpError);
  assert.equal(await call(env, handleAutoTranslateRoutes, "/api/me/other", "GET"), null);
});

test("hiding a profile needs the setting and hides it from members only", async () => {
  const off = forum();
  await assert.rejects(call(off, handleHideProfileRoutes, "/api/me/hide-profile", "PUT", { hidden: true }), (e) => e.status === 403);
  const env = forum({ allow_users_to_hide_profile: true });
  assert.deepEqual(await (await call(env, handleHideProfileRoutes, "/api/me/hide-profile", "PUT", { hidden: true })).json(), { allowed: true, hidden: true });
  assert.equal(await profileHiddenFrom(env, { id: 9, role: "member" }, 1), true);
  assert.equal(await profileHiddenFrom(env, { id: 9, role: "admin" }, 1), false);
  // The shared copies can't be dropped: then the choice isn't saved either.
  env.FORUM_DB.prepare("ALTER TABLE guest_cache_gen RENAME TO guest_cache_gen_gone").runSync();
  await assert.rejects(call(env, handleHideProfileRoutes, "/api/me/hide-profile", "PUT", { hidden: false }));
  assert.equal(await profileHiddenFrom(env, { id: 9, role: "member" }, 1), true);
  assert.equal(await applyDefaultHideProfile(env, 2), false);
  assert.equal(await applyDefaultHideProfile(forum({ default_hide_profile: true }), 2), true);
});

test("maintenance lets only the stored owner sign in", async () => {
  const env = forum();
  setMaintenanceCache(true);
  try {
    await assertMaintenanceLoginAllowed(env, 2);
    await assert.rejects(assertMaintenanceLoginAllowed(env, 1), (e) => e instanceof HttpError && e.status === 503);
    await assertMaintenanceLoginAllowed(env, null);
  } finally {
    setMaintenanceCache(false);
  }
  await assertMaintenanceLoginAllowed(env, 1);
});

test("mail stays inert until configured and never throws", async () => {
  assert.equal(mailConfigured({}), false);
  assert.equal(await sendMail({}, { to: "a@b.test", subject: "s", text: "t" }), false);
  const sent = [];
  const env = { RESEND_API_KEY: "k", MAIL_FROM: "forum@b.test", MAIL_FETCH: async (url, init) => (sent.push(JSON.parse(init.body)), new Response("{}")) };
  assert.equal(await sendMail(env, { to: "a@b.test", subject: "s", text: "t" }), true);
  assert.deepEqual(sent[0].to, ["a@b.test"]);
  assert.equal(await sendMail({ ...env, MAIL_FETCH: async () => { throw new Error("down"); } }, { to: "a", subject: "s", text: "t" }), false);
});

test("kid accounts need the switch, mail and an inbox", async () => {
  assert.equal(await kidAccountsActive(forum({ kid_accounts_enabled: true })), false);
  const env = forum({ kid_accounts_enabled: true, kid_consent_inbox: "forms@b.test" });
  assert.equal(await kidAccountsActive(env), false);
  assert.equal(await kidAccountsActive({ ...env, RESEND_API_KEY: "k", MAIL_FROM: "f@b.test", FORUM_DB: env.FORUM_DB }), true);
});
