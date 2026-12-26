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

// The forum's service-binding doors (api/internal-entrypoints.ts,
// api/core/service-keys.ts) and the outbound calls to the other apps' doors.
// Every key here is an obviously fake test value.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, makeLimiters, TEST_CHAT_LINK_KEY, TEST_RELAY_KEY, TEST_REDEEM_KEY, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { chatLinkCall, relayCall } from "./helpers/service-door.ts";
import { MIN_SERVICE_KEY_LENGTH, parseServiceKeys, serviceKeyMatches } from "../api/core/service-keys.ts";
import * as workerModule from "../worker.ts";

const PASSWORD = "correct horse battery";
const OLD_KEY = "test-key-accounts-old-00000000000000000";
const NEW_KEY = "test-key-accounts-new-00000000000000000";

async function relayEnv(overrides: Readonly<Record<string, unknown>> = {}) {
  const env = makeEnv(overrides);
  const id = await seedUser(env.__sqlite, { username: "Alice", password: PASSWORD });
  return { env, id };
}

const verify = (env: TestEnv, options = {}) => relayCall(env, "/password-verify", { username: "Alice", password: PASSWORD }, options);

test("keys: parsing keeps 32+ character entries and drops short ones", () => {
  assert.equal(MIN_SERVICE_KEY_LENGTH, 32);
  assert.deepEqual(parseServiceKeys(`  ${OLD_KEY}   short ${NEW_KEY} `), [OLD_KEY, NEW_KEY]);
  assert.deepEqual(parseServiceKeys(undefined), []);
  assert.deepEqual(parseServiceKeys(""), []);
  assert.equal(serviceKeyMatches(NEW_KEY, [OLD_KEY, NEW_KEY]), true);
  assert.equal(serviceKeyMatches(NEW_KEY + "x", [OLD_KEY, NEW_KEY]), false);
  assert.equal(serviceKeyMatches("short", ["short"]), false, "a short key never matches, even itself");
  assert.equal(serviceKeyMatches(null, [OLD_KEY]), false);
});

test("public fetch handler: every /api/relay/* path answers 404 like an unknown path, even with the right key", async () => {
  const { env } = await relayEnv();
  const unknown = await call(env, "/api/no-such-endpoint", { method: "POST", body: {} });
  const unknownBody = await unknown.json();
  for (const path of ["/api/relay/password-verify", "/api/relay/password-set", "/api/relay/session-revoke-all", "/api/relay/totp-verify", "/api/relay/sessions-end"]) {
    const response = await call(env, path, {
      method: "POST",
      body: { username: "Alice", password: PASSWORD, userId: 1, code: "123456" },
      headers: { "X-Relay-Key": TEST_RELAY_KEY, "X-Relay-Token": TEST_RELAY_KEY },
    });
    assert.equal(response.status, 404, path);
    assert.deepEqual(await response.json(), unknownBody, path);
  }
});

test("public fetch handler: the relay path is 404 on the admin host and a workers.dev host too", async () => {
  const { env } = await relayEnv();
  for (const host of ["https://admin.wempos-forum.com", "https://wempos-forum.ItsWempo.workers.dev"]) {
    const response = await call(env, "/api/relay/password-verify", {
      method: "POST", host, body: { username: "Alice", password: PASSWORD }, headers: { "X-Relay-Key": TEST_RELAY_KEY },
    });
    assert.notEqual(response.status, 200, host);
    const text = await response.text();
    assert.ok(!text.includes("\"valid\""), host);
  }
});

test("SignInRelay: the right caller and key get an answer", async () => {
  const { env, id } = await relayEnv();
  const response = await verify(env);
  assert.equal(response.status, 200);
  const body = await response.json<{ valid: boolean; user: { id: number } }>();
  assert.equal(body.valid, true);
  assert.equal(Number(body.user.id), id);
});

test("SignInRelay: a wrong, missing or forged caller name is refused with the right key", async () => {
  const { env } = await relayEnv();
  for (const caller of ["chat", "blog", "forum", "Accounts", "accounts ", "", null]) {
    const response = await verify(env, { caller });
    assert.equal(response.status, 403, JSON.stringify(caller));
  }
  // A caller header is not a caller: only binding props count.
  const header = await verify(env, { caller: null, headers: { "X-Relay-Worker": "accounts", "X-Caller": "accounts" } });
  assert.equal(header.status, 403);
});

test("SignInRelay: a wrong key, another app's key or no key is refused", async () => {
  const { env } = await relayEnv();
  for (const key of [TEST_RELAY_KEY + "x", TEST_RELAY_KEY.slice(0, -1), TEST_CHAT_LINK_KEY, TEST_REDEEM_KEY, "", null]) {
    assert.equal((await verify(env, { key })).status, 403, String(key));
  }
});

test("SignInRelay: a short key is never accepted, even when it's the configured one", async () => {
  const short = "short-key-1234";
  const { env } = await relayEnv({ RELAY_KEYS_ACCOUNTS: short });
  assert.equal((await verify(env, { key: short })).status, 503, "a list with only short keys is no list");
  const mixed = await relayEnv({ RELAY_KEYS_ACCOUNTS: short + " " + NEW_KEY });
  assert.equal((await verify(mixed.env, { key: short })).status, 403);
  assert.equal((await verify(mixed.env, { key: NEW_KEY })).status, 200);
});

test("SignInRelay: an unset or empty key list answers 503", async () => {
  for (const value of [undefined, "", "   "]) {
    const { env } = await relayEnv({ RELAY_KEYS_ACCOUNTS: value });
    assert.equal((await verify(env)).status, 503, JSON.stringify(value));
  }
});

test("SignInRelay: paths outside the caller's scope are 403, unknown paths 404, other verbs 405", async () => {
  const { env } = await relayEnv();
  assert.equal((await relayCall(env, "/redeem", { code: "x", state: "y" })).status, 403, "another door's path");
  for (const path of ["/password-set", "/session-revoke-all", "/api/relay/password-verify", "/", "/password-verify/"]) {
    assert.equal((await relayCall(env, path, {})).status, 404, path);
  }
  assert.equal((await relayCall(env, "/password-verify", null, { method: "GET" })).status, 405);
});

test("SignInRelay: a rotation accepts the old and the new key, then only the new one", async () => {
  const during = await relayEnv({ RELAY_KEYS_ACCOUNTS: OLD_KEY + " " + NEW_KEY });
  assert.equal((await verify(during.env, { key: OLD_KEY })).status, 200);
  assert.equal((await verify(during.env, { key: NEW_KEY })).status, 200);
  const after = await relayEnv({ RELAY_KEYS_ACCOUNTS: NEW_KEY });
  assert.equal((await verify(after.env, { key: OLD_KEY })).status, 403);
  assert.equal((await verify(after.env, { key: NEW_KEY })).status, 200);
});

test("SignInRelay password-verify: still rate limited, on the same per-account bucket as the forum login", async () => {
  const { env } = await relayEnv();
  const { limiter } = makeLimiters();
  Reflect.set(env, "LOGIN_RATE_LIMITER", limiter);
  assert.equal((await verify(env)).status, 200);
  assert.equal(limiter.calls.length, 1);
  const blocked = await relayEnv({ LOGIN_RATE_LIMITER: makeLimiters(false).limiter });
  const response = await verify(blocked.env);
  assert.equal(response.status, 429);
});

test("SignInRelay password-verify: an unknown username burns the same key derivation as a wrong password", async (t) => {
  const { env } = await relayEnv();
  const derive = t.mock.method(crypto.subtle, "deriveBits");
  const wrong = await relayCall(env, "/password-verify", { username: "Alice", password: "not the password at all" });
  const afterWrong = derive.mock.callCount();
  const unknown = await relayCall(env, "/password-verify", { username: "Nobody", password: "not the password at all" });
  const afterUnknown = derive.mock.callCount() - afterWrong;
  assert.deepEqual(await wrong.json(), { valid: false });
  assert.deepEqual(await unknown.json(), { valid: false });
  assert.ok(afterWrong >= 1, "a wrong password runs the derivation");
  assert.equal(afterUnknown, afterWrong, "an unknown user runs it the same number of times");
});

test("SignInRelay sessions-end: rate limited per caller and member", async () => {
  const { env, id } = await relayEnv();
  const { limiter } = makeLimiters();
  Reflect.set(env, "PASSWORD_CHANGE_RATE_LIMITER", limiter);
  assert.equal((await relayCall(env, "/sessions-end", { userId: id })).status, 200);
  assert.equal(limiter.calls.length, 1);
});

test("ChatLink: only the chat, with its key, reaches /redeem", async () => {
  const env = makeEnv();
  const body = { code: "x".repeat(43), state: "state-state-state-state-0001" };
  assert.equal((await chatLinkCall(env, "/redeem", body)).status, 400, "gets through to the code check");
  for (const caller of ["accounts", "blog", "forum", "", null]) {
    assert.equal((await chatLinkCall(env, "/redeem", body, { caller })).status, 403, String(caller));
  }
  assert.equal((await chatLinkCall(env, "/redeem", body, { key: TEST_RELAY_KEY })).status, 403, "the relay key is not the chat's");
  assert.equal((await chatLinkCall(env, "/password-verify", { username: "a", password: "b" })).status, 403, "the relay's path is out of the chat's scope");
  assert.equal((await chatLinkCall({ ...env, CHAT_LINK_KEYS_CHAT: undefined }, "/redeem", body)).status, 503);
});

test("ChatLink: a code made for a signed-in member redeems once", async () => {
  const env = makeEnv({ CHAT_ORIGIN: "https://chat.example" });
  const id = await seedUser(env.__sqlite, { username: "Linker" });
  const state = "state-state-state-state-0042";
  const started = await call(env, "/api/chat-link/start?state=" + state, { session: forgeSession(env.__sqlite, id) });
  const code = new URL(started.headers.get("Location") ?? "").searchParams.get("code") ?? "";
  const first = await chatLinkCall(env, "/redeem", { code, state });
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { forumUserId: id, username: "Linker" });
  assert.equal((await chatLinkCall(env, "/redeem", { code, state })).status, 400, "second use");
});

test("worker.ts exports the two doors as plain objects with fetch", () => {
  for (const name of ["SignInRelay", "ChatLink"] as const) {
    const door: unknown = workerModule[name];
    assert.equal(typeof door, "object", name);
    assert.equal(typeof Reflect.get(Object(door), "fetch"), "function", name);
  }
});

test("SSO redeem: the forum calls accounts' /redeem with its own key and no caller header", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "ssouser" });
  const seen: Request[] = [];
  env.ACCOUNTS_WORKER = {
    fetch: async (request: Request) => {
      seen.push(request);
      return new Response(JSON.stringify({ userId: id, username: "ssouser", role: "member", authEpoch: 0 }), { headers: { "Content-Type": "application/json" } });
    },
  } as unknown as NonNullable<typeof env.ACCOUNTS_WORKER>;
  const reply = await call(env, "/api/session");
  const cookie = (reply.headers.get("Set-Cookie") || "").split(";")[0] ?? "";
  const { csrfToken } = await reply.json<{ csrfToken: string }>();
  const response = await call(env, "/api/auth/sso/redeem", { method: "POST", body: { wt: "b".repeat(64) }, session: { cookie, csrf: csrfToken } });
  assert.equal(response.status, 200);
  assert.equal(seen.length, 1);
  const request = seen[0] ?? assert.fail("no call");
  assert.equal(new URL(request.url).pathname, "/redeem");
  assert.equal(request.method, "POST");
  assert.equal(request.headers.get("X-Redeem-Key"), TEST_REDEEM_KEY);
  assert.equal(request.headers.get("X-Relay-Token"), null);
  assert.equal(request.headers.get("X-Relay-Worker"), null);
  assert.deepEqual(await request.json(), { code: "b".repeat(64) });
});

test("SSO redeem: no REDEEM_KEY means no call and the shared 401", async () => {
  const env = makeEnv({ REDEEM_KEY: undefined });
  let calls = 0;
  env.ACCOUNTS_WORKER = { fetch: async () => { calls += 1; return new Response("{}"); } } as unknown as NonNullable<typeof env.ACCOUNTS_WORKER>;
  const reply = await call(env, "/api/session");
  const cookie = (reply.headers.get("Set-Cookie") || "").split(";")[0] ?? "";
  const { csrfToken } = await reply.json<{ csrfToken: string }>();
  const response = await call(env, "/api/auth/sso/redeem", { method: "POST", body: { wt: "c".repeat(64) }, session: { cookie, csrf: csrfToken } });
  assert.equal(response.status, 401);
  assert.equal(calls, 0);
});
