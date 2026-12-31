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

// Member API keys (the user-api-keys module). A member makes one in Settings,
// ticks what it may do, and a script of theirs sends it along. Where a key
// gets in, and as who, is decided in core/key-access.js.
//
//   GET    /api/api-keys       -> { keys, max, scopes, requestsPerDay? }  (session)
//   POST   /api/api-keys       { name, scopes } -> 201 { id, token, prefix, scopes }
//   DELETE /api/api-keys/<id>  revoke one of your own                     (session)
//   GET    /api/key/whoami     Bearer wk_... -> { id, username, role, scopes }
//   GET    /api/key/unread     Bearer wk_... -> { unread }
//
// Only a SHA-256 digest is stored; the token shows once, in the POST answer.
import { assertNotBanned, requireSignedInRead, requireUser } from "./core/auth.js";
import { randomToken, sha256Hex } from "./core/crypto.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError } from "./core/errors.js";
import { json, rateLimit, readJson } from "./core/http.js";
import { KEY_SCOPES, KID_SCOPES, MEMBER_API_MODULE, assertKeyLetIn, carriesKey, keySession, storedScopes } from "./core/key-access.js";
import { MEMBER_REQUESTS_PER_DAY, requestsToday } from "./core/key-usage.js";
import { isKidAccount } from "./core/kid-limits.js";
import { isModuleOn } from "./core/modules.js";
import { unreadCount } from "./notifications.js";

export { KEY_SCOPES };

const KEYS_PATH = "/api/api-keys";
const KEY_ROUTES = "/api/key/";
export const MAX_KEYS_PER_USER = 5;
export const MAX_KEY_NAME_CHARS = 40;
const TOKEN_PREFIX = "wk_";
const SHOWN_PREFIX_CHARS = 8;
const NO_STORE = Object.freeze({ "Cache-Control": "no-store" });
const NOT_FOUND = "couldn't find that key.";
const BAD_KEY = "that key doesn't look right.";
const WRONG_METHOD = "that doesn't work here.";

/** The trimmed name, or null when it's empty or too long. */
export function parseKeyName(raw) {
  const name = typeof raw === "string" ? raw.normalize("NFC").trim() : "";
  return name && name.length <= MAX_KEY_NAME_CHARS ? name : null;
}

/** Scopes from the offered list, deduped and in its order; null when anything is off. */
export function parseKeyScopes(raw, offered = KID_SCOPES) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > offered.length * 2) return null;
  if (!raw.every((scope) => offered.includes(scope))) return null;
  return offered.filter((scope) => raw.includes(scope));
}

/** What this member can tick for a new key. */
const offeredScopes = async (env, request, user) =>
  (await isModuleOn(env, MEMBER_API_MODULE, request)) && !(await isKidAccount(db(env), user.id)) ? KEY_SCOPES : KID_SCOPES;

const isoTime = (seconds) => (seconds === null || seconds === undefined ? null : new Date(Number(seconds) * 1000).toISOString());

async function listKeys(request, env) {
  const { user } = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read");
  const found = await rows(db(env).prepare(
    "SELECT id, name, token_prefix, scopes, created_at, last_used_at FROM api_keys WHERE user_id = ? ORDER BY id DESC LIMIT ?",
  ).bind(user.id, MAX_KEYS_PER_USER));
  const hasMemberApi = await isModuleOn(env, MEMBER_API_MODULE, request);
  const requests = hasMemberApi ? await requestsToday(env, user.id) : null;
  const keys = found.map((row) => ({
    id: Number(row.id), name: String(row.name), prefix: String(row.token_prefix), scopes: storedScopes(row.scopes),
    createdAt: isoTime(row.created_at) ?? "", lastUsedAt: isoTime(row.last_used_at),
    ...(requests ? { requestsToday: requests.get(Number(row.id)) ?? 0 } : {}),
  }));
  return json({
    keys, max: MAX_KEYS_PER_USER, scopes: await offeredScopes(env, request, user),
    ...(requests ? { requestsPerDay: MEMBER_REQUESTS_PER_DAY } : {}),
  }, 200, NO_STORE);
}

async function createKey(request, env) {
  const { user } = await requireUser(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", "api-keys:" + user.id);
  const input = (await readJson(request)) ?? {};
  const name = parseKeyName(input.name);
  if (!name) throw new HttpError(400, `a key needs a name, up to ${MAX_KEY_NAME_CHARS} characters.`);
  const scopes = parseKeyScopes(input.scopes, await offeredScopes(env, request, user));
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

async function answerKey(request, env, what, method) {
  if (method !== "GET") throw new HttpError(405, WRONG_METHOD);
  if (!KID_SCOPES.includes(what)) throw new HttpError(404, NOT_FOUND);
  if (!carriesKey(request)) throw new HttpError(401, BAD_KEY, { code: "bad_key" });
  await assertKeyLetIn(request, env);
  const { user, key } = await keySession(request, env);
  if (what === "unread") return json({ unread: await unreadCount(env, user.id, key.ownerRole) }, 200, NO_STORE);
  return json({ id: user.id, username: user.username, role: key.ownerRole, scopes: key.scopes }, 200, NO_STORE);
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
