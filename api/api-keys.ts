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

// Member API keys (Discourse-parity G7; Discourse's `api` / `user_api`
// settings, rebuilt for this forum with no Discourse code). A member makes a
// small READ-ONLY key from Settings and a script can then ask two questions
// about that member's own account. There is no write scope at all, and a key
// is never accepted anywhere except the two /api/key/ routes below.
//
//   GET    /api/api-keys        -> { keys, max, scopes }          (session)
//   POST   /api/api-keys        { name, scopes } -> 201 { id, token, prefix, scopes }
//   DELETE /api/api-keys/<id>   revoke one of your own keys       (session)
//   GET    /api/key/whoami      Authorization: Bearer wk_...  -> { id, username, role, scopes }
//   GET    /api/key/unread      Authorization: Bearer wk_...  -> { unread }
//
// Only a SHA-256 digest is stored; the token is shown once, in the POST
// answer, and never logged. A key that is malformed is refused before any
// database read, and the bearer routes are rate limited per IP first, so
// guessing tokens can't be used to burn read quota. Every failure to
// authenticate is the same 401, whatever the reason.
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireSignedInRead, requireUser } from "./core/auth.ts";
import { nowSeconds, randomToken, sha256Hex } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { publicRole } from "./core/roles.ts";
import { unreadCount } from "./notifications.ts";
import { wroteRow } from "./core/write-result.ts";

export const API_KEYS_MODULE = "user-api-keys";
export const API_KEYS_PATH = "/api/api-keys";
export const KEY_ROUTES_PREFIX = "/api/key/";
export const MAX_KEYS_PER_USER = 5;
export const MAX_KEY_NAME_CHARS = 40;
export const KEY_SCOPES = Object.freeze(["whoami", "unread"] as const);
export type KeyScope = (typeof KEY_SCOPES)[number];
export const TOKEN_PREFIX = "wk_";
const TOKEN_SHAPE = /^wk_[A-Za-z0-9_-]{43}$/;
const BEARER = /^Bearer[ ]+(\S+)$/i;
const DISPLAY_PREFIX_CHARS = 8;
const TOUCH_EVERY_SECONDS = 600;
const NO_STORE = { "Cache-Control": "no-store" };
const NOT_FOUND = "couldn't find that key.";
const BAD_KEY = "that key doesn't look right.";

export interface ApiKeyRow { id: number; name: string; prefix: string; scopes: KeyScope[]; createdAt: string; lastUsedAt: string | null }

export function parseKeyName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.normalize("NFC").trim();
  return name && name.length <= MAX_KEY_NAME_CHARS ? name : null;
}

// A non-empty list of known scopes, deduped, in allow-list order; null if anything is off.
export function parseKeyScopes(raw: unknown): KeyScope[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > KEY_SCOPES.length * 2) return null;
  const asked = new Set<unknown>(raw);
  for (const item of asked) if (!KEY_SCOPES.includes(item as KeyScope)) return null;
  return KEY_SCOPES.filter((scope) => asked.has(scope));
}

const splitScopes = (stored: unknown): KeyScope[] => KEY_SCOPES.filter((scope) => String(stored).split(",").includes(scope));
const isoOrNull = (seconds: unknown): string | null => (seconds === null || seconds === undefined ? null : new Date(Number(seconds) * 1000).toISOString());

const idOf = (path: string): number => {
  const raw = path.slice(API_KEYS_PATH.length + 1);
  const id = /^[0-9]{1,12}$/.test(raw) ? Number(raw) : 0;
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(404, NOT_FOUND);
  return id;
};

async function listKeys(request: Request, env: Env): Promise<Response> {
  const session = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read");
  const { results = [] } = await forumDb(env).prepare(
    "SELECT id, name, token_prefix, scopes, created_at, last_used_at FROM api_keys WHERE user_id = ? ORDER BY id DESC LIMIT ?",
  ).bind(Number(session.user.id), MAX_KEYS_PER_USER).all<{ id: number; name: string; token_prefix: string; scopes: string; created_at: number; last_used_at: number | null }>();
  const keys: ApiKeyRow[] = results.map((row) => ({
    id: Number(row.id), name: String(row.name), prefix: String(row.token_prefix), scopes: splitScopes(row.scopes),
    createdAt: isoOrNull(row.created_at) ?? "", lastUsedAt: isoOrNull(row.last_used_at),
  }));
  return json({ keys, max: MAX_KEYS_PER_USER, scopes: KEY_SCOPES }, 200, NO_STORE);
}

const CREATE_SQL =
  "INSERT INTO api_keys (user_id, name, token_hash, token_prefix, scopes, created_at) SELECT ?, ?, ?, ?, ?, ? " +
  "WHERE (SELECT COUNT(*) FROM api_keys WHERE user_id = ?) < ?";

async function createKey(request: Request, env: Env): Promise<Response> {
  const session = await requireUser(request, env);
  const userId = Number(session.user.id);
  await assertNotBanned(env, userId);
  await rateLimit(request, env, "write", "api-keys:" + userId);
  const input = ((await readJson(request)) ?? {}) as { name?: unknown; scopes?: unknown };
  const name = parseKeyName(input.name);
  if (!name) throw new HttpError(400, `a key needs a name, up to ${MAX_KEY_NAME_CHARS} characters.`);
  const scopes = parseKeyScopes(input.scopes);
  if (!scopes) throw new HttpError(400, "pick at least one of the listed things the key may do.");
  const secret = randomToken(32);
  const token = TOKEN_PREFIX + secret;
  const prefix = secret.slice(0, DISPLAY_PREFIX_CHARS);
  const result = await forumDb(env).prepare(CREATE_SQL)
    .bind(userId, name, await sha256Hex(token), prefix, scopes.join(","), nowSeconds(), userId, MAX_KEYS_PER_USER).run();
  if (!wroteRow(result)) throw new HttpError(409, `you already have ${MAX_KEYS_PER_USER} keys. delete one first.`);
  return json({ id: Number(result.meta.last_row_id), token, prefix, scopes }, 201, NO_STORE);
}

async function deleteKey(request: Request, env: Env, path: string): Promise<Response> {
  const session = await requireUser(request, env);
  await rateLimit(request, env, "write", "api-keys:" + Number(session.user.id));
  const result = await forumDb(env).prepare("DELETE FROM api_keys WHERE id = ? AND user_id = ?").bind(idOf(path), Number(session.user.id)).run();
  if (!wroteRow(result)) throw new HttpError(404, NOT_FOUND);
  return json({ ok: true }, 200, NO_STORE);
}

interface KeyHolder { keyId: number; userId: number; username: string; role: string; scopes: KeyScope[] }

async function holderOf(request: Request, env: Env): Promise<KeyHolder> {
  await rateLimit(request, env, "read");
  const token = request.headers.get("Authorization")?.trim().match(BEARER)?.[1] ?? "";
  if (!TOKEN_SHAPE.test(token)) throw new HttpError(401, BAD_KEY);
  const row = await forumDb(env).prepare(
    "SELECT k.id AS key_id, k.user_id, k.scopes, k.last_used_at, u.username, u.role FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.token_hash = ? LIMIT 1",
  ).bind(await sha256Hex(token)).first<{ key_id: number; user_id: number; scopes: string; last_used_at: number | null; username: string; role: string }>();
  if (!row) throw new HttpError(401, BAD_KEY);
  await assertNotBanned(env, Number(row.user_id));
  const at = nowSeconds();
  if (row.last_used_at === null || Number(row.last_used_at) < at - TOUCH_EVERY_SECONDS) {
    await forumDb(env).prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").bind(at, Number(row.key_id)).run();
  }
  return { keyId: Number(row.key_id), userId: Number(row.user_id), username: String(row.username), role: String(row.role), scopes: splitScopes(row.scopes) };
}

async function handleKeyRoute(request: Request, env: Env, path: string): Promise<Response> {
  if (request.method !== "GET") throw new HttpError(405, "that doesn't work here.");
  const scope = path.slice(KEY_ROUTES_PREFIX.length);
  if (!KEY_SCOPES.includes(scope as KeyScope)) throw new HttpError(404, NOT_FOUND);
  const holder = await holderOf(request, env);
  if (!holder.scopes.includes(scope as KeyScope)) throw new HttpError(403, "that key can't do that.");
  if (scope === "unread") return json({ unread: await unreadCount(env, holder.userId, holder.role) }, 200, NO_STORE);
  return json({ id: holder.userId, username: holder.username, role: publicRole(holder.role), scopes: holder.scopes }, 200, NO_STORE);
}

export async function handleApiKeyRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname;
  if (path.startsWith(KEY_ROUTES_PREFIX)) return handleKeyRoute(request, env, path);
  if (path === API_KEYS_PATH) {
    if (request.method === "GET") return listKeys(request, env);
    if (request.method === "POST") return createKey(request, env);
    throw new HttpError(405, "that doesn't work here.");
  }
  if (!path.startsWith(API_KEYS_PATH + "/")) return null;
  if (request.method === "DELETE") return deleteKey(request, env, path);
  throw new HttpError(405, "that doesn't work here.");
}
