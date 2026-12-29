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

// Wempo Chat account linking, the forum's half: /api/chat-link/start hands a
// signed-in member a one-time code (via a redirect to the chat), and the
// ChatLink entrypoint's /redeem trades it, over the chat's service binding,
// for who they are.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, TEST_CHAT_LINK_KEY, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { chatLinkCall } from "./helpers/service-door.ts";
import { ACCOUNTS_V2_DEADLINE } from "../api/core/accounts-v2.ts";

const CHAT = "https://chat.example";
const STATE = "state-state-state-state-0001";
let env: TestEnv;
let aliceId = 0;
let alice: ForgedSession;

before(async () => {
  env = makeEnv({ CHAT_ORIGIN: CHAT });
  aliceId = await seedUser(env.__sqlite, { username: "Alice" });
  alice = forgeSession(env.__sqlite, aliceId);
});

const start = (state: string, session: ForgedSession | null, targetEnv: TestEnv = env) =>
  call(targetEnv, "/api/chat-link/start?state=" + state, { session });
const redeem = (body: unknown, key: string | null = TEST_CHAT_LINK_KEY, targetEnv: TestEnv = env) =>
  chatLinkCall(targetEnv, "/redeem", body, { key });

async function codeFor(state: string, session: ForgedSession = alice, targetEnv: TestEnv = env): Promise<string> {
  const response = await start(state, session, targetEnv);
  assert.equal(response.status, 302);
  const location = new URL(response.headers.get("Location") ?? assert.fail("no Location header"));
  assert.equal(location.origin + location.pathname, CHAT + "/api/link/forum/callback");
  assert.equal(location.searchParams.get("state"), state);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  return location.searchParams.get("code") ?? assert.fail("no code in the callback");
}

test("start: a signed-in member is sent to the chat with a code, and redeem says who they are", async () => {
  const code = await codeFor(STATE);
  assert.match(code, /^[A-Za-z0-9_-]{32,64}$/);
  const stored = env.__sqlite.prepare("SELECT code_hash FROM chat_link_codes").all();
  assert.equal(stored.some((row) => row.code_hash === code), false, "only the hash is stored");
  const response = await redeem({ code, state: STATE });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { forumUserId: aliceId, username: "Alice" });
});

test("redeem: a code works once, and only with the state it was made for", async () => {
  const code = await codeFor("state-state-state-state-0002");
  assert.equal((await redeem({ code, state: "state-state-state-state-XXXX" })).status, 400);
  assert.equal((await redeem({ code, state: "state-state-state-state-0002" })).status, 200);
  assert.equal((await redeem({ code, state: "state-state-state-state-0002" })).status, 400);
});

test("redeem: an expired code is refused", async () => {
  const code = await codeFor("state-state-state-state-0003");
  env.__sqlite.prepare("UPDATE chat_link_codes SET expires_at = 1").run();
  assert.equal((await redeem({ code, state: "state-state-state-state-0003" })).status, 400);
});

test("redeem: the chat's key is required, and an unset key list turns the door off", async () => {
  const body = { code: "x".repeat(43), state: STATE };
  for (const key of [null, TEST_CHAT_LINK_KEY + "x"]) {
    const response = await redeem(body, key);
    assert.equal(response.status, 403);
  }
  assert.equal((await redeem(body, TEST_CHAT_LINK_KEY, { ...env, CHAT_LINK_KEYS_CHAT: undefined })).status, 503);
});

test("redeem: the public fetch handler answers 404 for the old redeem path", async () => {
  const code = await codeFor("state-state-state-state-0009");
  const response = await call(env, "/api/chat-link/redeem", {
    method: "POST", body: { code, state: "state-state-state-state-0009" }, headers: { "X-Chat-Link-Key": TEST_CHAT_LINK_KEY },
  });
  assert.equal(response.status, 404);
  // The code is still unspent: the public path never reached it.
  assert.equal((await redeem({ code, state: "state-state-state-state-0009" })).status, 200);
});

test("start: signed out, banned or a bad state never mints a code", async () => {
  const count = () => env.__sqlite.prepare("SELECT COUNT(*) AS n FROM chat_link_codes").get()?.n;
  const before = count();
  const signedOut = await start(STATE, null);
  assert.equal(signedOut.status, 302);
  assert.equal(signedOut.headers.get("Location"), CHAT + "/?link=forum_signed_out");
  const bannedId = await seedUser(env.__sqlite, { username: "Banned" });
  seedBan(env.__sqlite, bannedId);
  const banned = await start(STATE, forgeSession(env.__sqlite, bannedId));
  assert.equal(banned.headers.get("Location"), CHAT + "/?link=forum_refused");
  assert.equal((await start("short", alice)).status, 400);
  assert.equal((await start(STATE, alice, { ...env, CHAT_ORIGIN: undefined } as unknown as TestEnv)).status, 503);
  assert.equal(count(), before);
});

test("start: a member banned after the code was made gets nothing at redeem", async () => {
  const lateId = await seedUser(env.__sqlite, { username: "Late" });
  const code = await codeFor("state-state-state-state-0004", forgeSession(env.__sqlite, lateId));
  seedBan(env.__sqlite, lateId);
  assert.equal((await redeem({ code, state: "state-state-state-state-0004" })).status, 400);
});

test("start: after the Accounts v2 deadline a legacy account is refused, an upgraded one passes", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: (ACCOUNTS_V2_DEADLINE + 60) * 1000 });
  const legacyId = await seedUser(env.__sqlite, { username: "Legacy" });
  const legacy = forgeSession(env.__sqlite, legacyId);
  env.__sqlite.prepare("UPDATE sessions SET expires_at = ?").run(ACCOUNTS_V2_DEADLINE + 86400);
  const refused = await start("state-state-state-state-0005", legacy);
  assert.equal(refused.headers.get("Location"), CHAT + "/?link=forum_refused");
  env.__sqlite.prepare("UPDATE users SET account_version = 2 WHERE id = ?").run(legacyId);
  const code = await codeFor("state-state-state-state-0005", legacy);
  assert.ok(code);
});

test("start works for a signed-out browser under the Anubis API gate (it redirects, no 401)", async () => {
  const gated = { ...env, CAPTCHA: "anubis" as const };
  const response = await start(STATE, null, gated);
  assert.equal(response.status, 302);
});

test("migration 0105 is CREATE-only and the codes go when the member goes", () => {
  const sql = readFileSync(new URL("../migrations/0105_chat_link_codes.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
  assert.doesNotMatch(sql, /^\s*(DROP|ALTER|DELETE|UPDATE|INSERT)\b/im);
  assert.match(sql, /REFERENCES users\(id\) ON DELETE CASCADE/);
});
