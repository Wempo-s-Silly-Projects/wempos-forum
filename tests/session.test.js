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
import { createHash } from "node:crypto";
import { test } from "node:test";
import { handleAuthRoutes } from "../api/session.js";
import { handleTotpRoutes } from "../api/twofa.js";
import { createSession, requestIpHash } from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { OPEN_SIGNUPS, bucketFor, writeState } from "../api/core/experiments.js";
import { handleExperimentRoutes } from "../api/experiments.js";
import { hashPassword, isValidSetupSecret } from "../api/core/passwords.js";
import { OFF_AT_FIRST, isModuleOn } from "../api/core/modules.js";
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";
const PEPPER = "p".repeat(40);
const SETUP_SECRET = "maple lantern orbit pickle quartz velvet";
const PASSWORD = "correct horse battery";
const BASE_HEADERS = Object.freeze({ Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.5" });

function forum(extra = {}) {
  const env = testEnv({ PASSWORD_PEPPER: PEPPER, ...extra });
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  const one = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).first();
  return { env, run, one };
}

async function addMember(env, run, id, name, role = "member") {
  const { salt, hash } = await hashPassword(PASSWORD, PEPPER);
  run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, ?, ?, ?, ?)", id, name, name.toLowerCase(), salt, hash, NOW, role);
}

// who: undefined = no cookie at all, null = a guest session, a number = that member.
async function call(env, who, method, path, body, more = {}) {
  const headers = { ...BASE_HEADERS, ...more };
  if (who !== undefined) {
    const minted = await createSession(new Request(ORIGIN), env, who);
    Object.assign(headers, { Cookie: minted.setCookie.split(";")[0], "X-CSRF-Token": minted.csrfToken });
  }
  const request = new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const handle = path === "/api/experiments" ? handleExperimentRoutes : handleAuthRoutes;
  const response = await handle(request, env, new URL(request.url), path, method);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, cookie: response.headers.get("Set-Cookie") };
}

const rejects = (promise, status, check = () => true) => assert.rejects(promise, (e) => e instanceof HttpError && e.status === status && check(e));
const adult = (extra = {}) => ({ username: "newbie", password: PASSWORD, age: { birthYear: 1990, birthMonth: 1 }, consent: { country: "CA", agree: true }, ...extra });

test("the session read: visitors get a guest session, members get their facts", async () => {
  const { env, run } = forum();
  const fresh = await call(env, undefined, "GET", "/api/session");
  assert.equal(fresh.body.user, null);
  assert.match(fresh.cookie, /^__Host-wempo_session=/);
  const guest = await call(env, null, "GET", "/api/session");
  assert.deepEqual([guest.body.user, guest.cookie], [null, null]);
  await addMember(env, run, 1, "ann");
  const member = (await call(env, 1, "GET", "/api/session")).body;
  assert.equal(member.user.username, "ann");
  assert.equal(member.unreadNotifications, 0);
  assert.ok(member.user.onboarding);
  assert.deepEqual(Object.keys(member.user.facts).sort(), ["held", "missing"]);
  assert.equal(handleAuthRoutes(new Request(ORIGIN), env, null, "/api/session", "POST"), null);
});

test("a guest cookie that already signed somebody in is replaced, so that browser can try again", async () => {
  const { env, run } = forum();
  await addMember(env, run, 1, "ann");
  const guest = await createSession(new Request(ORIGIN), env, null);
  const Cookie = guest.setCookie.split(";")[0];
  const ask = (method, path, body) => handleAuthRoutes(new Request(ORIGIN + path, {
    method, headers: { ...BASE_HEADERS, Cookie, "X-CSRF-Token": guest.csrfToken }, body: body && JSON.stringify(body),
  }), env, new URL(ORIGIN + path), path, method);
  assert.equal((await ask("GET", "/api/session")).headers.get("Set-Cookie"), null, "a fresh one is kept");
  assert.equal((await ask("POST", "/api/auth/login", { username: "ann", password: PASSWORD })).status, 200);
  // The answer got lost: the browser still has the old cookie.
  const renewed = (await ask("GET", "/api/session")).headers.get("Set-Cookie")?.split(";")[0];
  assert.match(renewed, /^__Host-wempo_session=/);
  assert.notEqual(renewed, Cookie);
});

test("first-time setup leaves the features alone on a forum that has members", async () => {
  const { env, one, run } = forum({ SETUP_SECRET });
  run("INSERT INTO users (id, username, username_key, password_hash, password_salt, role, created_at, account_version) VALUES (7, 'ann', 'ann', 'x', 'x', 'member', 1, 2)");
  run("INSERT INTO posts (author_id, body, created_at) VALUES (7, 'hi', 1)");
  const isOn = async () => Promise.all(OFF_AT_FIRST.map((id) => isModuleOn(env, id)));
  assert.deepEqual(await isOn(), [true, true], "nothing saved about them, as on wempos-forum.com");
  const made = await call(env, null, "POST", "/api/setup", { username: "wempo", password: PASSWORD, setupKey: SETUP_SECRET });
  assert.equal(made.status, 201);
  assert.equal((await one("SELECT COUNT(*) AS n FROM instance_modules")).n, 0);
  assert.deepEqual(await isOn(), [true, true]);
});

test("first-time setup: locked without a secret, checks the key, makes one owner", async () => {
  const locked = forum();
  assert.equal((await call(locked.env, undefined, "GET", "/api/setup/status")).body.required, true);
  await rejects(call(locked.env, null, "POST", "/api/setup", { username: "wempo", password: PASSWORD, setupKey: "x" }), 503);
  const { env, one } = forum({ SETUP_SECRET });
  await rejects(call(env, null, "POST", "/api/setup", { username: "wempo", password: PASSWORD, setupKey: "wrong" }), 403);
  await rejects(call(env, null, "POST", "/api/setup", { username: "wempo", password: "short", setupKey: SETUP_SECRET }), 400);
  const made = await call(env, null, "POST", "/api/setup", { username: "wempo", password: PASSWORD, setupKey: SETUP_SECRET });
  assert.equal(made.status, 201);
  assert.ok(made.cookie);
  assert.deepEqual({ ...(await one("SELECT role, account_version FROM users WHERE username_key = 'wempo'")) }, { role: "admin", account_version: 2 });
  assert.deepEqual((await one("SELECT group_concat(id || enabled) AS off FROM (SELECT * FROM instance_modules ORDER BY id)")).off, "fun0,wall0", "a new forum starts small");
  await rejects(call(env, null, "POST", "/api/setup", { username: "other", password: PASSWORD, setupKey: SETUP_SECRET }), 409);
  assert.equal((await call(env, undefined, "GET", "/api/setup/status")).body.required, false);
});

test("the first-run form can name the forum and pick its language", async () => {
  const { env, one } = forum({ SETUP_SECRET });
  const setup = (extra) => call(env, null, "POST", "/api/setup", { username: "wempo", password: PASSWORD, setupKey: SETUP_SECRET, ...extra });
  await rejects(setup({ siteName: "x".repeat(61) }), 400);
  await rejects(setup({ locale: "klingon" }), 400);
  assert.equal(await one("SELECT 1 FROM users"), null, "a refused form makes no owner");
  assert.equal((await setup({ siteName: " Frog Pond ", locale: "ar" })).status, 201);
  assert.equal((await one("SELECT value FROM site_settings WHERE key = 'site_name'")).value, "Frog Pond");
  assert.equal((await one("SELECT value FROM site_settings WHERE key = 'setting.default_locale'")).value, "ar");
});

test("a setup secret anybody would try isn't one", () => {
  const easy = ["a".repeat(40), "abc".repeat(12), "letmeinplease".repeat(3), "1234567890".repeat(4), "abcdefghijklmnopqrstuvwxyz0123456789", "short",
    "qwertyuiopasdfghjklzxcvbnm123456789", "1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik9ol", "frogpond1frogpond2frogpond3frogpond4", "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7"];
  for (const secret of easy) assert.equal(isValidSetupSecret(secret), false, secret);
  for (const secret of [SETUP_SECRET, createHash("sha256").update("setup").digest("hex")]) assert.equal(isValidSetupSecret(secret), true, secret);
});

test("sign-up: consent, age, name rules, invite-only and approval holds", async () => {
  const { env, run, one } = forum();
  await rejects(call(env, null, "POST", "/api/auth/register", adult()), 403, (e) => /isn't open yet/.test(e.message));
  await addMember(env, run, 1, "olu", "admin");
  await rejects(call(env, null, "POST", "/api/auth/register", adult({ consent: {} })), 400);
  await rejects(call(env, null, "POST", "/api/auth/register", adult({ age: { birthYear: new Date().getUTCFullYear() - 5, birthMonth: 1 } })), 403);
  await rejects(call(env, null, "POST", "/api/auth/register", adult({ username: "Wempo_GPT" })), 400, (e) => e.message === "that username isn't allowed.");
  await rejects(call(env, null, "POST", "/api/auth/register", adult({ consent: { country: "US", agree: true } })), 400);
  const made = await call(env, null, "POST", "/api/auth/register", adult());
  assert.equal(made.status, 201);
  assert.equal(made.body.user.username, "newbie");
  const row = await one("SELECT id, account_version FROM users WHERE username_key = 'newbie'");
  assert.equal(row.account_version, 2);
  assert.ok(await one("SELECT 1 AS ok FROM signup_consents WHERE user_id = ?", row.id));
  await rejects(call(env, null, "POST", "/api/auth/register", adult({ username: "NEWBIE" })), 409);

  run("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.invite_only', 'true', ?)", NOW);
  forgetOwnerConfig();
  await rejects(call(env, null, "POST", "/api/auth/register", adult({ username: "second" })), 403);
  assert.equal(await one("SELECT id FROM users WHERE username_key = 'second'"), null);
  run("DELETE FROM site_settings WHERE key = 'setting.invite_only'");
  forgetOwnerConfig();

  run("INSERT INTO instance_modules (id, enabled, updated_at) VALUES ('must-approve-users', 1, ?)", NOW);
  forgetOwnerConfig();
  const held = await call(env, null, "POST", "/api/auth/register", adult({ username: "waiting" }));
  assert.deepEqual([held.status, held.body.approval, held.cookie], [202, "pending", null]);
  assert.equal((await one("SELECT status FROM user_approvals a JOIN users u ON u.id = a.user_id WHERE u.username_key = 'waiting'")).status, "pending");
});

// Two made-up connections in different groups while half the visitors get the open door.
async function oneOfEach(env, started) {
  const found = {};
  for (let last = 1; !(found.a && found.b); last += 1) {
    const ip = `203.0.113.${last}`;
    const hash = await requestIpHash(new Request(ORIGIN, { headers: { "CF-Connecting-IP": ip } }), env);
    found[(await bucketFor(OPEN_SIGNUPS, started, hash)) < 50 ? "b" : "a"] ??= ip;
  }
  return found;
}

test("sign-up while invite-only: the experiment lets one group in without a code, and nobody else", async () => {
  const { env, run, one } = forum({ EXPERIMENTS: "on" });
  await addMember(env, run, 1, "olu", "admin");
  run("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.invite_only', 'true', ?)", NOW);
  forgetOwnerConfig();
  const ip = await oneOfEach(env, NOW);
  const join = (username, from, more = {}) => call(env, null, "POST", "/api/auth/register", adult({ username, ...more }), { "CF-Connecting-IP": from });
  const letter = async (from) => (await call(env, null, "GET", "/api/experiments", undefined, { "CF-Connecting-IP": from })).body.arms;
  const saw = (id) => one("SELECT value FROM site_settings WHERE key LIKE 'experiment_seen.open-signups.%' LIMIT 1 OFFSET ?", id);

  await rejects(join("early", ip.b), 403, (e) => /invite code/.test(e.message));
  assert.deepEqual(await letter(ip.b), {}, "nothing while it's off");

  await writeState(env, OPEN_SIGNUPS, { on: true, share: 50, started: NOW });
  assert.deepEqual([await letter(ip.a), await letter(ip.b)], [{ [OPEN_SIGNUPS]: "a" }, { [OPEN_SIGNUPS]: "b" }]);
  await rejects(join("closed", ip.a), 403, (e) => /invite code/.test(e.message));
  assert.equal(await one("SELECT id FROM users WHERE username_key = 'closed'"), null);
  assert.equal(await saw(0), null, "a refused visitor leaves nothing behind");
  assert.equal((await join("opened", ip.b)).status, 201);
  assert.equal(JSON.parse((await saw(0)).value).arm, "b");
  run("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.max_new_accounts_per_registration_ip', '1', ?)", NOW);
  forgetOwnerConfig();
  await rejects(join("closed", ip.a), 403);
  assert.equal(await one("SELECT key FROM site_settings WHERE key LIKE 'signup_ip.%'"), null, "nor its network");
  run("DELETE FROM site_settings WHERE key = 'setting.max_new_accounts_per_registration_ip'");
  forgetOwnerConfig();
  run("CREATE TRIGGER no_counting BEFORE INSERT ON site_settings WHEN NEW.key LIKE 'experiment_seen.%' BEGIN SELECT RAISE(ABORT, 'no'); END");
  assert.equal((await join("uncounted", ip.b)).status, 201, "a count that fails doesn't take the account down");
  await rejects(join("tiny", ip.b, { age: { birthYear: new Date().getUTCFullYear() - 5, birthMonth: 1 } }), 403);

  run("INSERT INTO bans (id, user_id, reason, created_at) VALUES (77, (SELECT id FROM users WHERE username_key = 'opened'), 'test', ?)", NOW);
  run("INSERT INTO banned_ips (ban_id, ip_hash, created_at) VALUES (77, ?, ?)", await requestIpHash(new Request(ORIGIN, { headers: { "CF-Connecting-IP": ip.b } }), env), NOW);
  await rejects(join("back_again", ip.b), 403, (e) => /network is banned/.test(e.message));

  await writeState(env, OPEN_SIGNUPS, { on: false, share: 50, started: NOW });
  await rejects(join("late", ip.a), 403, (e) => /invite code/.test(e.message));
});

test("sign-in: wrong or unknown is one answer, bans say why, 2FA gets a challenge, sign-out ends it", async () => {
  const { env, run, one } = forum();
  await addMember(env, run, 1, "ann");
  await rejects(call(env, null, "POST", "/api/auth/login", { username: "ann", password: "not the password" }), 401);
  await rejects(call(env, null, "POST", "/api/auth/login", { username: "ghost", password: PASSWORD }), 401, (e) => e.message === "that username or password isn't right.");
  await rejects(call(env, null, "POST", "/api/auth/login", { username: "a", password: PASSWORD }), 400);
  const ok = await call(env, null, "POST", "/api/auth/login", { username: "ANN", password: PASSWORD });
  assert.deepEqual([ok.status, ok.body.user.username], [200, "ann"]);

  run("INSERT INTO bans (user_id, reason, created_at, expires_at) VALUES (1, 'spam', ?, ?)", NOW, NOW + 3600);
  await rejects(call(env, null, "POST", "/api/auth/login", { username: "ann", password: PASSWORD }), 403,
    (e) => e.payload.banned === true && e.payload.reason === "spam" && e.payload.expiresAt === NOW + 3600);
  run("DELETE FROM bans");

  run("UPDATE users SET totp_enabled = 1, totp_secret = 'x' WHERE id = 1");
  const twoStep = await call(env, null, "POST", "/api/auth/login", { username: "ann", password: PASSWORD });
  assert.deepEqual([twoStep.body.totpRequired, typeof twoStep.body.challenge, twoStep.cookie], [true, "string", null]);
  assert.ok(handleTotpRoutes);
  run("UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = 1");

  const before = (await one("SELECT COUNT(*) AS n FROM sessions WHERE user_id = 1")).n;
  const out = await call(env, 1, "POST", "/api/auth/logout");
  assert.equal(out.status, 204);
  assert.match(out.cookie, /Max-Age=0/);
  assert.equal((await one("SELECT COUNT(*) AS n FROM sessions WHERE user_id = 1")).n, before);
  await rejects(call(env, null, "POST", "/api/auth/logout"), 401);
});

// Runs `other` once, right before the first statement (alone or in a batch)
// whose SQL contains `part`.
function rightBefore(env, part, other) {
  const { prepare, batch } = env.FORUM_DB;
  const once = async () => {
    Object.assign(env.FORUM_DB, { prepare, batch });
    await other();
  };
  env.FORUM_DB.batch = async (statements) => {
    if (statements.some(({ sql }) => sql.includes(part))) await once();
    return batch.call(env.FORUM_DB, statements);
  };
}

test("a sign-in still under way with the old password ends when the password changes", async () => {
  const { env, run, one } = forum();
  await addMember(env, run, 1, "ann");
  const changed = await hashPassword("a whole new password", PEPPER);
  const change = () => run("UPDATE users SET password_salt = ?, password_hash = ? WHERE id = 1", changed.salt, changed.hash);
  rightBefore(env, "INSERT INTO sessions", change);
  await rejects(call(env, null, "POST", "/api/auth/login", { username: "ann", password: PASSWORD }), 401);
  assert.equal((await one("SELECT COUNT(*) AS n FROM sessions WHERE user_id = 1")).n, 0);
  const now = await call(env, null, "POST", "/api/auth/login", { username: "ann", password: "a whole new password" });
  assert.equal(now.status, 200);
});
