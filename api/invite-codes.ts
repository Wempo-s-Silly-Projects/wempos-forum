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

// Invite codes for invite_only (Discourse-parity E2, owner ask 2026-12-16):
// Discourse's invite_only site setting, rebuilt for this forum (no Discourse
// code). While invite_only is on, POST /api/auth/register needs a code that
// staff made here. Codes only open the door: they grant no role, group or
// content, and they never sign anyone in to an account that already exists.
//
// Storage: one site_settings row per code, "invite_code.<sha256 of code>" =
// {"by","created","expires","left"}. The code itself is shown once, when it
// is made, and never stored. No migration.
//
// Advisories this is built against:
//   - GHSA-x8w7-rwmr-w278 (account takeover via invite links): redeeming
//     only creates a NEW account through the normal register path.
//   - GHSA-p63q-jp48-h8xh, GHSA-x7jh-mx5q-6f9q (invites skipping approval):
//     a redeemed code gives a plain member account, nothing more.
//   - GHSA-6wj5-4ph2-c7qg (race: more sign-ups than a link allows): a use is
//     taken by one conditional UPDATE (left > 0 and not expired), so two
//     parallel sign-ups can't both spend the last use.
//   - GHSA-rvp8-459h-282r, GHSA-3r67-rvgq-ggwq (email/domain-restricted
//     invites): there are no email or domain grants to bypass.
//   - GHSA-cvp5-h7p8-mjj6 (huge invite params): every field is a small
//     bounded integer or a <= 64-char code; at most 100 live codes.
import { wroteRow } from "./core/write-result.ts";
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson, requireMutationApplied } from "./core/http.ts";
import { nowSeconds, randomToken, sha256Hex } from "./core/crypto.ts";

export const INVITE_CODE_PREFIX = "invite_code.";
export const INVITE_CODE_MAX_USES = 50;
export const INVITE_CODE_MAX_DAYS = 30;
export const INVITE_CODE_LIMIT = 100;
const CODE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const ID_PATTERN = /^[0-9a-f]{64}$/;
const DAY = 24 * 60 * 60;

const keyFor = async (code: string): Promise<string> => INVITE_CODE_PREFIX + await sha256Hex(code);
const isCode = (value: unknown): value is string => typeof value === "string" && CODE_PATTERN.test(value);

// A code only works while whoever made it is still an admin (moderator or
// admin role in the DB) with no active ban: demoting or banning the issuer
// stops their codes. Binds: now (seconds), right after the expiry check.
const ISSUER_OK =
  "AND EXISTS (SELECT 1 FROM users WHERE users.id = json_extract(site_settings.value, '$.by') " +
  "AND users.role IN ('moderator', 'admin')) " +
  "AND NOT EXISTS (SELECT 1 FROM bans WHERE bans.user_id = json_extract(site_settings.value, '$.by') " +
  "AND bans.revoked_at IS NULL AND (bans.expires_at IS NULL OR bans.expires_at > ?1))";

const LIVE_SQL =
  "SELECT key, value, updated_at FROM site_settings WHERE substr(key, 1, " + INVITE_CODE_PREFIX.length + ") = ?2 " +
  "AND json_extract(value, '$.left') > 0 AND json_extract(value, '$.expires') > ?1 " + ISSUER_OK;

// takeInviteUse(env, code) -> the row key when one use was taken, else null.
export async function takeInviteUse(env: Env, code: unknown): Promise<string | null> {
  if (!isCode(code)) return null;
  const key = await keyFor(code);
  const result = await forumDb(env).prepare(
    "UPDATE site_settings SET value = json_set(value, '$.left', json_extract(value, '$.left') - 1) " +
      "WHERE key = ?2 AND json_extract(value, '$.left') > 0 AND json_extract(value, '$.expires') > ?1 " + ISSUER_OK,
  ).bind(nowSeconds(), key).run();
  return wroteRow(result) ? key : null;
}

// giveInviteUseBack(env, key): the sign-up failed after the use was taken
// (say, the username was taken), so the code keeps that use.
export async function giveInviteUseBack(env: Env, key: string): Promise<void> {
  await forumDb(env).prepare(
    "UPDATE site_settings SET value = json_set(value, '$.left', json_extract(value, '$.left') + 1) WHERE key = ?",
  ).bind(key).run();
}

function boundedInt(value: unknown, max: number, label: string): number {
  if (value === undefined) return 1;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    throw new HttpError(400, `pick ${label} from 1 to ${max}.`);
  }
  return value;
}

async function staffWriter(request: Request, env: Env) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "invite-codes:" + session.user.id);
  return session.user;
}

async function listCodes(request: Request, env: Env) {
  await requireStaff(request, env, false);
  const rows = (await forumDb(env).prepare(
    "SELECT live.key, live.value, users.username AS by_username FROM (" + LIVE_SQL + ") AS live " +
      "LEFT JOIN users ON users.id = json_extract(live.value, '$.by') " +
      "ORDER BY live.updated_at DESC LIMIT " + INVITE_CODE_LIMIT,
  ).bind(nowSeconds(), INVITE_CODE_PREFIX).all<{ key: string; value: string; by_username: unknown }>()).results || [];
  const codes = rows.map((row) => {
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

async function createCode(request: Request, env: Env) {
  const user = await staffWriter(request, env);
  const body = await readJson(request);
  const fields = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const uses = boundedInt(fields.uses, INVITE_CODE_MAX_USES, "uses");
  const days = boundedInt(fields.days, INVITE_CODE_MAX_DAYS, "days");
  const now = nowSeconds();
  const live = await forumDb(env).prepare("SELECT COUNT(*) AS n FROM (" + LIVE_SQL + ")").bind(now, INVITE_CODE_PREFIX).first();
  if (Number(live?.n) >= INVITE_CODE_LIMIT) throw new HttpError(409, "that's a lot of invite codes already. revoke a few first.");
  const code = randomToken(16);
  const value = JSON.stringify({ by: Number(user.id), created: now, expires: now + days * DAY, left: uses });
  const result = await forumDb(env).prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)")
    .bind(await keyFor(code), value, now).run();
  requireMutationApplied(result);
  return json({ code, uses, expiresAt: new Date((now + days * DAY) * 1000).toISOString() }, 201);
}

async function revokeCode(request: Request, env: Env, id: string): Promise<Response> {
  await staffWriter(request, env);
  await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(INVITE_CODE_PREFIX + id).run();
  return json({ ok: true });
}

export async function handleInviteCodeRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === "/api/admin/invite-codes") {
    if (method === "GET") return listCodes(request, env);
    if (method === "POST") return createCode(request, env);
    throw new HttpError(405, ERROR_CODES.method_not_supported);
  }
  const match = path.match(/^\/api\/admin\/invite-codes\/([^/]+)$/);
  if (!match) return null;
  const id = match[1] ?? "";
  if (!ID_PATTERN.test(id)) throw new HttpError(404, "couldn't find that.");
  if (method === "DELETE") return revokeCode(request, env, id);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
