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
import { giveInviteUseBack, handleInviteCodeRoutes, takeInviteUse } from "../api/invite-codes.js";
import { handleInviteRoutes, invitedBy } from "../api/invites.js";
import { handleWelcomeRoutes, isNewMember, sendWelcomeMessage } from "../api/welcome.js";
import { unreadCount } from "../api/notifications.js";
import { createSession } from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";

function forum(settings = {}) {
  const env = testEnv();
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  for (const [key, value] of Object.entries(settings)) run("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)", "setting." + key, typeof value === "string" ? value : JSON.stringify(value), NOW);
  for (const [id, name, role, age] of [[1, "ann", "member", 30], [2, "boss", "moderator", 60], [3, "newbie", "member", 0]]) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, 's', 'h', ?, ?)", id, name, name, NOW - age * 86400, role);
  }
  run("UPDATE users SET totp_enabled = 1 WHERE role IN ('moderator', 'admin')");
  return { env, run };
}

async function call(handler, env, userId, path, method, body) {
  const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.5" };
  if (userId) {
    const minted = await createSession(new Request(ORIGIN), env, userId);
    Object.assign(headers, { Cookie: minted.setCookie.split(";")[0], "X-CSRF-Token": minted.csrfToken });
  }
  const request = new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return (await handler(request, env, new URL(request.url), path, method)).json();
}

test("invite codes: staff make them, uses run out, a banned issuer's codes stop working", async () => {
  const { env, run } = forum();
  await assert.rejects(call(handleInviteCodeRoutes, env, 1, "/api/admin/invite-codes", "POST", {}), (e) => e instanceof HttpError && e.status === 403);
  await assert.rejects(call(handleInviteCodeRoutes, env, 2, "/api/admin/invite-codes", "POST", { uses: 99 }), (e) => e.status === 400);
  const made = await call(handleInviteCodeRoutes, env, 2, "/api/admin/invite-codes", "POST", { uses: 1 });
  const key = await takeInviteUse(env, made.code);
  assert.ok(key);
  assert.equal(await takeInviteUse(env, made.code), null);
  await giveInviteUseBack(env, key);
  const { codes } = await call(handleInviteCodeRoutes, env, 2, "/api/admin/invite-codes", "GET");
  assert.deepEqual([codes.length, codes[0].left, codes[0].by], [1, 1, "boss"]);
  run("INSERT INTO bans (user_id, reason, created_at) VALUES (2, 'x', ?)", NOW);
  assert.equal(await takeInviteUse(env, made.code), null);
  assert.equal(await takeInviteUse(env, "short"), null);
});

test("a new member claims their inviter once; the inviter hears about it", async () => {
  const { env, run } = forum();
  assert.deepEqual(await call(handleInviteRoutes, env, 3, "/api/me/invite", "POST", { ref: "ann" }), { inviter: "ann" });
  assert.deepEqual(await call(handleInviteRoutes, env, 3, "/api/me/invite", "POST", { ref: "boss" }), { inviter: null });
  assert.equal(await invitedBy(env, 3), "ann");
  assert.equal(await unreadCount(env, 1), 1);
  run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (1, 3, ?)", NOW);
  assert.equal(await invitedBy(env, 3), null);
  assert.deepEqual(await call(handleInviteRoutes, env, 1, "/api/me/invite", "POST", { ref: "boss" }), { inviter: null });
});

test("welcome banner for new members and guests; welcome message when switched on", async () => {
  assert.equal(isNewMember(NOW - 86400, 7), true);
  assert.equal(isNewMember(NOW - 8 * 86400, 7), false);
  const { env } = forum({ enable_welcome_banner: true, welcome_banner_text: "hi!", welcome_banner_new_member_days: 7 });
  assert.deepEqual(await call(handleWelcomeRoutes, env, null, "/api/welcome", "GET"), { banner: { text: "hi!", name: null } });
  assert.deepEqual(await call(handleWelcomeRoutes, env, 3, "/api/welcome", "GET"), { banner: { text: "hi!", name: "newbie" } });
  assert.deepEqual(await call(handleWelcomeRoutes, env, 1, "/api/welcome", "GET"), { banner: null });
  assert.equal(await sendWelcomeMessage(env, 3), false);
});
