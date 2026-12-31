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
import { guestApiAllowed, loginRequiredAgentResponse, privateWhenLoginRequired, requireLoginForApi, settingsForVisitor } from "../api/core/login-required.js";
import { giveSignupSlotBack, takeSignupSlot } from "../api/core/signup-ip-cap.js";
import { forgetSettingStates } from "../api/core/settings.js";
import { createSession, SESSION_COOKIE } from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const req = (cookie) => new Request("https://forum.test/api/posts", { headers: { "CF-Connecting-IP": "203.0.113.9", ...(cookie ? { Cookie: cookie } : {}) } });

function forum(settings = {}) {
  const env = testEnv();
  env.FORUM_DB.migrate();
  for (const [key, value] of Object.entries(settings)) {
    env.FORUM_DB.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)").bind("setting." + key, typeof value === "string" ? value : JSON.stringify(value), NOW).runSync();
  }
  env.FORUM_DB.prepare("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (1, 'ann', 'ann', 's', 'h', ?)").bind(NOW).runSync();
  return env;
}

test("the gate is open while login_required is off", async () => {
  const env = forum();
  await requireLoginForApi(req(), env, "/api/posts");
  assert.equal(await loginRequiredAgentResponse(req(), env, "/llms.txt"), null);
});

test("guests get the coded 403 except on the sign-in calls; members pass", async () => {
  const env = forum({ login_required: true });
  await assert.rejects(requireLoginForApi(req(), env, "/api/posts"), (e) => e instanceof HttpError && e.status === 403);
  await requireLoginForApi(req(), env, "/api/auth/login");
  assert.equal(guestApiAllowed("/api/legal/terms"), true);
  assert.equal(guestApiAllowed("/api/experiments"), true, "sign-up asks whether it needs a code");
  assert.equal(guestApiAllowed("/api/experiments/open-signups/seen"), false);
  assert.equal(guestApiAllowed("/api/posts"), false);
  const minted = await createSession(req(), env, 1);
  await requireLoginForApi(req(minted.setCookie.split(";")[0]), env, "/api/posts");
  assert.ok(minted.setCookie.startsWith(SESSION_COOKIE));
  const agent = await loginRequiredAgentResponse(req(), env, "/llms.txt");
  assert.equal(agent.status, 403);
  assert.equal(await loginRequiredAgentResponse(req(), env, "/mcp", false, async () => true), null);
});

test("public responses turn private and guests see only the sign-up settings", async () => {
  const env = forum({ login_required: true });
  const out = await privateWhenLoginRequired(new Response("x", { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } }), req(), env);
  assert.equal(out.headers.get("Cache-Control"), "private, max-age=60");
  assert.match(out.headers.get("Vary"), /Cookie/);
  const visible = await settingsForVisitor(req(), env, { login_required: true, global_notice: "secret", tos_url: "", min_password_length: 12 });
  assert.deepEqual(visible, { login_required: true, tos_url: "", min_password_length: 12 });
});

test("the signup cap counts per network per day and gives slots back", async () => {
  const env = forum();
  assert.equal(await takeSignupSlot(env, req()), null);
  const capped = forum({ max_new_accounts_per_registration_ip: 1 });
  const first = req();
  const key = await takeSignupSlot(capped, first);
  assert.match(key, /^signup_ip\.\d{4}-\d{2}-\d{2}\./);
  const second = req();
  assert.equal(await takeSignupSlot(capped, second), false);
  await giveSignupSlotBack(capped, key);
  const third = req();
  forgetSettingStates(third);
  assert.equal(await takeSignupSlot(capped, third), key);
});
