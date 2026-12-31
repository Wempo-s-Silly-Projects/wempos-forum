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

// Accounts v2: the status a member sees and the one-way upgrade. Upgrading
// sets a new password (it must differ), signs every other session out and
// drops passkeys, so a leaked old password or device stops working.
import { dropWaitingCodes } from "./core/app-sessions.js";
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { assertNotBanned, assertStaffTwoFactor, requireSignedInRead, requireUser } from "./core/auth.js";
import { HttpError } from "./core/errors.js";
import { json, rateLimit, readJson, requireRowChanged } from "./core/http.js";
import { hashPassword, isValidPassword, verifyPassword } from "./core/passwords.js";
import { assertPasswordPolicy } from "./core/password-policy.js";
import { userByUsernameKey } from "./core/shapers.js";
import { ACCOUNT_VERSION_V2, accountsV2Status, readAccountVersion } from "./core/accounts-v2.js";
import { removeWebhooksOf } from "./webhook-calls.js";

const UPGRADE_FIELDS_MESSAGE = "enter your current password and a new password of 12–128 characters.";
export const ACCOUNTS_V2_SAME_PASSWORD_MESSAGE = "pick a new password that's different from your current one.";

// The password swap only lands on a legacy, unbanned account. The clean-up
// statements only run when the swap did (they check the new hash is stored).
function upgradeStatements(env, session, password, now) {
  const userId = session.user.id;
  const newHashStored = "EXISTS (SELECT 1 FROM users WHERE id = ? AND password_salt = ? AND password_hash = ?)";
  return [
    db(env).prepare(
      "UPDATE users SET password_salt = ?, password_hash = ?, password_version = ?, account_version = 2, accounts_v2_at = ? " +
        "WHERE id = ? AND account_version = 1 AND NOT EXISTS (SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
        "AND (expires_at IS NULL OR expires_at > ?))",
    ).bind(password.salt, password.hash, password.version, now, userId, userId, now),
    db(env).prepare(`DELETE FROM sessions WHERE user_id = ? AND token_hash != ? AND ${newHashStored}`)
      .bind(userId, session.tokenHash, userId, password.salt, password.hash),
    db(env).prepare(`DELETE FROM passkeys WHERE user_id = ? AND ${newHashStored}`).bind(userId, userId, password.salt, password.hash),
    db(env).prepare(`DELETE FROM api_keys WHERE user_id = ? AND ${newHashStored}`).bind(userId, userId, password.salt, password.hash),
    db(env).prepare(`DELETE FROM email_tokens WHERE user_id = ? AND ${newHashStored}`).bind(userId, userId, password.salt, password.hash),
    db(env).prepare(`DELETE FROM totp_challenges WHERE user_id = ? AND ${newHashStored}`).bind(userId, userId, password.salt, password.hash),
    db(env).prepare(`DELETE FROM ownership_offers WHERE from_id = ? AND ${newHashStored}`).bind(userId, userId, password.salt, password.hash),
  ];
}

async function upgrade(request, env) {
  const session = await requireUser(request, env);
  await assertNotBanned(env, session.user.id);
  // A password change, so staff need 2FA on first (required staff 2FA).
  assertStaffTwoFactor(session.user);
  const body = await readJson(request);
  if (typeof body.currentPassword !== "string" || typeof body.newPassword !== "string" ||
    body.currentPassword.length > 128 || !isValidPassword(body.newPassword)) {
    throw new HttpError(400, UPGRADE_FIELDS_MESSAGE);
  }
  await assertPasswordPolicy(env, request, body.newPassword);
  await rateLimit(request, env, "password-change", String(session.user.id));
  if ((await readAccountVersion(env, session.user.id)) === ACCOUNT_VERSION_V2) return json(accountsV2Status(ACCOUNT_VERSION_V2));
  const row = await userByUsernameKey(env, session.user.username.toLowerCase());
  if (!row || !(await verifyPassword(body.currentPassword, row.password_salt, row.password_hash, env.PASSWORD_PEPPER, row.password_version))) {
    throw new HttpError(401, "your current password isn't right.");
  }
  if (body.newPassword === body.currentPassword) throw new HttpError(400, ACCOUNTS_V2_SAME_PASSWORD_MESSAGE);
  const password = await hashPassword(body.newPassword, env.PASSWORD_PEPPER);
  const now = nowSeconds();
  await dropWaitingCodes(request, env, session.user.id);
  const [swap] = await db(env).batch(upgradeStatements(env, session, password, now));
  // Another tab finishing first is a success; anything else that changed no row is a ban.
  if (!wroteRow(swap) && (await readAccountVersion(env, session.user.id)) !== ACCOUNT_VERSION_V2) requireRowChanged(swap);
  if (wroteRow(swap)) await removeWebhooksOf(env, session.user.id);
  return json(accountsV2Status(ACCOUNT_VERSION_V2, now));
}

async function status(request, env) {
  const session = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read", String(session.user.id));
  return json(accountsV2Status(await readAccountVersion(env, session.user.id)));
}

/** GET /api/me/accounts-v2 and POST /api/me/accounts-v2/upgrade. */
export function handleAccountsV2Routes(request, env, url, path, method) {
  if (path === "/api/me/accounts-v2" && method === "GET") return status(request, env);
  if (path === "/api/me/accounts-v2/upgrade" && method === "POST") return upgrade(request, env);
  return null;
}
