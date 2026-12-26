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

// Staff invite codes for invite_only sign-up. Each code is one site_settings
// row keyed by the code's SHA-256 ("invite_code.<hash>"), so the plain code
// exists only in the reply that made it. A code works while it has uses
// left, hasn't expired, and the admin or owner who made it still holds the
// role and isn't banned.
import { db, nowSeconds } from "./core/db.js";
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { HttpError, fail } from "./core/errors.js";
import { json, rateLimit, readJson } from "./core/http.js";
import { randomToken, sha256Hex } from "./core/crypto.js";

export const INVITE_CODE_PREFIX = "invite_code.";
export const INVITE_CODE_MAX_USES = 50;
export const INVITE_CODE_MAX_DAYS = 30;
export const INVITE_CODE_LIMIT = 100;
const CODE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const ID_PATTERN = /^[0-9a-f]{64}$/;
const DAY = 24 * 60 * 60;

const keyFor = async (code) => INVITE_CODE_PREFIX + (await sha256Hex(code));
const isCode = (value) => typeof value === "string" && CODE_PATTERN.test(value);

// ?1 = now. Stored roles: 'moderator' is a public admin, 'admin' the owner.
const ISSUER_OK =
  "AND EXISTS (SELECT 1 FROM users WHERE users.id = json_extract(site_settings.value, '$.by') " +
  "AND users.role IN ('moderator', 'admin')) " +
  "AND NOT EXISTS (SELECT 1 FROM bans WHERE bans.user_id = json_extract(site_settings.value, '$.by') " +
  "AND bans.revoked_at IS NULL AND (bans.expires_at IS NULL OR bans.expires_at > ?1))";

const LIVE_SQL =
  "SELECT key, value, updated_at FROM site_settings WHERE substr(key, 1, " + INVITE_CODE_PREFIX.length + ") = ?2 " +
  "AND json_extract(value, '$.left') > 0 AND json_extract(value, '$.expires') > ?1 " + ISSUER_OK;

/** Spends one use in one guarded statement. The row key, or null when the code doesn't work. */
export async function takeInviteUse(env, code) {
  if (!isCode(code)) return null;
  const key = await keyFor(code);
  const result = await db(env).prepare(
    "UPDATE site_settings SET value = json_set(value, '$.left', json_extract(value, '$.left') - 1) " +
      "WHERE key = ?2 AND json_extract(value, '$.left') > 0 AND json_extract(value, '$.expires') > ?1 " + ISSUER_OK,
  ).bind(nowSeconds(), key).run();
  return Number(result.meta?.changes) === 1 ? key : null;
}

/** Gives a use back when the account couldn't be made after all. */
export async function giveInviteUseBack(env, key) {
  await db(env).prepare("UPDATE site_settings SET value = json_set(value, '$.left', json_extract(value, '$.left') + 1) WHERE key = ?").bind(key).run();
}

function boundedInt(value, max, label) {
  if (value === undefined) return 1;
  if (!Number.isInteger(value) || value < 1 || value > max) throw new HttpError(400, `pick ${label} from 1 to ${max}.`);
  return value;
}

async function staffWriter(request, env) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "invite-codes:" + session.user.id);
  return session.user;
}

async function listCodes(request, env) {
  await requireStaff(request, env, false);
  const { results } = await db(env).prepare(
    "SELECT live.key, live.value, users.username AS by_username FROM (" + LIVE_SQL + ") AS live " +
      "LEFT JOIN users ON users.id = json_extract(live.value, '$.by') ORDER BY live.updated_at DESC LIMIT " + INVITE_CODE_LIMIT,
  ).bind(nowSeconds(), INVITE_CODE_PREFIX).all();
  const codes = (results || []).map((row) => {
    const data = JSON.parse(row.value);
    return {
      id: row.key.slice(INVITE_CODE_PREFIX.length),
      left: Number(data.left),
      expiresAt: new Date(Number(data.expires) * 1000).toISOString(),
      by: row.by_username ?? null,
    };
  });
  return json({ codes }, 200, { "Cache-Control": "no-store" });
}

async function createCode(request, env) {
  const user = await staffWriter(request, env);
  const body = await readJson(request);
  const fields = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const uses = boundedInt(fields.uses, INVITE_CODE_MAX_USES, "uses");
  const days = boundedInt(fields.days, INVITE_CODE_MAX_DAYS, "days");
  const now = nowSeconds();
  const live = await db(env).prepare("SELECT COUNT(*) AS n FROM (" + LIVE_SQL + ")").bind(now, INVITE_CODE_PREFIX).first();
  if (Number(live?.n) >= INVITE_CODE_LIMIT) throw new HttpError(409, "that's a lot of invite codes already. revoke a few first.");
  const code = randomToken(16);
  const expires = now + days * DAY;
  await db(env).prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)")
    .bind(await keyFor(code), JSON.stringify({ by: Number(user.id), created: now, expires, left: uses }), now).run();
  return json({ code, uses, expiresAt: new Date(expires * 1000).toISOString() }, 201);
}

// Revoking a code that's already gone is fine: the result is the same.
async function revokeCode(request, env, id) {
  await staffWriter(request, env);
  await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(INVITE_CODE_PREFIX + id).run();
  return json({ ok: true });
}

/** GET/POST /api/admin/invite-codes and DELETE /api/admin/invite-codes/<id> (admins). */
export async function handleInviteCodeRoutes(request, env, url, path, method) {
  if (path === "/api/admin/invite-codes") {
    if (method === "GET") return listCodes(request, env);
    if (method === "POST") return createCode(request, env);
    fail(405, "method_not_supported");
  }
  const match = path.match(/^\/api\/admin\/invite-codes\/([^/]+)$/);
  if (!match) return null;
  if (!ID_PATTERN.test(match[1])) fail(404, "not_found");
  if (method === "DELETE") return revokeCode(request, env, match[1]);
  fail(405, "method_not_supported");
}
