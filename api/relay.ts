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

// Credential relay for Wempo Accounts. Accounts shares this worker's D1
// (users table) but never holds PASSWORD_PEPPER or sees a password hash, so
// it delegates credential work here over its FORUM_WORKER service binding:
//   password-verify    → "are these credentials correct?" (every sign-in)
//   password-set       → store a new salt/hash under THIS worker's pepper
//   session-revoke-all → "sign out everywhere" for one member's forum sessions
//   totp-verify        → "is this 2FA code right?" (the seed is sealed under
//                        the pepper, so only this worker can open it)
// Without these routes no one can sign in through Accounts.
//
// Trust model: these routes answer credential questions, which makes them a
// password oracle if exposed. The gate is a shared secret token env.RELAY_TOKEN
// (a Cloudflare secret installed on BOTH workers; never in git — the
// constant-time compare below is the whole auth). No cookies, no CSRF, no
// CAPTCHA: the token IS the auth, and the existing login/password-change
// rate limiters throttle per-username hammering exactly like the forum's own
// login route. Response bodies never include salt/hash material — only ids,
// usernames, and roles.
import { forumDb } from "./core/forum-db.ts";
import { equalConstantTime } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import {
  hashPassword, isValidPassword, PASSWORD_HASH_VERSION, upgradeStalePasswordHash, verifyPassword,
} from "./core/passwords.ts";
import { assertPasswordPolicy } from "./core/password-policy.ts";
import { isValidUsername, publicUser, userByUsernameKey } from "./core/shapers.ts";
import { revealTotpSecret } from "./core/totp-secret-box.ts";
import { codeAnswer, verifyCodeAnswer } from "./twofa.ts";
import { wroteRow } from "./core/write-result.ts";

const DUMMY_SALT = "00000000000000000000000000000000";
const DUMMY_HASH = "0000000000000000000000000000000000000000000000000000000000000000";

// The worker-to-worker gate: a present-but-unmatched token answers 403 with
// the same copy an absent token gets, so probing tells an attacker nothing.
async function requireRelayToken(request: Request, env: Env) {
  const expected = env.RELAY_TOKEN;

  if (!expected || typeof expected !== "string") {
    throw new HttpError(503, "relay is not configured.");
  }

  const supplied = request.headers.get("X-Relay-Token") || "";

  if (!equalConstantTime(supplied, expected)) {
    throw new HttpError(403, "relay refused.");
  }
}

export async function handleRelayRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === "/api/relay/password-verify" && method === "POST") {
    await requireRelayToken(request, env);
    const body = await readJson(request);
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!isValidUsername(username) || password.length < 1 || password.length > 128) {
      throw new HttpError(400, "type a username and password.");
    }

    // Same throttle tier as the forum login route, keyed by account so one
    // username cannot be hammered from rotating IPs through the relay.
    await rateLimit(request, env, "login", "account:" + username.toLowerCase());

    // Unknown usernames burn PBKDF2 against the dummy salt exactly like the
    // login route does — no existence oracle even for a token holder.
    const user = await userByUsernameKey(env, username.toLowerCase());
    const valid = await verifyPassword(
      password,
      user ? user.password_salt : DUMMY_SALT,
      user ? user.password_hash : DUMMY_HASH,
      env.PASSWORD_PEPPER,
      user ? user.password_version : PASSWORD_HASH_VERSION,
    );

    if (!user || !valid) {
      return json({ valid: false });
    }
    // A Wempo Accounts sign-in is a sign-in too: upgrade an older hash (0130).
    await upgradeStalePasswordHash(forumDb(env), user, password, env.PASSWORD_PEPPER);

    return json({ valid: true, user: publicUser(user) });
  }

  if (path === "/api/relay/password-set" && method === "POST") {
    await requireRelayToken(request, env);
    const body = await readJson(request);
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!isValidUsername(username) || !isValidPassword(password)) {
      throw new HttpError(400, "enter a username and a valid password.");
    }
    // A reset is a new password too (Discourse once missed this, 854d9c8).
    await assertPasswordPolicy(env, request, password);

    await rateLimit(request, env, "password-change", "account:" + username.toLowerCase());

    const hashed = await hashPassword(password, env.PASSWORD_PEPPER);
    const usernameKey = username.toLowerCase();
    // A new password ends every forum session of the member, in the same
    // batch, like the in-forum password change (api/profiles.ts): a session
    // stolen before the reset must not outlive it.
    const [result] = await forumDb(env).batch([
      forumDb(env).prepare(
        "UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE username_key = ?",
      ).bind(hashed.salt, hashed.hash, hashed.version, usernameKey),
      forumDb(env).prepare(
        "DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE username_key = ?)",
      ).bind(usernameKey),
      // ...and every passkey: a passkey signs in on its own.
      forumDb(env).prepare(
        "DELETE FROM passkeys WHERE user_id = (SELECT id FROM users WHERE username_key = ?)",
      ).bind(usernameKey),
    ]);

    if (!wroteRow(result)) {
      throw new HttpError(404, "no such user.");
    }

    const user = await userByUsernameKey(env, usernameKey);
    return json({ changed: true, user: user ? publicUser(user) : null });
  }

  if (path === "/api/relay/session-revoke-all" && method === "POST") {
    // The Accounts management page's "sign out everywhere" leg: forum
    // sessions hash into THIS database's one `sessions` table, so a single
    // keyed DELETE here signs the member out of the forum at once — the
    // accounts worker's own wa_sso_sessions rows stay its business, and it
    // never touches `sessions` directly.
    await requireRelayToken(request, env);
    const body = await readJson(request);
    const userId = body.userId;

    // Shape gate BEFORE any storage question, and strict: a JSON number only
    // (a "9" string is a caller bug, not a coercion to paper over). A whole
    // number of at least 1 — D1 integer ids only; anything else never
    // reaches the table.
    if (typeof userId !== "number" || !Number.isInteger(userId) || userId < 1 || userId > Number.MAX_SAFE_INTEGER) {
      throw new HttpError(400, "a valid user ID is required.");
    }

    // The same credential-adjacent tier the set-password leg rides (no new
    // wrangler binding), keyed by user id rather than username: one
    // destructive relay verb cannot be hammered from one caller.
    await rateLimit(request, env, "password-change", "user:" + userId);

    // ALWAYS user_id-scoped — the WHERE clause is the whole safety story:
    // guest-shaped sessions carry user_id NULL and `= ?` never matches NULL,
    // so they are untouched by construction (session.mjs's guest discipline).
    // Sign out everywhere also drops passkeys: one an intruder added would
    // otherwise sign straight back in (security audit 2026-12-17).
    const [result] = await forumDb(env).batch([
      // RETURNING counts this DELETE's own rows: meta.changes would also
      // count rows a trigger or cascade wrote (api/core/write-result.ts).
      forumDb(env).prepare("DELETE FROM sessions WHERE user_id = ? RETURNING user_id").bind(userId),
      forumDb(env).prepare("DELETE FROM passkeys WHERE user_id = ?").bind(userId),
    ]);

    // Zero rows is the same answer shape as any other count ({ revoked: 0 }):
    // no existence oracle for an unknown/expunged user (the password-verify
    // discipline). Only the count rides back — never token material.
    return json({ revoked: result?.results?.length ?? 0 });
  }

  if (path === "/api/relay/totp-verify" && method === "POST") {
    // Accounts cannot open a sealed 2FA seed (it never holds the pepper), so
    // it asks here after the password already verified. Same strict shape as
    // session-revoke-all: a JSON number id only.
    await requireRelayToken(request, env);
    const body = await readJson(request);
    const userId = body.userId;

    if (typeof userId !== "number" || !Number.isInteger(userId) || userId < 1 || userId > Number.MAX_SAFE_INTEGER) {
      throw new HttpError(400, "a valid user ID is required.");
    }

    // The strict code-guessing tier the forum's own 2FA step rides.
    await rateLimit(request, env, "totp", "user:" + userId);

    const row = await forumDb(env).prepare(
      "SELECT u.totp_secret, a.algorithm FROM users u LEFT JOIN totp_algorithms a ON a.user_id = u.id " +
        "WHERE u.id = ? AND u.totp_enabled = 1 AND u.totp_secret IS NOT NULL LIMIT 1",
    ).bind(userId).first<{ totp_secret: string; algorithm: string | null }>();

    // No 2FA row, an unopenable box or a wrong code are all the same answer.
    // Backup codes and the one-use-per-step replay guard ride along because
    // this is the forum's own verifier.
    if (!row) return json({ valid: false });
    const { secret } = await revealTotpSecret(env, userId, "totp_secret", row.totp_secret);
    const valid = await verifyCodeAnswer(forumDb(env), userId, secret, codeAnswer(body.code), row.algorithm);
    return json({ valid });
  }

  return null;
}
