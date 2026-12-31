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

// API keys: "Authorization: Bearer wk_...", made in Settings (api/api-keys.js).
//
// A key is let in here and nowhere else, and only when all of this holds:
//   - the address is on the list in api/public-api/operations.js, and the key
//     has the scope written there;
//   - its member isn't banned or waiting for approval;
//   - a kid account's key only does what keys did before (KID_SCOPES);
//   - it's within its limits.
// From there it's that member's session, so every rule for members still runs.
// It is always a plain member, the owner's key too: it never sees hidden posts
// and never gets near the desk. Cookies next to a key count for nothing.
import { sha256Hex } from "./crypto.js";
import { db, nowSeconds } from "./db.js";
import { HttpError } from "./errors.js";
import { isMultipartRequest, rateLimit } from "./http.js";
import { countKeyRequest } from "./key-usage.js";
import { isModuleOn } from "./modules.js";
import { publicRole } from "./roles.js";
import { ACTIVE_BAN_SQL } from "./visibility.js";
import { OWN_TEXT, operationFor } from "../public-api/operations.js";

export const KEYS_MODULE = "user-api-keys";
export const MEMBER_API_MODULE = "member-api";
/** What keys could do before the member-api module, and all a kid account's key can. */
export const KID_SCOPES = Object.freeze(["whoami", "unread"]);
export const KEY_SCOPES = Object.freeze([...KID_SCOPES, "read", "post", "reply", "react", "notifications", "saves"]);

// Also one that is written wrong, so a typo says "bad_key" instead of making a guest of it.
const CARRIES_KEY = /\bwk_/;
const KEY_SHAPE = /^\s*Bearer +(wk_[A-Za-z0-9_-]{43})\s*$/i;
const TOUCH_EVERY_SECONDS = 600;

const KEY_SQL =
  "SELECT k.id AS key_id, k.scopes, k.last_used_at, u.id, u.username, u.role, u.bio, u.avatar_status, u.avatar_mime, u.avatar_version, u.created_at, " +
  `${ACTIVE_BAN_SQL("u.id")} AS banned, EXISTS (SELECT 1 FROM kid_accounts kid WHERE kid.user_id = u.id) AS kid, ` +
  "(SELECT a.status FROM user_approvals a WHERE a.user_id = u.id AND a.status IN ('pending', 'rejected')) AS held " +
  "FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.token_hash = ? LIMIT 1";

const refuse = (status, code, message, headers = {}) => new HttpError(status, message, { code, headers });
const badKey = () => refuse(401, "bad_key", "that key doesn't look right.");
const notAllowed = (message = "keys can't be used for that.") => refuse(403, "key_not_allowed", message);

export const carriesKey = (request) => CARRIES_KEY.test(request.headers.get("Authorization") ?? "");

export const storedScopes = (stored) => KEY_SCOPES.filter((scope) => String(stored).split(",").includes(scope));

async function findKey(request, env) {
  const token = request.headers.get("Authorization").match(KEY_SHAPE)?.[1];
  if (!token) throw badKey();
  // By address first, so guessing keys is slow.
  await rateLimit(request, env, "read");
  const row = await db(env).prepare(KEY_SQL).bind(await sha256Hex(token)).first();
  if (!row) throw badKey();
  if (Number(row.banned) === 1) throw new HttpError(403, "this account is banned right now.");
  if (row.held && (await isModuleOn(env, "must-approve-users", request))) throw notAllowed("this account isn't approved.");
  return row;
}

/** Which scope editing or deleting this takes. Somebody else's always takes "post", so the answer never says whose it is. */
async function scopeForOwnText(env, userId, path) {
  const id = Number(/^\/api\/posts\/([0-9]{1,15})$/.exec(path)?.[1] ?? 0);
  const own = await db(env).prepare("SELECT parent_id FROM posts WHERE id = ? AND author_id = ?").bind(id, userId).first();
  return own && own.parent_id !== null ? "reply" : "post";
}

async function assertScope(env, row, operation, path) {
  const scopes = storedScopes(row.scopes);
  const has = (scope) => {
    if (!scopes.includes(scope)) throw refuse(403, "key_scope_missing", `that key can't do that. it needs "${scope}".`);
  };
  if (operation.key !== OWN_TEXT) return has(operation.key);
  if (!scopes.includes("post") && !scopes.includes("reply")) has("post");
  return has(await scopeForOwnText(env, Number(row.id), path));
}

async function assertWithinLimits(request, env, row) {
  await rateLimit(request, env, "read", `key:${row.key_id}`);
  const wait = await countKeyRequest(env, Number(row.id), Number(row.key_id));
  if (wait) {
    throw refuse(429, "key_day_limit", "that's all the requests keys get for today. they work again after 00:00 UTC.", { "Retry-After": String(wait) });
  }
}

// "Last used" is only precise to ten minutes, to save writes.
async function touch(env, row) {
  const now = nowSeconds();
  if (row.last_used_at !== null && Number(row.last_used_at) >= now - TOUCH_EVERY_SECONDS) return;
  await db(env).prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").bind(now, Number(row.key_id)).run();
}

async function letIn(request, env) {
  const { pathname } = new URL(request.url);
  const operation = operationFor(request.method.toUpperCase(), pathname);
  if (!operation?.key) throw notAllowed();
  if (!(await isModuleOn(env, KEYS_MODULE, request))) throw notAllowed("this forum has API keys switched off.");
  const hasMemberApi = await isModuleOn(env, MEMBER_API_MODULE, request);
  if (!hasMemberApi && !KID_SCOPES.includes(operation.key)) throw notAllowed("this forum has that part of the API switched off.");
  const row = await findKey(request, env);
  if (Number(row.kid) === 1 && !KID_SCOPES.includes(operation.key)) throw notAllowed("a kid account's key can't do that.");
  await assertScope(env, row, operation, pathname);
  if (hasMemberApi) await assertWithinLimits(request, env, row);
  // Pictures need a person looking at the upload form.
  if (isMultipartRequest(request)) throw refuse(415, "key_json_only", "keys can only send JSON, so no pictures.");
  await touch(env, row);
  return {
    tokenHash: `key:${row.key_id}`,
    csrfToken: "",
    expiresAt: Infinity,
    user: {
      id: Number(row.id),
      username: row.username,
      role: "member",
      bio: row.bio || "",
      avatarStatus: row.avatar_status || null,
      avatarUrl: row.avatar_mime ? `/api/avatars/${row.id}?v=${row.avatar_version}` : null,
      totpEnabled: false,
      joinedAt: new Date(Number(row.created_at) * 1000).toISOString(),
    },
    key: { scopes: storedScopes(row.scopes), ownerRole: publicRole(row.role) },
  };
}

// One look per request: { session } or { refusal }.
const looked = new WeakMap();

function lookAt(request, env) {
  if (!looked.has(request)) looked.set(request, letIn(request, env).then((session) => ({ session }), (refusal) => ({ refusal })));
  return looked.get(request);
}

/** The key's member as a session, or null when the key isn't let in here. */
export const keySession = async (request, env) => (await lookAt(request, env)).session ?? null;

/** Says why a key isn't let in. */
export async function assertKeyLetIn(request, env) {
  if (!carriesKey(request)) return;
  const { refusal } = await lookAt(request, env);
  if (refusal) throw refusal;
}
