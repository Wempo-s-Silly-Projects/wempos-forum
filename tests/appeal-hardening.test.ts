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

// Ban appeals (security audit 2026-12-17): a 2FA account proves its second
// factor too, a correct password on an unbanned account answers like a wrong
// one, and appeal guesses spend the login counter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { ORIGIN, call, forgeSession, seedBan, seedUser, sha256 } from "./helpers/seed.ts";
import { generateTotpSecret, totpAt } from "../api/core/totp.ts";

const PASSWORD = "correct horse battery";
const appeal = (env: TestEnv, body?: Readonly<Record<string, unknown>>) => call(env, "/api/appeals", { method: "POST", body: { body: "please", ...body }, headers: { Origin: ORIGIN } });

test("an unbanned account with the right password gets the same 401 as a wrong password", async () => {
  const env = makeEnv();
  await seedUser(env.__sqlite, { username: "free", password: PASSWORD });
  const right = await appeal(env, { username: "free", password: PASSWORD });
  const wrong = await appeal(env, { username: "free", password: "not the password" });
  assert.equal(right.status, 401);
  assert.equal(wrong.status, 401);
  assert.deepEqual(await right.json(), await wrong.json());
});

test("a banned 2FA account must give its code; a good code files the appeal", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "twofa", password: PASSWORD });
  seedBan(env.__sqlite, id);
  const secret = generateTotpSecret();
  env.__sqlite.prepare("UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE id = ?").run(secret, id);
  const missing = await appeal(env, { username: "twofa", password: PASSWORD });
  assert.equal(missing.status, 401);
  assert.equal((await missing.json<{ totpRequired?: unknown }>()).totpRequired, true);
  const code = await totpAt(secret, Math.floor(Date.now() / 1000));
  const wrongCode = String((Number(code) + 500000) % 1000000).padStart(6, "0");
  assert.equal((await appeal(env, { username: "twofa", password: PASSWORD, code: wrongCode })).status, 401);
  assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM appeals").get()?.n, 0);
  const ok = await appeal(env, { username: "twofa", password: PASSWORD, code });
  assert.equal(ok.status, 201, await ok.clone().text());
});

test("appeal guesses spend the account's login counter (the login route's own key)", async () => {
  const env = makeEnv();
  const seen: string[] = [];
  env.LOGIN_RATE_LIMITER = { limit: async ({ key }: { key: string }) => { seen.push(key); return { success: true }; } };
  await seedUser(env.__sqlite, { username: "Shared", password: PASSWORD });
  await appeal(env, { username: "Shared", password: "nope nope" });
  // api/session.ts: rateLimit(request, env, "login", "account:" + username.toLowerCase())
  assert.ok(seen.includes(sha256("login:account:shared")), "same bucket as sign-in");
});

test("deciding an appeal twice changes nothing the second time", async () => {
  for (const second of ["approve", "deny"]) {
    const env = makeEnv();
    const db = env.__sqlite;
    const admin = await seedUser(db, { username: "boss", role: "moderator" });
    const member = await seedUser(db, { username: "banned", password: PASSWORD });
    seedBan(db, member);
    assert.equal((await appeal(env, { username: "banned", password: PASSWORD })).status, 201);
    const id = Number(db.prepare("SELECT id FROM appeals").get()?.id);
    const decide = (decision: string) => call(env, `/api/admin/appeals/${id}/${decision}`, { method: "POST", session: forgeSession(db, admin), body: {} });
    const notices = () => db.prepare("SELECT label FROM notifications WHERE user_id = ?").all(member).map((row) => row.label);
    assert.equal((await decide("deny")).status, 200);
    assert.equal((await decide(second)).status, 409);
    assert.equal(db.prepare("SELECT revoked_at FROM bans WHERE user_id = ?").get(member)?.revoked_at, null, `${second}: the ban stands`);
    assert.deepEqual(notices(), ["Your appeal was reviewed and denied."], `${second}: told once`);
  }
});

test("approving a waiting appeal lifts the ban, its networks and its statement, and says so once", async () => {
  const env = makeEnv();
  const db = env.__sqlite;
  const admin = await seedUser(db, { username: "boss", role: "moderator" });
  const member = await seedUser(db, { username: "banned", password: PASSWORD });
  seedBan(db, member);
  const ban = Number(db.prepare("SELECT id FROM bans").get()?.id);
  db.prepare("INSERT INTO banned_ips (ban_id, ip_hash, created_at) VALUES (?, 'x', 1)").run(ban);
  db.prepare("INSERT INTO moderation_statements (public_id, user_id, source, target_kind, target_id, restriction, starts_at, facts, origin, " +
    "ground, ground_ref, explanation, redress, created_at) VALUES ('aaaaaaaaaaaaaaaa', ?, 'ban', 'account', ?, 'account_termination', 1, 'f', " +
    "'own_initiative', 'house_rule', 'r', 'e', 'ban_appeal', 1)").run(member, String(member));
  assert.equal((await appeal(env, { username: "banned", password: PASSWORD })).status, 201);
  const id = Number(db.prepare("SELECT id FROM appeals").get()?.id);
  const response = await call(env, `/api/admin/appeals/${id}/approve`, { method: "POST", session: forgeSession(db, admin), body: {} });
  assert.equal(response.status, 200);
  assert.equal(db.prepare("SELECT status FROM appeals").get()?.status, "approved");
  assert.notEqual(db.prepare("SELECT revoked_at FROM bans").get()?.revoked_at, null);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM banned_ips").get()?.n, 0);
  assert.equal(db.prepare("SELECT reversal FROM moderation_statements").get()?.reversal, "appeal");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ?").get(member)?.n, 1);
});

test("deleting an account takes its appeals along, and nobody else's", async () => {
  const env = makeEnv();
  const db = env.__sqlite;
  const gone = await seedUser(db, { username: "leaving", password: PASSWORD });
  const stays = await seedUser(db, { username: "staying", password: PASSWORD });
  for (const user of [gone, stays]) {
    db.prepare("INSERT INTO appeals (user_id, ban_id, kind, body, created_at) VALUES (?, 1, 'ban', 'my side of it', 1)").run(user);
  }
  assert.equal((await call(env, "/api/me/delete", { method: "POST", session: forgeSession(db, gone), body: {} })).status, 200);
  assert.deepEqual(db.prepare("SELECT user_id FROM appeals").all().map((row) => row.user_id), [stays]);
});
