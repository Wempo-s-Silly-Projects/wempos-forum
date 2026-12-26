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

// Member invite links (?ref=<username>). A new member can claim who invited
// them once, within a week of joining; the inviter must have joined first,
// not be banned, and not be in a block pair with them. The inviter gets a
// notification, and the welcome line shows who brought them.
import { db, nowSeconds } from "./core/db.js";
import { assertNotBanned, requireUser } from "./core/auth.js";
import { HttpError } from "./core/errors.js";
import { json, rateLimit, readJson } from "./core/http.js";
import { isValidUsername } from "./core/shapers.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { inviteJoinLabel, notifyStatement } from "./notifications.js";

export const INVITE_CLAIM_WINDOW_SECONDS = 7 * 24 * 60 * 60;

const PAIR_SQL = (a, b) =>
  "EXISTS (SELECT 1 FROM blocks bk WHERE (bk.blocker_id = " + a + " AND bk.blocked_id = " + b + ") " +
  "OR (bk.blocker_id = " + b + " AND bk.blocked_id = " + a + "))";

const ELIGIBLE_INVITER_SQL =
  "SELECT i.id, i.username FROM users me JOIN users i ON i.username_key = ? " +
  "WHERE me.id = ? AND me.created_at >= ? AND i.id <> me.id AND i.created_at <= me.created_at " +
  "AND NOT " + ACTIVE_BAN_SQL("i.id") + " AND NOT " + PAIR_SQL("i.id", "me.id") +
  " AND NOT EXISTS (SELECT 1 FROM invites iv WHERE iv.user_id = me.id) LIMIT 1";

// The inviter's name drops while they're banned or block-paired, read-time.
const INVITED_BY_SQL =
  "SELECT i.username FROM invites iv JOIN users i ON i.id = iv.inviter_id WHERE iv.user_id = ? " +
  "AND NOT " + ACTIVE_BAN_SQL("i.id") + " AND NOT " + PAIR_SQL("i.id", "iv.user_id") + " LIMIT 1";

/** Who invited this member, or null. A failed read just means no welcome line. */
export async function invitedBy(env, userId) {
  try {
    const row = await db(env).prepare(INVITED_BY_SQL).bind(userId).first();
    return row ? String(row.username) : null;
  } catch (error) {
    console.error("invite lookup failed; no welcome line:", error?.name ?? "error");
    return null;
  }
}

// An ineligible claim answers { inviter: null }, never an error, so the
// link can't be used to probe who exists or who blocked whom.
async function claimInvite(request, env) {
  const session = await requireUser(request, env);
  const me = session.user;
  await assertNotBanned(env, me.id);
  await rateLimit(request, env, "write");
  const body = await readJson(request);
  if (!isValidUsername(body?.ref)) throw new HttpError(400, "that invite link doesn't work.");
  const now = nowSeconds();
  const inviter = await db(env).prepare(ELIGIBLE_INVITER_SQL).bind(body.ref.toLowerCase(), me.id, now - INVITE_CLAIM_WINDOW_SECONDS).first();
  if (!inviter) return json({ inviter: null });
  const inserted = await db(env).prepare("INSERT OR IGNORE INTO invites (user_id, inviter_id, created_at) VALUES (?, ?, ?)")
    .bind(me.id, Number(inviter.id), now).run();
  if (Number(inserted.meta?.changes) !== 1) return json({ inviter: null });
  await notifyStatement(db(env), Number(inviter.id), inviteJoinLabel(me.username), "invite_joined").run();
  return json({ inviter: String(inviter.username) });
}

/** POST /api/me/invite { ref }. */
export async function handleInviteRoutes(request, env, url, path, method) {
  if (path === "/api/me/invite" && method === "POST") return claimInvite(request, env);
  return null;
}
