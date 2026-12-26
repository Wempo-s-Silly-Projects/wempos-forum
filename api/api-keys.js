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

// Member API keys (the user-api-keys module). A member makes a small
// READ-ONLY key in Settings, and a script can use it to ask two things about
// that member's own account. There is no write scope, and a key works nowhere
// but the two /api/key/ routes.
//
//   GET    /api/api-keys       -> { keys, max, scopes }                  (session)
//   POST   /api/api-keys       { name, scopes } -> 201 { id, token, prefix, scopes }
//   DELETE /api/api-keys/<id>  revoke one of your own                    (session)
//   GET    /api/key/whoami     Bearer wk_... -> { id, username, role, scopes }
//   GET    /api/key/unread     Bearer wk_... -> { unread }
//
// Only a SHA-256 digest is stored; the token shows once, in the POST answer.
// A key that isn't key-shaped is refused before any database read, the bearer
// routes are rate limited per IP first, and every failure is the same 401.
import { assertNotBanned, requireSignedInRead, requireUser } from "./core/auth.js";
import { randomToken, sha256Hex } from "./core/crypto.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError } from "./core/errors.js";
import { json, rateLimit, readJson } from "./core/http.js";
import { publicRole } from "./core/roles.js";
import { unreadCount } from "./notifications.js";

const KEYS_PATH = "/api/api-keys";
const KEY_ROUTES = "/api/key/";
export const MAX_KEYS_PER_USER = 5;
export const MAX_KEY_NAME_CHARS = 40;
export const KEY_SCOPES = Object.freeze(["whoami", "unread"]);
const TOKEN_PREFIX = "wk_";
const TOKEN_SHAPE = /^wk_[A-Za-z0-9_-]{43}$/;
const BEARER = /^Bearer +(\S+)$/i;
const SHOWN_PREFIX_CHARS = 8;
const TOUCH_EVERY_SECONDS = 600;
const NO_STORE = Object.freeze({ "Cache-Control": "no-store" });
const NOT_FOUND = "couldn't find that key.";
const BAD_KEY = "that key doesn't look right.";
const WRONG_METHOD = "that doesn't work here.";

/** The trimmed name, or null when it's empty or too long. */
export function parseKeyName(raw) {
  const name = typeof raw === "string" ? raw.normalize("NFC").trim() : "";
  return name && name.length <= MAX_KEY_NAME_CHARS ? name : null;
}

/** Known scopes, deduped and in list order; null when anything is off. */
export function parseKeyScopes(raw) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > KEY_SCOPES.length * 2) return null;
  if (!raw.every((scope) => KEY_SCOPES.includes(scope))) return null;
  return KEY_SCOPES.filter((scope) => raw.includes(scope));
}

const storedScopes = (stored) => KEY_SCOPES.filter((scope) => String(stored).split(",").includes(scope));
const isoTime = (seconds) => (seconds === null || seconds === undefined ? null : new Date(Number(seconds) * 1000).toISOString());

async function listKeys(request, env) {
  const { user } = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read");
  const found = await rows(db(env).prepare(
    "SELECT id, name, token_prefix, scopes, created_at, last_used_at FROM api_keys WHERE user_id = ? ORDER BY id DESC LIMIT ?",
  ).bind(user.id, MAX_KEYS_PER_USER));
  const keys = found.map((row) => ({
    id: Number(row.id), name: String(row.name), prefix: String(row.token_prefix), scopes: storedScopes(row.scopes),
    createdAt: isoTime(row.created_at) ?? "", lastUsedAt: isoTime(row.last_used_at),
  }));
  return json({ keys, max: MAX_KEYS_PER_USER, scopes: KEY_SCOPES }, 200, NO_STORE);
}

async function createKey(request, env) {
  const { user } = await requireUser(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", "api-keys:" + user.id);
  const input = (await readJson(request)) ?? {};
  const name = parseKeyName(input.name);
  if (!name) throw new HttpError(400, `a key needs a name, up to ${MAX_KEY_NAME_CHARS} characters.`);
  const scopes = parseKeyScopes(input.scopes);
  if (!scopes) throw new HttpError(400, "pick at least one of the listed things the key may do.");
  const secret = randomToken(32);
  const token = TOKEN_PREFIX + secret;
  const prefix = secret.slice(0, SHOWN_PREFIX_CHARS);
  // The cap is in the statement, so two tabs can't both take the last slot.
  const result = await db(env).prepare(
    "INSERT INTO api_keys (user_id, name, token_hash, token_prefix, scopes, created_at) SELECT ?, ?, ?, ?, ?, ? " +
      "WHERE (SELECT COUNT(*) FROM api_keys WHERE user_id = ?) < ?",
  ).bind(user.id, name, await sha256Hex(token), prefix, scopes.join(","), nowSeconds(), user.id, MAX_KEYS_PER_USER).run();
  if (!wroteRow(result)) throw new HttpError(409, `you already have ${MAX_KEYS_PER_USER} keys. delete one first.`);
  return json({ id: Number(result.meta.last_row_id), token, prefix, scopes }, 201, NO_STORE);
}

async function deleteKey(request, env, rawId) {
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "write", "api-keys:" + user.id);
  const id = /^[0-9]{1,12}$/.test(rawId) ? Number(rawId) : 0;
  if (!id) throw new HttpError(404, NOT_FOUND);
  const result = await db(env).prepare("DELETE FROM api_keys WHERE id = ? AND user_id = ?").bind(id, user.id).run();
  if (!wroteRow(result)) throw new HttpError(404, NOT_FOUND);
  return json({ ok: true }, 200, NO_STORE);
}

async function keyHolder(request, env) {
  await rateLimit(request, env, "read");
  const token = request.headers.get("Authorization")?.trim().match(BEARER)?.[1] ?? "";
  if (!TOKEN_SHAPE.test(token)) throw new HttpError(401, BAD_KEY);
  const row = await db(env).prepare(
    "SELECT k.id AS key_id, k.user_id, k.scopes, k.last_used_at, u.username, u.role FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.token_hash = ? LIMIT 1",
  ).bind(await sha256Hex(token)).first();
  if (!row) throw new HttpError(401, BAD_KEY);
  await assertNotBanned(env, Number(row.user_id));
  // "Last used" is only precise to ten minutes, to save writes.
  const now = nowSeconds();
  if (row.last_used_at === null || Number(row.last_used_at) < now - TOUCH_EVERY_SECONDS) {
    await db(env).prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").bind(now, Number(row.key_id)).run();
  }
  return { userId: Number(row.user_id), username: String(row.username), role: String(row.role), scopes: storedScopes(row.scopes) };
}

async function answerKey(request, env, scope, method) {
  if (method !== "GET") throw new HttpError(405, WRONG_METHOD);
  if (!KEY_SCOPES.includes(scope)) throw new HttpError(404, NOT_FOUND);
  const holder = await keyHolder(request, env);
  if (!holder.scopes.includes(scope)) throw new HttpError(403, "that key can't do that.");
  if (scope === "unread") return json({ unread: await unreadCount(env, holder.userId, holder.role) }, 200, NO_STORE);
  return json({ id: holder.userId, username: holder.username, role: publicRole(holder.role), scopes: holder.scopes }, 200, NO_STORE);
}

export async function handleApiKeyRoutes(request, env, url, path, method) {
  if (path.startsWith(KEY_ROUTES)) return answerKey(request, env, path.slice(KEY_ROUTES.length), method);
  if (path === KEYS_PATH) {
    if (method === "GET") return listKeys(request, env);
    if (method === "POST") return createKey(request, env);
    throw new HttpError(405, WRONG_METHOD);
  }
  if (!path.startsWith(KEYS_PATH + "/")) return null;
  if (method === "DELETE") return deleteKey(request, env, path.slice(KEYS_PATH.length + 1));
  throw new HttpError(405, WRONG_METHOD);
}
