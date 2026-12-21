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

// Username rules for new accounts (Discourse-parity D10): min_username_length,
// max_username_length and reserved_usernames. Defaults change nothing; only
// staff can set them; they only bite at sign-up, so existing names keep
// signing in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { cleanReservedList, isReserved } from "../api/core/username-rules.ts";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "ur" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}

const setSetting = (env: TestEnv, who: { session: ForgedSession }, key: string, value: unknown) =>
  call(env, "/api/admin/settings", { method: "PUT", session: who.session, body: { key, value } });

async function setup(settings = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const member = await person(env);
  for (const [key, value] of Object.entries(settings)) {
    assert.equal((await setSetting(env, owner, key, value)).status, 200, key);
  }
  return { env, owner, member };
}

const PASSWORD = "correct horse battery";
const register = (env: TestEnv, username: string) => call(env, "/api/auth/register", {
  method: "POST", session: forgeSession(env.__sqlite, null),
  headers: { "CF-Connecting-IP": "198.51.100.4" }, body: { username, password: PASSWORD, consent: { agree: true, country: "CA" }, age: { birthYear: 1990, birthMonth: 1 } },
});
const login = (env: TestEnv, username: string) => call(env, "/api/auth/login", {
  method: "POST", session: forgeSession(env.__sqlite, null),
  headers: { "CF-Connecting-IP": "198.51.100.4" }, body: { username, password: PASSWORD, consent: { agree: true, country: "CA" }, age: { birthYear: 1990, birthMonth: 1 } },
});

test("defaults allow 3 to 24 characters and reserve nothing", async () => {
  const { env } = await setup();
  assert.equal((await register(env, "abc")).status, 201);
  assert.equal((await register(env, "a".repeat(24))).status, 201);
  assert.equal((await register(env, "admin_fan")).status, 201);
});

test("min and max username length narrow sign-up, with the real limits in the error", async () => {
  const { env } = await setup({ min_username_length: 5, max_username_length: 8 });
  const short = await register(env, "abcd");
  assert.equal(short.status, 400);
  assert.match((await short.json<{ error: string }>()).error, /5–8 characters/);
  assert.equal((await register(env, "abcdefghi")).status, 400);
  assert.equal((await register(env, "abcde")).status, 201);
  assert.equal((await register(env, "abcdefgh")).status, 201);
});

test("a max set below the min can't lock sign-ups out: the min wins", async () => {
  const { env } = await setup({ min_username_length: 10, max_username_length: 4 });
  assert.equal((await register(env, "tenletters")).status, 201);
  assert.equal((await register(env, "elevenchars")).status, 400);
});

test("reserved names, with * and any case, get the generic refusal", async () => {
  const { env } = await setup({ reserved_usernames: "Admin|mod*|*bot" });
  for (const name of ["admin", "ADMIN", "moderator", "mod", "helperbot"]) {
    const res = await register(env, name);
    assert.equal(res.status, 400, name);
    assert.equal((await res.json<{ error: string }>()).error, "that username isn't allowed.", name);
  }
  assert.equal((await register(env, "admins")).status, 201, "an exact entry only matches itself");
  assert.equal((await register(env, "bots")).status, 201);
});

test("existing accounts keep signing in after a rule would refuse them", async () => {
  const { env, owner } = await setup();
  assert.equal((await register(env, "oldmod")).status, 201);
  assert.equal((await setSetting(env, owner, "reserved_usernames", "old*")).status, 200);
  assert.equal((await setSetting(env, owner, "min_username_length", 10)).status, 200);
  assert.equal((await login(env, "oldmod")).status, 200);
});

test("only staff set the rules; bad values are refused and the list is tidied", async () => {
  const { env, owner, member } = await setup();
  assert.equal((await setSetting(env, member, "reserved_usernames", "x")).status, 403);
  assert.equal((await setSetting(env, member, "min_username_length", 5)).status, 403);
  assert.equal((await setSetting(env, owner, "min_username_length", 2)).status, 400);
  assert.equal((await setSetting(env, owner, "max_username_length", 25)).status, 400);
  for (const bad of ["*", "ad min", "<b>", "a|**", "é"]) {
    assert.equal((await setSetting(env, owner, "reserved_usernames", bad)).status, 400, bad);
  }
  assert.equal((await setSetting(env, owner, "reserved_usernames", " Admin | admin|Mod* ")).status, 200);
  const row = env.__sqlite.prepare("SELECT value FROM site_settings WHERE key = ?").get("setting.reserved_usernames");
  assert.equal(row?.value, "admin|mod*");
});

test("the matcher stays linear on hostile patterns", () => {
  assert.equal(cleanReservedList("A|b*"), "a|b*");
  const hostile = Array(80).fill("a*a*a*a*a*a*a*a*a*a*a*c").join("|");
  const started = Date.now();
  assert.equal(isReserved("a".repeat(23) + "b", hostile), false);
  assert.ok(Date.now() - started < 200);
  assert.equal(isReserved("x_y", "x*y"), true);
});

test("the AI agents' names and lookalikes are always refused at sign-up (2026-12-20)", async () => {
  const { env } = await setup();
  for (const name of ["WempoGPT", "Wemp0_GPT", "wemposc1aude"]) {
    const res = await register(env, name);
    assert.equal(res.status, 400, name);
  }
  assert.equal((await register(env, "wempo_fan")).status, 201);
});
