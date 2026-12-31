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

// The relay for Wempo Accounts. That Worker shares our members but never holds
// PASSWORD_PEPPER, so it asks this one about passwords, 2FA codes and sessions
// over its service binding. Without the relay nobody can sign in there.
//
// These routes answer "is this the right password?", so the shared secret
// RELAY_TOKEN is the whole gate: no cookies, no CSRF token. Guessing is slowed
// down per account, and no answer ever carries a salt or a hash.
import { hashPassword, isValidPassword, upgradeStalePasswordHash } from "./core/passwords.js";
import { equalConstantTime } from "./core/crypto.js";
import { db, wroteRow } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { assertPasswordPolicy } from "./core/password-policy.js";
import { routesFrom } from "./core/routes.js";
import { isValidUsername, publicUser, userByUsernameKey } from "./core/shapers.js";
import { revealTotpSecret } from "./core/totp-secret-box.js";
import { passwordMatches } from "./session.js";
import { codeAnswer, verifyCodeAnswer } from "./twofa.js";
import { removeWebhooksOf } from "./webhook-calls.js";

// A wrong token and a missing one get the same answer.
function requireRelayToken(request, env) {
  if (!env.RELAY_TOKEN || typeof env.RELAY_TOKEN !== "string") throw new HttpError(503, "relay is not configured.");
  if (!equalConstantTime(request.headers.get("X-Relay-Token") ?? "", env.RELAY_TOKEN)) throw new HttpError(403, "relay refused.");
}

/** A relay route: the token first, then `answer(request, env, body)`. */
const relayed = (answer) => async (request, env) => {
  requireRelayToken(request, env);
  return answer(request, env, await readJson(request));
};

const credentials = ({ username, password }) => ({
  username: typeof username === "string" ? username.trim() : "",
  password: typeof password === "string" ? password : "",
});

function memberId({ userId }) {
  if (!Number.isSafeInteger(userId) || userId < 1) throw new HttpError(400, "a valid user ID is required.");
  return userId;
}

async function verifyPassword(request, env, body) {
  const { username, password } = credentials(body);
  if (!isValidUsername(username) || password.length < 1 || password.length > 128) throw new HttpError(400, "type a username and password.");
  const key = username.toLowerCase();
  await rateLimit(request, env, "login", "account:" + key);
  const user = await userByUsernameKey(env, key);
  // Takes as long for a name nobody has.
  if (!(await passwordMatches(env, user, password))) return json({ valid: false });
  await upgradeStalePasswordHash(db(env), user, password, env.PASSWORD_PEPPER);
  return json({ valid: true, user: publicUser(user) });
}

async function setPassword(request, env, body) {
  const { username, password } = credentials(body);
  if (!isValidUsername(username) || !isValidPassword(password)) throw new HttpError(400, "enter a username and a valid password.");
  await assertPasswordPolicy(env, request, password);
  const key = username.toLowerCase();
  await rateLimit(request, env, "password-change", "account:" + key);
  const { salt, hash, version } = await hashPassword(password, env.PASSWORD_PEPPER);
  // Clears the same things as every other password change in the forum.
  const theirs = "(SELECT id FROM users WHERE username_key = ?)";
  const [changed] = await db(env).batch([
    db(env).prepare("UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE username_key = ?").bind(salt, hash, version, key),
    db(env).prepare(`DELETE FROM sessions WHERE user_id = ${theirs}`).bind(key),
    db(env).prepare(`DELETE FROM passkeys WHERE user_id = ${theirs}`).bind(key),
    db(env).prepare(`DELETE FROM api_keys WHERE user_id = ${theirs}`).bind(key),
    db(env).prepare(`DELETE FROM email_tokens WHERE user_id = ${theirs}`).bind(key),
    db(env).prepare(`DELETE FROM totp_challenges WHERE user_id = ${theirs}`).bind(key),
    db(env).prepare(`DELETE FROM ownership_offers WHERE from_id = ${theirs}`).bind(key),
  ]);
  if (!wroteRow(changed)) throw new HttpError(404, "no such user.");
  const user = await userByUsernameKey(env, key);
  await removeWebhooksOf(env, Number(user.id));
  return json({ changed: true, user: publicUser(user) });
}

// "Sign out everywhere". Passkeys, API keys and webhooks go too, or one an
// intruder added would let them straight back in. A member who doesn't exist answers 0, like any other.
async function endSessions(request, env, body) {
  const userId = memberId(body);
  await rateLimit(request, env, "password-change", "user:" + userId);
  const [ended] = await db(env).batch([
    db(env).prepare("DELETE FROM sessions WHERE user_id = ? RETURNING user_id").bind(userId),
    db(env).prepare("DELETE FROM passkeys WHERE user_id = ?").bind(userId),
    db(env).prepare("DELETE FROM api_keys WHERE user_id = ?").bind(userId),
  ]);
  await removeWebhooksOf(env, userId);
  return json({ revoked: ended?.results?.length ?? 0 });
}

// No 2FA, a secret that won't open and a wrong code all answer the same.
async function verifyTotp(request, env, body) {
  const userId = memberId(body);
  await rateLimit(request, env, "totp", "user:" + userId);
  const member = await db(env).prepare(
    "SELECT u.totp_secret, a.algorithm FROM users u LEFT JOIN totp_algorithms a ON a.user_id = u.id " +
      "WHERE u.id = ? AND u.totp_enabled = 1 AND u.totp_secret IS NOT NULL",
  ).bind(userId).first();
  if (!member) return json({ valid: false });
  const { secret } = await revealTotpSecret(env, userId, "totp_secret", member.totp_secret);
  return json({ valid: await verifyCodeAnswer(db(env), userId, secret, codeAnswer(body.code), member.algorithm) });
}

export const handleRelayRoutes = routesFrom([
  { path: /^\/api\/relay\/password-verify$/, POST: relayed(verifyPassword) },
  { path: /^\/api\/relay\/password-set$/, POST: relayed(setPassword) },
  { path: /^\/api\/relay\/session-revoke-all$/, POST: relayed(endSessions) },
  { path: /^\/api\/relay\/totp-verify$/, POST: relayed(verifyTotp) },
]);
