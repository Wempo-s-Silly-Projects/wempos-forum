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

// The gate in front of every "about this member" read (user card, summary,
// profile fields). Same order as the profile page: a block pair, then a
// hidden profile, then an active ban. Staff and the member pass all three.
import { readSession } from "./auth.js";
import { blockPairExists } from "./blocks.js";
import { db, nowSeconds } from "./db.js";
import { HttpError } from "./errors.js";
import { profileHiddenFrom } from "./post-flags.js";
import { isStaffViewer } from "./roles.js";

const NO_MEMBER = "couldn't find that member.";
const NAME_MAX = 64;

/** The username after `prefix` in a path, or a 404. */
export function memberNameFrom(path, prefix) {
  let name = "";
  try {
    name = decodeURIComponent(path.slice(prefix.length));
  } catch {
    // Broken percent-encoding names nobody: the 404 below.
  }
  if (!name || name.length > NAME_MAX || name.includes("/")) throw new HttpError(404, NO_MEMBER);
  return name;
}

/** Who's looking, or null. A session that can't be read counts as a guest, who sees the least. */
export async function viewerOrGuest(request, env) {
  try {
    const user = (await readSession(request, env))?.user;
    return user ? { id: Number(user.id), role: String(user.role) } : null;
  } catch {
    return null;
  }
}

async function closedReason(env, member, viewer, { self, staff }) {
  if (viewer && !staff && !self && (await blockPairExists(env, viewer.id, member.id))) return "blocked";
  if (await profileHiddenFrom(env, viewer, member.id)) return "private";
  return Number(member.banned) === 1 && !staff && !self ? "banned" : "";
}

/**
 * The member (id, username and `columns`), how the viewer relates to them,
 * and why they're closed to that viewer ("" when open). 404 for a missing one.
 */
export async function readGatedMember(env, username, viewer, columns = []) {
  const member = await db(env).prepare(
    `SELECT ${["id", "username", ...columns].join(", ")}, EXISTS (SELECT 1 FROM bans b WHERE b.user_id = users.id ` +
      "AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > ?)) AS banned FROM users WHERE username_key = ? LIMIT 1",
  ).bind(nowSeconds(), username.toLowerCase()).first();
  if (!member) throw new HttpError(404, NO_MEMBER);
  const relation = { self: Number(viewer?.id) === Number(member.id), staff: isStaffViewer(viewer) };
  return { member, ...relation, closed: await closedReason(env, member, viewer, relation) };
}
