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
// passkeys, so a lost device can't sign back in).
import { db, nowSeconds } from "./core/db.js";
import { requireSignedInRead, requireUser } from "./core/auth.js";
import { json, rateLimit } from "./core/http.js";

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
  const [result] = await db(env).batch([
    db(env).prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ? RETURNING token_hash").bind(session.user.id, session.tokenHash),
    db(env).prepare("DELETE FROM passkeys WHERE user_id = ?").bind(session.user.id),
  ]);
  return json({ signedOut: result?.results?.length ?? 0 }, 200, NO_STORE);
}

/** GET /api/me/security and POST /api/me/sessions/sign-out-others. */
export function handleAccountSecurityRoutes(request, env, url, path, method) {
  if (path === "/api/me/security" && method === "GET") return securityCard(request, env);
  if (path === "/api/me/sessions/sign-out-others" && method === "POST") return signOutOthers(request, env);
  return null;
}
