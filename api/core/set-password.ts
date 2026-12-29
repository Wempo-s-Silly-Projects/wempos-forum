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

// The ONE place a password is stored. Every path that sets one (first-time
// setup and sign-up, the settings change, the email reset, the Accounts v2
// upgrade) comes through here, and tests/set-password-single-writer.test.ts
// fails if any other module writes password_hash. (passwords.ts keeps its
// rehash of the SAME password at sign-in; that one changes no credential.)
//
// Setting a password on an existing account, in one batch:
//   - hash and write it, and bump users.auth_epoch (api/core/auth-epoch.ts),
//     which ends Wempo Accounts, blog and chat sessions on their next check;
//   - end every forum session of the member except the one that just proved
//     the old password (if the caller names it);
//   - passkeys stay unless the caller asks to drop them.
// The follow-up deletes only fire when the new hash really landed (the
// EXISTS guard), so a refused write changes nothing else.
//
// Staff (stored roles that map to admin or owner) need a second proof: a
// fresh code from their authenticator app. Staff without 2FA are refused
// with a message telling them to turn it on first. Creating an account
// (setup, sign-up) never needs one: there's nothing to take over yet.
import { forumDb, type ForumResult, type ForumStatement } from "./forum-db.ts";
import { AUTH_EPOCH_BUMP_SQL } from "./auth-epoch.ts";
import { nowSeconds } from "./crypto.ts";
import { HttpError } from "./http.ts";
import { hashPassword } from "./passwords.ts";
import { isAdminOrOwner, publicRole } from "./roles.ts";
import { wroteRow } from "./write-result.ts";
import { checkMemberCode, codeAnswer } from "../twofa.ts";

export const STAFF_PASSWORD_NEEDS_2FA = "staff accounts need 2FA on to change the password. turn on 2FA in settings first, then try again.";
export const STAFF_PASSWORD_CODE = "staff accounts need a fresh 2FA code to change the password. type the code from your app and try again.";

export interface SqlPart {
  readonly sql: string;
  readonly binds: readonly unknown[];
}

export interface SetPasswordInput {
  readonly userId: number;
  // Already checked by the caller (length, policy).
  readonly password: string;
  // The session that just proved the old password; every other one ends.
  readonly keepSessionHash?: string | null | undefined;
  readonly dropPasskeys?: boolean | undefined;
  // The staff second proof: the code from the request body, unparsed.
  readonly secondProof?: unknown;
  // Refuse the write while the member has an active ban.
  readonly requireNotBanned?: boolean | undefined;
  // More columns for the same UPDATE (e.g. the Accounts v2 flip).
  readonly extraSet?: SqlPart | undefined;
  // More conditions for the same UPDATE.
  readonly extraWhere?: SqlPart | undefined;
  // More statements for the same batch, after the credential writes.
  readonly alsoRun?: readonly ForumStatement[] | undefined;
}

export interface SetPasswordResult {
  // Did the new hash land? false = a guard (ban, extraWhere, no such user) refused it.
  readonly written: boolean;
  readonly results: ForumResult<unknown>[];
}

// The staff gate, before anything is written.
async function assertSecondProof(env: Env, userId: number, secondProof: unknown): Promise<void> {
  const row = await forumDb(env).prepare("SELECT role FROM users WHERE id = ? LIMIT 1").bind(userId).first<{ role: string }>();
  if (!row || !isAdminOrOwner(publicRole(String(row.role ?? "")))) return;
  const valid = await checkMemberCode(env, userId, codeAnswer(secondProof), { totpOnly: true });
  if (valid === null) throw new HttpError(403, STAFF_PASSWORD_NEEDS_2FA);
  if (!valid) throw new HttpError(403, STAFF_PASSWORD_CODE);
}

const ACTIVE_BAN_GUARD = " AND NOT EXISTS (SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?))";
const NEW_HASH_LANDED = "EXISTS (SELECT 1 FROM users WHERE id = ? AND password_salt = ? AND password_hash = ?)";

export async function setPassword(env: Env, input: SetPasswordInput): Promise<SetPasswordResult> {
  const { userId } = input;
  if (!Number.isSafeInteger(userId) || userId < 1) throw new HttpError(404, "couldn't find that member.");
  await assertSecondProof(env, userId, input.secondProof);
  const db = forumDb(env);
  const hashed = await hashPassword(input.password, env.PASSWORD_PEPPER);
  const landed = [userId, hashed.salt, hashed.hash] as const;

  let updateSql = "UPDATE users SET password_salt = ?, password_hash = ?, password_version = ?, " + AUTH_EPOCH_BUMP_SQL;
  const updateBinds: unknown[] = [hashed.salt, hashed.hash, hashed.version];
  if (input.extraSet) {
    updateSql += ", " + input.extraSet.sql;
    updateBinds.push(...input.extraSet.binds);
  }
  updateSql += " WHERE id = ?";
  updateBinds.push(userId);
  if (input.requireNotBanned) {
    updateSql += ACTIVE_BAN_GUARD;
    updateBinds.push(userId, nowSeconds());
  }
  if (input.extraWhere) {
    updateSql += " AND " + input.extraWhere.sql;
    updateBinds.push(...input.extraWhere.binds);
  }

  const keep = input.keepSessionHash;
  const statements: ForumStatement[] = [
    db.prepare(updateSql).bind(...updateBinds),
    keep
      ? db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ? AND " + NEW_HASH_LANDED).bind(userId, keep, ...landed)
      : db.prepare("DELETE FROM sessions WHERE user_id = ? AND " + NEW_HASH_LANDED).bind(userId, ...landed),
  ];
  if (input.dropPasskeys) {
    statements.push(db.prepare("DELETE FROM passkeys WHERE user_id = ? AND " + NEW_HASH_LANDED).bind(userId, ...landed));
  }
  statements.push(...(input.alsoRun ?? []));
  const results = await db.batch(statements);
  const written = wroteRow(results[0]);
  return { written, results };
}

export interface NewAccount {
  readonly username: string;
  readonly usernameKey: string;
  readonly password: string;
  // STORED role vocabulary (api/core/roles.ts).
  readonly storedRole: string;
  // First-owner setup: insert only while no owner exists, in the same statement.
  readonly onlyIfNoOwner: boolean;
}

// The account row for setup and sign-up. Accounts v2 from birth (0102).
export async function newAccountStatement(env: Env, account: NewAccount): Promise<ForumStatement> {
  const hashed = await hashPassword(account.password, env.PASSWORD_PEPPER);
  const now = nowSeconds();
  const columns = "INSERT INTO users (username, username_key, password_salt, password_hash, password_version, role, bio, created_at, " +
    "account_version, accounts_v2_at) ";
  const binds = [account.username, account.usernameKey, hashed.salt, hashed.hash, hashed.version, account.storedRole, now, now];
  // The SQL literal is the STORED owner value ('admin'), not the public 'owner'.
  return account.onlyIfNoOwner
    ? forumDb(env).prepare(columns + "SELECT ?, ?, ?, ?, ?, ?, '', ?, 2, ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')").bind(...binds)
    : forumDb(env).prepare(columns + "VALUES (?, ?, ?, ?, ?, ?, '', ?, 2, ?)").bind(...binds);
}
