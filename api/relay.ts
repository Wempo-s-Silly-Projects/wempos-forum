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

// Credential questions Wempo Accounts asks the forum. Accounts shares this
// worker's D1 (users table) but never holds PASSWORD_PEPPER or sees a
// password hash, so it asks here, ONLY through the SignInRelay service
// entrypoint (api/internal-entrypoints.ts), never over the public internet:
//   /password-verify → "are these credentials correct?" (every sign-in)
//   /totp-verify     → "is this 2FA code right?" (the seed is sealed under
//                      the pepper, so only this worker can open it)
//   /sessions-end    → "sign out everywhere" for one member
// There is no password-set here: a password is only ever set on the forum
// itself (api/core/set-password.ts).
//
// The entrypoint has already checked the caller (binding props) and its key
// before any of these run. Response bodies never include salt/hash
// material, only ids, usernames and roles.
import { forumDb } from "./core/forum-db.ts";
import { bumpAuthEpoch } from "./core/auth-epoch.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { PASSWORD_HASH_VERSION, upgradeStalePasswordHash, verifyPassword } from "./core/passwords.ts";
import { isValidUsername, publicUser, userByUsernameKey } from "./core/shapers.ts";
import { checkMemberCode, codeAnswer } from "./twofa.ts";

const DUMMY_SALT = "00000000000000000000000000000000";
const DUMMY_HASH = "0000000000000000000000000000000000000000000000000000000000000000";

// Strict: a JSON number only (a "9" string is a caller bug, not a coercion
// to paper over), a whole number of at least 1.
function userIdFrom(body: Readonly<Record<string, unknown>>): number {
  const userId = body.userId;
  if (typeof userId !== "number" || !Number.isInteger(userId) || userId < 1 || userId > Number.MAX_SAFE_INTEGER) {
    throw new HttpError(400, "a valid user ID is required.");
  }
  return userId;
}

export async function relayPasswordVerify(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!isValidUsername(username) || password.length < 1 || password.length > 128) {
    throw new HttpError(400, "type a username and password.");
  }

  // The same bucket as the forum's own login route, keyed by account, so a
  // username gets no extra tries by coming through Accounts.
  await rateLimit(request, env, "login", "account:" + username.toLowerCase());

  // Unknown usernames burn PBKDF2 against the dummy salt exactly like the
  // login route does: no existence oracle even for a key holder.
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

export async function relayTotpVerify(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  const userId = userIdFrom(body);
  // The strict code-guessing tier the forum's own 2FA step rides.
  await rateLimit(request, env, "totp", "user:" + userId);
  // No 2FA row, an unopenable box or a wrong code are all the same answer.
  // Backup codes and the one-use-per-step replay guard ride along because
  // this is the forum's own verifier.
  const valid = await checkMemberCode(env, userId, codeAnswer(body.code));
  return json({ valid: valid === true });
}

export async function relaySessionsEnd(request: Request, env: Env, caller: string): Promise<Response> {
  const body = await readJson(request);
  const userId = userIdFrom(body);
  await rateLimit(request, env, "password-change", caller + ":user:" + userId);
  // ALWAYS user_id-scoped: guest sessions carry user_id NULL and `= ?` never
  // matches NULL. Passkeys go too (one an intruder added would otherwise
  // sign straight back in), and the epoch bump ends Accounts, blog and chat
  // sessions on their next check.
  const db = forumDb(env);
  const [result] = await db.batch([
    // RETURNING counts this DELETE's own rows (api/core/write-result.ts).
    db.prepare("DELETE FROM sessions WHERE user_id = ? RETURNING user_id").bind(userId),
    db.prepare("DELETE FROM passkeys WHERE user_id = ?").bind(userId),
    bumpAuthEpoch(db, userId),
  ]);
  // Zero rows is the same answer shape as any other count: no existence
  // oracle for an unknown user.
  return json({ revoked: result?.results?.length ?? 0 });
}
