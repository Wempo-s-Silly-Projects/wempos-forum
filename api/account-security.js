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

// The account security card: 2FA state, backup codes left and how many other
// sessions are signed in, plus "sign out everywhere else" (which also drops
// passkeys, so a lost device can't sign back in). Changing the password and
// deleting the account live here too.
import { accountDeletionStatements } from "./core/account-deletion.js";
import { dropWaitingCodes } from "./core/app-sessions.js";
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { assertNotBanned, assertStaffTwoFactor, requireSignedInRead, requireUser } from "./core/auth.js";
import { HttpError } from "./core/errors.js";
import { json, rateLimit, readJson, requireRowChanged } from "./core/http.js";
import { assertPasswordPolicy } from "./core/password-policy.js";
import { hashPassword, isValidPassword, verifyPassword } from "./core/passwords.js";
import { userById } from "./core/shapers.js";
import { removeWebhooksOf } from "./webhook-calls.js";

const NO_STORE = Object.freeze({ "Cache-Control": "no-store" });

async function readSecurityCounts(env, userId, tokenHash) {
  const row = await db(env).prepare(
    "SELECT u.totp_enabled AS totp_enabled, " +
      "(SELECT COUNT(*) FROM totp_backup_codes b WHERE b.user_id = u.id AND b.used_at IS NULL) AS codes, " +
      "(SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.token_hash != ? AND s.expires_at > ?) AS others " +
      "FROM users u WHERE u.id = ? LIMIT 1",
  ).bind(tokenHash, nowSeconds(), userId).first();
  const totpEnabled = Number(row?.totp_enabled) === 1;
  return { totpEnabled, backupCodesLeft: totpEnabled ? Number(row?.codes) || 0 : 0, otherSessions: Number(row?.others) || 0 };
}

async function securityCard(request, env) {
  const session = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read", String(session.user.id));
  return json(await readSecurityCounts(env, session.user.id, session.tokenHash), 200, NO_STORE);
}

async function signOutOthers(request, env) {
  const session = await requireUser(request, env);
  await rateLimit(request, env, "write", String(session.user.id));
  await dropWaitingCodes(request, env, session.user.id);
  const [result] = await db(env).batch([
    db(env).prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ? RETURNING token_hash").bind(session.user.id, session.tokenHash),
    db(env).prepare("DELETE FROM passkeys WHERE user_id = ?").bind(session.user.id),
    db(env).prepare("DELETE FROM api_keys WHERE user_id = ?").bind(session.user.id),
    db(env).prepare("DELETE FROM ownership_offers WHERE from_id = ?").bind(session.user.id),
  ]);
  await removeWebhooksOf(env, session.user.id);
  return json({ signedOut: result?.results?.length ?? 0 }, 200, NO_STORE);
}

async function changePassword(request, env) {
  const { user, tokenHash } = await requireUser(request, env);
  assertStaffTwoFactor(user);
  await assertNotBanned(env, user.id);
  const { currentPassword, newPassword } = await readJson(request);
  if (typeof currentPassword !== "string" || currentPassword.length > 128 || !isValidPassword(newPassword)) {
    throw new HttpError(400, "enter your current password and a new password of 12–128 characters.");
  }
  await assertPasswordPolicy(env, request, newPassword);
  await rateLimit(request, env, "password-change", String(user.id));
  const row = await userById(env, user.id);
  if (!row || !(await verifyPassword(currentPassword, row.password_salt, row.password_hash, env.PASSWORD_PEPPER, row.password_version))) {
    throw new HttpError(401, "your current password isn't right.");
  }
  const { salt, hash, version } = await hashPassword(newPassword, env.PASSWORD_PEPPER);
  await dropWaitingCodes(request, env, user.id);
  // Other sessions, every passkey, API key, webhook and waiting email links and a waiting ownership offer go only if the new password landed.
  const landed = "EXISTS (SELECT 1 FROM users WHERE id = ? AND password_salt = ? AND password_hash = ?)";
  const [changed] = await db(env).batch([
    db(env).prepare(
      "UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE id = ? AND NOT EXISTS (" +
        "SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?))",
    ).bind(salt, hash, version, user.id, user.id, nowSeconds()),
    db(env).prepare(`DELETE FROM sessions WHERE user_id = ? AND token_hash != ? AND ${landed}`).bind(user.id, tokenHash, user.id, salt, hash),
    db(env).prepare(`DELETE FROM api_keys WHERE user_id = ? AND ${landed}`).bind(user.id, user.id, salt, hash),
    db(env).prepare(`DELETE FROM passkeys WHERE user_id = ? AND ${landed}`).bind(user.id, user.id, salt, hash),
    db(env).prepare(`DELETE FROM email_tokens WHERE user_id = ? AND ${landed}`).bind(user.id, user.id, salt, hash),
    db(env).prepare(`DELETE FROM totp_challenges WHERE user_id = ? AND ${landed}`).bind(user.id, user.id, salt, hash),
    db(env).prepare(`DELETE FROM ownership_offers WHERE from_id = ? AND ${landed}`).bind(user.id, user.id, salt, hash),
  ]);
  requireRowChanged(changed);
  await removeWebhooksOf(env, user.id);
  return json({ ok: true });
}

// Banned members can still delete their account: it's their way out, and it
// can't lift or lengthen a ban.
async function deleteAccount(request, env) {
  const { user } = await requireUser(request, env);
  const userId = Number(user.id);
  const { currentPassword } = await readJson(request);
  if (typeof currentPassword !== "string" || !currentPassword || currentPassword.length > 128) throw new HttpError(400, "enter your current password to delete your account.");
  await rateLimit(request, env, "password-change", String(userId));
  const row = await userById(env, userId);
  if (!row || !(await verifyPassword(currentPassword, row.password_salt, row.password_hash, env.PASSWORD_PEPPER, row.password_version))) {
    throw new HttpError(401, "your current password isn't right.");
  }
  const results = await db(env).batch(accountDeletionStatements(db(env), userId, { at: nowSeconds(), mark: { reason: "account-delete", byId: userId } }));
  if (!wroteRow(results.at(-1))) throw new HttpError(404, "couldn't find that account.");
  return json({ deleted: true });
}

/** /api/me/security, /api/me/sessions/sign-out-others, /api/me/password and /api/me/delete. */
export function handleAccountSecurityRoutes(request, env, url, path, method) {
  if (path === "/api/me/security" && method === "GET") return securityCard(request, env);
  if (path === "/api/me/sessions/sign-out-others" && method === "POST") return signOutOthers(request, env);
  if (path === "/api/me/password" && method === "PATCH") return changePassword(request, env);
  if (path === "/api/me/delete" && method === "POST") return deleteAccount(request, env);
  return null;
}
