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

// The secret links we email to a parent. Only a link's SHA-256 is stored, with
// what it's for: "consent" and "setup" belong to a request, "parent" to an
// account.
import { randomToken, sha256Hex } from "../core/crypto.js";
import { db, nowSeconds } from "../core/db.js";
import { HttpError } from "../core/http.js";

export const LINK_EXPIRED = "that link has expired or was already used. ask for a new one.";
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,100}$/;

/** The 410 for a link that's gone, or was never one. */
export function linkExpired() {
  throw new HttpError(410, LINK_EXPIRED);
}

/** Makes a link's token. `owner` is { requestId } or { userId }. */
export async function makeToken(env, purpose, { requestId = null, userId = null }, lastsSeconds) {
  const token = randomToken();
  const now = nowSeconds();
  await db(env).prepare("INSERT INTO kid_tokens (token_hash, purpose, request_id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(await sha256Hex(token), purpose, requestId, userId, now, now + lastsSeconds).run();
  return token;
}

/** Whose link this is, or a 410. */
export async function readToken(env, purpose, token) {
  if (typeof token !== "string" || !TOKEN_SHAPE.test(token)) linkExpired();
  const hash = await sha256Hex(token);
  const row = await db(env).prepare("SELECT request_id, user_id FROM kid_tokens WHERE token_hash = ? AND purpose = ? AND expires_at > ?")
    .bind(hash, purpose, nowSeconds()).first();
  if (!row) linkExpired();
  return { hash, requestId: Number(row.request_id), userId: Number(row.user_id) };
}
