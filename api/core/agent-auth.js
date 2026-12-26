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

// Agent bearer tokens: a trusted bot account sends "Authorization: Bearer
// <token>" (MCP's write tools). The server only holds SHA-256 digests, in the
// AGENT_TOKENS secret: {"<sha256 hex>": <user id>}. An id is preferred over
// the older username form, because a token must never follow a username that
// was freed and registered again.
//
// Every doubt answers null: no or malformed secret, unknown token, missing
// member, active ban. The token is never logged or echoed.
import { assertNotBanned, readSession } from "./auth.js";
import { equalConstantTime, sha256Hex } from "./crypto.js";
import { db } from "./db.js";
import { publicRole } from "./roles.js";

const BEARER = /^Bearer +([A-Za-z0-9._~+/=-]{16,512})$/i;
const DIGEST = /^[0-9a-f]{64}$/;
const USER_ID = /^[1-9][0-9]{0,15}$/;
const USER_SQL = "SELECT id, username, role, bio, avatar_status, avatar_mime, avatar_version, totp_enabled FROM users ";

const isOwnerValue = (value) =>
  typeof value === "number" ? Number.isSafeInteger(value) && value > 0 : typeof value === "string" && value !== "";

// [[digest, owner], ...]; one bad entry voids the whole secret.
function tokenEntries(secret) {
  if (typeof secret !== "string" || !secret) return [];
  let parsed;
  try {
    parsed = JSON.parse(secret);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
  const entries = Object.entries(parsed);
  return entries.every(([digest, owner]) => DIGEST.test(digest) && isOwnerValue(owner)) ? entries : [];
}

// Compares against every entry in constant time, with no early exit.
function ownerOf(entries, digest) {
  let owner = null;
  for (const [known, value] of entries) {
    if (equalConstantTime(digest, known) && owner === null) owner = value;
  }
  return owner;
}

function findMember(env, owner) {
  const text = String(owner);
  const byId = USER_ID.test(text) && Number.isSafeInteger(Number(text));
  return byId
    ? db(env).prepare(USER_SQL + "WHERE id = ? LIMIT 1").bind(Number(text)).first()
    : db(env).prepare(USER_SQL + "WHERE username_key = ? LIMIT 1").bind(text.toLowerCase()).first();
}

/** The agent's member, shaped like session.user, or null. */
export async function agentFromRequest(request, env) {
  const token = request.headers.get("Authorization")?.trim().match(BEARER)?.[1];
  if (!token) return null;
  const entries = tokenEntries(env?.AGENT_TOKENS);
  if (entries.length === 0) return null;
  const owner = ownerOf(entries, await sha256Hex(token));
  if (owner === null) return null;
  const row = await findMember(env, owner);
  if (!row || row.username === null) return null;
  try {
    await assertNotBanned(env, Number(row.id));
  } catch {
    return null;
  }
  return {
    id: Number(row.id),
    username: row.username,
    role: typeof row.role === "string" ? publicRole(row.role) : null,
    bio: row.bio || "",
    avatarStatus: row.avatar_status || null,
    avatarUrl: row.avatar_mime ? `/api/avatars/${row.id}?v=${row.avatar_version}` : null,
    totpEnabled: Number(row.totp_enabled) === 1,
  };
}

/** Has this caller proved who they are, by a session or an agent token? */
export async function isSignedIn(request, env) {
  try {
    if ((await readSession(request, env))?.user) return true;
    return Boolean(await agentFromRequest(request, env));
  } catch {
    return false;
  }
}
